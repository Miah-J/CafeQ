// Watches the containers, the database connections and the network while a
// scenario runs.
import { spawn } from 'node:child_process';
import net from 'node:net';
import os from 'node:os';
import { NAMES, PORTS, docker } from './stack.mjs';

const now = () => new Date().toISOString();

const CONNECTIONS = `
  SELECT count(*),
         count(*) FILTER (WHERE state = 'active'),
         count(*) FILTER (WHERE wait_event_type = 'Lock')
  FROM pg_stat_activity
  WHERE datname = 'cafeq' AND pid <> pg_backend_pid() \\watch 1
`;

/**
 * Holds a connection from this computer to a published port, the way the
 * integration tests do. The API does not use these ports: when only this
 * connection breaks, the fault is in Docker's port forwarding.
 */
function holdConnection(name, port, hello, resets) {
  let stopped = false;
  let socket;
  let ping;
  const open = () => {
    if (stopped) return;
    let planned = false;
    socket = net.connect(port, '127.0.0.1', () => socket.write(hello));
    ping = setInterval(() => name === 'redis' && socket.write(hello), 500);
    // PostgreSQL drops a visitor who has not signed in after 60 seconds.
    const renew = setTimeout(() => {
      planned = true;
      socket.destroy();
    }, 30_000);
    let reason = 'closed by the other side';
    socket.on('data', () => {});
    socket.on('error', (error) => (reason = error.code ?? error.message));
    socket.on('close', () => {
      clearInterval(ping);
      clearTimeout(renew);
      if (stopped) return;
      if (!planned)
        resets.push({ at: now(), where: `port to ${name}`, reason });
      setTimeout(open, planned ? 0 : 1000);
    });
  };
  open();
  return () => {
    stopped = true;
    clearInterval(ping);
    socket.destroy();
  };
}

/** Asks PostgreSQL whether it speaks TLS, which leaves the line open. */
const SSL_REQUEST = Buffer.from([0, 0, 0, 8, 4, 210, 22, 47]);

export function startMonitor() {
  const samples = { containers: {}, connections: [] };
  const resets = [];

  const stats = spawn('docker', [
    ...['stats', '--format', '{{json .}}'],
    ...[NAMES.api, NAMES.db, NAMES.redis],
  ]);
  let rest = '';
  stats.stdout.on('data', (chunk) => {
    const parts = (rest + chunk).split('\n');
    rest = parts.pop();
    for (const part of parts) {
      const [json] = /\{.*\}/.exec(part) ?? [];
      if (!json) continue;
      const { Name, CPUPerc, MemUsage } = JSON.parse(json);
      const cpu = parseFloat(CPUPerc);
      const memory = megabytes(MemUsage.split('/')[0]);
      if (Number.isNaN(cpu) || Number.isNaN(memory)) continue;
      (samples.containers[Name] ??= []).push({ at: now(), cpu, memory });
    }
  });

  const psql = spawn('docker', [
    ...['exec', '-i', NAMES.db, 'psql', '-U', 'postgres', '-d', 'cafeq'],
    '-qAt',
  ]);
  psql.stdin.write(CONNECTIONS);
  psql.stdout.on('data', (chunk) => {
    for (const line of String(chunk).split('\n')) {
      const [, open, active, waiting] =
        /^(\d+)\|(\d+)\|(\d+)$/.exec(line) ?? [];
      if (!open) continue;
      samples.connections.push({
        at: now(),
        open: Number(open),
        active: Number(active),
        waiting: Number(waiting),
      });
    }
  });

  const release = [
    holdConnection('redis', PORTS.redis, 'PING\r\n', resets),
    holdConnection('database', PORTS.db, SSL_REQUEST, resets),
  ];

  return {
    stop() {
      release.forEach((close) => close());
      stats.kill();
      psql.kill();
      return { ...samples, resets };
    },
  };
}

function megabytes(text) {
  const [, amount, unit] = /([\d.]+)\s*([KMG]?i?B)/i.exec(text) ?? [];
  const scale = { B: 1e-6, KIB: 1 / 1024, KB: 1e-3, MIB: 1, MB: 1, GIB: 1024 };
  return Number(amount) * scale[unit?.toUpperCase()];
}

const LOST =
  /ECONNRESET|ECONNREFUSED|EPIPE|Redis connection failed|connection terminated|terminating connection|connection reset|unexpected EOF|connection to client lost/i;

/**
 * Lost connections, as the API and PostgreSQL logged them. The API says
 * nothing when a connection breaks that it was not using.
 */
export function lostConnections() {
  return [NAMES.api, NAMES.db].flatMap((container) =>
    logsOf(container)
      .split('\n')
      .filter((line) => LOST.test(line))
      .map((line) => ({
        at: line.split(' ')[0],
        where: container.replace('cafeq-load-', ''),
        reason: LOST.exec(line)[0],
      })),
  );
}

export const logsOf = (container) =>
  docker(['logs', '--timestamps', container], { withErrors: true });

/** How busy this computer is without us, in percent of all cores. */
export async function computerLoad(seconds = 3) {
  const read = () =>
    os.cpus().reduce(
      ({ idle, total }, { times }) => ({
        idle: idle + times.idle,
        total: total + Object.values(times).reduce((sum, time) => sum + time),
      }),
      { idle: 0, total: 0 },
    );
  const before = read();
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  const after = read();
  const idle = (after.idle - before.idle) / (after.total - before.total);
  return Math.round(100 * (1 - idle));
}

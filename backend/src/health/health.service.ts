import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { RedisService } from '../db/redis.service';

const TIMEOUT_MS = 2000;

export type DependencyState = 'up' | 'down';
export type Dependency = 'database' | 'redis';

/** Says which dependencies answer. The reason for a failure is not told. */
@Injectable()
export class HealthService {
  /** Checks still waiting for an answer, so probes cannot pile up. */
  private readonly waiting = new Map<Dependency, Promise<DependencyState>>();

  constructor(
    private readonly dataSource: DataSource,
    private readonly redisService: RedisService,
  ) {}

  async check(): Promise<Record<Dependency, DependencyState>> {
    const [database, redis] = await Promise.all([
      this.probe('database', () => this.dataSource.query('SELECT 1')),
      this.probe('redis', () => this.redisService.getClient().ping()),
    ]);
    return { database, redis };
  }

  private async probe(
    name: Dependency,
    ask: () => Promise<unknown>,
  ): Promise<DependencyState> {
    let answer = this.waiting.get(name);
    if (!answer) {
      answer = ask()
        .then(
          () => 'up' as const,
          () => 'down' as const,
        )
        .finally(() => this.waiting.delete(name));
      this.waiting.set(name, answer);
    }

    let timer: NodeJS.Timeout | undefined;
    const tooLate = new Promise<DependencyState>((resolve) => {
      timer = setTimeout(() => resolve('down'), TIMEOUT_MS);
    });
    return Promise.race([answer, tooLate]).finally(() => clearTimeout(timer));
  }
}

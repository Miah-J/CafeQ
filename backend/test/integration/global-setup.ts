import {
  PostgreSqlContainer,
  StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { RedisContainer, StartedRedisContainer } from '@testcontainers/redis';

export interface Containers {
  postgres: StartedPostgreSqlContainer;
  redis: StartedRedisContainer;
}

/** One PostgreSQL and one Redis for the whole run; both are thrown away. */
export default async function globalSetup(): Promise<void> {
  // Servers usually run in UTC, so code must not lean on a Nairobi clock.
  process.env.TZ = 'UTC';

  const [postgres, redis] = await Promise.all([
    new PostgreSqlContainer('postgres:17-alpine')
      .withCommand(['postgres', '-c', 'max_connections=300', '-c', 'fsync=off'])
      .start(),
    new RedisContainer('redis:7-alpine').start(),
  ]);
  process.env.INT_POSTGRES_URL = postgres.getConnectionUri();
  process.env.INT_REDIS_URL = redis.getConnectionUrl();
  (globalThis as unknown as { containers: Containers }).containers = {
    postgres,
    redis,
  };
}

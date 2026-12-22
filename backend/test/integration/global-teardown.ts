import type { Containers } from './global-setup';

export default async function globalTeardown(): Promise<void> {
  const { containers } = globalThis as unknown as { containers?: Containers };
  await Promise.all([containers?.postgres.stop(), containers?.redis.stop()]);
}

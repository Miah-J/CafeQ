import { existsSync } from 'fs';
import { resolve } from 'path';
import { DataSource } from 'typeorm';
import { migrations } from './migrations';

// Read by the TypeORM command line only: npm run migration:run
const envPath = resolve(__dirname, '../../../.env');
if (process.env.NODE_ENV !== 'test' && existsSync(envPath)) {
  process.loadEnvFile(envPath);
}

const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required to run migrations');

export default new DataSource({ type: 'postgres', url, migrations });

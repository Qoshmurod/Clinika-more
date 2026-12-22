import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { PostgresConnectionOptions } from 'typeorm/driver/postgres/PostgresConnectionOptions';
import { buildConfig } from '../config/configuration';
import { loadEnvFiles } from '../config/load-env';
import { buildTypeOrmOptions } from './typeorm.options';

loadEnvFiles();

const options = buildTypeOrmOptions(buildConfig()) as PostgresConnectionOptions;

/**
 * Used by the TypeORM CLI (migrations) and the seed runner. They work on all branches: a superuser does so anyway, an
 * ordinary database owner needs the scope because row-level security applies to it too.
 */
export const AppDataSource = new DataSource({
  ...options,
  extra: { ...options.extra, options: `${(options.extra as { options: string }).options} -c app.scope=all -c app.head_office=1` },
});


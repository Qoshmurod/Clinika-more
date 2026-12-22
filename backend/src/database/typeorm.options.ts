import { readFileSync } from 'fs';
import { join } from 'path';
import { DataSourceOptions } from 'typeorm';
import { AppConfig } from '../config/configuration';
import { SnakeNamingStrategy } from '../common/utils/snake-naming.strategy';
import { ENTITIES } from './entities';

/** TLS to Postgres verifies the server certificate unless DATABASE_SSL_REJECT_UNAUTHORIZED=false is set explicitly. */
export const buildSslOptions = (db: AppConfig['database']): false | { rejectUnauthorized: boolean; ca?: string } => {
  if (!db.ssl) return false;
  return {
    rejectUnauthorized: db.sslRejectUnauthorized,
    ...(db.sslCa ? { ca: readFileSync(db.sslCa, 'utf8') } : {}),
  };
};

export const buildTypeOrmOptions = (config: AppConfig): DataSourceOptions => ({
  type: 'postgres',
  host: config.database.host,
  port: config.database.port,
  database: config.database.name,
  username: config.database.user,
  password: config.database.password,
  ssl: buildSslOptions(config.database),
  logging: config.database.logging,
  entities: ENTITIES,
  migrations: [join(__dirname, 'migrations', '*.{ts,js}')],
  migrationsTableName: 'typeorm_migrations',
  // One transaction for the whole pending set: a failing migration rolls everything back (auto-update safety).
  migrationsTransactionMode: 'all',
  namingStrategy: new SnakeNamingStrategy(),
  synchronize: false,
  uuidExtension: 'pgcrypto',
  extra: { max: 20, options: `-c timezone=${config.timezone}` },
});

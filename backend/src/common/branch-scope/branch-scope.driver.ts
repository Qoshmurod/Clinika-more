import { DataSource } from 'typeorm';
import { PostgresDriver } from 'typeorm/driver/postgres/PostgresDriver';
import { APP_DB_ROLE } from '../../database/reference/branch-tables';
import { currentScope } from './branch-scope';

interface PgClient {
  query(sql: string, params?: unknown[]): Promise<unknown>;
}
type Release = (err?: Error | boolean) => void;
type Obtain = () => Promise<[PgClient, Release]>;

/** Last scope written to a pooled connection — a session setting, so it lives as long as the connection. */
const applied = new WeakMap<PgClient, string>();

/** Leaves the superuser (which ignores row-level security) for the application role; a no-op for an ordinary user. */
const DROP_SUPERUSER = `SELECT set_config('role', $1, false) FROM pg_roles WHERE rolname = session_user AND (rolsuper OR rolbypassrls)`;
const SET_SCOPE = `SELECT set_config('app.scope', $1, false), set_config('app.branch_id', $2, false), set_config('app.head_office', $3, false)`;

/**
 * Makes every connection carry the branch scope of the code that takes it. TypeORM obtains a connection per query (or
 * per transaction) through these two driver methods, so nothing can reach the database around them.
 */
export const installBranchScope = (dataSource: DataSource): DataSource => {
  const driver = dataSource.driver as PostgresDriver;
  const wrap = (obtain: Obtain): Obtain => async () => {
    const { mode, branchId, headOffice } = currentScope();
    const [client, release] = await obtain();
    try {
      if (!applied.has(client)) await client.query(DROP_SUPERUSER, [APP_DB_ROLE]);
      const params = [mode === 'none' ? '' : mode, mode === 'branch' ? (branchId ?? '') : '', headOffice ? '1' : ''];
      const key = params.join('|');
      if (applied.get(client) !== key) {
        applied.delete(client);
        await client.query(SET_SCOPE, params);
        applied.set(client, key);
      }
      return [client, release];
    } catch (error) {
      // A connection in an unknown state must not go back to the pool
      release(error as Error);
      throw error;
    }
  };
  driver.obtainMasterConnection = wrap(driver.obtainMasterConnection.bind(driver) as Obtain);
  driver.obtainSlaveConnection = wrap(driver.obtainSlaveConnection.bind(driver) as Obtain);
  return dataSource;
};

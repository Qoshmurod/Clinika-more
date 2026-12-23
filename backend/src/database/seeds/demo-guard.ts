/** Tables whose rows mean that a real clinic already works in this database. */
export interface DemoGuardInput {
  allowed: string | undefined;
  publicAppUrl: string;
  confirm: string | undefined;
  patients: number;
  payments: number;
}

export const siteHost = (publicAppUrl: string): string => publicAppUrl.replace(/^[a-z]+:\/\//i, '').replace(/[/?#].*$/, '').toLowerCase();

/** Why demo data must not be written here; null = it may. Every check has to pass, there is no override. */
export const demoDataProblem = (input: DemoGuardInput): string | null => {
  if (input.allowed !== 'true') return 'DEMO_DATA_ALLOWED=true is not set: this copy is not marked as a test copy.';
  const host = siteHost(input.publicAppUrl);
  if ((input.confirm ?? '').trim().toLowerCase() !== host) return `The confirmation does not match this site (${host}).`;
  if (input.patients > 0 || input.payments > 0) return `The database is in use (${input.patients} patients, ${input.payments} payments): demo data goes only into an empty one.`;
  return null;
};

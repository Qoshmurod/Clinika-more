/** Passwords that ship in this public repository (README, .env.example): never acceptable on a production server. */
const KNOWN_DEFAULTS = new Set(['admin01', 'panel01', 'admin', 'password', 'change_me']);
const PLACEHOLDER = /change[_-]?me/i;
export const MIN_PRODUCTION_PASSWORD_LENGTH = 12;

/**
 * The password the seed gives a permanent account (admin / kiosk) when it creates it.
 * Development: empty means "same as the login" (admin01 / admin01), which the README documents.
 * Production: the password must be set explicitly and must not be guessable from the repository.
 */
export const resolveSeedPassword = (login: string, password: string | undefined, isProduction: boolean, envName: string): string => {
  const value = password ?? '';
  if (!isProduction) return value || login;
  const lower = value.toLowerCase();
  const problem = !value
    ? 'is not set'
    : lower === login.toLowerCase() || KNOWN_DEFAULTS.has(lower) || PLACEHOLDER.test(value)
      ? 'is a known default'
      : value.length < MIN_PRODUCTION_PASSWORD_LENGTH
        ? `is shorter than ${MIN_PRODUCTION_PASSWORD_LENGTH} characters`
        : null;
  if (problem) {
    throw new Error(`${envName} ${problem}: production refuses to create "${login}" with it (deploy/install.sh generates a random one).`);
  }
  return value;
};

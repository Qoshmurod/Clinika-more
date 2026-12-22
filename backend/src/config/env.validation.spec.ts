import { envValidationSchema } from './env.validation';

const strong = (c: string) => c.repeat(48);

/** A complete, valid production environment; each test changes one value. */
const production = (): Record<string, string> => ({
  NODE_ENV: 'production',
  DATABASE_HOST: 'postgres',
  DATABASE_NAME: 'shifoxona',
  DATABASE_USER: 'shifoxona',
  DATABASE_PASSWORD: 'a1b2c3d4e5f60718293a4b5c6d7e8f90',
  JWT_SECRET: strong('a'),
  JWT_REFRESH_SECRET: strong('b'),
  REDIS_PASSWORD: 'f0e1d2c3b4a5968778695a4b3c2d1e0f',
});

const errorsFor = (env: Record<string, string>) =>
  (envValidationSchema.validate(env, { abortEarly: false }).error?.details ?? []).map((d) => d.path.join('.'));

describe('envValidationSchema', () => {
  it('accepts a complete production environment', () => {
    expect(errorsFor(production())).toEqual([]);
  });

  it.each(['JWT_SECRET', 'JWT_REFRESH_SECRET', 'DATABASE_PASSWORD'])(
    'production: rejects the .env.example placeholder in %s',
    (key) => {
      const env = { ...production(), [key]: 'change_me_secret_copied_from_env_example_file' };
      expect(errorsFor(env)).toContain(key);
    },
  );

  it('production: rejects an empty or short REDIS_PASSWORD', () => {
    expect(errorsFor({ ...production(), REDIS_PASSWORD: '' })).toContain('REDIS_PASSWORD');
    expect(errorsFor({ ...production(), REDIS_PASSWORD: 'short' })).toContain('REDIS_PASSWORD');
  });

  it('rejects a refresh secret equal to the access secret', () => {
    expect(errorsFor({ ...production(), JWT_REFRESH_SECRET: strong('a') })).toContain('JWT_REFRESH_SECRET');
  });

  it('development: the .env.example values still work (quick start is unchanged)', () => {
    const env = {
      ...production(),
      NODE_ENV: 'development',
      DATABASE_PASSWORD: 'change_me_db_password',
      JWT_SECRET: 'change_me_access_secret_at_least_32_chars_long',
      JWT_REFRESH_SECRET: 'change_me_refresh_secret_at_least_32_chars_long',
      REDIS_PASSWORD: '',
    };
    expect(errorsFor(env)).toEqual([]);
  });
});

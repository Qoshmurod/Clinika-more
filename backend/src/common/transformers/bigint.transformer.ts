import { ValueTransformer } from 'typeorm';

/**
 * Postgres `bigint` comes back as string — expose it as a JS number. Only for ids that stay below 2^53
 * (Telegram user and chat ids have at most 52 significant bits).
 */
export const bigintTransformer: ValueTransformer = {
  to: (value: number | null | undefined): number | null | undefined => value,
  from: (value: string | null): number | null => (value === null || value === undefined ? null : Number(value)),
};

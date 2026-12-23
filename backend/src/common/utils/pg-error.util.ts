import { QueryFailedError } from 'typeorm';
import { PG_EXCLUSION_VIOLATION, PG_UNIQUE_VIOLATION } from '../constants/app.constants';

const isViolation = (code: string, error: unknown, constraint?: string): boolean => {
  if (!(error instanceof QueryFailedError)) return false;
  const driver = (error as QueryFailedError & { driverError?: { code?: string; constraint?: string } }).driverError;
  if (driver?.code !== code) return false;
  return constraint ? driver.constraint === constraint : true;
};

export const isUniqueViolation = (error: unknown, constraint?: string): boolean => isViolation(PG_UNIQUE_VIOLATION, error, constraint);

export const isExclusionViolation = (error: unknown, constraint?: string): boolean => isViolation(PG_EXCLUSION_VIOLATION, error, constraint);

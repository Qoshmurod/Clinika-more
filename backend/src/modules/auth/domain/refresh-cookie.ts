import type { CookieOptions, Request, Response } from 'express';
import { API_PREFIX } from '../../../common/constants/app.constants';

/**
 * The refresh token lives in an httpOnly cookie, so page scripts (and an XSS payload) can never read it.
 * It is sent only to the auth endpoints (path) and only from the same site (SameSite=Strict).
 */
export const REFRESH_COOKIE = 'shifoxona_rt';
export const REFRESH_COOKIE_PATH = `/${API_PREFIX}/auth`;

const options = (req: Request): CookieOptions => ({
  httpOnly: true,
  // Behind nginx `trust proxy` + X-Forwarded-Proto make req.secure true on https; plain http (dev) keeps the cookie usable.
  secure: req.secure,
  sameSite: 'strict',
  path: REFRESH_COOKIE_PATH,
});

/** The refresh token from the cookie, if the browser sent one. No cookie-parser needed for a single value. */
export const readRefreshCookie = (req: Request): string | undefined => {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    if (part.slice(0, eq).trim() !== REFRESH_COOKIE) continue;
    const value = part.slice(eq + 1).trim();
    try {
      return decodeURIComponent(value) || undefined;
    } catch {
      return undefined;
    }
  }
  return undefined;
};

export const setRefreshCookie = (req: Request, res: Response, token: string, maxAgeSeconds: number): void => {
  res.cookie(REFRESH_COOKIE, token, { ...options(req), maxAge: maxAgeSeconds * 1000 });
};

export const clearRefreshCookie = (req: Request, res: Response): void => {
  res.clearCookie(REFRESH_COOKIE, options(req));
};

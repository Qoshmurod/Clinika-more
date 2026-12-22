import type { Request, Response } from 'express';
import { clearRefreshCookie, readRefreshCookie, REFRESH_COOKIE, REFRESH_COOKIE_PATH, setRefreshCookie } from './refresh-cookie';

const req = (cookie?: string, secure = false): Request => ({ headers: cookie ? { cookie } : {}, secure }) as unknown as Request;

describe('refresh cookie', () => {
  it('reads the refresh token among other cookies', () => {
    expect(readRefreshCookie(req(`a=1; ${REFRESH_COOKIE}=abc.def.ghi; b=2`))).toBe('abc.def.ghi');
  });

  it('gives nothing when the cookie is missing, empty or malformed', () => {
    expect(readRefreshCookie(req())).toBeUndefined();
    expect(readRefreshCookie(req('other=1'))).toBeUndefined();
    expect(readRefreshCookie(req(`${REFRESH_COOKIE}=`))).toBeUndefined();
    expect(readRefreshCookie(req(`${REFRESH_COOKIE}=%E0%A4%A`))).toBeUndefined();
    expect(readRefreshCookie(req(`x${REFRESH_COOKIE}=nope`))).toBeUndefined();
  });

  it('sets an httpOnly, SameSite=Strict cookie scoped to the auth routes, Secure on https', () => {
    const cookie = jest.fn();
    setRefreshCookie(req(undefined, true), { cookie } as unknown as Response, 'tok', 60);
    expect(cookie).toHaveBeenCalledWith(REFRESH_COOKIE, 'tok', {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: REFRESH_COOKIE_PATH,
      maxAge: 60_000,
    });
    expect(REFRESH_COOKIE_PATH).toBe('/api/v1/auth');
  });

  it('clears with the same scope it was set with', () => {
    const clearCookie = jest.fn();
    clearRefreshCookie(req(), { clearCookie } as unknown as Response);
    expect(clearCookie).toHaveBeenCalledWith(REFRESH_COOKIE, { httpOnly: true, secure: false, sameSite: 'strict', path: REFRESH_COOKIE_PATH });
  });
});

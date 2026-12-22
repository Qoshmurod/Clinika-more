import { INestApplication, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { REFRESH_COOKIE } from './domain/refresh-cookie';

const SESSION = { accessToken: 'access', refreshToken: 'new.refresh.token', expiresIn: 900, user: { id: 'u1' } };
const LEGACY = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1MSJ9.c2lnbmF0dXJl';

describe('AuthController (refresh token in an httpOnly cookie)', () => {
  let app: INestApplication;
  let base: string;
  const auth = {
    login: jest.fn(),
    verifyCode: jest.fn(),
    refresh: jest.fn(),
    touch: jest.fn(),
    logout: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [{ provide: AuthService, useValue: auth }],
    }).compile();
    const nest = moduleRef.createNestApplication<NestExpressApplication>();
    nest.setGlobalPrefix('api/v1');
    await nest.listen(0, '127.0.0.1');
    app = nest;
    const address = nest.getHttpServer().address() as { port: number };
    base = `http://127.0.0.1:${address.port}/api/v1/auth`;
  });

  afterAll(() => app.close());
  beforeEach(() => jest.clearAllMocks());

  const post = (path: string, body: unknown = {}, cookie?: string) =>
    fetch(`${base}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(body),
    });

  it('login: sets the cookie and leaves the refresh token out of the body', async () => {
    auth.login.mockResolvedValue(SESSION);
    const res = await post('/login', { login: 'a', password: 'b' });
    const body = (await res.json()) as Record<string, unknown>;
    expect(res.status).toBe(200);
    expect(body).not.toHaveProperty('refreshToken');
    expect(body.accessToken).toBe('access');
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${REFRESH_COOKIE}=new.refresh.token`);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);
    expect(setCookie).toContain('Path=/api/v1/auth');
  });

  it('login: a 2FA challenge sets no cookie', async () => {
    auth.login.mockResolvedValue({ twoFactorRequired: true, challengeId: 'c', expiresIn: 300 });
    const res = await post('/login', { login: 'a', password: 'b' });
    expect(await res.json()).toEqual({ twoFactorRequired: true, challengeId: 'c', expiresIn: 300 });
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('refresh: reads the cookie, rotates it, never returns the token', async () => {
    auth.refresh.mockResolvedValue(SESSION);
    const res = await post('/refresh', {}, `${REFRESH_COOKIE}=old.cookie.token`);
    expect(auth.refresh).toHaveBeenCalledWith('old.cookie.token', expect.anything());
    expect(await res.json()).not.toHaveProperty('refreshToken');
    expect(res.headers.get('set-cookie')).toContain(`${REFRESH_COOKIE}=new.refresh.token`);
  });

  it('refresh: the cookie wins over a body token', async () => {
    auth.refresh.mockResolvedValue(SESSION);
    await post('/refresh', { refreshToken: LEGACY }, `${REFRESH_COOKIE}=old.cookie.token`);
    expect(auth.refresh).toHaveBeenCalledWith('old.cookie.token', expect.anything());
  });

  it('refresh: a legacy localStorage token in the body is moved into the cookie', async () => {
    auth.refresh.mockResolvedValue(SESSION);
    const res = await post('/refresh', { refreshToken: LEGACY });
    expect(auth.refresh).toHaveBeenCalledWith(LEGACY, expect.anything());
    expect(res.headers.get('set-cookie')).toContain(`${REFRESH_COOKIE}=new.refresh.token`);
  });

  it('refresh: no token → 401 without calling the service', async () => {
    const res = await post('/refresh');
    expect(res.status).toBe(401);
    expect(auth.refresh).not.toHaveBeenCalled();
  });

  it('refresh: a refused token clears the cookie', async () => {
    auth.refresh.mockRejectedValue(new UnauthorizedException('Invalid refresh token'));
    const res = await post('/refresh', {}, `${REFRESH_COOKIE}=bad.cookie.token`);
    expect(res.status).toBe(401);
    expect(res.headers.get('set-cookie')).toMatch(new RegExp(`${REFRESH_COOKIE}=;.*Expires=Thu, 01 Jan 1970`, 'i'));
  });

  it('activity: uses the cookie', async () => {
    auth.touch.mockResolvedValue({ ok: true });
    const res = await post('/activity', {}, `${REFRESH_COOKIE}=old.cookie.token`);
    expect(res.status).toBe(200);
    expect(auth.touch).toHaveBeenCalledWith('old.cookie.token', expect.anything());
  });

  it('logout: revokes the cookie token and clears the cookie', async () => {
    auth.logout.mockResolvedValue({ ok: true });
    const res = await post('/logout', {}, `${REFRESH_COOKIE}=old.cookie.token`);
    expect(auth.logout).toHaveBeenCalledWith(undefined, 'old.cookie.token', expect.anything());
    expect(res.headers.get('set-cookie')).toMatch(new RegExp(`${REFRESH_COOKIE}=;`));
  });
});

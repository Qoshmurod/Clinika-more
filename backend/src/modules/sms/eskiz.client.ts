import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';

export type SendOutcome =
  | { kind: 'sent'; id: string }
  /** The gateway surely did not take it: safe to try again. */
  | { kind: 'retry'; error: string }
  /** Refused, or nobody knows: a second try could reach the patient twice. */
  | { kind: 'failed'; error: string };

const TIMEOUT_MS = 15_000;
/** The connection was never made, so nothing was sent. */
const NOT_CONNECTED = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT'];

interface Reply {
  status: number;
  body: Record<string, unknown>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const textOf = (r: Reply): string => {
  const { message } = r.body;
  return `HTTP ${r.status}${message ? `: ${typeof message === 'string' ? message : JSON.stringify(message)}` : ''}`.slice(0, 300);
};

/**
 * Eskiz SMS gateway (https://documenter.getpostman.com/view/663428/RzfmES4z). Off while the e-mail or the password is
 * empty. The token is kept in memory and renewed after a 401; neither it nor the password is ever logged.
 */
@Injectable()
export class EskizClient {
  private readonly logger = new Logger(EskizClient.name);
  private readonly settings: AppConfig['sms'];
  private token: string | null = null;

  constructor(config: ConfigService) {
    this.settings = config.getOrThrow<AppConfig>('app').sms;
    const { email, password } = this.settings;
    if (!!email !== !!password) this.logger.error('ESKIZ_EMAIL and ESKIZ_PASSWORD must both be set — SMS is off');
    else if (this.configured && this.settings.testMode) this.logger.warn('SMS runs in TEST mode: patients get no messages');
  }

  get configured(): boolean {
    return !!this.settings.email && !!this.settings.password;
  }

  async send(phone: string, text: string): Promise<SendOutcome> {
    let reply: Reply;
    try {
      reply = await this.authorized('POST', '/api/message/sms/send', { mobile_phone: phone, message: text, from: this.settings.from });
    } catch (err) {
      const code = ((err as Error).cause as { code?: string } | undefined)?.code ?? (err as Error).name;
      return NOT_CONNECTED.includes(code) ? { kind: 'retry', error: code } : { kind: 'failed', error: `${code}: it is unknown whether the message was sent` };
    }
    const { id } = reply.body;
    if (reply.status < 300 && (typeof id === 'string' || typeof id === 'number') && reply.body.status !== 'error') return { kind: 'sent', id: String(id).slice(0, 64) };
    return { kind: reply.status === 429 || reply.status === 503 ? 'retry' : 'failed', error: textOf(reply) };
  }

  /** Current state of a sent message; null when it cannot be read now. */
  async status(id: string): Promise<string | null> {
    try {
      const { status, body } = await this.authorized('GET', `/api/message/sms/status_by_id/${encodeURIComponent(id)}`);
      const data = isObject(body.data) ? body.data : body;
      return status < 300 && typeof data.status === 'string' ? data.status.slice(0, 30) : null;
    } catch {
      return null;
    }
  }

  private async authorized(method: 'GET' | 'POST', path: string, fields?: Record<string, string>): Promise<Reply> {
    const fresh = !this.token;
    if (fresh) {
      const failed = await this.login();
      if (failed) return failed;
    }
    const reply = await this.request(method, path, fields);
    if (reply.status !== 401) return reply;
    this.token = null;
    if (fresh) return reply;
    return (await this.login()) ?? this.request(method, path, fields);
  }

  /** null = logged in. */
  private async login(): Promise<Reply | null> {
    const reply = await this.request('POST', '/api/auth/login', { email: this.settings.email, password: this.settings.password });
    const token = isObject(reply.body.data) ? reply.body.data.token : undefined;
    if (reply.status >= 300 || typeof token !== 'string') return { status: reply.status < 300 ? 502 : reply.status, body: { message: 'Eskiz login failed' } };
    this.token = token;
    return null;
  }

  private async request(method: string, path: string, fields?: Record<string, string>): Promise<Reply> {
    let body: FormData | undefined;
    if (fields) {
      body = new FormData();
      for (const [key, value] of Object.entries(fields)) body.set(key, value);
    }
    const res = await fetch(`${this.settings.url}${path}`, {
      method,
      body,
      headers: { accept: 'application/json', ...(this.token ? { authorization: `Bearer ${this.token}` } : {}) },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const json: unknown = await res.json().catch(() => null);
    return { status: res.status, body: isObject(json) ? json : {} };
  }
}

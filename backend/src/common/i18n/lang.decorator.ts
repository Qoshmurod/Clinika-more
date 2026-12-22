import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';
import { LANGS, Lang as LangCode } from './i18n.types';
import { resolveLang } from './i18n.util';

/** Resolved document language: `?lang=` → `Accept-Language` → uz. Pair with `@ApiQuery(API_LANG_QUERY)`. */
export const Lang = createParamDecorator((_data: unknown, ctx: ExecutionContext): LangCode => {
  const req = ctx.switchToHttp().getRequest<Request>();
  return resolveLang(req.query?.lang, req.headers['accept-language']);
});

export const API_LANG_QUERY = {
  name: 'lang',
  required: false,
  enum: LANGS,
  description: 'Document language (default: Accept-Language → uz)',
} as const;

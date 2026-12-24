import { Bot, Context, InlineKeyboard, Keyboard } from 'grammy';
import { runInScope } from '../../common/branch-scope/branch-scope';
import { AuthUser } from '../../common/types/auth.types';
import { isBotLang } from '../patient-bot/bot.texts';
import { SlidingWindowLimiter } from '../patient-bot/domain/rate-limiter';
import type { BotLang } from '../patient-bot/entities/telegram-chat.entity';
import { canOpen, sectionsOf } from './domain/staff-sections';
import { STAFF_BUTTONS, staffButtonOf, STAFF_SECTIONS, StaffSection, staffText } from './staff-bot.texts';
import { LinkedEmployee, StaffLinkService } from './staff-link.service';
import { StaffSectionsService } from './staff-sections.service';

type PrivateContext = Context & { chat: { id: number }; from: { id: number; username?: string } };

const isSection = (v: string): v is StaffSection => (STAFF_SECTIONS as readonly string[]).includes(v);

/** The staff bot's dialogue. The employee is read from the database on every message; nothing is remembered between them. */
export class StaffBotConversation {
  private readonly limiter = new SlidingWindowLimiter([{ windowMs: 60_000, max: 30 }]);

  constructor(
    private readonly links: StaffLinkService,
    private readonly sections: StaffSectionsService,
  ) {}

  register(bot: Bot): void {
    const pm = bot.chatType('private');
    pm.use(async (ctx, next) => {
      if (this.limiter.hit(String(ctx.from.id))) await next();
      else if (ctx.callbackQuery) await ctx.answerCallbackQuery({ text: staffText(null, 'tooMany') });
      else await ctx.reply(staffText(null, 'tooMany'));
    });
    pm.command('start', (ctx) => this.onStart(ctx as PrivateContext, ctx.match.trim()));
    pm.on('callback_query:data', (ctx) => this.onCallback(ctx as PrivateContext));
    pm.on('message', (ctx) => this.onMessage(ctx as PrivateContext));
  }

  sweep(): void {
    this.limiter.sweep();
  }

  private async onStart(ctx: PrivateContext, code: string): Promise<void> {
    if (code && !(await this.links.connect(code, ctx.from, ctx.chat.id))) {
      await ctx.reply(staffText(null, 'badCode'));
      return;
    }
    const e = await this.employee(ctx);
    if (!e) return;
    await ctx.reply(staffText(e.link.language, code ? 'linked' : 'menu', { name: e.user.firstName }), { reply_markup: this.menu(e.user, e.link.language) });
  }

  private async onMessage(ctx: PrivateContext): Promise<void> {
    const e = await this.employee(ctx);
    if (!e) return;
    const lang = e.link.language;
    const button = staffButtonOf(ctx.message?.text ?? '');
    switch (button) {
      case null:
        await ctx.reply(staffText(lang, 'menu', { name: e.user.firstName }), { reply_markup: this.menu(e.user, lang) });
        return;
      case 'language':
        await ctx.reply(staffText(lang, 'chooseLanguage'), { reply_markup: new InlineKeyboard().text('🇺🇿 O‘zbekcha', 'lang:uz').text('🇷🇺 Русский', 'lang:ru') });
        return;
      case 'notify':
        await this.links.update(e.user.id, { notify: !e.link.notify });
        await ctx.reply(staffText(lang, e.link.notify ? 'notifyOff' : 'notifyOn'));
        return;
      case 'unlink':
        await this.links.disconnect(e.user.id);
        await ctx.reply(staffText(lang, 'unlinked'), { reply_markup: { remove_keyboard: true } });
        return;
      default:
        await ctx.reply(await this.page(e, button), { reply_markup: this.refresh(button, lang) });
    }
  }

  private async onCallback(ctx: PrivateContext): Promise<void> {
    const [kind, value = ''] = ctx.callbackQuery!.data!.split(':');
    const e = await this.employee(ctx);
    if (e && kind === 'lang' && isBotLang(value)) {
      await this.links.update(e.user.id, { language: value });
      await ctx.reply(staffText(value, 'languageSet'), { reply_markup: this.menu(e.user, value) });
    } else if (e && kind === 'show' && isSection(value)) {
      // "message is not modified": the numbers are the same as before
      await ctx.editMessageText(await this.page(e, value), { reply_markup: this.refresh(value, e.link.language) }).catch(() => undefined);
    }
    await ctx.answerCallbackQuery();
  }

  private async page(e: LinkedEmployee, section: StaffSection): Promise<string> {
    if (!canOpen(e.user, section)) return staffText(e.link.language, 'noAccess');
    return runInScope(e.scope, () => this.sections.text(section, e.user, e.link.language));
  }

  /** The employee behind the message, or null after telling what to do. */
  private async employee(ctx: PrivateContext): Promise<LinkedEmployee | null> {
    const e = await this.links.byTelegram(ctx.from.id);
    if (typeof e !== 'string') return e;
    await ctx.reply(staffText(null, e === 'open-app' ? 'openApp' : 'notLinked'), { reply_markup: { remove_keyboard: true } });
    return null;
  }

  private refresh(section: StaffSection, lang: BotLang): InlineKeyboard {
    return new InlineKeyboard().text(staffText(lang, 'btnRefresh'), `show:${section}`);
  }

  private menu(user: AuthUser, lang: BotLang): Keyboard {
    const kb = new Keyboard();
    sectionsOf(user).forEach((s, i) => {
      if (i && i % 2 === 0) kb.row();
      kb.text(staffText(lang, STAFF_BUTTONS[s]));
    });
    kb.row().text(staffText(lang, 'btnNotify')).text(staffText(lang, 'btnLanguage')).row().text(staffText(lang, 'btnUnlink'));
    return kb.resized().persistent();
  }
}

import type { AccessMethod } from './bot-data.service';

/** The chat pressed "search" and the next text is the query. */
const SEARCH_INPUT_TTL_MS = 10 * 60_000;
/** How long the patients found by a search stay openable from that chat (each file is re-checked against the phone). */
export const SEARCH_GRANT_TTL_MS = 30 * 60_000;

export interface SearchGrant {
  patientIds: string[];
  method: AccessMethod;
}

/**
 * Short-lived per-chat bot state, in memory (one backend process runs the bot; a restart only means "search again").
 * Verified chats need none of it: their access is recomputed from the database on every request.
 */
export class BotSessionStore {
  private readonly awaitingSearch = new Map<number, number>();
  private readonly grants = new Map<number, SearchGrant & { expiresAt: number }>();
  /** A name search typed before the chat shared its number: run once the number is verified. */
  private readonly pending = new Map<number, { text: string; expiresAt: number }>();
  /** After a star rating the next text (within 15 minutes) is the patient's comment. */
  private readonly comments = new Map<number, { feedbackId: string; expiresAt: number }>();

  expectComment(chatId: number, feedbackId: string, now = Date.now()): void {
    this.comments.set(chatId, { feedbackId, expiresAt: now + 15 * 60_000 });
  }

  /** The feedback waiting for a comment (removed on read), or null. */
  takeComment(chatId: number, now = Date.now()): string | null {
    const c = this.comments.get(chatId);
    this.comments.delete(chatId);
    return c && c.expiresAt > now ? c.feedbackId : null;
  }

  isAwaitingComment(chatId: number, now = Date.now()): boolean {
    return (this.comments.get(chatId)?.expiresAt ?? 0) > now;
  }

  startSearch(chatId: number, now = Date.now()): void {
    this.awaitingSearch.set(chatId, now + SEARCH_INPUT_TTL_MS);
  }

  isSearching(chatId: number, now = Date.now()): boolean {
    return (this.awaitingSearch.get(chatId) ?? 0) > now;
  }

  stopSearch(chatId: number): void {
    this.awaitingSearch.delete(chatId);
  }

  /** Replaces the chat's previous search result. */
  grant(chatId: number, grant: SearchGrant, now = Date.now()): void {
    this.grants.set(chatId, { ...grant, expiresAt: now + SEARCH_GRANT_TTL_MS });
  }

  granted(chatId: number, now = Date.now()): SearchGrant | null {
    const g = this.grants.get(chatId);
    return g && g.expiresAt > now ? { patientIds: g.patientIds, method: g.method } : null;
  }

  setPending(chatId: number, text: string, now = Date.now()): void {
    this.pending.set(chatId, { text, expiresAt: now + SEARCH_INPUT_TTL_MS });
  }

  /** The waiting query (removed on read), or null when none or expired. */
  takePending(chatId: number, now = Date.now()): string | null {
    const p = this.pending.get(chatId);
    this.pending.delete(chatId);
    return p && p.expiresAt > now ? p.text : null;
  }

  clear(chatId: number): void {
    this.comments.delete(chatId);
    this.awaitingSearch.delete(chatId);
    this.grants.delete(chatId);
    this.pending.delete(chatId);
  }

  sweep(now = Date.now()): void {
    for (const [id, until] of this.awaitingSearch) if (until <= now) this.awaitingSearch.delete(id);
    for (const [id, g] of this.grants) if (g.expiresAt <= now) this.grants.delete(id);
    for (const [id, q] of this.pending) if (q.expiresAt <= now) this.pending.delete(id);
  }
}

import { Injectable } from '@nestjs/common';
import type { AccessMethod } from './bot-data.service';

/** The chat pressed "search" and the next text is the query. */
const SEARCH_INPUT_TTL_MS = 10 * 60_000;
/** How long the patients found by a search stay openable from that chat (each file is re-checked against the phone). */
export const SEARCH_GRANT_TTL_MS = 30 * 60_000;

/** An unfinished booking is forgotten after this long. */
const BOOKING_TTL_MS = 30 * 60_000;

/** What the patient has chosen so far. An empty draft waits for the phone number. */
export interface BookingDraft {
  /** Asked first when doctors of several branches can be booked; every later step sees this branch only. */
  branchId?: string;
  doctorId?: string;
  startsAt?: Date;
  patientId?: string | null;
  name?: string;
  /** The next text is the name of the person to book. */
  askingName?: boolean;
}

export interface SearchGrant {
  patientIds: string[];
  method: AccessMethod;
}

/**
 * Short-lived per-chat bot state, in memory (one backend process runs the bot; a restart only means "search again").
 * Verified chats need none of it: their access is recomputed from the database on every request.
 */
@Injectable()
export class BotSessionStore {
  private readonly awaitingSearch = new Map<number, number>();
  private readonly grants = new Map<number, SearchGrant & { expiresAt: number }>();
  /** A name search typed before the chat shared its number: run once the number is verified. */
  private readonly pending = new Map<number, { text: string; expiresAt: number }>();
  /** After a star rating the next text (within 15 minutes) is the patient's comment. */
  private readonly comments = new Map<number, { feedbackId: string; expiresAt: number }>();

  private readonly bookings = new Map<number, { draft: BookingDraft; expiresAt: number }>();

  setBooking(chatId: number, draft: BookingDraft, now = Date.now()): void {
    this.bookings.set(chatId, { draft, expiresAt: now + BOOKING_TTL_MS });
  }

  booking(chatId: number, now = Date.now()): BookingDraft | null {
    const b = this.bookings.get(chatId);
    return b && b.expiresAt > now ? b.draft : null;
  }

  clearBooking(chatId: number): void {
    this.bookings.delete(chatId);
  }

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
    this.bookings.delete(chatId);
    this.comments.delete(chatId);
    this.awaitingSearch.delete(chatId);
    this.grants.delete(chatId);
    this.pending.delete(chatId);
  }

  sweep(now = Date.now()): void {
    for (const [id, b] of this.bookings) if (b.expiresAt <= now) this.bookings.delete(id);
    for (const [id, until] of this.awaitingSearch) if (until <= now) this.awaitingSearch.delete(id);
    for (const [id, g] of this.grants) if (g.expiresAt <= now) this.grants.delete(id);
    for (const [id, q] of this.pending) if (q.expiresAt <= now) this.pending.delete(id);
  }
}

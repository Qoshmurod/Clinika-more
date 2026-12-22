import { BotSessionStore, SEARCH_GRANT_TTL_MS } from './bot-session.store';

describe('BotSessionStore', () => {
  it('a search grant opens its patients for 30 minutes, then expires', () => {
    const store = new BotSessionStore();
    store.grant(7, { patientIds: ['p1'], method: 'name-search' }, 0);
    expect(store.granted(7, SEARCH_GRANT_TTL_MS - 1)).toEqual({ patientIds: ['p1'], method: 'name-search' });
    expect(store.granted(7, SEARCH_GRANT_TTL_MS)).toBeNull();
    expect(store.granted(8, 0)).toBeNull();
  });

  it('a new search replaces the previous grant', () => {
    const store = new BotSessionStore();
    store.grant(7, { patientIds: ['p1'], method: 'name-search' }, 0);
    store.grant(7, { patientIds: ['p2', 'p3'], method: 'name-search' }, 1);
    expect(store.granted(7, 2)).toEqual({ patientIds: ['p2', 'p3'], method: 'name-search' });
  });

  it('waiting for search input stops, expires and clears', () => {
    const store = new BotSessionStore();
    store.startSearch(7, 0);
    expect(store.isSearching(7, 1)).toBe(true);
    store.stopSearch(7);
    expect(store.isSearching(7, 1)).toBe(false);
    store.startSearch(7, 0);
    expect(store.isSearching(7, 10 * 60_000)).toBe(false);
    store.startSearch(7, 0);
    store.grant(7, { patientIds: ['p1'], method: 'name-search' }, 0);
    store.clear(7);
    expect(store.isSearching(7, 1)).toBe(false);
    expect(store.granted(7, 1)).toBeNull();
  });
});

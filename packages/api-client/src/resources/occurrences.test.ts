import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CacheMissError, createMemoryCache } from '../cache';
import { createPlanPalClient } from '../client';

/**
 * `cache-only` must never reach the network, including when there is nothing
 * to key a cache by (no cache configured, or no signed-in session). A
 * malformed date must be rejected before any request goes out.
 */

const gotrue = vi.hoisted(() => ({
  getSession: vi.fn(),
  refreshSession: vi.fn(() =>
    Promise.resolve({ data: { session: { access_token: 'access-2' } }, error: null }),
  ),
  signOut: vi.fn(() => Promise.resolve({ error: null })),
  signInWithPassword: vi.fn(),
  signUp: vi.fn(),
  signInWithOAuth: vi.fn(),
  onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
}));

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({ auth: gotrue })),
}));

function fetchMock() {
  return vi.mocked(globalThis.fetch as unknown as ReturnType<typeof vi.fn>);
}

const config = {
  supabaseUrl: 'http://127.0.0.1:54321',
  anonKey: 'anon-key-for-tests',
};

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify({ ok: true, data: { items: [] } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    ),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('occurrences cache-only without a usable cache', () => {
  it('rejects with CacheMissError and never fetches when the client has no cache', async () => {
    gotrue.getSession.mockImplementation(() =>
      Promise.resolve({ data: { session: { access_token: 'a', user: { id: 'user-1' } } } }),
    );
    const client = createPlanPalClient(config);

    const error = await client.occurrences
      .range('2026-09-01', '2026-09-30', { policy: 'cache-only' })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CacheMissError);
    expect(fetchMock()).not.toHaveBeenCalled();
  });

  it('rejects with CacheMissError and never fetches when there is no session', async () => {
    gotrue.getSession.mockImplementation(() => Promise.resolve({ data: { session: null } }));
    const client = createPlanPalClient({ ...config, cache: createMemoryCache() });

    const error = await client.occurrences
      .range('2026-09-01', '2026-09-30', { policy: 'cache-only' })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(CacheMissError);
    expect(fetchMock()).not.toHaveBeenCalled();
  });
});

describe('occurrences date validation', () => {
  it.each([
    ['an out-of-range month', '2026-13-01', '2026-13-31'],
    ['a non-date string', 'nonsense', 'nonsense'],
  ])('rejects %s with RangeError and never fetches', async (_label, from, to) => {
    gotrue.getSession.mockImplementation(() =>
      Promise.resolve({ data: { session: { access_token: 'a', user: { id: 'user-1' } } } }),
    );
    const client = createPlanPalClient({ ...config, cache: createMemoryCache() });

    const error = await client.occurrences.range(from, to).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(RangeError);
    expect(fetchMock()).not.toHaveBeenCalled();
  });
});

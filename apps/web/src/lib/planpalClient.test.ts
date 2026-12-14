import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const createPlanPalClient = vi.fn();

vi.mock('@planpal/api-client', () => ({
  createPlanPalClient: (...args: unknown[]) => createPlanPalClient(...args),
}));

const SUPABASE_URL = 'http://localhost:54321';
const ANON_KEY = 'test-anon-key';

// The memoized `client` lives in module scope, so load a fresh copy per test.
async function load() {
  vi.resetModules();
  return import('./planpalClient');
}

describe('getPlanPalClient', () => {
  let sentinel: object;

  beforeEach(() => {
    sentinel = { sentinel: true };
    createPlanPalClient.mockReset();
    createPlanPalClient.mockReturnValue(sentinel);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('throws naming NEXT_PUBLIC_SUPABASE_URL when it is unset', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', undefined);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', ANON_KEY);
    const { getPlanPalClient } = await load();
    expect(() => getPlanPalClient()).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
    expect(createPlanPalClient).not.toHaveBeenCalled();
  });

  it('throws naming NEXT_PUBLIC_SUPABASE_URL when it is empty', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', ANON_KEY);
    const { getPlanPalClient } = await load();
    expect(() => getPlanPalClient()).toThrow(/NEXT_PUBLIC_SUPABASE_URL/);
  });

  it('throws naming NEXT_PUBLIC_SUPABASE_ANON_KEY when it is unset', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE_URL);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', undefined);
    const { getPlanPalClient } = await load();
    expect(() => getPlanPalClient()).toThrow(/NEXT_PUBLIC_SUPABASE_ANON_KEY/);
    expect(createPlanPalClient).not.toHaveBeenCalled();
  });

  it('creates the client once with the env values and an absolute redirect', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE_URL);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', ANON_KEY);
    const { getPlanPalClient } = await load();
    expect(getPlanPalClient()).toBe(sentinel);
    expect(createPlanPalClient).toHaveBeenCalledTimes(1);
    expect(createPlanPalClient).toHaveBeenCalledWith({
      supabaseUrl: SUPABASE_URL,
      anonKey: ANON_KEY,
      redirectTo: window.location.origin + '/auth/callback',
    });
  });

  it('memoizes: a second call returns the same instance without recreating', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE_URL);
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', ANON_KEY);
    const { getPlanPalClient } = await load();
    const first = getPlanPalClient();
    const second = getPlanPalClient();
    expect(second).toBe(first);
    expect(createPlanPalClient).toHaveBeenCalledTimes(1);
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Guards on the init path, not on the SDKs.
 *
 * Both SDKs are mocked: this asserts that a missing key is silent and a present
 * key initialises exactly once. Each test imports a FRESH copy of the module so
 * the `initialized` latch resets.
 */
const sentryInit = vi.fn();
const posthogInit = vi.fn();

vi.mock('@sentry/nextjs', () => ({
  init: (...args: unknown[]) => sentryInit(...args),
}));
vi.mock('posthog-js', () => ({
  default: {
    init: (...args: unknown[]) => posthogInit(...args),
    capture: vi.fn(),
    identify: vi.fn(),
    reset: vi.fn(),
  },
}));

const ENV_KEYS = [
  'NEXT_PUBLIC_SENTRY_DSN',
  'NEXT_PUBLIC_POSTHOG_KEY',
  'NEXT_PUBLIC_POSTHOG_HOST',
  'NEXT_PUBLIC_PLANPAL_ENV',
] as const;

const saved: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

async function freshModule() {
  vi.resetModules();
  return import('./observability');
}

describe('initObservability', () => {
  beforeEach(() => {
    sentryInit.mockClear();
    posthogInit.mockClear();
    for (const key of ENV_KEYS) {
      saved[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
  });

  it('initialises nothing and throws nothing when no keys are set', async () => {
    const { initObservability, getAnalytics } = await freshModule();

    expect(() => initObservability()).not.toThrow();
    expect(sentryInit).not.toHaveBeenCalled();
    expect(posthogInit).not.toHaveBeenCalled();
    // Still a usable client, so callers never branch on "is analytics ready".
    expect(() => getAnalytics().track('event_created', { source: 'manual', is_recurring: false })).not.toThrow();
  });

  it('initialises Sentry once across two calls when the DSN is set', async () => {
    process.env.NEXT_PUBLIC_SENTRY_DSN = 'https://examplePublicKey@o0.ingest.sentry.io/0';
    const { initObservability } = await freshModule();

    initObservability();
    initObservability();

    expect(sentryInit).toHaveBeenCalledTimes(1);
    expect(sentryInit.mock.calls[0]?.[0]).toMatchObject({
      dsn: 'https://examplePublicKey@o0.ingest.sentry.io/0',
      environment: 'dev',
    });
    expect(posthogInit).not.toHaveBeenCalled();
  });

  it('initialises PostHog once with the default host when only the key is set', async () => {
    process.env.NEXT_PUBLIC_POSTHOG_KEY = 'phc_test';
    const { initObservability } = await freshModule();

    initObservability();
    initObservability();

    expect(posthogInit).toHaveBeenCalledTimes(1);
    expect(posthogInit).toHaveBeenCalledWith(
      'phc_test',
      expect.objectContaining({ api_host: 'https://us.i.posthog.com' }),
    );
    expect(sentryInit).not.toHaveBeenCalled();
  });

  it('uses NEXT_PUBLIC_POSTHOG_HOST when it is set', async () => {
    process.env.NEXT_PUBLIC_POSTHOG_KEY = 'phc_test';
    process.env.NEXT_PUBLIC_POSTHOG_HOST = 'https://eu.i.posthog.com';
    const { initObservability } = await freshModule();

    initObservability();

    expect(posthogInit).toHaveBeenCalledWith(
      'phc_test',
      expect.objectContaining({ api_host: 'https://eu.i.posthog.com' }),
    );
  });
});

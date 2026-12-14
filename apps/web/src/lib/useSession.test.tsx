import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSession } from './useSession';

type Session = { access_token: string } | null;

const getSession = vi.fn<() => Promise<Session>>();
const onAuthStateChange = vi.fn<(cb: (s: Session) => void) => () => void>();
const unsubscribe = vi.fn();

vi.mock('./planpalClient', () => ({
  getPlanPalClient: () => ({ auth: { getSession, onAuthStateChange } }),
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const SESSION = { access_token: 'a' };
const OTHER_SESSION = { access_token: 'b' };

let authCallback: (s: Session) => void;
let errorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  getSession.mockReset();
  unsubscribe.mockReset();
  onAuthStateChange.mockReset();
  onAuthStateChange.mockImplementation((cb) => {
    authCallback = cb;
    return unsubscribe;
  });
  errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  errorSpy.mockRestore();
});

describe('useSession', () => {
  it('starts with no session and loading true', () => {
    getSession.mockReturnValue(deferred<Session>().promise);

    const { result } = renderHook(() => useSession());

    expect(result.current).toEqual({ session: null, loading: true });
  });

  it('resolves to the stored session with loading false', async () => {
    const d = deferred<Session>();
    getSession.mockReturnValue(d.promise);
    const { result } = renderHook(() => useSession());

    await act(async () => {
      d.resolve(SESSION);
    });

    expect(result.current).toEqual({ session: SESSION, loading: false });
  });

  it('replaces the session on auth state changes, and sign-out gives null', async () => {
    const d = deferred<Session>();
    getSession.mockReturnValue(d.promise);
    const { result } = renderHook(() => useSession());
    await act(async () => {
      d.resolve(SESSION);
    });

    act(() => authCallback(OTHER_SESSION));
    expect(result.current).toEqual({ session: OTHER_SESSION, loading: false });

    act(() => authCallback(null));
    expect(result.current).toEqual({ session: null, loading: false });
  });

  it('unsubscribes once on unmount and ignores a late getSession resolution', async () => {
    const d = deferred<Session>();
    getSession.mockReturnValue(d.promise);
    const { result, unmount } = renderHook(() => useSession());

    unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);

    await act(async () => {
      d.resolve(SESSION);
    });

    expect(result.current).toEqual({ session: null, loading: true });
    expect(errorSpy).not.toHaveBeenCalled();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });
});

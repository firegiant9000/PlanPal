import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AuthCallbackPage from './page';

const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

const useSession = vi.fn();
vi.mock('../../../lib/useSession', () => ({ useSession: () => useSession() }));

afterEach(cleanup);

describe('auth callback route', () => {
  beforeEach(() => {
    replace.mockReset();
    useSession.mockReset();
  });

  it('shows the finishing message and does not redirect while the session is loading', () => {
    useSession.mockReturnValue({ session: null, loading: true });
    render(<AuthCallbackPage />);

    expect(screen.getByText('Finishing sign-in…')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('does not redirect while loading even if a session is already present', () => {
    useSession.mockReturnValue({ session: { access_token: 'a' }, loading: true });
    render(<AuthCallbackPage />);

    expect(replace).not.toHaveBeenCalled();
  });

  it('replaces to the calendar once loaded with a session', () => {
    useSession.mockReturnValue({ session: { access_token: 'a' }, loading: false });
    render(<AuthCallbackPage />);

    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith('/');
  });

  it('replaces to sign-in once loaded without a session', () => {
    useSession.mockReturnValue({ session: null, loading: false });
    render(<AuthCallbackPage />);

    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith('/sign-in');
  });
});

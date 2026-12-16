import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HomePage from './page';

const replace = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }) }));

const useSession = vi.fn();
vi.mock('../lib/useSession', () => ({ useSession: () => useSession() }));

afterEach(cleanup);

describe('root route', () => {
  beforeEach(() => {
    replace.mockReset();
    useSession.mockReset();
  });

  it('does not redirect while the session is loading, even with a session', () => {
    useSession.mockReturnValue({ session: { access_token: 'a' }, loading: true });
    render(<HomePage />);

    expect(replace).not.toHaveBeenCalled();
  });

  it('replaces to the calendar once loaded with a session', () => {
    useSession.mockReturnValue({ session: { access_token: 'a' }, loading: false });
    render(<HomePage />);

    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith('/calendar');
  });

  it('does not redirect and shows the placeholder once loaded without a session', () => {
    useSession.mockReturnValue({ session: null, loading: false });
    render(<HomePage />);

    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByText('Opening your calendar…')).toBeInTheDocument();
  });
});

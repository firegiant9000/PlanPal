import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthGuard } from './AuthGuard';

const replace = vi.fn();
let pathname = '/';
vi.mock('next/navigation', () => ({
  usePathname: () => pathname,
  useRouter: () => ({ replace }),
}));

let sessionState: { session: unknown; loading: boolean } = { session: null, loading: false };
vi.mock('../lib/useSession', () => ({ useSession: () => sessionState }));

const SESSION = { access_token: 'a' };

function renderAt(path: string, state: { session: unknown; loading: boolean }) {
  pathname = path;
  sessionState = state;
  return render(
    <AuthGuard>
      <div>protected content</div>
    </AuthGuard>,
  );
}

afterEach(cleanup);

describe('AuthGuard', () => {
  beforeEach(() => {
    replace.mockReset();
  });

  it('renders nothing and does not redirect while the session is loading', () => {
    const { container } = renderAt('/calendar', { session: null, loading: true });

    expect(container).toBeEmptyDOMElement();
    expect(replace).not.toHaveBeenCalled();
  });

  it('does not redirect a signed-in user on a public path while loading', () => {
    renderAt('/sign-up', { session: SESSION, loading: true });

    expect(replace).not.toHaveBeenCalled();
  });

  it('renders nothing and replaces to /sign-in when signed out on a private path', () => {
    const { container } = renderAt('/calendar', { session: null, loading: false });

    expect(container).toBeEmptyDOMElement();
    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith('/sign-in');
  });

  it.each(['/sign-in', '/auth/callback'])(
    'renders children without redirecting when signed out on %s',
    (path) => {
      renderAt(path, { session: null, loading: false });

      expect(screen.getByText('protected content')).toBeInTheDocument();
      expect(replace).not.toHaveBeenCalled();
    },
  );

  it('renders children on a nested public path when signed out', () => {
    renderAt('/auth/callback/google', { session: null, loading: false });

    expect(screen.getByText('protected content')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('replaces to / when signed in on /sign-up', () => {
    renderAt('/sign-up', { session: SESSION, loading: false });

    expect(replace).toHaveBeenCalledTimes(1);
    expect(replace).toHaveBeenCalledWith('/');
  });

  it('does not redirect a signed-in user on /auth/callback', () => {
    renderAt('/auth/callback', { session: SESSION, loading: false });

    expect(screen.getByText('protected content')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('renders children without redirecting when signed in on a private path', () => {
    renderAt('/calendar', { session: SESSION, loading: false });

    expect(screen.getByText('protected content')).toBeInTheDocument();
    expect(replace).not.toHaveBeenCalled();
  });

  it('does not treat /sign-in-later as public', () => {
    const { container } = renderAt('/sign-in-later', { session: null, loading: false });

    expect(container).toBeEmptyDOMElement();
    expect(replace).toHaveBeenCalledWith('/sign-in');
  });
});

import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ForgotPasswordPage from './page';

const resetPassword = vi.fn();
vi.mock('../../lib/planpalClient', () => ({
  getPlanPalClient: () => ({ auth: { resetPassword } }),
}));

const CONFIRMATION = 'If an account exists for that address, a reset link is on its way.';

// jsdom (like browsers) strips surrounding whitespace from type="email" values before
// the page sees them, which would hide the page's own trim. Switch the field to plain
// text so the page receives the raw padded value and its trim is what is exercised.
function typeEmail(value: string) {
  const input = screen.getByLabelText('Email') as HTMLInputElement;
  input.type = 'text';
  fireEvent.change(input, { target: { value } });
}

afterEach(cleanup);

describe('forgot-password page', () => {
  beforeEach(() => {
    resetPassword.mockReset();
    resetPassword.mockResolvedValue(undefined);
  });

  it('keeps the send button disabled while the email is blank or only spaces', () => {
    render(<ForgotPasswordPage />);
    const button = screen.getByRole('button', { name: 'Send reset link' });
    expect(button).toBeDisabled();

    typeEmail('   ');
    expect(button).toBeDisabled();

    typeEmail('a@example.com');
    expect(button).toBeEnabled();
  });

  it('sends the trimmed email, then replaces the input with the confirmation', async () => {
    render(<ForgotPasswordPage />);
    typeEmail('  user@example.com  ');
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));

    expect(await screen.findByText(CONFIRMATION)).toBeInTheDocument();
    expect(resetPassword).toHaveBeenCalledTimes(1);
    expect(resetPassword).toHaveBeenCalledWith('user@example.com');
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send reset link' })).not.toBeInTheDocument();
  });

  it('shows busy while the request is slow, then the same confirmation as an instant one', async () => {
    let settle: () => void = () => {};
    resetPassword.mockReturnValue(
      new Promise<void>((resolve) => {
        settle = resolve;
      }),
    );
    render(<ForgotPasswordPage />);
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'user@example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send reset link' }));

    // Busy: the button shows its loading label, is disabled, and nothing is confirmed yet.
    const busyButton = await screen.findByRole('button', { name: '…' });
    expect(busyButton).toBeDisabled();
    expect(screen.queryByText(CONFIRMATION)).not.toBeInTheDocument();

    await act(async () => {
      settle();
    });

    await waitFor(() => expect(screen.getByText(CONFIRMATION)).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: '…' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument();
  });
});

import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SignUpPage from './page';

const signUpWithPassword = vi.fn();
vi.mock('../../lib/planpalClient', () => ({
  getPlanPalClient: () => ({ auth: { signUpWithPassword } }),
}));

afterEach(cleanup);

function fill(email: string, password: string) {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
}

describe('sign-up page', () => {
  beforeEach(() => {
    signUpWithPassword.mockReset();
    signUpWithPassword.mockResolvedValue({ status: 'signed-in', session: {} });
  });

  // A whitespace-only email stays disabled because type="email" sanitization empties it, not
  // because of page.tsx's trim (see the note on the submit test below).
  it('keeps the submit button disabled until an email and a password are both filled', () => {
    render(<SignUpPage />);
    const button = screen.getByRole('button', { name: 'Create account' });
    expect(button).toBeDisabled();

    fill('a@b.co', '');
    expect(button).toBeDisabled();

    fill('   ', 'secret');
    expect(button).toBeDisabled();

    fill('a@b.co', 'secret');
    expect(button).toBeEnabled();
  });

  // Note: <input type="email"> already strips surrounding whitespace from its value (DOM value
  // sanitization), so the page's email.trim() cannot be observed through the UI; this covers the
  // submitted arguments only.
  it('submits the email and the password as typed', async () => {
    render(<SignUpPage />);
    fill(' a@b.co ', 'secret');
    submit();

    expect(signUpWithPassword).toHaveBeenCalledTimes(1);
    expect(signUpWithPassword).toHaveBeenCalledWith('a@b.co', 'secret');
    await screen.findByText('Account created. You can sign in now.');
  });

  it('tells the user they can sign in after a signed-in result', async () => {
    render(<SignUpPage />);
    fill('a@b.co', 'secret');
    submit();

    expect(await screen.findByText('Account created. You can sign in now.')).toBeInTheDocument();
    expect(screen.queryByText(/Check your email/)).not.toBeInTheDocument();
  });

  it('asks the user to confirm their email after a confirmation-required result', async () => {
    signUpWithPassword.mockResolvedValue({ status: 'confirmation-required' });
    render(<SignUpPage />);
    fill('a@b.co', 'secret');
    submit();

    expect(
      await screen.findByText('Account created. Check your email to confirm it before signing in.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Account created. You can sign in now.')).not.toBeInTheDocument();
  });

  it('shows the error message and no notice when sign-up rejects with an Error', async () => {
    signUpWithPassword.mockRejectedValue(new Error('User already registered'));
    render(<SignUpPage />);
    fill('a@b.co', 'secret');
    submit();

    expect(await screen.findByText('User already registered')).toBeInTheDocument();
    expect(screen.queryByText(/Account created/)).not.toBeInTheDocument();
  });

  it('falls back to a generic message when sign-up rejects with a non-Error', async () => {
    signUpWithPassword.mockRejectedValue('boom');
    render(<SignUpPage />);
    fill('a@b.co', 'secret');
    submit();

    expect(await screen.findByText('Could not create the account.')).toBeInTheDocument();
    expect(screen.queryByText(/Account created/)).not.toBeInTheDocument();
  });
});

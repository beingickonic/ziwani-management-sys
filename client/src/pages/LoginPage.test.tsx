import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../lib/api';
import { authService } from '../services/auth';
import { LoginPage } from './LoginPage';
import { RegisterPage } from './RegisterPage';

const signIn = vi.fn();
vi.mock('../features/auth/AuthContext', () => ({
  useAuth: () => ({ signIn, consumeSessionEndedMessage: () => null }),
}));
vi.mock('../services/auth', () => ({
  authService: {
    register: vi.fn(),
  },
}));

function setup() {
  return render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  );
}

function setupRegister() {
  return render(
    <MemoryRouter>
      <RegisterPage />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  signIn.mockReset();
  vi.mocked(authService.register).mockReset();
});

describe('LoginPage', () => {
  it('renders the form with correct autocomplete attributes and a register link', () => {
    setup();
    expect(screen.getByLabelText('Email')).toHaveAttribute('autocomplete', 'username');
    expect(screen.getByLabelText('Password')).toHaveAttribute('autocomplete', 'current-password');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Create a customer account' })).toHaveAttribute('href', '/register');
  });

  it('shows inline errors for empty fields', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter your email')).toBeInTheDocument();
    expect(screen.getByText('Enter your password')).toBeInTheDocument();
    expect(signIn).not.toHaveBeenCalled();
  });

  it('shows an inline error for an invalid email format', async () => {
    setup();
    await userEvent.type(screen.getByLabelText('Email'), 'not-an-email');
    await userEvent.type(screen.getByLabelText('Password'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter a valid email address')).toBeInTheDocument();
  });

  it('shows the server message inline when sign-in fails', async () => {
    signIn.mockImplementation(async () => {
      throw new ApiError(401, 'Wrong email or password.');
    });
    setup();
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password.');
  });

  it('does not prefill email or password on initial render', () => {
    setup();
    expect(screen.getByLabelText('Email')).toHaveValue('');
    expect(screen.getByLabelText('Password')).toHaveValue('');
  });

  it('toggles password visibility and updates aria-pressed', async () => {
    setup();
    const passwordInput = screen.getByLabelText('Password');
    const toggleBtn = screen.getByRole('button', { name: 'Show password' });

    expect(passwordInput).toHaveAttribute('type', 'password');
    expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');

    await userEvent.click(toggleBtn);
    expect(passwordInput).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true');

    await userEvent.click(screen.getByRole('button', { name: 'Hide password' }));
    expect(passwordInput).toHaveAttribute('type', 'password');
  });

  it('shows and hides the Caps Lock warning based on modifier state', () => {
    setup();
    const passwordInput = screen.getByLabelText('Password');

    fireEvent.keyDown(passwordInput, {
      key: 'A',
      modifierCapsLock: true,
    });
    expect(screen.getByText('Caps Lock is on')).toBeInTheDocument();

    fireEvent.keyUp(passwordInput, {
      key: 'a',
      modifierCapsLock: false,
    });
    expect(screen.queryByText('Caps Lock is on')).not.toBeInTheDocument();
  });

  it('clears and focuses password after a 401 response', async () => {
    signIn.mockRejectedValueOnce(new ApiError(401, 'Wrong email or password.'));
    setup();
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'wrongpass');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password.');
    expect(screen.getByLabelText('Password')).toHaveValue('');
    expect(screen.getByLabelText('Password')).toHaveFocus();
  });

  it('disables submit and shows local time when account is locked (423)', async () => {
    const futureIso = new Date(Date.now() + 10 * 60_000).toISOString();
    signIn.mockRejectedValueOnce(
      new ApiError(423, 'Too many failed attempts. This account is locked.', futureIso),
    );
    setup();
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Account locked');
    expect(alert).toHaveTextContent('Too many attempts. Try again at');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
  });

  it('shows pending approval message on 403 pending response', async () => {
    signIn.mockRejectedValueOnce(
      new ApiError(403, 'Your account is waiting for approval by an administrator.'),
    );
    setup();
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Account pending approval');
    expect(alert).toHaveTextContent('Your account is waiting for approval by the farm office.');
  });

  it('shows disabled message with farm office phone link on 403 disabled response', async () => {
    signIn.mockRejectedValueOnce(
      new ApiError(403, 'This account has been disabled. Contact the farm office.'),
    );
    setup();
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Account disabled');
    expect(screen.getByRole('link', { name: /Call / })).toBeInTheDocument();
  });

  it('shows network error with Try again button that resubmits', async () => {
    signIn.mockRejectedValueOnce(
      new ApiError(0, 'Cannot reach the server. Check your connection and try again.'),
    );
    setup();
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Connection problem');

    signIn.mockResolvedValueOnce({ id: 'u1', role: 'CUSTOMER' });
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(signIn).toHaveBeenCalledTimes(2));
  });

  it('shows server error message on 5xx response', async () => {
    signIn.mockRejectedValueOnce(new ApiError(500, 'Internal server error'));
    setup();
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Server error');
    expect(alert).toHaveTextContent('Something went wrong on our side. Try again in a moment.');
  });

  it('focuses the first invalid field on validation failure', async () => {
    setup();
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter your email')).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveFocus();
  });

  it('disables submit while pending and prevents double-submit', async () => {
    let resolveSignIn!: (v: unknown) => void;
    signIn.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveSignIn = resolve;
        }),
    );
    setup();
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'secret');

    const submitBtn = screen.getByRole('button', { name: 'Sign in' });
    await userEvent.click(submitBtn);

    expect(screen.getByRole('button', { name: /Signing in/ })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: /Signing in/ }));
    expect(signIn).toHaveBeenCalledTimes(1);

    resolveSignIn({ id: 'u1', role: 'CUSTOMER' });
  });

  it('clears server error when the user edits email or password', async () => {
    signIn.mockRejectedValueOnce(new ApiError(500, 'Internal server error'));
    setup();
    await userEvent.type(screen.getByLabelText('Email'), 'a@b.co');
    await userEvent.type(screen.getByLabelText('Password'), 'secret');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Email'), 'm');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('uses logo-color linking home, has no white logo, and removes the pasture photo', () => {
    const { container } = setup();
    const logo = screen.getByAltText('Ziwani Management');
    expect(logo.getAttribute('src')).toContain('/brand/logo-color-');
    expect(logo.closest('a')).toHaveAttribute('href', '/');
    expect(container.querySelector('img[src*="logo-white"]')).toBeNull();
    expect(container.querySelector('img[src*="hero-pasture-houses"]')).toBeNull();
  });

  it('renders the farm office phone as a tel link inside a nowrap wrapper', () => {
    setup();
    const phoneLink = screen.getByRole('link', { name: /0728 097 596/ });
    expect(phoneLink).toHaveAttribute('href', 'tel:0728097596');
    expect(phoneLink.parentElement).toHaveClass('whitespace-nowrap');
  });

  it('routes Back to home and Create a customer account links correctly', () => {
    setup();
    expect(screen.getByRole('link', { name: /Back to home/ })).toHaveAttribute('href', '/');
    expect(screen.getByRole('link', { name: 'Create a customer account' })).toHaveAttribute('href', '/register');
  });

  it('marks decorative rotated background squares as aria-hidden', () => {
    const { container } = setup();
    const squares = Array.from(container.querySelectorAll('.rotate-45'));
    expect(squares).toHaveLength(2);
    for (const sq of squares) {
      expect(sq).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it('renders the centred card at 360px viewport width without horizontal overflow', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 360 });
    const { container } = setup();
    const shell = container.firstElementChild as HTMLElement;
    expect(shell).toHaveClass('overflow-hidden', 'px-4');
    expect(shell.querySelector('main')).toHaveClass('w-full', 'max-w-[420px]');
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  });
});

describe('RegisterPage', () => {
  it('validates Kenyan mobile phone numbers', async () => {
    setupRegister();
    await userEvent.type(screen.getByLabelText('Full name'), 'Jane Doe');
    await userEvent.type(screen.getByLabelText('Email'), 'jane@example.com');
    await userEvent.type(screen.getByLabelText('Phone'), '12345');
    await userEvent.type(screen.getByLabelText('Password'), 'Password123!');
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));

    expect(
      await screen.findByText('Enter a valid Kenyan mobile number (07XX XXX XXX, 01XX XXX XXX, or +254...).'),
    ).toBeInTheDocument();
    expect(authService.register).not.toHaveBeenCalled();
  });

  it('shows approval confirmation state after successful registration', async () => {
    vi.mocked(authService.register).mockResolvedValueOnce({} as never);
    setupRegister();
    await userEvent.type(screen.getByLabelText('Full name'), 'Jane Doe');
    await userEvent.type(screen.getByLabelText('Email'), 'jane@example.com');
    await userEvent.type(screen.getByLabelText('Phone'), '0712 345 678');
    await userEvent.type(screen.getByLabelText('Password'), 'Password123!');
    await userEvent.click(screen.getByRole('button', { name: 'Register' }));

    expect(
      await screen.findByText('Registered. The farm office will approve your account shortly.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to sign in' })).toHaveAttribute('href', '/login');
  });
});



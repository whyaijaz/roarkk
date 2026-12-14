export type AuthMode = 'login' | 'signup';
export type AuthProvider = 'email' | 'google';

export interface AuthUser {
  id: string;
  workspaceId: string;
  name: string;
  email: string;
  companyName: string;
  roleTitle: string;
  avatarId: string;
  authProvider?: AuthProvider;
}

export interface AuthStatusResponse {
  authenticated: boolean;
  hasAccounts: boolean;
  googleConfigured: boolean;
  supabaseConfigured: boolean;
  user: AuthUser | null;
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  label: 'Too weak' | 'Weak' | 'Fair' | 'Strong' | 'Very strong';
  checks: {
    minLength: boolean;
    hasUppercase: boolean;
    hasLowercase: boolean;
    hasNumber: boolean;
    hasSymbol: boolean;
  };
  isAcceptable: boolean;
}

export interface LoginValidationErrors {
  email?: string;
  password?: string;
}

export interface SignupValidationErrors {
  name?: string;
  companyName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  return normalized.length <= 254 && EMAIL_REGEX.test(normalized);
}

export function isTrustedOAuthOrigin(origin: string): boolean {
  if (typeof window === 'undefined') return false;
  return origin === window.location.origin;
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const checks = {
    minLength: password.length >= 8,
    hasUppercase: /[A-Z]/.test(password),
    hasLowercase: /[a-z]/.test(password),
    hasNumber: /\d/.test(password),
    hasSymbol: /[^A-Za-z0-9]/.test(password),
  };

  if (!password) {
    return {
      score: 0,
      label: 'Too weak',
      checks,
      isAcceptable: false,
    };
  }

  let points = 0;
  if (checks.minLength) points += 1;
  if (checks.hasUppercase && checks.hasLowercase) points += 1;
  if (checks.hasNumber) points += 1;
  if (checks.hasSymbol || password.length >= 12) points += 1;

  const score = Math.min(4, points) as 0 | 1 | 2 | 3 | 4;
  const labels: Record<0 | 1 | 2 | 3 | 4, PasswordStrengthResult['label']> = {
    0: 'Too weak',
    1: 'Weak',
    2: 'Fair',
    3: 'Strong',
    4: 'Very strong',
  };

  const isAcceptable =
    checks.minLength && checks.hasLowercase && checks.hasUppercase && checks.hasNumber;

  return {
    score,
    label: labels[score],
    checks,
    isAcceptable,
  };
}

export function validateLoginInput(input: {
  email: string;
  password: string;
}): LoginValidationErrors {
  const errors: LoginValidationErrors = {};
  if (!normalizeEmail(input.email)) {
    errors.email = 'Enter your work email.';
  } else if (!isValidEmail(input.email)) {
    errors.email = 'Enter a valid email address.';
  }

  if (!input.password) {
    errors.password = 'Enter your password.';
  }
  return errors;
}

export function validateSignupInput(input: {
  name: string;
  companyName: string;
  email: string;
  password: string;
  confirmPassword: string;
}): SignupValidationErrors {
  const errors: SignupValidationErrors = {};
  if (input.name.trim().length < 2) {
    errors.name = 'Enter your full name.';
  }
  if (input.companyName.trim().length < 2) {
    errors.companyName = 'Enter your roofing company name.';
  }
  if (!normalizeEmail(input.email)) {
    errors.email = 'Enter your work email.';
  } else if (!isValidEmail(input.email)) {
    errors.email = 'Enter a valid email address.';
  }

  const strength = evaluatePasswordStrength(input.password);
  if (!strength.isAcceptable) {
    errors.password =
      'Use at least 8 characters with uppercase, lowercase, and a number.';
  }

  if (!input.confirmPassword) {
    errors.confirmPassword = 'Confirm your password.';
  } else if (input.password !== input.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }
  return errors;
}

export function resolveAuthModeFromLocation(pathname: string, search: string): AuthMode {
  const params = new URLSearchParams(search);
  const modeParam = params.get('mode');
  if (modeParam === 'signup') return 'signup';
  if (modeParam === 'login') return 'login';
  if (pathname.toLowerCase().includes('signup') || pathname.toLowerCase().includes('register')) {
    return 'signup';
  }
  return 'login';
}

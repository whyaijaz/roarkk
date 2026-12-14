import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  Copy,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogIn,
  Mail,
  User,
  UserPlus,
} from 'lucide-react';
import { RoarkMark } from '../components/ui/RoarkBrand';
import { roarkApi } from '../lib/api';
import {
  evaluatePasswordStrength,
  isTrustedOAuthOrigin,
  normalizeEmail,
  validateLoginInput,
  validateSignupInput,
  type AuthMode,
  type LoginValidationErrors,
  type SignupValidationErrors,
} from '../utils/auth';

const REMEMBERED_EMAIL_KEY = 'roark:remembered_email';

interface AuthPageProps {
  mode: AuthMode;
  hasAccounts: boolean;
  onModeChange: (mode: AuthMode) => void;
  onLogin: (payload: { email: string; password: string }) => Promise<void>;
  onSignup: (payload: {
    name: string;
    companyName: string;
    email: string;
    password: string;
    roleTitle?: string;
  }) => Promise<void>;
  onGoogleComplete: () => Promise<void>;
}

function softInputClass(hasError: boolean, extraPadding = 'pl-10 pr-3.5') {
  return `w-full h-11 rounded-[12px] border text-[14px] text-[#0F1115] placeholder:text-[#7D8796] transition-all duration-150 focus:outline-none ${extraPadding} ${
    hasError
      ? 'border-[#FCA5A5] bg-[#FEF2F2]/90 focus:border-[#DC2626] focus:bg-white focus:ring-[3px] focus:ring-[#DC2626]/10'
      : 'border-transparent bg-[#ECEFF4]/85 hover:bg-[#E7EBF1] focus:border-[#CBD5E1] focus:bg-white focus:ring-[3px] focus:ring-[#0F1115]/[0.06]'
  }`;
}

function GoogleMark() {
  return (
    <svg className="h-[18px] w-[18px] shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.55-.21-2.27H12v4.51h6.44a5.51 5.51 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.57-5.15 3.57-8.86z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.28v3.11A11.99 11.99 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28V6.61H1.28A11.99 11.99 0 0 0 0 12c0 1.93.46 3.76 1.28 5.39l4-3.11z"
      />
      <path
        fill="#EA4335"
        d="M12 4.76c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A11.99 11.99 0 0 0 1.28 6.61l4 3.11c.95-2.85 3.6-4.96 6.72-4.96z"
      />
    </svg>
  );
}

export function AuthPage({
  mode,
  hasAccounts,
  onModeChange,
  onLogin,
  onSignup,
  onGoogleComplete,
}: AuthPageProps) {
  const [rememberEmail, setRememberEmail] = useState(false);

  // Login form state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginErrors, setLoginErrors] = useState<LoginValidationErrors>({});
  const [showForgotHelp, setShowForgotHelp] = useState(false);
  const [recoveryEmail, setRecoveryEmail] = useState('');
  const [recoverySending, setRecoverySending] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);

  // Signup form state
  const [signupName, setSignupName] = useState('');
  const [signupCompany, setSignupCompany] = useState('');
  const [signupEmail, setSignupEmail] = useState('');
  const [signupPassword, setSignupPassword] = useState('');
  const [signupConfirm, setSignupConfirm] = useState('');
  const [showSignupPassword, setShowSignupPassword] = useState(false);
  const [signupErrors, setSignupErrors] = useState<SignupValidationErrors>({});

  const [serverError, setServerError] = useState<string | null>(null);
  const [googleHelpUri, setGoogleHelpUri] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googlePending, setGooglePending] = useState(false);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  function stopPopupPolling() {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(REMEMBERED_EMAIL_KEY);
      if (saved) {
        setLoginEmail(saved);
        setRememberEmail(true);
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  useEffect(() => {
    const handleMessage = async (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPopupPolling();
        popupRef.current = null;
        try {
          await onGoogleComplete();
        } catch (err) {
          setServerError(
            err instanceof Error ? err.message : 'Unable to complete Google Sign-In.',
          );
        } finally {
          setGooglePending(false);
        }
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPopupPolling();
        popupRef.current = null;
        setGooglePending(false);
        setServerError(event.data?.error || 'Google Sign-In could not be completed.');
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPopupPolling();
    };
  }, [onGoogleComplete]);

  function switchMode(next: AuthMode) {
    setServerError(null);
    setGoogleHelpUri(null);
    setLoginErrors({});
    setSignupErrors({});
    setShowForgotHelp(false);
    setRecoveryNotice(null);
    onModeChange(next);
  }

  async function handlePasswordResetRequest() {
    const candidate = normalizeEmail(recoveryEmail || loginEmail);
    setRecoveryNotice(null);
    setServerError(null);
    if (!candidate || !candidate.includes('@')) {
      setServerError('Enter your work email address to send a recovery link.');
      return;
    }
    setRecoverySending(true);
    try {
      const res = await roarkApi.forgotPassword(candidate);
      setRecoveryNotice(res.message);
    } catch (err) {
      setServerError(
        err instanceof Error ? err.message : 'Unable to send password recovery link.',
      );
    } finally {
      setRecoverySending(false);
    }
  }

  async function handleGoogleAuth() {
    setServerError(null);
    setGoogleHelpUri(null);
    setGooglePending(true);
    try {
      const { url } = await roarkApi.getGoogleAuthUrl();
      const popup = window.open(
        url,
        'roark_google_oauth',
        'width=540,height=680,menubar=no,toolbar=no,status=no',
      );
      if (!popup) {
        setGooglePending(false);
        setServerError('Please allow popups in your browser to sign in with Google.');
        return;
      }

      popupRef.current = popup;
      stopPopupPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPopupPolling();
        popupRef.current = null;
        try {
          await onGoogleComplete();
        } catch {
          // User closed popup before completing OAuth
        } finally {
          setGooglePending(false);
        }
      }, 450);
    } catch (err) {
      setGooglePending(false);
      const typedErr = err as Error & { redirectUri?: string };
      setServerError(typedErr.message || 'Unable to launch Google Sign-In.');
      if (typedErr.redirectUri) {
        setGoogleHelpUri(typedErr.redirectUri);
      }
    }
  }

  async function handleCopyRedirectUri() {
    if (!googleHelpUri) return;
    try {
      await navigator.clipboard.writeText(googleHelpUri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 1800);
    } catch {
      // Clipboard unavailable
    }
  }

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(null);
    setGoogleHelpUri(null);
    const errors = validateLoginInput({ email: loginEmail, password: loginPassword });
    setLoginErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const normalized = normalizeEmail(loginEmail);
      try {
        if (rememberEmail) {
          window.localStorage.setItem(REMEMBERED_EMAIL_KEY, normalized);
        } else {
          window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
        }
      } catch {
        // Ignore storage errors
      }
      await onLogin({ email: normalized, password: loginPassword });
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSignupSubmit(e: React.FormEvent) {
    e.preventDefault();
    setServerError(null);
    setGoogleHelpUri(null);
    const errors = validateSignupInput({
      name: signupName,
      companyName: signupCompany,
      email: signupEmail,
      password: signupPassword,
      confirmPassword: signupConfirm,
    });
    setSignupErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSubmitting(true);
    try {
      const normalized = normalizeEmail(signupEmail);
      try {
        window.localStorage.setItem(REMEMBERED_EMAIL_KEY, normalized);
      } catch {
        // Ignore storage errors
      }
      await onSignup({
        name: signupName.trim(),
        companyName: signupCompany.trim(),
        email: normalized,
        password: signupPassword,
        roleTitle: 'VP of Operations',
      });
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  }

  const strength = evaluatePasswordStrength(signupPassword);
  const strengthBarTone =
    strength.score <= 1
      ? 'bg-[#DC2626]'
      : strength.score === 2
        ? 'bg-[#D97706]'
        : 'bg-[#16A34A]';

  return (
    <div
      className="relative min-h-screen w-full overflow-x-hidden flex flex-col justify-between select-none"
      style={{
        background:
          'linear-gradient(180deg, #CBE4F9 0%, #D9ECFC 32%, #EBF4FC 64%, #F7FAFE 100%)',
      }}
    >
      {/* Atmospheric Cloud & Orbital Arc Backdrop */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        {/* Soft sunlit cloud blooms */}
        <div
          className="absolute -bottom-32 -left-24 h-[460px] w-[620px] rounded-full blur-3xl opacity-85"
          style={{
            background:
              'radial-gradient(circle, rgba(255,255,255,0.95) 0%, rgba(255,255,255,0.55) 45%, rgba(255,255,255,0) 75%)',
          }}
        />
        <div
          className="absolute -bottom-28 right-[-80px] h-[520px] w-[720px] rounded-full blur-3xl opacity-90"
          style={{
            background:
              'radial-gradient(circle, rgba(255,255,255,0.98) 0%, rgba(255,255,255,0.62) 48%, rgba(255,255,255,0) 76%)',
          }}
        />
        <div
          className="absolute bottom-[10%] left-[22%] h-[340px] w-[760px] rounded-full blur-3xl opacity-75"
          style={{
            background:
              'radial-gradient(ellipse, rgba(255,255,255,0.92) 0%, rgba(255,255,255,0.38) 55%, rgba(255,255,255,0) 80%)',
          }}
        />

        {/* Delicate concentric white orbital arcs behind card */}
        <svg
          className="absolute inset-0 h-full w-full"
          viewBox="0 0 1440 900"
          fill="none"
          preserveAspectRatio="xMidYMid slice"
        >
          <circle
            cx="720"
            cy="640"
            r="350"
            stroke="rgba(255,255,255,0.65)"
            strokeWidth="1.2"
          />
          <circle
            cx="720"
            cy="640"
            r="520"
            stroke="rgba(255,255,255,0.48)"
            strokeWidth="1.1"
          />
          <circle
            cx="720"
            cy="640"
            r="700"
            stroke="rgba(255,255,255,0.32)"
            strokeWidth="1"
          />
        </svg>
      </div>

      {/* Top-Left Brand Header */}
      <header className="relative z-10 flex items-center justify-between px-5 pt-5 sm:px-8 sm:pt-7">
        <div className="flex items-center gap-2.5">
          <RoarkMark className="h-8 w-8 rounded-[10px] shadow-[0_6px_16px_-4px_rgba(15,23,42,0.22)]" />
          <span className="font-display text-[17px] font-bold tracking-[-0.025em] text-[#0F1115] whitespace-nowrap shrink-0">
            Roark
          </span>
        </div>
      </header>

      {/* Centered Frosted Sky Card */}
      <div className="relative z-10 flex flex-1 items-center justify-center px-4 py-6 sm:py-8">
        <main
          key={mode}
          className="w-full max-w-[408px] rounded-[26px] border border-white/90 px-6 py-7 sm:px-8 sm:py-8 shadow-[0_24px_60px_-16px_rgba(15,38,66,0.16),0_2px_8px_rgba(15,38,66,0.04),inset_0_1px_0_rgba(255,255,255,0.95)] backdrop-blur-xl animate-roark-in select-text"
          style={{
            background:
              'linear-gradient(180deg, rgba(226, 245, 254, 0.88) 0%, rgba(252, 253, 255, 0.94) 44%, rgba(255, 255, 255, 0.97) 100%)',
          }}
        >
          {/* Floating Square Icon Tile */}
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-[14px] border border-white bg-white shadow-[0_10px_24px_-6px_rgba(15,23,42,0.14),0_1px_3px_rgba(15,23,42,0.06)]">
            {mode === 'login' ? (
              <LogIn className="h-5 w-5 text-[#111318]" strokeWidth={2} />
            ) : (
              <UserPlus className="h-5 w-5 text-[#111318]" strokeWidth={2} />
            )}
          </div>

          {/* Centered Title & Subtitle */}
          <div className="text-center space-y-1.5">
            <h1 className="font-display text-[23px] sm:text-[25px] font-bold tracking-[-0.03em] leading-[1.15] text-[#0F1115] text-balance">
              {mode === 'login' ? 'Sign in with email' : 'Create your workspace'}
            </h1>
            <p className="mx-auto max-w-[290px] text-[13.5px] leading-[1.5] text-[#64748B]">
              {mode === 'login'
                ? 'Access AI lead recovery, inspection booking, and CRM sync in one place.'
                : 'Set up your operator account to start recovering roofing leads.'}
            </p>
          </div>

          {serverError && (
            <div
              role="alert"
              className="mt-4 rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#B91C1C] space-y-2"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{serverError}</span>
              </div>
              {googleHelpUri && (
                <div className="flex items-center justify-between gap-2 rounded-lg border border-[#FECACA] bg-white px-2.5 py-1.5 text-[11px] text-[#475569]">
                  <span className="truncate font-mono">{googleHelpUri}</span>
                  <button
                    type="button"
                    onClick={handleCopyRedirectUri}
                    className="inline-flex items-center gap-1 font-semibold text-[#0F1115] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Copy className="h-3 w-3" />
                    {copiedUri ? 'Copied' : 'Copy URI'}
                  </button>
                </div>
              )}
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLoginSubmit} noValidate className="mt-5 space-y-3">
              <div>
                <label htmlFor="login-email" className="sr-only">
                  Email
                </label>
                <div className="relative">
                  <Mail
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8796]"
                  />
                  <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    value={loginEmail}
                    onChange={(e) => {
                      setLoginEmail(e.target.value);
                      if (loginErrors.email) {
                        setLoginErrors((prev) => ({ ...prev, email: undefined }));
                      }
                    }}
                    placeholder="Email"
                    aria-invalid={Boolean(loginErrors.email)}
                    className={softInputClass(Boolean(loginErrors.email), 'pl-10 pr-3.5')}
                  />
                </div>
                {loginErrors.email && (
                  <p className="mt-1 text-[11.5px] font-medium text-[#DC2626]">
                    {loginErrors.email}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="login-password" className="sr-only">
                  Password
                </label>
                <div className="relative">
                  <Lock
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8796]"
                  />
                  <input
                    id="login-password"
                    type={showLoginPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => {
                      setLoginPassword(e.target.value);
                      if (loginErrors.password) {
                        setLoginErrors((prev) => ({ ...prev, password: undefined }));
                      }
                    }}
                    placeholder="Password"
                    aria-invalid={Boolean(loginErrors.password)}
                    className={softInputClass(Boolean(loginErrors.password), 'pl-10 pr-10')}
                  />
                  <button
                    type="button"
                    aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowLoginPassword((prev) => !prev)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#7D8796] hover:text-[#0F1115] transition-colors cursor-pointer"
                  >
                    {showLoginPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                {loginErrors.password && (
                  <p className="mt-1 text-[11.5px] font-medium text-[#DC2626]">
                    {loginErrors.password}
                  </p>
                )}

                <div className="mt-2 flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[#64748B] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberEmail}
                      onChange={(e) => setRememberEmail(e.target.checked)}
                      className="h-3.5 w-3.5 rounded border-[#CBD5E1] accent-[#111318] cursor-pointer"
                    />
                    <span>Remember email</span>
                  </label>
                  <button
                    type="button"
                    aria-expanded={showForgotHelp}
                    onClick={() => {
                      setRecoveryEmail((prev) => prev || loginEmail);
                      setRecoveryNotice(null);
                      setShowForgotHelp((prev) => !prev);
                    }}
                    className="text-[12px] font-medium text-[#334155] hover:text-[#0F1115] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Forgot password?
                  </button>
                </div>
              </div>

              {showForgotHelp && (
                <div className="rounded-[12px] border border-[#E2E8F0] bg-[#F8FAFC] p-3 space-y-2.5 text-[12px] text-[#475569]">
                  <p className="text-[11.5px] leading-snug text-[#475569]">
                    Enter your workspace email to receive a password reset link, or continue with Google below.
                  </p>
                  <div className="flex items-center gap-2">
                    <input
                      type="email"
                      aria-label="Recovery email"
                      value={recoveryEmail}
                      onChange={(e) => setRecoveryEmail(e.target.value)}
                      placeholder="you@company.com"
                      className="h-9 flex-1 min-w-0 rounded-lg border border-[#CBD5E1] bg-white px-2.5 text-xs text-[#0F1115] focus:outline-none focus:border-[#0F1115]"
                    />
                    <button
                      type="button"
                      disabled={recoverySending}
                      onClick={handlePasswordResetRequest}
                      className="h-9 rounded-lg bg-[#111318] px-3 text-xs font-semibold text-white hover:bg-[#232730] disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {recoverySending ? 'Sending...' : 'Send Link'}
                    </button>
                  </div>
                  {recoveryNotice && (
                    <p className="text-[11.5px] font-medium text-[#15803D]">{recoveryNotice}</p>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || googlePending}
                className="mt-1 w-full h-11 rounded-[12px] bg-gradient-to-b from-[#2B2E36] to-[#111318] text-[14px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_10px_22px_-6px_rgba(17,19,24,0.38)] transition-all duration-150 hover:from-[#343842] hover:to-[#171920] active:scale-[0.995] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {submitting ? 'Signing in...' : 'Get Started'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSignupSubmit} noValidate className="mt-5 space-y-2.5">
              <div>
                <label htmlFor="signup-name" className="sr-only">
                  Full name
                </label>
                <div className="relative">
                  <User
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8796]"
                  />
                  <input
                    id="signup-name"
                    type="text"
                    autoComplete="name"
                    value={signupName}
                    onChange={(e) => {
                      setSignupName(e.target.value);
                      if (signupErrors.name) {
                        setSignupErrors((prev) => ({ ...prev, name: undefined }));
                      }
                    }}
                    placeholder="Full name"
                    aria-invalid={Boolean(signupErrors.name)}
                    className={softInputClass(Boolean(signupErrors.name), 'pl-10 pr-3.5')}
                  />
                </div>
                {signupErrors.name && (
                  <p className="mt-1 text-[11px] font-medium text-[#DC2626]">
                    {signupErrors.name}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="signup-company" className="sr-only">
                  Roofing company
                </label>
                <div className="relative">
                  <Building2
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8796]"
                  />
                  <input
                    id="signup-company"
                    type="text"
                    autoComplete="organization"
                    value={signupCompany}
                    onChange={(e) => {
                      setSignupCompany(e.target.value);
                      if (signupErrors.companyName) {
                        setSignupErrors((prev) => ({ ...prev, companyName: undefined }));
                      }
                    }}
                    placeholder="Roofing company"
                    aria-invalid={Boolean(signupErrors.companyName)}
                    className={softInputClass(Boolean(signupErrors.companyName), 'pl-10 pr-3.5')}
                  />
                </div>
                {signupErrors.companyName && (
                  <p className="mt-1 text-[11px] font-medium text-[#DC2626]">
                    {signupErrors.companyName}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="signup-email" className="sr-only">
                  Work email
                </label>
                <div className="relative">
                  <Mail
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8796]"
                  />
                  <input
                    id="signup-email"
                    type="email"
                    autoComplete="email"
                    value={signupEmail}
                    onChange={(e) => {
                      setSignupEmail(e.target.value);
                      if (signupErrors.email) {
                        setSignupErrors((prev) => ({ ...prev, email: undefined }));
                      }
                    }}
                    placeholder="Work email"
                    aria-invalid={Boolean(signupErrors.email)}
                    className={softInputClass(Boolean(signupErrors.email), 'pl-10 pr-3.5')}
                  />
                </div>
                {signupErrors.email && (
                  <p className="mt-1 text-[11px] font-medium text-[#DC2626]">
                    {signupErrors.email}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="signup-password" className="sr-only">
                  Password
                </label>
                <div className="relative">
                  <Lock
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8796]"
                  />
                  <input
                    id="signup-password"
                    type={showSignupPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={signupPassword}
                    onChange={(e) => {
                      setSignupPassword(e.target.value);
                      if (signupErrors.password) {
                        setSignupErrors((prev) => ({ ...prev, password: undefined }));
                      }
                    }}
                    placeholder="Password (8+ chars, A-z, 0-9)"
                    aria-invalid={Boolean(signupErrors.password)}
                    className={softInputClass(Boolean(signupErrors.password), 'pl-10 pr-10')}
                  />
                  <button
                    type="button"
                    aria-label={showSignupPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowSignupPassword((prev) => !prev)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#7D8796] hover:text-[#0F1115] transition-colors cursor-pointer"
                  >
                    {showSignupPassword ? (
                      <EyeOff className="h-4 w-4" />
                    ) : (
                      <Eye className="h-4 w-4" />
                    )}
                  </button>
                </div>
                {signupPassword && (
                  <div className="mt-1.5 grid grid-cols-4 gap-1.5" aria-hidden="true">
                    {[1, 2, 3, 4].map((segment) => (
                      <span
                        key={segment}
                        className={`h-1 rounded-full transition-colors ${
                          strength.score >= segment ? strengthBarTone : 'bg-[#E2E8F0]'
                        }`}
                      />
                    ))}
                  </div>
                )}
                {signupErrors.password && (
                  <p className="mt-1 text-[11px] font-medium text-[#DC2626]">
                    {signupErrors.password}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="signup-confirm" className="sr-only">
                  Confirm password
                </label>
                <div className="relative">
                  <Lock
                    aria-hidden="true"
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#7D8796]"
                  />
                  <input
                    id="signup-confirm"
                    type={showSignupPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={signupConfirm}
                    onChange={(e) => {
                      setSignupConfirm(e.target.value);
                      if (signupErrors.confirmPassword) {
                        setSignupErrors((prev) => ({
                          ...prev,
                          confirmPassword: undefined,
                        }));
                      }
                    }}
                    placeholder="Confirm password"
                    aria-invalid={Boolean(signupErrors.confirmPassword)}
                    className={softInputClass(Boolean(signupErrors.confirmPassword), 'pl-10 pr-3.5')}
                  />
                </div>
                {signupErrors.confirmPassword && (
                  <p className="mt-1 text-[11px] font-medium text-[#DC2626]">
                    {signupErrors.confirmPassword}
                  </p>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting || googlePending}
                className="mt-1.5 w-full h-11 rounded-[12px] bg-gradient-to-b from-[#2B2E36] to-[#111318] text-[14px] font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_10px_22px_-6px_rgba(17,19,24,0.38)] transition-all duration-150 hover:from-[#343842] hover:to-[#171920] active:scale-[0.995] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {submitting ? 'Creating account...' : 'Create Account'}
              </button>
            </form>
          )}

          {/* Dotted Divider */}
          <div className="my-5 flex items-center gap-3" aria-hidden="true">
            <div className="flex-1 border-t border-dotted border-[#CBD5E1]" />
            <span className="text-[11.5px] font-medium text-[#64748B] whitespace-nowrap">
              {mode === 'login' ? 'Or sign in with' : 'Or continue with'}
            </span>
            <div className="flex-1 border-t border-dotted border-[#CBD5E1]" />
          </div>

          {/* Crisp White Google Auth Button */}
          <button
            type="button"
            onClick={handleGoogleAuth}
            disabled={googlePending || submitting}
            className="w-full h-11 rounded-[12px] border border-[#E2E8F0] bg-white px-4 inline-flex items-center justify-center gap-2.5 text-[13.5px] font-semibold text-[#0F1115] shadow-[0_2px_6px_-2px_rgba(15,23,42,0.06)] transition-all duration-150 hover:border-[#CBD5E1] hover:bg-[#FAFBFD] active:scale-[0.995] disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap shrink-0"
          >
            {googlePending ? (
              <Loader2 className="h-4 w-4 animate-spin text-[#475569]" />
            ) : (
              <GoogleMark />
            )}
            <span>
              {googlePending
                ? 'Connecting to Google...'
                : mode === 'login'
                  ? 'Continue with Google'
                  : 'Sign up with Google'}
            </span>
          </button>

          {/* Quiet Mode Toggle */}
          <div className="mt-5 text-center text-xs text-[#64748B]">
            {mode === 'login' ? (
              <>
                {!hasAccounts ? 'First time here? ' : 'New to Roark? '}
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className="font-semibold text-[#0F1115] hover:underline underline-offset-2 cursor-pointer"
                >
                  Create account
                </button>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-semibold text-[#0F1115] hover:underline underline-offset-2 cursor-pointer"
                >
                  Sign in
                </button>
              </>
            )}
          </div>
        </main>
      </div>

      {/* Subtle bottom spacer for balanced vertical framing */}
      <div className="h-6 sm:h-8" aria-hidden="true" />
    </div>
  );
}

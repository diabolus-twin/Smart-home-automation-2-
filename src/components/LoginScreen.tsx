import React, { useState } from 'react';
import { Lock, Server, AlertCircle, ArrowRight, CheckCircle2, ShieldCheck, Cpu } from 'lucide-react';
import { api, ApiError } from '../services/api';

interface LoginScreenProps {
  onLoginSuccess: (username: string) => void;
  sessionExpiredNotice: string | null;
  backendUrl: string;
  onChangeBackendUrl: (url: string) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  onLoginSuccess,
  sessionExpiredNotice,
  backendUrl,
  onChangeBackendUrl,
}) => {
  const [username, setUsername] = useState('demo');
  const [password, setPassword] = useState('smart-home-demo-2026');
  const [customUrl, setCustomUrl] = useState(backendUrl);
  const [showEndpointConfig, setShowEndpointConfig] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<{ username?: string; password?: string }>({});

  const validate = () => {
    const errs: { username?: string; password?: string } = {};
    const trimmedUser = username.trim();
    if (!trimmedUser) {
      errs.username = 'Enter your household username (1–64 characters).';
    } else if (trimmedUser.length > 64) {
      errs.username = 'Username cannot exceed 64 characters.';
    }
    if (!password) {
      errs.password = 'Enter your password.';
    } else if (password.length > 256) {
      errs.password = 'Password cannot exceed 256 characters.';
    }
    setFieldErrors(errs);
    return Object.keys(errs).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!validate()) return;

    setLoading(true);
    try {
      api.setBaseURL(customUrl);
      onChangeBackendUrl(customUrl);
      await api.login(username.trim(), password);
      onLoginSuccess(username.trim());
    } catch (err: any) {
      if (err instanceof ApiError) {
        if (err.status === 401) {
          setError('Invalid username or password. Verify credentials provisioned via manage.py.');
        } else if (err.status === 429) {
          setError('Too many login attempts (rate limit: 10 attempts/minute). Wait one minute before retrying.');
        } else if (err.status === 0) {
          setError(
            `Cannot reach backend at "${customUrl || 'same-origin /api'}". Ensure FastAPI is running with CORS_ORIGINS configured, or clear the URL to use the built-in integrated server.`
          );
        } else {
          setError(err.detail || 'Authentication failed.');
        }
      } else {
        setError('Unexpected error while signing in.');
      }
    } finally {
      setLoading(false);
    }
  };

  const fillDemoCredentials = () => {
    setUsername('demo');
    setPassword('smart-home-demo-2026');
    setCustomUrl('');
    onChangeBackendUrl('');
    setFieldErrors({});
    setError(null);
  };

  return (
    <div className="min-h-screen bg-[#F7F6F2] dark:bg-slate-950 text-stone-900 dark:text-slate-100 flex flex-col justify-between p-6 md:p-12">
      {/* Top Bar */}
      <header className="max-w-6xl w-full mx-auto flex items-center justify-between border-b border-stone-200/80 dark:border-slate-800 pb-4">
        <div className="font-display font-bold text-lg tracking-tight text-stone-900 dark:text-white">
          AuraHome
        </div>
        <div className="text-xs text-stone-500 dark:text-slate-400">
          <span>ESP32-WROOM-32 Prototype</span>
          <span className="mx-2" aria-hidden="true">·</span>
          <span>FastAPI v2.0 Contract</span>
        </div>
      </header>

      {/* Main Split Container */}
      <main className="max-w-5xl w-full mx-auto my-auto py-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Column: System Architecture Context */}
        <section className="lg:col-span-6 flex flex-col justify-between bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-6 md:p-8">
          <div>
            <p className="text-xs font-medium text-teal-700 dark:text-teal-400 mb-2">
              Multidisciplinary Smart Home Project · Review II
            </p>
            <h1 className="font-display text-2xl md:text-3xl font-bold tracking-tight text-stone-900 dark:text-white mb-4" style={{ textWrap: 'balance' }}>
              Environmental Monitoring, 4-Channel Control & Energy Analytics
            </h1>
            <p className="text-sm text-stone-600 dark:text-slate-300 leading-relaxed mb-6">
              Connects to the household FastAPI + SQLite backend. Sensor snapshots from the ESP32 controller feed the replaceable decision adapter, queue validated relay commands, and reconcile confirmed hardware acknowledgements.
            </p>

            <div className="space-y-4 border-t border-stone-200/70 dark:border-slate-800 pt-5 text-xs text-stone-600 dark:text-slate-300">
              <div className="flex items-start gap-3">
                <Cpu className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-stone-900 dark:text-white">Hardware Contract:</span>{' '}
                  BME280 (Temp, Humidity, Pressure) · PIR Motion · MC-38 Door Contact · 4 Relay Channels · PZEM-004T AC Meter
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-stone-900 dark:text-white">Credential Isolation:</span>{' '}
                  12-hour Bearer session authentication (`POST /api/auth/login`). Private ESP32 `X-Device-Token` secrets never enter browser code.
                </div>
              </div>
            </div>
          </div>

          <div className="mt-8 pt-4 border-t border-stone-200/70 dark:border-slate-800 text-xs text-stone-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
            <span>Provisioning: Local CLI (`python manage.py demo` / `init`)</span>
            <span>No public self-signup</span>
          </div>
        </section>

        {/* Right Column: Authentication Form */}
        <section className="lg:col-span-6 bg-white dark:bg-slate-900 border border-stone-200/90 dark:border-slate-800 rounded-xl p-6 md:p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between mb-6">
              <div>
                <h2 className="font-display text-xl font-bold text-stone-900 dark:text-white">
                  Household Sign In
                </h2>
                <p className="text-xs text-stone-500 dark:text-slate-400 mt-1">
                  Enter credentials generated by your backend administrator
                </p>
              </div>
              <Lock className="w-5 h-5 text-stone-400 dark:text-slate-500" />
            </div>

            {sessionExpiredNotice && (
              <div
                role="alert"
                className="mb-5 p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">Session Expired or Revoked</p>
                  <p className="mt-0.5">{sessionExpiredNotice}</p>
                </div>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="mb-5 p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/70 text-xs text-red-900 dark:text-red-200 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-semibold">Authentication Error</p>
                  <p className="mt-0.5">{error}</p>
                </div>
              </div>
            )}

            <form onSubmit={handleSubmit} noValidate className="space-y-4">
              <div>
                <label
                  htmlFor="login-username"
                  className="block text-xs font-medium text-stone-700 dark:text-slate-300 mb-1.5"
                >
                  Username
                </label>
                <input
                  id="login-username"
                  type="text"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    if (fieldErrors.username) setFieldErrors({ ...fieldErrors, username: undefined });
                  }}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 text-stone-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                  placeholder="demo"
                />
                {fieldErrors.username && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.username}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-stone-700 dark:text-slate-300 mb-1.5"
                >
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (fieldErrors.password) setFieldErrors({ ...fieldErrors, password: undefined });
                  }}
                  className="w-full px-3.5 py-2.5 text-sm rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-300 dark:border-slate-700 text-stone-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600 font-mono"
                  placeholder="••••••••••••"
                />
                {fieldErrors.password && (
                  <p className="mt-1 text-xs text-red-600 dark:text-red-400">{fieldErrors.password}</p>
                )}
              </div>

              {/* Expandable Backend Endpoint selector */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => setShowEndpointConfig(!showEndpointConfig)}
                  className="text-xs text-stone-500 dark:text-slate-400 hover:text-stone-900 dark:hover:text-white flex items-center gap-1.5 focus:outline-none focus-visible:underline"
                >
                  <Server className="w-3.5 h-3.5" />
                  <span>
                    {showEndpointConfig ? 'Hide backend URL setting' : 'Configure backend API URL'} (Current:{' '}
                    <code className="font-mono">{customUrl || 'Integrated Server (/api)'}</code>)
                  </span>
                </button>

                {showEndpointConfig && (
                  <div className="mt-2.5 p-3 rounded-lg bg-[#F7F6F2] dark:bg-slate-950 border border-stone-200 dark:border-slate-800 space-y-2">
                    <label
                      htmlFor="backend-url-input"
                      className="block text-xs font-medium text-stone-700 dark:text-slate-300"
                    >
                      FastAPI Base URL (leave empty for built-in backend + ESP32 simulator)
                    </label>
                    <input
                      id="backend-url-input"
                      type="url"
                      value={customUrl}
                      onChange={(e) => setCustomUrl(e.target.value)}
                      placeholder="http://127.0.0.1:8000"
                      className="w-full px-3 py-2 text-xs font-mono rounded-md bg-white dark:bg-slate-900 border border-stone-300 dark:border-slate-700 text-stone-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setCustomUrl('')}
                        className="px-2.5 py-1 text-xs rounded bg-stone-200/80 dark:bg-slate-800 text-stone-800 dark:text-slate-200 hover:bg-stone-300 dark:hover:bg-slate-700"
                      >
                        Use Integrated Server
                      </button>
                      <button
                        type="button"
                        onClick={() => setCustomUrl('http://127.0.0.1:8000')}
                        className="px-2.5 py-1 text-xs rounded bg-stone-200/80 dark:bg-slate-800 text-stone-800 dark:text-slate-200 hover:bg-stone-300 dark:hover:bg-slate-700"
                      >
                        Use Local Uvicorn (127.0.0.1:8000)
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full mt-2 py-2.5 px-4 rounded-lg bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-teal-600"
              >
                <span>{loading ? 'Authenticating session...' : 'Sign In to Household'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>

          {/* Review II Quick Demo Credentials box */}
          <div className="mt-6 pt-4 border-t border-stone-200/80 dark:border-slate-800 flex items-center justify-between gap-4">
            <div className="text-xs text-stone-500 dark:text-slate-400">
              <span className="font-medium text-stone-700 dark:text-slate-300">Review II Demo Account:</span>{' '}
              <code className="font-mono">demo</code> / <code className="font-mono">smart-home-demo-2026</code>
            </div>
            <button
              type="button"
              onClick={fillDemoCredentials}
              className="px-3 py-1.5 text-xs font-medium text-teal-800 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/60 border border-teal-200 dark:border-teal-800 rounded-md hover:bg-teal-100 dark:hover:bg-teal-900/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Fill Demo Login
            </button>
          </div>
        </section>
      </main>

      <footer className="max-w-6xl w-full mx-auto text-center text-xs text-stone-500 dark:text-slate-500 pt-4">
        Account recovery & new user registration are restricted to local CLI (`python manage.py init`) per security specification.
      </footer>
    </div>
  );
};

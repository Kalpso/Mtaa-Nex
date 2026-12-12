import React, { useState } from 'react';
import { ArrowLeft, Moon, Sun } from 'lucide-react';
import { motion, MotionConfig } from 'motion/react';
import { apiRequest, ApiClientError } from '../../app/api-client.ts';
import { useAuth } from '../../app/auth-context.tsx';
import { MtaanexBrandMark } from '../public/PublicSite.tsx';
import { LogisticsWatermark } from '../../design/LogisticsWatermark.tsx';

export function AuthScreen({
  initialMode = 'login',
  onBackToSite,
  onSuccess,
}: {
  initialMode?: 'login' | 'register' | 'invite';
  onBackToSite: () => void;
  onSuccess: () => void;
}) {
  const { loginWithToken, pushToast, theme, setTheme } = useAuth();
  const [mode, setMode] = useState<'login' | 'register'>(initialMode === 'register' ? 'register' : 'login');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [inviteToken, setInviteToken] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const endpoint = mode === 'register' ? '/api/auth/register' : '/api/auth/login';
      const payload =
        mode === 'register' ? { fullName, email, phone, password } : { email, password };

      const res = await apiRequest<{ token: string }>(endpoint, {
        method: 'POST',
        orgId: null,
        body: payload,
      });

      await loginWithToken(res.token);

      if (inviteToken.trim()) {
        await apiRequest(`/api/invitations/${encodeURIComponent(inviteToken.trim())}/accept`, {
          method: 'POST',
          orgId: null,
        });
        await loginWithToken(res.token);
        pushToast({
          tone: 'success',
          title: 'Invitation accepted',
          detail: 'You have been added to the organisation.',
        });
      }

      onSuccess();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-obsidian text-ivory relative overflow-hidden flex flex-col justify-center px-4 py-10">
        <div className="absolute inset-0 bg-arch-grid opacity-25 pointer-events-none" aria-hidden="true" />
        <LogisticsWatermark variant="auth" className="absolute inset-0 z-0" />
        <div
          className="absolute -top-32 right-0 w-[440px] h-[440px] rounded-full bg-accent/10 blur-3xl pointer-events-none"
          aria-hidden="true"
        />

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3 }}
          className="relative max-w-md w-full mx-auto"
        >
          <div className="flex items-center justify-between mb-6">
            <button
              type="button"
              onClick={onBackToSite}
              className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ivory transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              Back to MTAANEX overview
            </button>
            <button
              type="button"
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              aria-label="Toggle theme"
              className="p-2 rounded-md border border-hairline bg-graphite text-muted hover:text-ivory transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>

          <div className="border border-hairline-strong bg-graphite rounded-xl p-6 sm:p-8 shadow-xl">
            <div className="mb-6">
              <div className="inline-flex items-center gap-2.5">
                <MtaanexBrandMark />
                <p className="font-display text-xl font-bold text-ivory">MTAANEX</p>
              </div>
              <p className="text-sm text-muted mt-2">
                {mode === 'register'
                  ? 'Create an individual operator account, then register or join a business.'
                  : 'Sign in to access your connected organisations.'}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-1 p-1 rounded-md bg-surface border border-hairline mb-6">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError(null);
                }}
                className={`py-2 text-xs font-medium rounded-sm transition-colors ${
                  mode === 'login' ? 'bg-graphite text-ivory border border-hairline-strong' : 'text-muted hover:text-ivory'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError(null);
                }}
                className={`py-2 text-xs font-medium rounded-sm transition-colors ${
                  mode === 'register' ? 'bg-graphite text-ivory border border-hairline-strong' : 'text-muted hover:text-ivory'
                }`}
              >
                Register
              </button>
            </div>

            {error && (
              <div role="alert" className="mb-4 p-3 rounded-md border border-danger/40 bg-danger/10 text-xs text-ivory">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {mode === 'register' && (
                <>
                  <div>
                    <label htmlFor="auth-fullname" className="block text-xs font-medium text-muted mb-1.5">
                      Full name
                    </label>
                    <input
                      id="auth-fullname"
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Brian Ochieng"
                      className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory focus:border-accent"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-phone" className="block text-xs font-medium text-muted mb-1.5">
                      Phone (+254)
                    </label>
                    <input
                      id="auth-phone"
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+254712345678"
                      className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory focus:border-accent"
                    />
                  </div>
                </>
              )}

              <div>
                <label htmlFor="auth-email" className="block text-xs font-medium text-muted mb-1.5">
                  Work email
                </label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@business.co.ke"
                  className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory focus:border-accent"
                />
              </div>

              <div>
                <label htmlFor="auth-password" className="block text-xs font-medium text-muted mb-1.5">
                  Password
                </label>
                <input
                  id="auth-password"
                  type="password"
                  required
                  minLength={mode === 'register' ? 8 : 1}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'Minimum 8 characters' : 'Enter your password'}
                  className="w-full px-3 py-2 text-sm rounded-md bg-surface border border-hairline text-ivory focus:border-accent"
                />
              </div>

              <div>
                <label htmlFor="auth-invite" className="block text-xs font-medium text-muted mb-1.5">
                  Team invitation token (optional)
                </label>
                <input
                  id="auth-invite"
                  type="text"
                  value={inviteToken}
                  onChange={(e) => setInviteToken(e.target.value)}
                  placeholder="Paste single-use invite token if joining a team"
                  className="w-full px-3 py-2 text-xs font-mono rounded-md bg-surface border border-hairline text-ivory focus:border-accent"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 text-sm font-semibold rounded-md bg-accent text-on-accent hover:bg-accent-hover disabled:opacity-60 transition-colors"
              >
                {submitting ? 'Authenticating...' : mode === 'register' ? 'Create Account' : 'Sign In'}
              </button>
            </form>
          </div>
        </motion.div>
      </div>
    </MotionConfig>
  );
}

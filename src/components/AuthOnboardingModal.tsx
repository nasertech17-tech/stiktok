import React, { useState } from 'react';
import { Check, Globe, Lock, Mail, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { AppLanguage, VideoCategory } from '../types/stiktok';
import { LIMITS } from '../types/stiktok';
import { getT } from '../i18n/translations';

interface AuthOnboardingModalProps {
  mode: 'auth' | 'onboarding';
  lang: AppLanguage;
  onChangeLang: (lang: AppLanguage) => void;
  defaultDisplayName?: string;
  defaultHandle?: string;
  onSignIn: (email: string, password: string) => Promise<void>;
  onRegister: (input: {
    email: string;
    password: string;
    handle: string;
    displayName: string;
    language: AppLanguage;
  }) => Promise<void>;
  onCompleteOnboarding: (data: {
    handle: string;
    displayName: string;
    bio: string;
    language: AppLanguage;
    interests: string[];
    isCreator: boolean;
  }) => Promise<void>;
  onClose?: () => void;
}

const INTEREST_OPTIONS: VideoCategory[] = ['dance', 'music', 'culinary', 'travel', 'art', 'tech', 'comedy'];

export const AuthOnboardingModal: React.FC<AuthOnboardingModalProps> = ({
  mode,
  lang,
  onChangeLang,
  defaultDisplayName = '',
  defaultHandle = '',
  onSignIn,
  onRegister,
  onCompleteOnboarding,
  onClose,
}) => {
  const t = getT(lang);
  const [authTab, setAuthTab] = useState<'register' | 'login'>('register');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [handle, setHandle] = useState(
    defaultHandle ||
      (defaultDisplayName
        ? defaultDisplayName.toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 20) || 'stiktok.creator'
        : 'creator.studio'),
  );
  const [displayName, setDisplayName] = useState(defaultDisplayName || 'Stiktok Creator');
  const [bio, setBio] = useState('');
  const [interests, setInterests] = useState<string[]>(['music', 'art', 'travel']);
  const [isCreator, setIsCreator] = useState(true);

  const toggleInterest = (cat: string) => {
    setInterests((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : prev.length < 5 ? [...prev, cat] : prev,
    );
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (authTab === 'login') {
        await onSignIn(email, password);
      } else {
        await onRegister({
          email,
          password,
          handle,
          displayName,
          language: lang,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setBusy(false);
    }
  };

  const handleOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await onCompleteOnboarding({
        handle,
        displayName,
        bio,
        language: lang,
        interests,
        isCreator,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save profile');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#0e0e13] p-6 space-y-5 shadow-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <img src="/icon.svg" alt="Stiktok" className="w-8 h-8 rounded-lg" />
            <span className="font-display text-lg font-bold tracking-tight text-white">{t.brand}</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChangeLang(lang === 'en' ? 'ar' : 'en')}
              className="min-h-[36px] flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-xs font-medium text-zinc-200 hover:border-[#00E5FF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-[#00E5FF]" />
              <span>{lang === 'en' ? 'العربية' : 'English'}</span>
            </button>
            {onClose && mode === 'auth' && (
              <button
                type="button"
                onClick={onClose}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {mode === 'auth' ? (
          <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <h2 className="font-display text-2xl font-bold text-white leading-tight">{t.auth.welcomeTitle}</h2>
              <p className="text-sm text-zinc-400 leading-relaxed">{t.auth.welcomeSubtitle}</p>
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-xl border border-zinc-800 bg-[#16161d] p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthTab('register');
                  setError('');
                }}
                className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  authTab === 'register' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t.auth.signUp}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('login');
                  setError('');
                }}
                className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                  authTab === 'login' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
                }`}
              >
                {t.auth.signIn}
              </button>
            </div>

            <div className="space-y-3">
              {authTab === 'register' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-zinc-300">{t.auth.handleLabel}</span>
                    <input
                      type="text"
                      required
                      maxLength={LIMITS.HANDLE_MAX}
                      value={handle}
                      onChange={(e) => setHandle(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-medium text-zinc-300">{t.auth.displayNameLabel}</span>
                    <input
                      type="text"
                      required
                      maxLength={LIMITS.DISPLAY_NAME_MAX}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                    />
                  </label>
                </div>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-[#00E5FF]" />
                  <span>{t.auth.emailLabel}</span>
                </span>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="creator@stiktok.app"
                  className="w-full min-h-[44px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-zinc-300 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-[#FF2A7A]" />
                  <span>{t.auth.passwordLabel}</span>
                </span>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full min-h-[44px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs text-zinc-300">
              <div className="rounded-xl border border-zinc-800/90 bg-[#16161d] p-3 space-y-1">
                <Sparkles className="w-4 h-4 text-[#FF2A7A]" />
                <div className="font-semibold text-white">9:16 Feed & Studio</div>
                <div className="text-zinc-400">Trim, filter, publish & go live</div>
              </div>
              <div className="rounded-xl border border-zinc-800/90 bg-[#16161d] p-3 space-y-1">
                <ShieldCheck className="w-4 h-4 text-[#00E5FF]" />
                <div className="font-semibold text-white">EN / العربية RTL</div>
                <div className="text-zinc-400">Subscriptions & creator payouts</div>
              </div>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#FF2A7A] to-[#00E5FF] text-black font-bold text-sm hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer"
            >
              {busy ? '...' : authTab === 'login' ? t.auth.signIn : t.auth.signUp}
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleOnboardingSubmit(e)} className="space-y-4">
            <div>
              <h2 className="font-display text-xl font-bold text-white">{t.auth.onboardingTitle}</h2>
              <p className="text-xs text-zinc-400 mt-1">{t.auth.onboardingSubtitle}</p>
            </div>

            <div className="space-y-3">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-zinc-300">{t.auth.handleLabel}</span>
                <input
                  type="text"
                  required
                  maxLength={LIMITS.HANDLE_MAX}
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-zinc-300">{t.auth.displayNameLabel}</span>
                <input
                  type="text"
                  required
                  maxLength={LIMITS.DISPLAY_NAME_MAX}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full min-h-[44px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-zinc-300">{t.auth.bioLabel}</span>
                <textarea
                  rows={2}
                  maxLength={LIMITS.BIO_MAX}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  className="w-full rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                />
              </label>

              <div className="space-y-1.5">
                <span className="text-xs font-medium text-zinc-300">{t.auth.interestsLabel}</span>
                <div className="flex flex-wrap gap-2">
                  {INTEREST_OPTIONS.map((cat) => {
                    const active = interests.includes(cat);
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => toggleInterest(cat)}
                        className={`min-h-[36px] flex items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#FF2A7A] text-white'
                            : 'border border-zinc-800 bg-[#16161d] text-zinc-300 hover:border-zinc-700'
                        }`}
                      >
                        {active && <Check className="w-3 h-3" />}
                        <span>{t.categories[cat]}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex items-center justify-between rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 py-2.5 cursor-pointer">
                <span className="text-xs font-medium text-zinc-200">{t.auth.creatorAccountToggle}</span>
                <input
                  type="checkbox"
                  checked={isCreator}
                  onChange={(e) => setIsCreator(e.target.checked)}
                  className="accent-[#FF2A7A] w-4 h-4"
                />
              </label>
            </div>

            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#FF2A7A] to-[#00E5FF] text-black font-bold text-sm hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer"
            >
              {busy ? '...' : t.auth.finishOnboarding}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

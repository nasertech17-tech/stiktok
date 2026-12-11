import React, { useState } from 'react';
import { Check, Globe, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { AppLanguage, VideoCategory } from '../types/stiktok';
import { LIMITS } from '../types/stiktok';
import { getT } from '../i18n/translations';

interface AuthOnboardingModalProps {
  mode: 'auth' | 'onboarding';
  lang: AppLanguage;
  onChangeLang: (lang: AppLanguage) => void;
  defaultDisplayName?: string;
  defaultEmail?: string;
  onGoogleSignIn: () => Promise<void>;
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
  onGoogleSignIn,
  onCompleteOnboarding,
  onClose,
}) => {
  const t = getT(lang);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [handle, setHandle] = useState(
    defaultDisplayName
      ? defaultDisplayName.toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 20) || 'stiktok.creator'
      : 'creator.studio',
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

  const handleAuthClick = async () => {
    setBusy(true);
    setError('');
    try {
      await onGoogleSignIn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed');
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
      <div className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#0e0e13] p-6 space-y-5 shadow-2xl">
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
          <div className="space-y-5">
            <div className="space-y-2">
              <h2 className="font-display text-2xl font-bold text-white leading-tight">{t.auth.welcomeTitle}</h2>
              <p className="text-sm text-zinc-400 leading-relaxed">{t.auth.welcomeSubtitle}</p>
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
              type="button"
              disabled={busy}
              onClick={() => void handleAuthClick()}
              className="w-full min-h-[48px] flex items-center justify-center gap-3 rounded-xl bg-white text-black font-semibold text-sm hover:bg-zinc-200 disabled:opacity-60 transition-colors cursor-pointer"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24">
                <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-8.97Z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
              </svg>
              <span>{busy ? '...' : t.auth.continueWithGoogle}</span>
            </button>
          </div>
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

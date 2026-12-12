import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Globe, ShieldAlert, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { AppLanguage, VideoCategory } from '../types/stiktok';
import { LIMITS } from '../types/stiktok';
import { getT } from '../i18n/translations';
import { firebaseProjectId } from '../lib/firebase';

interface AuthOnboardingModalProps {
  mode: 'auth' | 'onboarding';
  lang: AppLanguage;
  onChangeLang: (lang: AppLanguage) => void;
  defaultDisplayName?: string;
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
  const [unauthorizedDomain, setUnauthorizedDomain] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);

  const [handle, setHandle] = useState(
    defaultDisplayName
      ? defaultDisplayName.toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, 20) || 'stiktok.creator'
      : 'creator.studio',
  );
  const [displayName, setDisplayName] = useState(defaultDisplayName || 'Stiktok Creator');
  const [bio, setBio] = useState('');
  const [interests, setInterests] = useState<string[]>(['music', 'art', 'travel']);
  const [isCreator, setIsCreator] = useState(true);

  const currentHost = typeof window !== 'undefined' ? window.location.hostname : '';
  const authorizedDomainsUrl = `https://console.firebase.google.com/project/${firebaseProjectId}/authentication/settings`;

  const toggleInterest = (cat: string) => {
    setInterests((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : prev.length < 5 ? [...prev, cat] : prev,
    );
  };

  const handleGoogleClick = async () => {
    setBusy(true);
    setError('');
    setUnauthorizedDomain(false);
    try {
      await onGoogleSignIn();
    } catch (err) {
      const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
      const msg = err instanceof Error ? err.message : 'Sign in failed';
      if (code === 'auth/unauthorized-domain' || msg.includes('auth/unauthorized-domain')) {
        setUnauthorizedDomain(true);
      } else {
        setError(msg);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCopyDomain = async () => {
    if (!currentHost) return;
    try {
      await navigator.clipboard.writeText(currentHost);
      setCopiedDomain(true);
      window.setTimeout(() => setCopiedDomain(false), 2000);
    } catch {
      // ignore clipboard error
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

            {unauthorizedDomain && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 space-y-2.5 text-xs">
                <div className="flex items-center gap-2 font-semibold text-amber-300">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{t.auth.unauthorizedDomainTitle}</span>
                </div>
                <p className="text-zinc-300 leading-relaxed">{t.auth.unauthorizedDomainDesc}</p>
                {currentHost && (
                  <div className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-black/60 px-2.5 py-2">
                    <code className="text-[11px] font-mono-num text-[#00E5FF] truncate">{currentHost}</code>
                    <button
                      type="button"
                      onClick={() => void handleCopyDomain()}
                      className="inline-flex items-center gap-1 rounded-md bg-zinc-800 px-2 py-1 text-[11px] text-white hover:bg-zinc-700 shrink-0 cursor-pointer"
                    >
                      {copiedDomain ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedDomain ? t.auth.copiedDomain : t.auth.copyDomain}</span>
                    </button>
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={authorizedDomainsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 border border-zinc-700 px-3 py-1.5 text-[11px] font-semibold text-white hover:border-[#00E5FF]"
                  >
                    <span>{t.auth.openFirebaseConsole}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => void handleGoogleClick()}
                    className="rounded-lg bg-[#00E5FF] px-3 py-1.5 text-[11px] font-bold text-black cursor-pointer"
                  >
                    {t.auth.retrySignIn}
                  </button>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                {error}
              </div>
            )}

            <button
              type="button"
              disabled={busy}
              onClick={() => void handleGoogleClick()}
              className="w-full min-h-[48px] flex items-center justify-center gap-2.5 rounded-xl bg-gradient-to-r from-[#FF2A7A] to-[#00E5FF] text-black font-bold text-sm hover:opacity-90 disabled:opacity-60 transition-opacity cursor-pointer"
            >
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

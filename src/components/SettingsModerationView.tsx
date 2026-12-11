import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  CreditCard,
  Globe,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type {
  AccountPrivacy,
  AppLanguage,
  MessagePermission,
  PaymentProviderId,
  PaymentProviderInfo,
  ReportRecord,
  UserPrivate,
  UserPublic,
} from '../types/stiktok';
import { getT } from '../i18n/translations';
import {
  listReports,
  moderateReport,
  softDeleteAccount,
  unblockUser,
  updateUserPrivateSettings,
  updateUserProfile,
} from '../lib/dataService';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsModerationViewProps {
  lang: AppLanguage;
  onChangeLang: (lang: AppLanguage) => void;
  currentUser: UserPublic | null;
  userPrivate: UserPrivate | null;
  isAdminUser: boolean;
  providers: PaymentProviderInfo[];
  preferredProvider: PaymentProviderId;
  onChangeProvider: (provider: PaymentProviderId) => void;
  blockedList: { blockedUserId: string; blockedHandle?: string }[];
  onRefreshUser: () => Promise<void>;
  onSignedOutAfterDelete: () => Promise<void>;
  onRequireAuth: () => void;
}

export const SettingsModerationView: React.FC<SettingsModerationViewProps> = ({
  lang,
  onChangeLang,
  currentUser,
  userPrivate,
  isAdminUser,
  providers,
  preferredProvider,
  onChangeProvider,
  blockedList,
  onRefreshUser,
  onSignedOutAfterDelete,
  onRequireAuth,
}) => {
  const t = getT(lang);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [deleteText, setDeleteText] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    if (!currentUser) return;
    void listReports(currentUser.uid, isAdminUser).then(setReports).catch(() => {});
  }, [currentUser, isAdminUser]);

  const handleSavePrivacy = async (privacy: AccountPrivacy, allowMessages: MessagePermission) => {
    if (!currentUser) return;
    await updateUserProfile(currentUser.uid, { privacy, allowMessages });
    await onRefreshUser();
    setStatusMsg('Privacy controls updated.');
  };

  const handleToggleNotif = async (
    key: 'notifyLikes' | 'notifyComments' | 'notifyFollows' | 'notifyMessages' | 'notifyLive',
    value: boolean,
  ) => {
    if (!currentUser) return;
    await updateUserPrivateSettings(currentUser.uid, { [key]: value });
    await onRefreshUser();
  };

  const handleSelectProvider = async (providerId: PaymentProviderId) => {
    onChangeProvider(providerId);
    if (currentUser) {
      await updateUserPrivateSettings(currentUser.uid, { preferredPaymentProvider: providerId });
      await onRefreshUser();
      setStatusMsg(`Payment gateway set to ${providerId.toUpperCase()}.`);
    }
  };

  const handleDeleteAccount = async () => {
    if (!currentUser || deleteText.trim() !== 'DELETE') return;
    await softDeleteAccount(currentUser.uid);
    await onSignedOutAfterDelete();
  };

  return (
    <div className="max-w-4xl mx-auto px-4 md:px-8 py-6 pb-24 md:pb-12 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-2xl font-bold text-white">{t.settings.title}</h1>
        <PWAInstallButton lang={lang} />
      </div>

      {statusMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-4 py-2.5 text-xs text-white">
          <CheckCircle2 className="w-4 h-4 text-[#00E5FF]" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Language & RTL Switcher */}
      <section className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <Globe className="w-4 h-4 text-[#00E5FF]" />
          <h2 className="font-display text-base font-bold text-white">{t.settings.languageSection}</h2>
        </div>
        <p className="text-xs text-zinc-400">{t.settings.languageDesc}</p>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeLang('en')}
            className={`min-h-[42px] rounded-xl px-5 text-xs font-bold cursor-pointer ${
              lang === 'en' ? 'bg-white text-black' : 'border border-zinc-800 bg-[#16161d] text-zinc-300'
            }`}
          >
            English (LTR)
          </button>
          <button
            type="button"
            onClick={() => onChangeLang('ar')}
            className={`min-h-[42px] rounded-xl px-5 text-xs font-bold cursor-pointer ${
              lang === 'ar' ? 'bg-white text-black' : 'border border-zinc-800 bg-[#16161d] text-zinc-300'
            }`}
          >
            العربية (RTL)
          </button>
        </div>
      </section>

      {/* Configurable Payment Providers */}
      <section className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-5 space-y-4">
        <div className="flex items-center gap-2">
          <CreditCard className="w-4 h-4 text-[#FF2A7A]" />
          <h2 className="font-display text-base font-bold text-white">{t.settings.paymentsSection}</h2>
        </div>
        <p className="text-xs text-zinc-400">{t.settings.paymentsDesc}</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {providers.map((p) => {
            const active = preferredProvider === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => void handleSelectProvider(p.id)}
                className={`text-start rounded-xl border p-4 space-y-1.5 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#00E5FF] bg-[#00E5FF]/10'
                    : 'border-zinc-800 bg-[#16161d] hover:border-zinc-700'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-white">
                    {lang === 'ar' ? p.nameAr : p.name}
                  </span>
                  <span className="text-[11px] font-mono-num text-zinc-400">
                    {p.mode === 'live' ? t.studio.providerModeLive : t.studio.providerModeSandbox}
                  </span>
                </div>
                <div className="text-xs text-zinc-400">
                  {p.regions.join(', ')} · {p.currencies.join(' / ')}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {!currentUser ? (
        <div className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-6 text-center space-y-3">
          <p className="text-sm text-zinc-400">{t.auth.signInRequired}</p>
          <button
            type="button"
            onClick={onRequireAuth}
            className="min-h-[42px] rounded-xl bg-[#FF2A7A] px-5 text-xs font-bold text-white cursor-pointer"
          >
            {t.auth.signIn}
          </button>
        </div>
      ) : (
        <>
          {/* Privacy & Messaging Controls */}
          <section className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-5 space-y-4">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-[#00E5FF]" />
              <h2 className="font-display text-base font-bold text-white">{t.settings.privacySection}</h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1">
                <span className="text-xs text-zinc-400">{t.settings.accountVisibility}</span>
                <select
                  value={currentUser.privacy}
                  onChange={(e) =>
                    void handleSavePrivacy(e.target.value as AccountPrivacy, currentUser.allowMessages)
                  }
                  className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3 text-sm text-white"
                >
                  <option value="public">Public</option>
                  <option value="followers">Followers Only</option>
                  <option value="private">Private</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-xs text-zinc-400">{t.settings.whoCanMessage}</span>
                <select
                  value={currentUser.allowMessages}
                  onChange={(e) =>
                    void handleSavePrivacy(currentUser.privacy, e.target.value as MessagePermission)
                  }
                  className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3 text-sm text-white"
                >
                  <option value="everyone">Everyone</option>
                  <option value="followers">Followers Only</option>
                  <option value="none">No One</option>
                </select>
              </label>
            </div>
          </section>

          {/* Notifications */}
          {userPrivate && (
            <section className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-5 space-y-3">
              <h2 className="font-display text-base font-bold text-white">{t.settings.notificationsSection}</h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(
                  [
                    { key: 'notifyLikes', label: 'Likes' },
                    { key: 'notifyComments', label: 'Comments' },
                    { key: 'notifyFollows', label: 'New Followers' },
                    { key: 'notifyMessages', label: 'Direct Messages' },
                    { key: 'notifyLive', label: 'Live Broadcasts' },
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between rounded-xl border border-zinc-800 bg-[#16161d] px-4 py-3 text-xs font-medium text-zinc-200 cursor-pointer"
                  >
                    <span>{item.label}</span>
                    <input
                      type="checkbox"
                      checked={userPrivate[item.key]}
                      onChange={(e) => void handleToggleNotif(item.key, e.target.checked)}
                      className="accent-[#FF2A7A] w-4 h-4"
                    />
                  </label>
                ))}
              </div>
            </section>
          )}

          {/* Blocked Accounts */}
          <section className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-5 space-y-3">
            <h2 className="font-display text-base font-bold text-white">{t.settings.blockedSection}</h2>
            {blockedList.length === 0 ? (
              <p className="text-xs text-zinc-500">No blocked accounts.</p>
            ) : (
              <div className="space-y-2">
                {blockedList.map((b) => (
                  <div
                    key={b.blockedUserId}
                    className="flex items-center justify-between rounded-xl border border-zinc-800 bg-[#16161d] px-4 py-2.5 text-xs"
                  >
                    <span className="text-white">@{b.blockedHandle || b.blockedUserId}</span>
                    <button
                      type="button"
                      onClick={() =>
                        void unblockUser(currentUser.uid, b.blockedUserId).then(onRefreshUser)
                      }
                      className="text-[#00E5FF] font-semibold hover:underline cursor-pointer"
                    >
                      {t.profile.unblock}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Safety Reports & Moderation */}
          <section className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-5 space-y-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#00E5FF]" />
              <h2 className="font-display text-base font-bold text-white">{t.settings.moderationSection}</h2>
            </div>
            {reports.length === 0 ? (
              <p className="text-xs text-zinc-500">No active safety reports.</p>
            ) : (
              <div className="divide-y divide-zinc-800">
                {reports.map((rep) => (
                  <div key={rep.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                    <div className="space-y-0.5">
                      <div className="text-white font-semibold">
                        {rep.targetType} · {rep.reason} · <span className="text-[#00E5FF]">{rep.status}</span>
                      </div>
                      {rep.details && <div className="text-zinc-400">{rep.details}</div>}
                    </div>
                    {isAdminUser && rep.status === 'open' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            void moderateReport(
                              rep.id,
                              'resolved',
                              'Removed by moderator',
                              rep.targetType === 'video' ? rep.targetId : undefined,
                            ).then(() => listReports(currentUser.uid, isAdminUser).then(setReports))
                          }
                          className="min-h-[34px] rounded-lg bg-[#FF2A7A] px-3 font-semibold text-white cursor-pointer"
                        >
                          Remove & Resolve
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void moderateReport(rep.id, 'dismissed', 'No violation').then(() =>
                              listReports(currentUser.uid, isAdminUser).then(setReports),
                            )
                          }
                          className="min-h-[34px] rounded-lg border border-zinc-700 px-3 text-zinc-300 cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Account Deletion */}
          <section className="rounded-2xl border border-rose-500/30 bg-rose-950/15 p-5 space-y-4">
            <div className="flex items-center gap-2 text-rose-400">
              <ShieldAlert className="w-4 h-4" />
              <h2 className="font-display text-base font-bold">{t.settings.dangerSection}</h2>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed">{t.settings.deleteWarning}</p>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <input
                type="text"
                value={deleteText}
                onChange={(e) => setDeleteText(e.target.value)}
                placeholder={t.settings.confirmDeletePrompt}
                className="flex-1 min-h-[42px] rounded-xl border border-rose-500/40 bg-[#0e0e13] px-3.5 text-xs text-white focus:outline-none"
              />
              <button
                type="button"
                disabled={deleteText.trim() !== 'DELETE'}
                onClick={() => void handleDeleteAccount()}
                className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 px-5 text-xs font-bold text-white disabled:opacity-40 hover:bg-rose-500 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t.settings.deleteConfirmBtn}</span>
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
};

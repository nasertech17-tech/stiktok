import React, { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Check,
  CloudUpload,
  CreditCard,
  DollarSign,
  Megaphone,
  Pause,
  Play,
} from 'lucide-react';
import type {
  AdPlacement,
  AppLanguage,
  CreatorEarning,
  PaymentProviderId,
  PaymentProviderInfo,
  SubscriptionRecord,
  SubscriptionTier,
  UserPublic,
  VideoPost,
} from '../types/stiktok';
import { getT } from '../i18n/translations';
import { auth } from '../lib/firebase';
import {
  cancelSubscription,
  createAdCampaign,
  createSubscription,
  listCreatorEarnings,
  listMyAds,
  listUserSubscriptions,
  recordPayoutRequest,
  syncShowcaseToCloud,
  toggleAdStatus,
} from '../lib/dataService';

interface CreatorStudioViewProps {
  lang: AppLanguage;
  currentUser: UserPublic | null;
  myVideos: VideoPost[];
  providers: PaymentProviderInfo[];
  preferredProvider: PaymentProviderId;
  onChangeProvider: (provider: PaymentProviderId) => void;
  onRequireAuth: () => void;
  onRefreshData: () => Promise<void>;
}

const SUBSCRIPTION_TIERS: {
  tier: SubscriptionTier;
  price: number;
  title: string;
  titleAr: string;
  desc: string;
  descAr: string;
}[] = [
  {
    tier: 'pro_viewer',
    price: 4.99,
    title: 'Ad-Free Viewer',
    titleAr: 'مشاهدة بدون إعلانات',
    desc: 'Zero sponsored ads in feed · HD offline caching · Supporter badge',
    descAr: 'تصفح بدون إعلانات · حفظ عالي الدقة · شارة داعم',
  },
  {
    tier: 'creator_club',
    price: 9.99,
    title: 'Creator Club',
    titleAr: 'نادي المبدعين',
    desc: '85% creator revenue split · Priority live transcoding · Analytics export',
    descAr: 'حصة ٨٥٪ للمبدع · أولوية البث المباشر · تصدير التحليلات',
  },
  {
    tier: 'vip_tier',
    price: 24.99,
    title: 'Studio Partner',
    titleAr: 'شريك الاستوديو',
    desc: 'Multi-gateway payouts · Sponsored campaign credits · Verified review',
    descAr: 'سحوبات متعددة البوابات · رصيد إعلانات · مراجعة التوثيق',
  },
];

export const CreatorStudioView: React.FC<CreatorStudioViewProps> = ({
  lang,
  currentUser,
  myVideos,
  providers,
  preferredProvider,
  onChangeProvider,
  onRequireAuth,
  onRefreshData,
}) => {
  const t = getT(lang);
  const [tab, setTab] = useState<'analytics' | 'earnings' | 'subscriptions' | 'ads'>('analytics');
  const [earnings, setEarnings] = useState<CreatorEarning[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [myAds, setMyAds] = useState<AdPlacement[]>([]);
  const [payoutAmount, setPayoutAmount] = useState('25');
  const [payoutDest, setPayoutDest] = useState('Primary Bank / IBAN');
  const [adHeadline, setAdHeadline] = useState('');
  const [adCta, setAdCta] = useState('Watch Now');
  const [adBudget, setAdBudget] = useState('100');
  const [adPlacement, setAdPlacement] = useState<AdPlacement['placement']>('in_feed');
  const [statusMsg, setStatusMsg] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!currentUser) return;
    void listCreatorEarnings(currentUser.uid).then(setEarnings).catch(() => {});
    void listUserSubscriptions(currentUser.uid).then(setSubscriptions).catch(() => {});
    void listMyAds(currentUser.uid).then(setMyAds).catch(() => {});
  }, [currentUser]);

  const totals = useMemo(() => {
    const views = myVideos.reduce((acc, v) => acc + (v.viewsCount || 0), 0);
    const likes = myVideos.reduce((acc, v) => acc + (v.likesCount || 0), 0);
    const available = earnings.reduce((acc, e) => {
      if (e.source === 'payout') return acc - e.netAmountUsd;
      if (e.status === 'available') return acc + e.netAmountUsd;
      return acc;
    }, 0);
    return { views, likes, available: Math.max(0, Number(available.toFixed(2))) };
  }, [myVideos, earnings]);

  if (!currentUser) {
    return (
      <div className="max-w-md mx-auto px-6 py-20 text-center space-y-4">
        <BarChart3 className="w-10 h-10 text-[#FF2A7A] mx-auto" />
        <h2 className="font-display text-xl font-bold text-white">{t.studio.title}</h2>
        <p className="text-sm text-zinc-400">{t.auth.signInRequired}</p>
        <button
          type="button"
          onClick={onRequireAuth}
          className="min-h-[44px] rounded-xl bg-[#FF2A7A] px-6 text-sm font-semibold text-white cursor-pointer"
        >
          {t.auth.signIn}
        </button>
      </div>
    );
  }

  const handleSubscribe = async (tier: SubscriptionTier, price: number) => {
    if (!auth.currentUser) return;
    setBusy(true);
    setStatusMsg('');
    try {
      const token = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/payments/checkout', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          providerId: preferredProvider,
          amountUsd: price,
          currency: 'USD',
          purpose: 'subscription',
          targetId: tier,
        }),
      });
      const checkout = (await resp.json()) as {
        approved?: boolean;
        providerRef?: string;
        providerId?: PaymentProviderId;
        error?: string;
      };
      if (!resp.ok || !checkout.approved) {
        throw new Error(checkout.error || 'Checkout failed');
      }
      const sub = await createSubscription({
        subscriber: currentUser,
        creatorId: currentUser.uid,
        tier,
        amountUsd: price,
        currency: 'USD',
        providerId: checkout.providerId || preferredProvider,
        providerRef: checkout.providerRef || `ref_${Date.now()}`,
      });
      setSubscriptions((prev) => [sub, ...prev]);
      const freshEarnings = await listCreatorEarnings(currentUser.uid);
      setEarnings(freshEarnings);
      setStatusMsg(`Subscription active (${sub.providerRef})`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Subscription error');
    } finally {
      setBusy(false);
    }
  };

  const handleCancelSub = async (subId: string) => {
    await cancelSubscription(subId);
    setSubscriptions((prev) =>
      prev.map((s) => (s.id === subId ? { ...s, status: 'canceled' } : s)),
    );
  };

  const handleRequestPayout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;
    const amt = Number(payoutAmount);
    if (!Number.isFinite(amt) || amt < 5) {
      setStatusMsg('Minimum payout is $5.00');
      return;
    }
    setBusy(true);
    setStatusMsg('');
    try {
      const token = await auth.currentUser.getIdToken();
      const resp = await fetch('/api/payments/payout', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          providerId: preferredProvider,
          amountUsd: amt,
          destinationLabel: payoutDest,
        }),
      });
      const data = (await resp.json()) as { payoutId?: string; error?: string };
      if (!resp.ok) throw new Error(data.error || 'Payout failed');
      const created = await recordPayoutRequest({
        creatorId: currentUser.uid,
        amountUsd: amt,
        providerId: preferredProvider,
        note: `${payoutDest} (${data.payoutId || 'queued'})`,
      });
      setEarnings((prev) => [created, ...prev]);
      setStatusMsg(`Payout queued via ${preferredProvider.toUpperCase()} (${data.payoutId})`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Payout request failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adHeadline.trim()) return;
    setBusy(true);
    setStatusMsg('');
    try {
      const created = await createAdCampaign({
        advertiser: currentUser,
        headline: adHeadline,
        ctaText: adCta,
        targetUrl: '#discover',
        mediaUrl: '/src/assets/images/ad_banner_studio_1797029246684.jpg',
        placement: adPlacement,
        budgetUsd: Number(adBudget) || 100,
      });
      setMyAds((prev) => [created, ...prev]);
      setAdHeadline('');
      setStatusMsg('Sponsored campaign launched.');
      await onRefreshData();
    } finally {
      setBusy(false);
    }
  };

  const handleSyncShowcase = async () => {
    setBusy(true);
    try {
      const count = await syncShowcaseToCloud(currentUser);
      await onRefreshData();
      setStatusMsg(count > 0 ? `Synced ${count} showcase items to Firestore.` : 'Cloud showcase already synced.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-8 py-6 pb-24 md:pb-12 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">{t.studio.title}</h1>
          <p className="text-sm text-zinc-400 mt-1">{t.studio.subtitle}</p>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={() => void handleSyncShowcase()}
          className="min-h-[40px] inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-[#0e0e13] px-4 text-xs font-semibold text-zinc-200 hover:border-[#00E5FF] cursor-pointer"
        >
          <CloudUpload className="w-4 h-4 text-[#00E5FF]" />
          <span>{t.studio.syncShowcase}</span>
        </button>
      </div>

      {/* Studio Sub-navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar rounded-xl border border-zinc-800 bg-[#0e0e13] p-1 w-fit max-w-full">
        {(
          [
            { id: 'analytics', icon: BarChart3, label: t.studio.tabs.analytics },
            { id: 'earnings', icon: DollarSign, label: t.studio.tabs.earnings },
            { id: 'subscriptions', icon: CreditCard, label: t.studio.tabs.subscriptions },
            { id: 'ads', icon: Megaphone, label: t.studio.tabs.ads },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`min-h-[38px] flex items-center gap-2 rounded-lg px-4 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                active ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-[#00E5FF]/40 bg-[#00E5FF]/10 px-4 py-2.5 text-xs text-white">
          {statusMsg}
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { label: t.studio.kpiViews, value: totals.views.toLocaleString() },
          { label: t.studio.kpiLikes, value: totals.likes.toLocaleString() },
          { label: t.studio.kpiFollowers, value: currentUser.followersCount.toLocaleString() },
          { label: t.studio.kpiAvailable, value: `$${totals.available.toFixed(2)}` },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-4 space-y-1">
            <div className="text-xs text-zinc-400">{kpi.label}</div>
            <div className="font-display text-2xl font-bold text-white font-mono-num">{kpi.value}</div>
          </div>
        ))}
      </div>

      {tab === 'analytics' && (
        <div className="rounded-2xl border border-zinc-800 bg-[#0e0e13] overflow-hidden">
          <div className="px-5 py-4 border-b border-zinc-800 font-display text-sm font-bold text-white">
            Video Performance
          </div>
          {myVideos.length === 0 ? (
            <div className="p-10 text-center text-sm text-zinc-500">{t.profile.emptyVideos}</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs">
                <thead className="border-b border-zinc-800 text-zinc-400">
                  <tr>
                    <th className="px-5 py-3 font-medium text-start">Title</th>
                    <th className="px-4 py-3 font-medium text-start">Category</th>
                    <th className="px-4 py-3 font-medium text-end">Views</th>
                    <th className="px-4 py-3 font-medium text-end">Likes</th>
                    <th className="px-4 py-3 font-medium text-end">Comments</th>
                    <th className="px-4 py-3 font-medium text-end">Saves</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/70">
                  {myVideos.map((v) => (
                    <tr key={v.id} className="hover:bg-[#16161d]/60">
                      <td className="px-5 py-3 font-medium text-white max-w-[260px] truncate">{v.title}</td>
                      <td className="px-4 py-3 text-zinc-300">{t.categories[v.category]}</td>
                      <td className="px-4 py-3 text-end font-mono-num text-zinc-200">{v.viewsCount.toLocaleString()}</td>
                      <td className="px-4 py-3 text-end font-mono-num text-zinc-200">{v.likesCount.toLocaleString()}</td>
                      <td className="px-4 py-3 text-end font-mono-num text-zinc-200">{v.commentsCount.toLocaleString()}</td>
                      <td className="px-4 py-3 text-end font-mono-num text-zinc-200">{v.savesCount.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'earnings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => void handleRequestPayout(e)}
            className="lg:col-span-5 rounded-2xl border border-zinc-800 bg-[#0e0e13] p-5 space-y-4"
          >
            <h3 className="font-display text-base font-bold text-white">{t.studio.requestPayout}</h3>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-400">{t.studio.activeProvider}</span>
              <select
                value={preferredProvider}
                onChange={(e) => onChangeProvider(e.target.value as PaymentProviderId)}
                className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3 text-xs text-white"
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {lang === 'ar' ? p.nameAr : p.name} ({p.mode === 'live' ? t.studio.providerModeLive : t.studio.providerModeSandbox})
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-zinc-400">{t.studio.payoutAmount}</span>
              <input
                type="number"
                min={5}
                max={50000}
                step="0.01"
                value={payoutAmount}
                onChange={(e) => setPayoutAmount(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm font-mono-num text-white"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs text-zinc-400">{t.studio.payoutDestination}</span>
              <input
                type="text"
                maxLength={120}
                value={payoutDest}
                onChange={(e) => setPayoutDest(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm text-white"
              />
            </label>

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#FF2A7A] to-[#00E5FF] text-black font-bold text-sm cursor-pointer"
            >
              {t.studio.requestPayout}
            </button>
          </form>

          <div className="lg:col-span-7 rounded-2xl border border-zinc-800 bg-[#0e0e13] overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-800 font-display text-sm font-bold text-white">
              Revenue & Payout Ledger
            </div>
            {earnings.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-500">
                No earnings entries yet. Receive live gifts, subscriptions, or ad revenue shares.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="border-b border-zinc-800 text-zinc-400">
                    <tr>
                      <th className="px-5 py-3 text-start font-medium">Source</th>
                      <th className="px-4 py-3 text-start font-medium">Provider</th>
                      <th className="px-4 py-3 text-start font-medium">Status</th>
                      <th className="px-5 py-3 text-end font-medium">Net (USD)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/70">
                    {earnings.map((e) => (
                      <tr key={e.id}>
                        <td className="px-5 py-3 text-white">{e.source}</td>
                        <td className="px-4 py-3 text-zinc-300">{e.providerId}</td>
                        <td className="px-4 py-3 text-zinc-300">{e.status}</td>
                        <td className="px-5 py-3 text-end font-mono-num text-[#00E5FF]">
                          {e.source === 'payout' ? '-' : '+'}${e.netAmountUsd.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'subscriptions' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-display text-base font-bold text-white">{t.studio.subscriptionPlansTitle}</h3>
            <select
              value={preferredProvider}
              onChange={(e) => onChangeProvider(e.target.value as PaymentProviderId)}
              className="min-h-[38px] rounded-xl border border-zinc-800 bg-[#0e0e13] px-3 text-xs text-white"
            >
              {providers.map((p) => (
                <option key={p.id} value={p.id}>
                  {lang === 'ar' ? p.nameAr : p.name} ({p.mode})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {SUBSCRIPTION_TIERS.map((plan) => {
              const activeSub = subscriptions.find((s) => s.tier === plan.tier && s.status === 'active');
              return (
                <div key={plan.tier} className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-5 flex flex-col justify-between gap-5">
                  <div className="space-y-2">
                    <div className="font-display text-lg font-bold text-white">
                      {lang === 'ar' ? plan.titleAr : plan.title}
                    </div>
                    <div className="font-display text-2xl font-extrabold text-[#00E5FF] font-mono-num">
                      ${plan.price.toFixed(2)} <span className="text-xs text-zinc-400 font-normal">/ mo</span>
                    </div>
                    <p className="text-xs text-zinc-400 leading-relaxed">
                      {lang === 'ar' ? plan.descAr : plan.desc}
                    </p>
                  </div>

                  {activeSub ? (
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                        <Check className="w-4 h-4" />
                        {t.studio.activePlan}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCancelSub(activeSub.id)}
                        className="min-h-[38px] rounded-xl border border-zinc-700 px-3 text-xs text-zinc-300 hover:text-white cursor-pointer"
                      >
                        {t.studio.cancelPlan}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSubscribe(plan.tier, plan.price)}
                      className="w-full min-h-[42px] rounded-xl bg-[#FF2A7A] text-xs font-bold text-white hover:bg-[#ff4289] cursor-pointer"
                    >
                      {t.studio.subscribeNow}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === 'ads' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={(e) => void handleCreateAd(e)}
            className="lg:col-span-5 rounded-2xl border border-zinc-800 bg-[#0e0e13] p-5 space-y-4"
          >
            <h3 className="font-display text-base font-bold text-white">{t.studio.createAdTitle}</h3>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-400">{t.studio.adHeadline}</span>
              <input
                type="text"
                required
                maxLength={120}
                value={adHeadline}
                onChange={(e) => setAdHeadline(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm text-white"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">{t.studio.adCta}</span>
                <input
                  type="text"
                  maxLength={40}
                  value={adCta}
                  onChange={(e) => setAdCta(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3 text-sm text-white"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs text-zinc-400">{t.studio.adBudget}</span>
                <input
                  type="number"
                  min={10}
                  value={adBudget}
                  onChange={(e) => setAdBudget(e.target.value)}
                  className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3 text-sm font-mono-num text-white"
                />
              </label>
            </div>
            <label className="block space-y-1">
              <span className="text-xs text-zinc-400">{t.studio.adPlacement}</span>
              <select
                value={adPlacement}
                onChange={(e) => setAdPlacement(e.target.value as AdPlacement['placement'])}
                className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3 text-xs text-white"
              >
                <option value="in_feed">In-Feed Video Card</option>
                <option value="discover_banner">Discover Partner Banner</option>
                <option value="live_sponsor">Live Room Sponsor</option>
              </select>
            </label>
            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[44px] rounded-xl bg-white text-black font-bold text-sm hover:bg-zinc-200 cursor-pointer"
            >
              {t.studio.launchAd}
            </button>
          </form>

          <div className="lg:col-span-7 rounded-2xl border border-zinc-800 bg-[#0e0e13] overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-800 font-display text-sm font-bold text-white">
              Active & Paused Campaigns
            </div>
            {myAds.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-500">No ad campaigns created yet.</div>
            ) : (
              <div className="divide-y divide-zinc-800/80">
                {myAds.map((ad) => (
                  <div key={ad.id} className="p-4 flex items-center justify-between gap-4">
                    <div className="min-w-0 space-y-1">
                      <div className="text-sm font-semibold text-white truncate">{ad.headline}</div>
                      <div className="text-xs text-zinc-400 font-mono-num">
                        {ad.placement} · Budget ${ad.budgetUsd} · {ad.impressions} {t.studio.impressions} · {ad.clicks} {t.studio.clicks}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        void toggleAdStatus(ad).then((next) =>
                          setMyAds((prev) =>
                            prev.map((item) => (item.id === ad.id ? { ...item, status: next } : item)),
                          ),
                        );
                      }}
                      className="min-h-[36px] inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 px-3 text-xs font-medium text-white hover:border-[#00E5FF] shrink-0 cursor-pointer"
                    >
                      {ad.status === 'active' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{ad.status === 'active' ? t.studio.pauseAd : t.studio.resumeAd}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

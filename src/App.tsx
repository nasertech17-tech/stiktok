import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Compass,
  Globe,
  Home,
  LogIn,
  LogOut,
  MessageSquare,
  PlusSquare,
  Radio,
  Settings,
  User as UserIcon,
} from 'lucide-react';
import {
  blockUser,
  completeOnboarding,
  getSessionMe,
  getUserPublic,
  listActiveAds,
  listBlockedUsers,
  listFollowingIds,
  listLiveStreams,
  listMyLikedVideoIds,
  listPublicCreators,
  listPublicVideos,
  listSavedVideos,
  loginAccount,
  logoutAccount,
  registerAccount,
  submitReport,
  toggleFollowCreator,
  toggleLikeVideo,
  toggleSaveVideo,
  unblockUser,
  updateUserProfile,
} from './lib/dataService';
import {
  SHOWCASE_ADS,
  SHOWCASE_CREATORS,
  SHOWCASE_LIVE,
  SHOWCASE_VIDEOS,
} from './data/showcaseCatalog';
import { getT } from './i18n/translations';
import type {
  AdPlacement,
  AppLanguage,
  LiveStreamSession,
  NavTab,
  PaymentProviderId,
  PaymentProviderInfo,
  ReportRecord,
  SavedVideoItem,
  UserPrivate,
  UserPublic,
  VideoPost,
} from './types/stiktok';
import { VideoFeedView } from './components/VideoFeedView';
import { DiscoverView } from './components/DiscoverView';
import { UploadEditorView } from './components/UploadEditorView';
import { LiveStreamView } from './components/LiveStreamView';
import { MessagesNotificationsView } from './components/MessagesNotificationsView';
import { CreatorStudioView } from './components/CreatorStudioView';
import { ProfileView } from './components/ProfileView';
import { SettingsModerationView } from './components/SettingsModerationView';
import { AuthOnboardingModal } from './components/AuthOnboardingModal';
import { ReportModal } from './components/ReportModal';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

export default function App() {
  const [lang, setLang] = useState<AppLanguage>(() => {
    const saved = typeof window !== 'undefined' ? window.localStorage.getItem('stiktok_lang') : null;
    return saved === 'ar' ? 'ar' : 'en';
  });

  const [activeTab, setActiveTab] = useState<NavTab>('feed');
  const [authReady, setAuthReady] = useState(false);
  const [currentUser, setCurrentUser] = useState<UserPublic | null>(null);
  const [userPrivate, setUserPrivate] = useState<UserPrivate | null>(null);
  const [isAdminUser, setIsAdminUser] = useState(false);
  const [showAuthModal, setShowAuthModal] = useState<'auth' | 'onboarding' | null>(null);

  const [cloudVideos, setCloudVideos] = useState<VideoPost[]>([]);
  const [cloudCreators, setCloudCreators] = useState<UserPublic[]>([]);
  const [cloudAds, setCloudAds] = useState<AdPlacement[]>([]);
  const [cloudStreams, setCloudStreams] = useState<LiveStreamSession[]>([]);

  const [followingIds, setFollowingIds] = useState<string[]>([]);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [savedVideos, setSavedVideos] = useState<SavedVideoItem[]>([]);
  const [blockedList, setBlockedList] = useState<{ blockedUserId: string; blockedHandle?: string }[]>([]);

  const [providers, setProviders] = useState<PaymentProviderInfo[]>([]);
  const [preferredProvider, setPreferredProvider] = useState<PaymentProviderId>('sandbox');

  const [selectedVideoId, setSelectedVideoId] = useState<string | null>(null);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [selectedLiveId, setSelectedLiveId] = useState<string | null>(null);
  const [dmRecipientId, setDmRecipientId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    targetType: ReportRecord['targetType'];
    targetId: string;
  } | null>(null);

  const t = getT(lang);

  // Sync HTML dir & lang attributes for full English LTR / Arabic RTL support
  useEffect(() => {
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.lang = lang;
    window.localStorage.setItem('stiktok_lang', lang);
  }, [lang]);

  const handleChangeLanguage = (nextLang: AppLanguage) => {
    setLang(nextLang);
    if (currentUser) {
      void updateUserProfile(currentUser.uid, { language: nextLang }).catch(() => {});
    }
  };

  // Fetch configurable payment providers from backend
  useEffect(() => {
    fetch('/api/payments/providers')
      .then((r) => r.json())
      .then((data: { defaultProvider?: PaymentProviderId; providers?: PaymentProviderInfo[] }) => {
        if (data.providers) setProviders(data.providers);
        if (data.defaultProvider) setPreferredProvider(data.defaultProvider);
      })
      .catch(() => {});
  }, []);

  const refreshPublicCatalog = useCallback(async () => {
    const [vids, users, ads, streams] = await Promise.all([
      listPublicVideos(30).catch(() => []),
      listPublicCreators(30).catch(() => []),
      listActiveAds().catch(() => []),
      listLiveStreams().catch(() => []),
    ]);
    setCloudVideos(vids);
    setCloudCreators(users);
    setCloudAds(ads);
    setCloudStreams(streams);
  }, []);

  const hydrateUserRelations = useCallback(async (uid: string) => {
    const [follows, saved, blocked, liked] = await Promise.all([
      listFollowingIds(uid).catch(() => []),
      listSavedVideos(uid).catch(() => []),
      listBlockedUsers(uid).catch(() => []),
      listMyLikedVideoIds().catch(() => []),
    ]);
    setFollowingIds(follows);
    setSavedVideos(saved);
    setBlockedList(blocked);
    setLikedIds(new Set(liked));
  }, []);

  const refreshUserState = useCallback(
    async (uid: string) => {
      const [pub, me] = await Promise.all([
        getUserPublic(uid).catch(() => null),
        getSessionMe().catch(() => null),
      ]);
      if (!pub || pub.isDeleted) {
        setCurrentUser(null);
        setUserPrivate(null);
        setIsAdminUser(false);
        return;
      }
      setCurrentUser(pub);
      if (me?.privateSettings) {
        setUserPrivate(me.privateSettings);
        setPreferredProvider(me.privateSettings.preferredPaymentProvider);
      }
      if (me?.isAdmin !== undefined) setIsAdminUser(Boolean(me.isAdmin));
      await hydrateUserRelations(pub.uid);
    },
    [hydrateUserRelations],
  );

  useEffect(() => {
    void refreshPublicCatalog();
  }, [refreshPublicCatalog]);

  useEffect(() => {
    let cancelled = false;
    void getSessionMe()
      .then(async (session) => {
        if (cancelled) return;
        setAuthReady(true);
        if (session.authenticated && session.user && !session.user.isDeleted) {
          setCurrentUser(session.user);
          setUserPrivate(session.privateSettings || null);
          if (session.privateSettings?.preferredPaymentProvider) {
            setPreferredProvider(session.privateSettings.preferredPaymentProvider);
          }
          setIsAdminUser(Boolean(session.isAdmin));
          if (session.needsOnboarding) {
            setShowAuthModal('onboarding');
          }
          await hydrateUserRelations(session.user.uid);
        } else {
          setCurrentUser(null);
          setUserPrivate(null);
          setFollowingIds([]);
          setSavedVideos([]);
          setBlockedList([]);
          setLikedIds(new Set());
          setIsAdminUser(false);
        }
      })
      .catch(() => {
        if (!cancelled) setAuthReady(true);
      });
    return () => {
      cancelled = true;
    };
  }, [hydrateUserRelations]);

  const mergedVideos = useMemo(() => {
    const ids = new Set(cloudVideos.map((v) => v.id));
    return [...cloudVideos, ...SHOWCASE_VIDEOS.filter((v) => !ids.has(v.id))];
  }, [cloudVideos]);

  const mergedCreators = useMemo(() => {
    const map = new Map<string, UserPublic>();
    SHOWCASE_CREATORS.forEach((c) => map.set(c.uid, c));
    cloudCreators.forEach((c) => map.set(c.uid, c));
    if (currentUser) map.set(currentUser.uid, currentUser);
    return Array.from(map.values());
  }, [cloudCreators, currentUser]);

  const mergedAds = useMemo(() => {
    const ids = new Set(cloudAds.map((a) => a.id));
    return [...cloudAds, ...SHOWCASE_ADS.filter((a) => !ids.has(a.id))];
  }, [cloudAds]);

  const mergedStreams = useMemo(() => {
    const ids = new Set(cloudStreams.map((s) => s.id));
    return [...cloudStreams, ...SHOWCASE_LIVE.filter((s) => !ids.has(s.id))];
  }, [cloudStreams]);

  const savedIds = useMemo(() => new Set(savedVideos.map((s) => s.videoId)), [savedVideos]);
  const blockedIds = useMemo(() => new Set(blockedList.map((b) => b.blockedUserId)), [blockedList]);

  const handleSignIn = async (email: string, password: string) => {
    const session = await loginAccount({ email, password });
    if (session.user) {
      setCurrentUser(session.user);
      setUserPrivate(session.privateSettings || null);
      if (session.privateSettings?.preferredPaymentProvider) {
        setPreferredProvider(session.privateSettings.preferredPaymentProvider);
      }
      setIsAdminUser(Boolean(session.isAdmin));
      setShowAuthModal(session.needsOnboarding ? 'onboarding' : null);
      await hydrateUserRelations(session.user.uid);
      await refreshPublicCatalog();
    }
  };

  const handleRegister = async (input: {
    email: string;
    password: string;
    handle: string;
    displayName: string;
    language: AppLanguage;
  }) => {
    const session = await registerAccount(input);
    if (session.user) {
      setCurrentUser(session.user);
      setUserPrivate(session.privateSettings || null);
      setIsAdminUser(Boolean(session.isAdmin));
      setShowAuthModal('onboarding');
      await refreshPublicCatalog();
    }
  };

  const handleCompleteOnboarding = async (data: {
    handle: string;
    displayName: string;
    bio: string;
    language: AppLanguage;
    interests: string[];
    isCreator: boolean;
  }) => {
    const { user, privateSettings } = await completeOnboarding({
      handle: data.handle,
      displayName: data.displayName,
      bio: data.bio,
      language: data.language,
      interests: data.interests,
      isCreator: data.isCreator,
    });
    setLang(data.language);
    setCurrentUser(user);
    setUserPrivate(privateSettings);
    setShowAuthModal(null);
    await hydrateUserRelations(user.uid);
    await refreshPublicCatalog();
  };

  const handleSignOut = async () => {
    await logoutAccount();
    setCurrentUser(null);
    setUserPrivate(null);
    setFollowingIds([]);
    setSavedVideos([]);
    setBlockedList([]);
    setLikedIds(new Set());
    setIsAdminUser(false);
    setActiveTab('feed');
  };

  const handleLikeVideo = async (video: VideoPost) => {
    if (!currentUser) {
      setShowAuthModal('auth');
      return;
    }
    const currentlyLiked = likedIds.has(video.id);
    if (video.isShowcase) {
      setLikedIds((prev) => {
        const next = new Set(prev);
        if (currentlyLiked) next.delete(video.id);
        else next.add(video.id);
        return next;
      });
      return;
    }
    const nextLiked = await toggleLikeVideo(video, currentUser.uid, currentlyLiked, currentUser);
    setLikedIds((prev) => {
      const next = new Set(prev);
      if (nextLiked) next.add(video.id);
      else next.delete(video.id);
      return next;
    });
    setCloudVideos((prev) =>
      prev.map((v) =>
        v.id === video.id
          ? { ...v, likesCount: Math.max(0, v.likesCount + (nextLiked ? 1 : -1)) }
          : v,
      ),
    );
  };

  const handleSaveVideo = async (video: VideoPost) => {
    if (!currentUser) {
      setShowAuthModal('auth');
      return;
    }
    const currentlySaved = savedIds.has(video.id);
    if (video.isShowcase && !cloudVideos.some((c) => c.id === video.id)) {
      // Showcase bookmark stored locally until synced to cloud
      if (currentlySaved) {
        setSavedVideos((prev) => prev.filter((s) => s.videoId !== video.id));
      } else {
        setSavedVideos((prev) => [
          {
            videoId: video.id,
            userId: currentUser.uid,
            creatorHandle: video.creatorHandle,
            title: video.title,
            posterUrl: video.posterUrl,
          },
          ...prev,
        ]);
      }
      return;
    }
    const nextSaved = await toggleSaveVideo(video, currentUser.uid, currentlySaved);
    if (nextSaved) {
      setSavedVideos((prev) => [
        {
          videoId: video.id,
          userId: currentUser.uid,
          creatorHandle: video.creatorHandle,
          title: video.title,
          posterUrl: video.posterUrl,
        },
        ...prev,
      ]);
    } else {
      setSavedVideos((prev) => prev.filter((s) => s.videoId !== video.id));
    }
  };

  const handleFollowCreator = async (
    creatorId: string,
    creatorHandle: string,
    creatorName: string,
    creatorAvatar?: string,
  ) => {
    if (!currentUser) {
      setShowAuthModal('auth');
      return;
    }
    const currentlyFollowing = followingIds.includes(creatorId);
    const targetObj = mergedCreators.find((c) => c.uid === creatorId) || {
      uid: creatorId,
      handle: creatorHandle,
      displayName: creatorName,
      avatarUrl: creatorAvatar,
      isVerified: false,
      isCreator: true,
      followersCount: 0,
      followingCount: 0,
      likesCount: 0,
      videosCount: 0,
      language: 'en' as AppLanguage,
      privacy: 'public' as const,
      allowMessages: 'everyone' as const,
      isDeleted: false,
    };

    if (creatorId.startsWith('showcase_')) {
      setFollowingIds((prev) =>
        currentlyFollowing ? prev.filter((id) => id !== creatorId) : [...prev, creatorId],
      );
      return;
    }

    const nextFollowing = await toggleFollowCreator(currentUser, targetObj, currentlyFollowing);
    setFollowingIds((prev) =>
      nextFollowing ? [...prev, creatorId] : prev.filter((id) => id !== creatorId),
    );
  };

  const handleBlockCreator = async (creatorId: string, creatorHandle: string) => {
    if (!currentUser) {
      setShowAuthModal('auth');
      return;
    }
    if (blockedIds.has(creatorId)) {
      await unblockUser(currentUser.uid, creatorId);
      setBlockedList((prev) => prev.filter((b) => b.blockedUserId !== creatorId));
    } else {
      await blockUser(currentUser.uid, creatorId, creatorHandle);
      setBlockedList((prev) => [...prev, { blockedUserId: creatorId, blockedHandle: creatorHandle }]);
    }
  };

  const viewedProfile = useMemo(() => {
    const id = selectedProfileId || currentUser?.uid || null;
    if (!id) return null;
    return mergedCreators.find((c) => c.uid === id) || currentUser;
  }, [selectedProfileId, currentUser, mergedCreators]);

  const viewedProfileVideos = useMemo(() => {
    if (!viewedProfile) return [];
    return mergedVideos.filter((v) => v.creatorId === viewedProfile.uid);
  }, [viewedProfile, mergedVideos]);

  const myUploadedVideos = useMemo(() => {
    if (!currentUser) return [];
    return cloudVideos.filter((v) => v.creatorId === currentUser.uid);
  }, [cloudVideos, currentUser]);

  const navItems: { id: NavTab; label: string; icon: typeof Home }[] = [
    { id: 'feed', label: t.nav.feed, icon: Home },
    { id: 'discover', label: t.nav.discover, icon: Compass },
    { id: 'create', label: t.nav.create, icon: PlusSquare },
    { id: 'live', label: t.nav.live, icon: Radio },
    { id: 'inbox', label: t.nav.inbox, icon: MessageSquare },
    { id: 'studio', label: t.nav.studio, icon: BarChart3 },
    { id: 'profile', label: t.nav.profile, icon: UserIcon },
    { id: 'settings', label: t.nav.settings, icon: Settings },
  ];

  const mobileBottomTabs: NavTab[] = ['feed', 'discover', 'create', 'live', 'profile'];

  return (
    <div className="min-h-screen bg-[#070709] text-zinc-100 flex flex-col md:flex-row">
      {/* Desktop Left/Start Sidebar */}
      <aside className="hidden md:flex md:w-[240px] shrink-0 flex-col justify-between border-e border-zinc-800/80 bg-[#09090d] p-4 sticky top-0 h-screen">
        <div className="space-y-6">
          <div className="flex items-center justify-between px-2 pt-1">
            <button
              type="button"
              onClick={() => setActiveTab('feed')}
              className="flex items-center gap-2.5 cursor-pointer"
            >
              <img src="/icon.svg" alt="Stiktok" className="w-8 h-8 rounded-lg" />
              <span className="font-display text-xl font-extrabold tracking-tight text-white">
                {t.brand}
              </span>
            </button>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.id === 'profile') setSelectedProfileId(null);
                    setActiveTab(item.id);
                  }}
                  className={`w-full min-h-[44px] flex items-center gap-3 rounded-xl px-3.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-[#16161d] text-white border border-zinc-800'
                      : 'text-zinc-400 hover:text-white hover:bg-[#16161d]/50'
                  }`}
                >
                  <Icon
                    className={`w-5 h-5 shrink-0 ${
                      active ? (item.id === 'create' ? 'text-[#FF2A7A]' : 'text-[#00E5FF]') : ''
                    }`}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2.5 pt-4 border-t border-zinc-800/80">
          <PWAInstallButton lang={lang} />

          <button
            type="button"
            onClick={() => handleChangeLanguage(lang === 'en' ? 'ar' : 'en')}
            className="w-full min-h-[40px] flex items-center justify-between rounded-xl border border-zinc-800 bg-[#0e0e13] px-3.5 text-xs font-medium text-zinc-200 hover:border-[#00E5FF] cursor-pointer"
          >
            <span className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#00E5FF]" />
              <span>{lang === 'en' ? 'العربية' : 'English'}</span>
            </span>
            <span className="font-mono-num text-[11px] text-zinc-400">
              {lang === 'en' ? 'RTL' : 'LTR'}
            </span>
          </button>

          {currentUser ? (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="w-full min-h-[42px] flex items-center gap-2.5 rounded-xl border border-zinc-800 bg-[#0e0e13] px-3.5 text-xs font-semibold text-zinc-300 hover:text-white cursor-pointer"
            >
              <LogOut className="w-4 h-4 text-[#FF2A7A]" />
              <span className="truncate">@{currentUser.handle} · {t.auth.signOut}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowAuthModal('auth')}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#FF2A7A] to-[#00E5FF] text-black text-xs font-bold hover:opacity-90 cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>{t.auth.signIn}</span>
            </button>
          )}
        </div>
      </aside>

      {/* Mobile Top Bar (56px) */}
      <header className="md:hidden sticky top-0 z-30 h-14 flex items-center justify-between gap-2 px-4 border-b border-zinc-800/80 bg-[#070709]/90 backdrop-blur-md">
        <button
          type="button"
          onClick={() => setActiveTab('feed')}
          className="flex items-center gap-2 shrink-0 cursor-pointer"
        >
          <img src="/icon.svg" alt="Stiktok" className="w-7 h-7 rounded-lg" />
          <span className="font-display text-base font-extrabold text-white">{t.brand}</span>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          <PWAInstallButton lang={lang} compact />
          <button
            type="button"
            onClick={() => setActiveTab('inbox')}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-zinc-800 bg-[#0e0e13] text-zinc-200 cursor-pointer"
            aria-label={t.nav.inbox}
          >
            <MessageSquare className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('studio')}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-zinc-800 bg-[#0e0e13] text-zinc-200 cursor-pointer"
            aria-label={t.nav.studio}
          >
            <BarChart3 className="w-4 h-4 text-[#00E5FF]" />
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-zinc-800 bg-[#0e0e13] text-zinc-200 cursor-pointer"
            aria-label={t.nav.settings}
          >
            <Settings className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => handleChangeLanguage(lang === 'en' ? 'ar' : 'en')}
            className="min-h-[38px] px-2.5 rounded-lg border border-zinc-800 bg-[#0e0e13] text-xs font-semibold text-[#00E5FF] cursor-pointer"
          >
            {lang === 'en' ? 'ع' : 'EN'}
          </button>
          {!currentUser && (
            <button
              type="button"
              onClick={() => setShowAuthModal('auth')}
              className="min-h-[38px] px-3 rounded-lg bg-[#FF2A7A] text-xs font-bold text-white cursor-pointer"
            >
              {t.auth.signIn}
            </button>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0">
        {activeTab === 'feed' && (
          <VideoFeedView
            lang={lang}
            videos={mergedVideos}
            ads={mergedAds}
            currentUser={currentUser}
            followingIds={followingIds}
            likedIds={likedIds}
            savedIds={savedIds}
            blockedIds={blockedIds}
            initialVideoId={selectedVideoId}
            onLike={handleLikeVideo}
            onSave={handleSaveVideo}
            onFollowCreator={handleFollowCreator}
            onOpenProfile={(creatorId) => {
              setSelectedProfileId(creatorId);
              setActiveTab('profile');
            }}
            onReportVideo={(video) => setReportTarget({ targetType: 'video', targetId: video.id })}
            onBlockCreator={handleBlockCreator}
            onRequireAuth={() => setShowAuthModal('auth')}
            onNavigateTab={(tab) => setActiveTab(tab)}
          />
        )}

        {activeTab === 'discover' && (
          <DiscoverView
            lang={lang}
            videos={mergedVideos}
            creators={mergedCreators}
            liveStreams={mergedStreams}
            ads={mergedAds}
            onSelectVideo={(vid) => {
              setSelectedVideoId(vid);
              setActiveTab('feed');
            }}
            onSelectCreator={(cid) => {
              setSelectedProfileId(cid);
              setActiveTab('profile');
            }}
            onJoinLive={(sid) => {
              setSelectedLiveId(sid);
              setActiveTab('live');
            }}
            onOpenStudio={() => setActiveTab('studio')}
          />
        )}

        {activeTab === 'create' && (
          <UploadEditorView
            lang={lang}
            currentUser={currentUser}
            onRequireAuth={() => setShowAuthModal('auth')}
            onPublished={(created) => {
              setCloudVideos((prev) => [created, ...prev]);
              setSelectedVideoId(created.id);
              setActiveTab('feed');
            }}
          />
        )}

        {activeTab === 'live' && (
          <LiveStreamView
            lang={lang}
            currentUser={currentUser}
            streams={mergedStreams}
            initialStreamId={selectedLiveId}
            preferredProvider={preferredProvider}
            onRequireAuth={() => setShowAuthModal('auth')}
            onRefreshStreams={refreshPublicCatalog}
          />
        )}

        {activeTab === 'inbox' && (
          <MessagesNotificationsView
            lang={lang}
            currentUser={currentUser}
            creators={mergedCreators}
            blockedIds={blockedIds}
            initialRecipientId={dmRecipientId}
            onRequireAuth={() => setShowAuthModal('auth')}
          />
        )}

        {activeTab === 'studio' && (
          <CreatorStudioView
            lang={lang}
            currentUser={currentUser}
            myVideos={myUploadedVideos}
            providers={providers}
            preferredProvider={preferredProvider}
            onChangeProvider={setPreferredProvider}
            onRequireAuth={() => setShowAuthModal('auth')}
            onRefreshData={refreshPublicCatalog}
          />
        )}

        {activeTab === 'profile' && (
          <ProfileView
            lang={lang}
            profile={viewedProfile}
            currentUser={currentUser}
            videos={viewedProfileVideos}
            savedVideos={savedVideos}
            isFollowing={viewedProfile ? followingIds.includes(viewedProfile.uid) : false}
            isBlocked={viewedProfile ? blockedIds.has(viewedProfile.uid) : false}
            onFollow={async () => {
              if (!viewedProfile) return;
              await handleFollowCreator(
                viewedProfile.uid,
                viewedProfile.handle,
                viewedProfile.displayName,
                viewedProfile.avatarUrl,
              );
            }}
            onMessage={() => {
              if (!currentUser) {
                setShowAuthModal('auth');
                return;
              }
              if (viewedProfile) {
                setDmRecipientId(viewedProfile.uid);
                setActiveTab('inbox');
              }
            }}
            onSubscribe={() => setActiveTab('studio')}
            onSelectVideo={(vid) => {
              setSelectedVideoId(vid);
              setActiveTab('feed');
            }}
            onBlockToggle={async () => {
              if (!viewedProfile) return;
              await handleBlockCreator(viewedProfile.uid, viewedProfile.handle);
            }}
            onReportUser={() => {
              if (!currentUser) {
                setShowAuthModal('auth');
                return;
              }
              if (viewedProfile) {
                setReportTarget({ targetType: 'user', targetId: viewedProfile.uid });
              }
            }}
            onProfileUpdated={async () => {
              if (currentUser) await refreshUserState(currentUser.uid);
            }}
            onRequireAuth={() => setShowAuthModal('auth')}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsModerationView
            lang={lang}
            onChangeLang={handleChangeLanguage}
            currentUser={currentUser}
            userPrivate={userPrivate}
            isAdminUser={isAdminUser}
            providers={providers}
            preferredProvider={preferredProvider}
            onChangeProvider={setPreferredProvider}
            blockedList={blockedList}
            onRefreshUser={async () => {
              if (currentUser) await refreshUserState(currentUser.uid);
            }}
            onSignedOutAfterDelete={handleSignOut}
            onRequireAuth={() => setShowAuthModal('auth')}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation Bar (64px) */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 h-16 grid grid-cols-5 items-center border-t border-zinc-800/80 bg-[#09090d]/95 backdrop-blur-md">
        {navItems
          .filter((item) => mobileBottomTabs.includes(item.id))
          .map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'profile') setSelectedProfileId(null);
                  setActiveTab(item.id);
                }}
                className="min-h-[48px] flex flex-col items-center justify-center gap-1 cursor-pointer"
              >
                <Icon
                  className={`w-5 h-5 ${
                    item.id === 'create'
                      ? 'text-[#FF2A7A]'
                      : active
                        ? 'text-[#00E5FF]'
                        : 'text-zinc-400'
                  }`}
                />
                <span
                  className={`text-[10px] font-medium truncate max-w-[64px] ${
                    active ? 'text-white' : 'text-zinc-400'
                  }`}
                >
                  {item.label}
                </span>
              </button>
            );
          })}
      </nav>

      {/* Modals & Offline Indicator */}
      {showAuthModal && (
        <AuthOnboardingModal
          mode={showAuthModal}
          lang={lang}
          onChangeLang={handleChangeLanguage}
          defaultDisplayName={currentUser?.displayName || ''}
          defaultHandle={currentUser?.handle || ''}
          onSignIn={handleSignIn}
          onRegister={handleRegister}
          onCompleteOnboarding={handleCompleteOnboarding}
          onClose={() => setShowAuthModal(null)}
        />
      )}

      {reportTarget && currentUser && (
        <ReportModal
          lang={lang}
          targetType={reportTarget.targetType}
          targetId={reportTarget.targetId}
          onSubmit={async (reason, details) => {
            await submitReport({
              reporterId: currentUser.uid,
              targetType: reportTarget.targetType,
              targetId: reportTarget.targetId,
              reason,
              details,
            });
          }}
          onClose={() => setReportTarget(null)}
        />
      )}

      <OfflineIndicator lang={lang} />
    </div>
  );
}

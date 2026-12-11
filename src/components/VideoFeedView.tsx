import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ExternalLink,
  Flag,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Music2,
  Pause,
  Play,
  Plus,
  Send,
  Share2,
  ShieldBan,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  LIMITS,
  type AdPlacement,
  type AppLanguage,
  type UserPublic,
  type VideoComment,
  type VideoFilterStyle,
  type VideoPost,
} from '../types/stiktok';
import { getT } from '../i18n/translations';
import { addComment, listComments } from '../lib/dataService';

interface VideoFeedViewProps {
  lang: AppLanguage;
  videos: VideoPost[];
  ads: AdPlacement[];
  currentUser: UserPublic | null;
  followingIds: string[];
  likedIds: Set<string>;
  savedIds: Set<string>;
  blockedIds: Set<string>;
  initialVideoId?: string | null;
  onLike: (video: VideoPost) => Promise<void>;
  onSave: (video: VideoPost) => Promise<void>;
  onFollowCreator: (creatorId: string, creatorHandle: string, creatorName: string, creatorAvatar?: string) => Promise<void>;
  onOpenProfile: (creatorId: string) => void;
  onReportVideo: (video: VideoPost) => void;
  onBlockCreator: (creatorId: string, creatorHandle: string) => Promise<void>;
  onRequireAuth: () => void;
  onNavigateTab: (tab: 'discover' | 'studio' | 'live') => void;
}

const FILTER_CLASSES: Record<VideoFilterStyle, string> = {
  none: '',
  neon: 'contrast-115 saturate-125 hue-rotate-[-8deg]',
  cinema: 'contrast-110 brightness-95 sepia-[0.18]',
  noir: 'grayscale contrast-125',
  vivid: 'saturate-150 contrast-105',
};

function formatCompact(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

export const VideoFeedView: React.FC<VideoFeedViewProps> = ({
  lang,
  videos,
  ads,
  currentUser,
  followingIds,
  likedIds,
  savedIds,
  blockedIds,
  initialVideoId,
  onLike,
  onSave,
  onFollowCreator,
  onOpenProfile,
  onReportVideo,
  onBlockCreator,
  onRequireAuth,
  onNavigateTab,
}) => {
  const t = getT(lang);
  const [feedMode, setFeedMode] = useState<'forYou' | 'following'>('forYou');
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(true);
  const [playbackRate, setPlaybackRate] = useState<1 | 1.5 | 2>(1);
  const [progress, setProgress] = useState(0);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<VideoComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [loadingComments, setLoadingComments] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [heartBurstId, setHeartBurstId] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef<Record<string, HTMLVideoElement | null>>({});

  type FeedItem =
    | { kind: 'video'; data: VideoPost }
    | { kind: 'ad'; data: AdPlacement };

  const feedItems: FeedItem[] = useMemo(() => {
    const visibleVideos = videos.filter((v) => {
      if (blockedIds.has(v.creatorId)) return false;
      if (feedMode === 'following') {
        return followingIds.includes(v.creatorId);
      }
      return true;
    });

    const result: FeedItem[] = [];
    const inFeedAd = ads.find((a) => a.placement === 'in_feed' && a.status === 'active');
    visibleVideos.forEach((v, idx) => {
      result.push({ kind: 'video', data: v });
      if (inFeedAd && idx === 1) {
        result.push({ kind: 'ad', data: inFeedAd });
      }
    });
    return result;
  }, [videos, ads, blockedIds, feedMode, followingIds]);

  const activeItem = feedItems[activeIndex] || feedItems[0];
  const activeVideo = activeItem?.kind === 'video' ? activeItem.data : null;

  useEffect(() => {
    if (!initialVideoId) return;
    const idx = feedItems.findIndex((item) => item.kind === 'video' && item.data.id === initialVideoId);
    if (idx >= 0) {
      setActiveIndex(idx);
      const el = containerRef.current?.children[idx] as HTMLElement | undefined;
      el?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [initialVideoId, feedItems]);

  // Progress timer for animated poster reels and video sync
  useEffect(() => {
    if (!isPlaying || !activeVideo) return;
    const videoEl = videoRefs.current[activeVideo.id];
    if (videoEl) {
      videoEl.playbackRate = playbackRate;
      videoEl.muted = isMuted;
      void videoEl.play().catch(() => {});
      return;
    }
    const durationMs = ((activeVideo.durationSec || 18) * 1000) / playbackRate;
    const stepMs = 100;
    const timer = window.setInterval(() => {
      setProgress((prev) => (prev >= 100 ? 0 : prev + (stepMs / durationMs) * 100));
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [activeVideo, isPlaying, isMuted, playbackRate]);

  // Pause inactive videos
  useEffect(() => {
    Object.entries(videoRefs.current).forEach(([id, el]) => {
      if (!el) return;
      if (activeVideo && id === activeVideo.id && isPlaying) {
        void el.play().catch(() => {});
      } else {
        el.pause();
      }
    });
  }, [activeVideo, isPlaying]);

  // Load comments when activeVideo changes
  useEffect(() => {
    if (!activeVideo) {
      setComments([]);
      return;
    }
    if (activeVideo.isShowcase) {
      setComments([
        {
          id: 'c_demo_1',
          videoId: activeVideo.id,
          userId: 'showcase_creator_layla',
          userHandle: 'layla.ink',
          userName: 'Layla Al-Harbi',
          text: lang === 'ar' ? 'الإضاءة والتكوين مذهلان!' : 'The framing and rim lighting are unreal.',
        },
        {
          id: 'c_demo_2',
          videoId: activeVideo.id,
          userId: 'showcase_creator_tariq',
          userHandle: 'tariq.synths',
          userName: 'Tariq Soundlab',
          text: lang === 'ar' ? 'تناسق الإيقاع مع الحركة ممتاز.' : 'Cleanest cut on the beat all week.',
        },
      ]);
      return;
    }
    let cancelled = false;
    setLoadingComments(true);
    void listComments(activeVideo.id)
      .then((res) => {
        if (!cancelled) setComments(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingComments(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeVideo, lang]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2400);
  };

  const handleScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    const height = el.clientHeight;
    if (height <= 0) return;
    const nextIdx = Math.round(el.scrollTop / height);
    if (nextIdx !== activeIndex && nextIdx >= 0 && nextIdx < feedItems.length) {
      setActiveIndex(nextIdx);
      setProgress(0);
      setIsPlaying(true);
      setMenuOpenId(null);
    }
  };

  const handleDoubleTap = (video: VideoPost) => {
    setHeartBurstId(video.id);
    window.setTimeout(() => setHeartBurstId(null), 700);
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!likedIds.has(video.id)) {
      void onLike(video);
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!activeVideo || !commentText.trim()) return;
    const text = commentText.trim().slice(0, LIMITS.COMMENT_MAX);
    setCommentText('');
    if (activeVideo.isShowcase) {
      setComments((prev) => [
        {
          id: `local_${Date.now()}`,
          videoId: activeVideo.id,
          userId: currentUser.uid,
          userHandle: currentUser.handle,
          userName: currentUser.displayName,
          text,
        },
        ...prev,
      ]);
      return;
    }
    const created = await addComment(activeVideo, currentUser, text);
    setComments((prev) => [created, ...prev]);
  };

  const handleShare = async (video: VideoPost) => {
    const shareUrl = `${window.location.origin}/?v=${encodeURIComponent(video.id)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      // Clipboard fallback ignored
    }
    showToast(t.feed.copiedLink);
  };

  return (
    <div className="h-[calc(100vh-56px-64px)] md:h-screen w-full flex flex-col lg:flex-row bg-[#070709] overflow-hidden">
      {/* Center Vertical Video Stage */}
      <div className="relative flex-1 h-full flex flex-col items-center justify-center bg-[#070709]">
        {/* Top Feed Switcher */}
        <div className="absolute top-3 inset-x-0 z-20 flex items-center justify-center pointer-events-none">
          <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-zinc-800/90 bg-black/65 p-1 backdrop-blur-md">
            <button
              type="button"
              onClick={() => {
                setFeedMode('forYou');
                setActiveIndex(0);
              }}
              className={`min-h-[36px] px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                feedMode === 'forYou' ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
              }`}
            >
              {t.feed.forYou}
            </button>
            <button
              type="button"
              onClick={() => {
                setFeedMode('following');
                setActiveIndex(0);
              }}
              className={`min-h-[36px] px-4 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                feedMode === 'following' ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
              }`}
            >
              {t.feed.following}
            </button>
          </div>
        </div>

        {toast && (
          <div className="absolute top-16 z-30 rounded-xl border border-[#00E5FF]/40 bg-zinc-950/90 px-4 py-2 text-xs font-medium text-white shadow-lg backdrop-blur-md">
            {toast}
          </div>
        )}

        {feedItems.length === 0 ? (
          <div className="max-w-sm text-center px-6 space-y-4">
            <p className="text-sm text-zinc-400">{t.feed.noFollowingVideos}</p>
            <button
              type="button"
              onClick={() => setFeedMode('forYou')}
              className="min-h-[44px] rounded-xl bg-[#FF2A7A] px-5 text-sm font-semibold text-white hover:bg-[#ff4289] cursor-pointer"
            >
              {t.feed.forYou}
            </button>
          </div>
        ) : (
          <div
            ref={containerRef}
            onScroll={handleScroll}
            className="w-full h-full max-w-[460px] mx-auto overflow-y-scroll snap-y snap-mandatory no-scrollbar"
          >
            {feedItems.map((item, idx) => {
              if (item.kind === 'ad') {
                const ad = item.data;
                return (
                  <div
                    key={`ad_${ad.id}_${idx}`}
                    className="relative w-full h-full snap-start shrink-0 flex items-center justify-center p-0 md:p-4"
                  >
                    <div className="relative w-full h-full md:rounded-2xl overflow-hidden border-0 md:border md:border-zinc-800 bg-[#0e0e13]">
                      <img
                        src={ad.mediaUrl}
                        alt={ad.headline}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/45 to-black/30" />
                      <div className="absolute bottom-6 inset-x-5 space-y-3">
                        <div className="flex items-center gap-2 text-xs text-[#00E5FF] font-semibold">
                          <span>{t.feed.sponsored}</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-zinc-300">{ad.advertiserName}</span>
                        </div>
                        <h3 className="font-display text-2xl font-bold text-white leading-snug">
                          {lang === 'ar' && ad.headlineAr ? ad.headlineAr : ad.headline}
                        </h3>
                        {(ad.body || ad.bodyAr) && (
                          <p className="text-sm text-zinc-300 leading-relaxed">
                            {lang === 'ar' && ad.bodyAr ? ad.bodyAr : ad.body}
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() => onNavigateTab('studio')}
                          className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#FF2A7A] to-[#00E5FF] text-black font-bold text-sm hover:opacity-90 cursor-pointer"
                        >
                          <span>{lang === 'ar' && ad.ctaTextAr ? ad.ctaTextAr : ad.ctaText}</span>
                          <ExternalLink className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              }

              const video = item.data;
              const isLiked = likedIds.has(video.id);
              const isSaved = savedIds.has(video.id);
              const isFollowing = followingIds.includes(video.creatorId);
              const filterCls = FILTER_CLASSES[video.filterStyle || 'none'];

              return (
                <div
                  key={video.id}
                  className="relative w-full h-full snap-start shrink-0 flex items-center justify-center p-0 md:py-3"
                >
                  <div
                    onClick={() => setIsPlaying((p) => !p)}
                    onDoubleClick={() => handleDoubleTap(video)}
                    className="relative w-full h-full md:rounded-2xl overflow-hidden border-0 md:border md:border-zinc-800/90 bg-black select-none cursor-pointer"
                  >
                    {video.videoUrl ? (
                      <video
                        ref={(el) => {
                          videoRefs.current[video.id] = el;
                        }}
                        src={video.videoUrl}
                        poster={video.posterUrl}
                        loop
                        playsInline
                        muted={isMuted}
                        onTimeUpdate={(e) => {
                          const vEl = e.currentTarget;
                          if (vEl.duration > 0) {
                            setProgress((vEl.currentTime / vEl.duration) * 100);
                          }
                        }}
                        className={`w-full h-full object-cover ${filterCls}`}
                      />
                    ) : (
                      <img
                        src={video.posterUrl}
                        alt={video.title}
                        referrerPolicy="no-referrer"
                        className={`w-full h-full object-cover ${isPlaying && idx === activeIndex ? 'animate-kenburns' : ''} ${filterCls}`}
                      />
                    )}

                    {/* Contrast Scrim */}
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-black/35" />

                    {/* Optional Text Overlay */}
                    {video.textOverlay && (
                      <div className="pointer-events-none absolute top-1/4 inset-x-6 flex justify-center">
                        <div className="rounded-xl bg-black/70 border border-white/15 px-4 py-2 text-center text-base font-bold text-white backdrop-blur-sm">
                          {video.textOverlay}
                        </div>
                      </div>
                    )}

                    {/* Double Tap Heart Burst */}
                    {heartBurstId === video.id && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <Heart className="w-24 h-24 text-[#FF2A7A] fill-[#FF2A7A] scale-110 transition-transform" />
                      </div>
                    )}

                    {/* Paused indicator */}
                    {!isPlaying && idx === activeIndex && (
                      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <div className="w-16 h-16 rounded-full bg-black/60 backdrop-blur-md flex items-center justify-center border border-white/20">
                          <Play className="w-7 h-7 text-white fill-white" />
                        </div>
                      </div>
                    )}

                    {/* Top Controls: Mute & Playback Speed */}
                    <div
                      className="absolute top-14 end-3 z-20 flex items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setPlaybackRate((prev) => (prev === 1 ? 1.5 : prev === 1.5 ? 2 : 1))
                        }
                        className="min-h-[36px] rounded-lg bg-black/55 border border-white/15 px-2.5 text-xs font-mono-num font-semibold text-white backdrop-blur-md cursor-pointer"
                      >
                        {playbackRate}x
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsMuted((m) => !m)}
                        aria-label={isMuted ? 'Unmute' : 'Mute'}
                        className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg bg-black/55 border border-white/15 text-white backdrop-blur-md cursor-pointer"
                      >
                        {isMuted ? <VolumeX className="w-4 h-4 text-[#FF2A7A]" /> : <Volume2 className="w-4 h-4 text-[#00E5FF]" />}
                      </button>
                    </div>

                    {/* Right/End Vertical Action Rail */}
                    <div
                      className="absolute bottom-20 end-3 z-20 flex flex-col items-center gap-4"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {/* Creator Avatar + Follow */}
                      <div className="relative flex flex-col items-center">
                        <button
                          type="button"
                          onClick={() => onOpenProfile(video.creatorId)}
                          className="w-12 h-12 rounded-full border-2 border-white overflow-hidden bg-zinc-900 cursor-pointer"
                        >
                          <img
                            src={video.creatorAvatar || video.posterUrl}
                            alt={video.creatorHandle}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </button>
                        {currentUser?.uid !== video.creatorId && (
                          <button
                            type="button"
                            onClick={() => {
                              if (!currentUser) {
                                onRequireAuth();
                                return;
                              }
                              void onFollowCreator(
                                video.creatorId,
                                video.creatorHandle,
                                video.creatorName,
                                video.creatorAvatar,
                              );
                            }}
                            aria-label={isFollowing ? t.feed.followingBtn : t.feed.follow}
                            className={`-mt-2.5 w-6 h-6 rounded-full flex items-center justify-center border border-black cursor-pointer ${
                              isFollowing ? 'bg-[#00E5FF] text-black' : 'bg-[#FF2A7A] text-white'
                            }`}
                          >
                            {isFollowing ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                          </button>
                        )}
                      </div>

                      {/* Like */}
                      <button
                        type="button"
                        onClick={() => {
                          if (!currentUser) {
                            onRequireAuth();
                            return;
                          }
                          void onLike(video);
                        }}
                        className="min-w-[44px] min-h-[44px] flex flex-col items-center gap-1 cursor-pointer"
                      >
                        <Heart
                          className={`w-7 h-7 transition-transform active:scale-125 ${
                            isLiked ? 'text-[#FF2A7A] fill-[#FF2A7A]' : 'text-white'
                          }`}
                        />
                        <span className="text-[11px] font-mono-num font-semibold text-white">
                          {formatCompact(video.likesCount + (video.isShowcase && isLiked ? 1 : 0))}
                        </span>
                      </button>

                      {/* Comments */}
                      <button
                        type="button"
                        onClick={() => setCommentsOpen((o) => !o)}
                        className="min-w-[44px] min-h-[44px] flex flex-col items-center gap-1 cursor-pointer"
                      >
                        <MessageCircle className="w-7 h-7 text-white" />
                        <span className="text-[11px] font-mono-num font-semibold text-white">
                          {formatCompact(video.commentsCount)}
                        </span>
                      </button>

                      {/* Save */}
                      <button
                        type="button"
                        onClick={() => {
                          if (!currentUser) {
                            onRequireAuth();
                            return;
                          }
                          void onSave(video);
                        }}
                        className="min-w-[44px] min-h-[44px] flex flex-col items-center gap-1 cursor-pointer"
                      >
                        <Bookmark
                          className={`w-7 h-7 ${
                            isSaved ? 'text-[#00E5FF] fill-[#00E5FF]' : 'text-white'
                          }`}
                        />
                        <span className="text-[11px] font-mono-num font-semibold text-white">
                          {formatCompact(video.savesCount)}
                        </span>
                      </button>

                      {/* Share */}
                      <button
                        type="button"
                        onClick={() => void handleShare(video)}
                        className="min-w-[44px] min-h-[44px] flex flex-col items-center gap-1 cursor-pointer"
                      >
                        <Share2 className="w-7 h-7 text-white" />
                        <span className="text-[11px] font-mono-num font-semibold text-white">
                          {formatCompact(video.sharesCount)}
                        </span>
                      </button>

                      {/* More Menu (Report / Block) */}
                      <div className="relative">
                        <button
                          type="button"
                          onClick={() => setMenuOpenId((id) => (id === video.id ? null : video.id))}
                          aria-label={t.feed.more}
                          className="min-w-[44px] min-h-[44px] flex items-center justify-center text-white cursor-pointer"
                        >
                          <MoreHorizontal className="w-6 h-6" />
                        </button>
                        {menuOpenId === video.id && (
                          <div className="absolute bottom-12 end-0 w-44 rounded-xl border border-zinc-800 bg-[#0e0e13] p-1.5 shadow-2xl space-y-1">
                            <button
                              type="button"
                              onClick={() => {
                                setMenuOpenId(null);
                                if (!currentUser) {
                                  onRequireAuth();
                                  return;
                                }
                                onReportVideo(video);
                              }}
                              className="w-full min-h-[38px] flex items-center gap-2 rounded-lg px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-800 cursor-pointer"
                            >
                              <Flag className="w-3.5 h-3.5 text-[#FF2A7A]" />
                              <span>{t.feed.reportContent}</span>
                            </button>
                            {currentUser?.uid !== video.creatorId && (
                              <button
                                type="button"
                                onClick={() => {
                                  setMenuOpenId(null);
                                  if (!currentUser) {
                                    onRequireAuth();
                                    return;
                                  }
                                  void onBlockCreator(video.creatorId, video.creatorHandle);
                                }}
                                className="w-full min-h-[38px] flex items-center gap-2 rounded-lg px-3 text-xs font-medium text-rose-300 hover:bg-zinc-800 cursor-pointer"
                              >
                                <ShieldBan className="w-3.5 h-3.5" />
                                <span>{t.feed.blockCreator}</span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Bottom Creator & Caption Info */}
                    <div
                      className="absolute bottom-5 start-4 end-20 z-20 space-y-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenProfile(video.creatorId)}
                        className="flex items-center gap-2 text-start cursor-pointer"
                      >
                        <span className="font-display text-base font-bold text-white hover:underline">
                          @{video.creatorHandle}
                        </span>
                        <span className="text-xs text-zinc-300">· {t.categories[video.category]}</span>
                      </button>
                      <p className="text-sm text-zinc-100 leading-snug line-clamp-2">
                        {lang === 'ar' && video.titleAr ? video.titleAr : video.title}
                      </p>
                      {video.hashtags && video.hashtags.length > 0 && (
                        <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs text-[#00E5FF]">
                          {video.hashtags.slice(0, 4).map((tag) => (
                            <span key={tag}>#{tag}</span>
                          ))}
                        </div>
                      )}
                      <div className="flex items-center gap-2 text-xs text-zinc-300">
                        <Music2 className="w-3.5 h-3.5 text-[#FF2A7A] shrink-0" />
                        <span className="truncate">{video.musicTitle || 'Original Sound'}</span>
                      </div>
                    </div>

                    {/* Progress Scrub Bar */}
                    <div className="absolute bottom-0 inset-x-0 h-1 bg-white/15">
                      <div
                        className="h-full bg-gradient-to-r from-[#FF2A7A] to-[#00E5FF] transition-all duration-100"
                        style={{ width: `${idx === activeIndex ? Math.min(100, progress) : 0}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Desktop Right Details & Comments Panel (and Mobile Slide-up Drawer) */}
      {activeVideo && (
        <aside
          className={`${
            commentsOpen
              ? 'fixed inset-x-0 bottom-0 z-40 h-[65vh] rounded-t-3xl border-t border-zinc-800 bg-[#0e0e13]'
              : 'hidden lg:flex'
          } lg:static lg:h-full lg:w-[360px] xl:w-[400px] lg:rounded-none lg:border-t-0 lg:border-s lg:border-zinc-800/80 lg:bg-[#0b0b10] flex-col shrink-0`}
        >
          <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800/80">
            <div className="flex items-center gap-2">
              <span className="font-display text-sm font-bold text-white">{t.feed.comments}</span>
              <span className="text-xs font-mono-num text-zinc-400">
                · {formatCompact(activeVideo.commentsCount)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                className="hidden lg:flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg border border-zinc-800 text-zinc-300 hover:text-white cursor-pointer"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => setCommentsOpen(false)}
                className="lg:hidden min-h-[36px] px-3 rounded-lg bg-zinc-800 text-xs font-medium text-white cursor-pointer"
              >
                {t.pwa.close}
              </button>
            </div>
          </div>

          {/* Video Caption Summary on Desktop */}
          <div className="px-5 py-3 border-b border-zinc-800/60 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onOpenProfile(activeVideo.creatorId)}
                className="text-xs font-semibold text-white hover:text-[#00E5FF] cursor-pointer"
              >
                @{activeVideo.creatorHandle} · {activeVideo.creatorName}
              </button>
              <span className="text-xs font-mono-num text-zinc-400">
                {formatCompact(activeVideo.viewsCount)} views
              </span>
            </div>
            <p className="text-xs text-zinc-300 leading-relaxed">
              {lang === 'ar' && activeVideo.descriptionAr
                ? activeVideo.descriptionAr
                : activeVideo.description || activeVideo.title}
            </p>
          </div>

          {/* Comments List */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
            {loadingComments ? (
              <div className="text-xs text-zinc-500">Loading...</div>
            ) : comments.length === 0 ? (
              <div className="text-xs text-zinc-500 py-8 text-center">
                {lang === 'ar' ? 'كن أول من يعلّق على هذا الفيديو.' : 'Be the first to leave a comment.'}
              </div>
            ) : (
              comments.map((cmt) => (
                <div key={cmt.id} className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-full bg-zinc-800 flex items-center justify-center text-xs font-bold text-[#00E5FF] shrink-0">
                    {cmt.userHandle.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-xs font-semibold text-zinc-300">@{cmt.userHandle}</div>
                    <p className="text-sm text-zinc-100 break-words">{cmt.text}</p>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Comment Composer */}
          <form
            onSubmit={(e) => void handlePostComment(e)}
            className="p-4 border-t border-zinc-800/80 flex items-center gap-2 bg-[#0b0b10]"
          >
            <input
              type="text"
              maxLength={LIMITS.COMMENT_MAX}
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder={t.feed.addComment}
              className="flex-1 min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#00E5FF] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!commentText.trim()}
              className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-[#FF2A7A] text-white disabled:opacity-40 hover:bg-[#ff4289] cursor-pointer"
              aria-label={t.feed.post}
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </aside>
      )}
    </div>
  );
};

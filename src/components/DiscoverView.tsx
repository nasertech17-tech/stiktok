import React, { useMemo, useState } from 'react';
import { ExternalLink, Eye, Play, Radio, Search, UserCheck } from 'lucide-react';
import type {
  AdPlacement,
  AppLanguage,
  LiveStreamSession,
  UserPublic,
  VideoCategory,
  VideoPost,
} from '../types/stiktok';
import { getT } from '../i18n/translations';

interface DiscoverViewProps {
  lang: AppLanguage;
  videos: VideoPost[];
  creators: UserPublic[];
  liveStreams: LiveStreamSession[];
  ads: AdPlacement[];
  onSelectVideo: (videoId: string) => void;
  onSelectCreator: (creatorId: string) => void;
  onJoinLive: (streamId: string) => void;
  onOpenStudio: () => void;
}

const CATEGORIES: ('all' | VideoCategory)[] = [
  'all',
  'dance',
  'music',
  'culinary',
  'travel',
  'art',
  'tech',
  'comedy',
];

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  lang,
  videos,
  creators,
  liveStreams,
  ads,
  onSelectVideo,
  onSelectCreator,
  onJoinLive,
  onOpenStudio,
}) => {
  const t = getT(lang);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'all' | VideoCategory>('all');

  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return videos.filter((v) => {
      const catMatch = selectedCategory === 'all' || v.category === selectedCategory;
      if (!catMatch) return false;
      if (!q) return true;
      return (
        v.title.toLowerCase().includes(q) ||
        (v.titleAr || '').toLowerCase().includes(q) ||
        v.creatorHandle.toLowerCase().includes(q) ||
        (v.hashtags || []).some((h) => h.toLowerCase().includes(q))
      );
    });
  }, [videos, searchQuery, selectedCategory]);

  const filteredCreators = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return creators.slice(0, 8);
    return creators.filter(
      (c) =>
        c.handle.toLowerCase().includes(q) ||
        c.displayName.toLowerCase().includes(q) ||
        (c.displayNameAr || '').toLowerCase().includes(q),
    );
  }, [creators, searchQuery]);

  const trendingHashtags = useMemo(() => {
    const map = new Map<string, number>();
    videos.forEach((v) => {
      (v.hashtags || []).forEach((h) => map.set(h, (map.get(h) || 0) + 1));
    });
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8);
  }, [videos]);

  const featuredAd = ads[0];

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-8 py-6 pb-24 md:pb-12 space-y-8">
      {/* Search + Category Filter Toolbar */}
      <div className="space-y-4">
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute top-1/2 -translate-y-1/2 start-4" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.discover.searchPlaceholder}
            className="w-full min-h-[48px] rounded-2xl border border-zinc-800 bg-[#0e0e13] ps-11 pe-4 text-sm text-white placeholder:text-zinc-500 focus:border-[#00E5FF] focus:outline-none"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
          {CATEGORIES.map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#FF2A7A] text-white'
                    : 'border border-zinc-800 bg-[#0e0e13] text-zinc-300 hover:border-zinc-700 hover:text-white'
                }`}
              >
                {cat === 'all' ? t.discover.allCategories : t.categories[cat]}
              </button>
            );
          })}
        </div>
      </div>

      {/* Featured Partner Banner (Ad Placement) */}
      {featuredAd && (
        <div className="rounded-2xl border border-zinc-800 bg-[#0e0e13] overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-5 relative min-h-[180px]">
            <img
              src={featuredAd.mediaUrl}
              alt={featuredAd.headline}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="lg:col-span-7 p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="text-xs text-[#00E5FF] font-semibold">
                {t.feed.sponsored} · {featuredAd.advertiserName}
              </div>
              <h2 className="font-display text-xl md:text-2xl font-bold text-white">
                {lang === 'ar' && featuredAd.headlineAr ? featuredAd.headlineAr : featuredAd.headline}
              </h2>
              <p className="text-sm text-zinc-400">
                {lang === 'ar' && featuredAd.bodyAr ? featuredAd.bodyAr : featuredAd.body}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onOpenStudio}
                className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-white px-5 text-xs font-bold text-black hover:bg-zinc-200 cursor-pointer"
              >
                <span>{lang === 'ar' && featuredAd.ctaTextAr ? featuredAd.ctaTextAr : featuredAd.ctaText}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Trending Hashtags */}
      {trendingHashtags.length > 0 && (
        <section className="space-y-3">
          <h3 className="font-display text-base font-bold text-white">{t.discover.trendingHashtags}</h3>
          <div className="flex flex-wrap gap-2">
            {trendingHashtags.map(([tag, count]) => (
              <button
                key={tag}
                type="button"
                onClick={() => setSearchQuery(tag)}
                className="min-h-[38px] flex items-center gap-2 rounded-xl border border-zinc-800 bg-[#0e0e13] px-3.5 text-xs text-zinc-200 hover:border-[#00E5FF] cursor-pointer"
              >
                <span className="text-[#00E5FF] font-semibold">#{tag}</span>
                <span className="text-zinc-500 font-mono-num">{count}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Active Live Broadcasts */}
      {liveStreams.length > 0 && (
        <section className="space-y-3">
          <h3 className="font-display text-base font-bold text-white">{t.discover.liveNow}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {liveStreams.map((stream) => (
              <button
                key={stream.id}
                type="button"
                onClick={() => onJoinLive(stream.id)}
                className="text-start rounded-2xl border border-zinc-800 bg-[#0e0e13] p-4 flex items-center gap-4 hover:border-[#FF2A7A] transition-colors cursor-pointer"
              >
                <div className="w-16 h-16 rounded-xl overflow-hidden bg-zinc-900 relative shrink-0">
                  <img
                    src={stream.posterUrl || '/src/assets/images/video_poster_music_1797029246261.jpg'}
                    alt={stream.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute top-1 start-1 rounded bg-[#FF2A7A] px-1.5 py-0.5 text-[10px] font-bold text-white">
                    {t.live.liveBadge}
                  </span>
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-sm font-semibold text-white truncate">
                    {lang === 'ar' && stream.titleAr ? stream.titleAr : stream.title}
                  </div>
                  <div className="text-xs text-zinc-400">@{stream.hostHandle}</div>
                  <div className="flex items-center gap-2 text-xs text-[#00E5FF] font-mono-num">
                    <Radio className="w-3.5 h-3.5" />
                    <span>{stream.viewerCount} {t.live.viewers}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Creators Spotlight */}
      <section className="space-y-3">
        <h3 className="font-display text-base font-bold text-white">{t.discover.creatorsSpotlight}</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {filteredCreators.map((creator) => (
            <button
              key={creator.uid}
              type="button"
              onClick={() => onSelectCreator(creator.uid)}
              className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-4 flex flex-col items-center text-center gap-2.5 hover:border-[#00E5FF] transition-colors cursor-pointer"
            >
              <img
                src={creator.avatarUrl || '/src/assets/images/video_poster_dance_1797029246350.jpg'}
                alt={creator.handle}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-full object-cover border border-zinc-700"
              />
              <div className="min-w-0 w-full">
                <div className="flex items-center justify-center gap-1 text-sm font-semibold text-white truncate">
                  <span className="truncate">
                    {lang === 'ar' && creator.displayNameAr ? creator.displayNameAr : creator.displayName}
                  </span>
                  {creator.isVerified && <UserCheck className="w-3.5 h-3.5 text-[#00E5FF] shrink-0" />}
                </div>
                <div className="text-xs text-zinc-400 truncate">@{creator.handle}</div>
              </div>
              <div className="text-xs font-mono-num text-zinc-400">
                {creator.followersCount.toLocaleString()} {t.profile.followers}
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Video Grid */}
      <section className="space-y-3">
        {filteredVideos.length === 0 ? (
          <div className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-12 text-center text-sm text-zinc-400">
            {t.discover.noResults}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            {filteredVideos.map((video) => (
              <button
                key={video.id}
                type="button"
                onClick={() => onSelectVideo(video.id)}
                className="group text-start rounded-2xl border border-zinc-800 bg-[#0e0e13] overflow-hidden hover:border-[#FF2A7A] transition-colors cursor-pointer"
              >
                <div className="relative aspect-[9/14] bg-black overflow-hidden">
                  <img
                    src={video.posterUrl}
                    alt={video.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-transparent to-transparent" />
                  <div className="absolute bottom-2.5 start-3 end-3 flex items-center justify-between text-xs text-white">
                    <span className="flex items-center gap-1 font-mono-num">
                      <Eye className="w-3.5 h-3.5 text-[#00E5FF]" />
                      {video.viewsCount.toLocaleString()}
                    </span>
                    <Play className="w-4 h-4 text-white/90" />
                  </div>
                </div>
                <div className="p-3 space-y-1">
                  <div className="text-xs font-semibold text-white line-clamp-1">
                    {lang === 'ar' && video.titleAr ? video.titleAr : video.title}
                  </div>
                  <div className="text-xs text-zinc-400 truncate">
                    @{video.creatorHandle} · {t.categories[video.category]}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};

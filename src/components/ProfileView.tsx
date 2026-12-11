import React, { useState } from 'react';
import {
  Bookmark,
  Check,
  Edit3,
  Film,
  Flag,
  MessageSquare,
  Plus,
  ShieldBan,
  UserCheck,
} from 'lucide-react';
import {
  LIMITS,
  type AppLanguage,
  type SavedVideoItem,
  type UserPublic,
  type VideoPost,
} from '../types/stiktok';
import { getT } from '../i18n/translations';
import { updateUserProfile } from '../lib/dataService';

interface ProfileViewProps {
  lang: AppLanguage;
  profile: UserPublic | null;
  currentUser: UserPublic | null;
  videos: VideoPost[];
  savedVideos: SavedVideoItem[];
  isFollowing: boolean;
  isBlocked: boolean;
  onFollow: () => Promise<void>;
  onMessage: () => void;
  onSubscribe: () => void;
  onSelectVideo: (videoId: string) => void;
  onBlockToggle: () => Promise<void>;
  onReportUser: () => void;
  onProfileUpdated: () => Promise<void>;
  onRequireAuth: () => void;
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  lang,
  profile,
  currentUser,
  videos,
  savedVideos,
  isFollowing,
  isBlocked,
  onFollow,
  onMessage,
  onSubscribe,
  onSelectVideo,
  onBlockToggle,
  onReportUser,
  onProfileUpdated,
  onRequireAuth,
}) => {
  const t = getT(lang);
  const [tab, setTab] = useState<'videos' | 'saved'>('videos');
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(profile?.displayName || '');
  const [editNameAr, setEditNameAr] = useState(profile?.displayNameAr || '');
  const [editBio, setEditBio] = useState(profile?.bio || '');
  const [editBioAr, setEditBioAr] = useState(profile?.bioAr || '');
  const [saving, setSaving] = useState(false);

  if (!profile) {
    return (
      <div className="max-w-md mx-auto px-6 py-20 text-center space-y-4">
        <h2 className="font-display text-xl font-bold text-white">{t.nav.profile}</h2>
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

  const isSelf = currentUser?.uid === profile.uid;

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) return;
    setSaving(true);
    try {
      await updateUserProfile(currentUser.uid, {
        displayName: editName,
        displayNameAr: editNameAr,
        bio: editBio,
        bioAr: editBioAr,
      });
      await onProfileUpdated();
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 md:px-8 py-6 pb-24 md:pb-12 space-y-6">
      {/* Profile Header */}
      <div className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-start gap-5">
          <img
            src={profile.avatarUrl || '/src/assets/images/video_poster_dance_1797029246350.jpg'}
            alt={profile.handle}
            referrerPolicy="no-referrer"
            className="w-20 h-20 rounded-full object-cover border-2 border-[#00E5FF] shrink-0"
          />
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <h1 className="font-display text-2xl font-bold text-white">
                {lang === 'ar' && profile.displayNameAr ? profile.displayNameAr : profile.displayName}
              </h1>
              {profile.isVerified && <UserCheck className="w-4 h-4 text-[#00E5FF]" />}
            </div>
            <div className="text-xs font-medium text-zinc-400">@{profile.handle}</div>
            <p className="text-sm text-zinc-300 max-w-lg">
              {lang === 'ar' && profile.bioAr ? profile.bioAr : profile.bio}
            </p>
            <div className="flex items-center gap-5 pt-2 text-xs">
              <div>
                <span className="font-mono-num font-bold text-white me-1">
                  {profile.followersCount.toLocaleString()}
                </span>
                <span className="text-zinc-400">{t.profile.followers}</span>
              </div>
              <div>
                <span className="font-mono-num font-bold text-white me-1">
                  {profile.followingCount.toLocaleString()}
                </span>
                <span className="text-zinc-400">{t.profile.following}</span>
              </div>
              <div>
                <span className="font-mono-num font-bold text-white me-1">
                  {profile.likesCount.toLocaleString()}
                </span>
                <span className="text-zinc-400">{t.profile.likes}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isSelf ? (
            <button
              type="button"
              onClick={() => {
                setEditName(profile.displayName);
                setEditNameAr(profile.displayNameAr || '');
                setEditBio(profile.bio || '');
                setEditBioAr(profile.bioAr || '');
                setEditing((v) => !v);
              }}
              className="min-h-[42px] inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-[#16161d] px-4 text-xs font-semibold text-white hover:border-[#00E5FF] cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>{t.profile.editProfile}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  if (!currentUser) {
                    onRequireAuth();
                    return;
                  }
                  void onFollow();
                }}
                className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-xl px-5 text-xs font-bold cursor-pointer ${
                  isFollowing
                    ? 'border border-zinc-700 bg-[#16161d] text-white'
                    : 'bg-[#FF2A7A] text-white hover:bg-[#ff4289]'
                }`}
              >
                {isFollowing ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                <span>{isFollowing ? t.feed.followingBtn : t.feed.follow}</span>
              </button>
              <button
                type="button"
                onClick={onMessage}
                className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-[#16161d] px-4 text-xs font-semibold text-white hover:border-[#00E5FF] cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>{t.profile.messageBtn}</span>
              </button>
              <button
                type="button"
                onClick={onSubscribe}
                className="min-h-[42px] rounded-xl bg-[#00E5FF] px-4 text-xs font-bold text-black cursor-pointer"
              >
                {t.profile.subscribeBtn}
              </button>
              <button
                type="button"
                onClick={() => void onBlockToggle()}
                className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-zinc-800 text-zinc-400 hover:text-rose-400 cursor-pointer"
                title={isBlocked ? t.profile.unblock : t.feed.blockCreator}
              >
                <ShieldBan className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onReportUser}
                className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-zinc-800 text-zinc-400 hover:text-[#FF2A7A] cursor-pointer"
                title={t.reportModal.title}
              >
                <Flag className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </div>

      {isBlocked && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 flex items-center justify-between text-xs text-rose-200">
          <span>{t.profile.blockedNotice}</span>
          <button
            type="button"
            onClick={() => void onBlockToggle()}
            className="font-semibold underline cursor-pointer"
          >
            {t.profile.unblock}
          </button>
        </div>
      )}

      {editing && isSelf && (
        <form
          onSubmit={(e) => void handleSaveEdit(e)}
          className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-5 space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Display Name (EN)</span>
              <input
                type="text"
                maxLength={LIMITS.DISPLAY_NAME_MAX}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Display Name (AR)</span>
              <input
                type="text"
                dir="rtl"
                maxLength={LIMITS.DISPLAY_NAME_MAX}
                value={editNameAr}
                onChange={(e) => setEditNameAr(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Bio (EN)</span>
              <input
                type="text"
                maxLength={LIMITS.BIO_MAX}
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm text-white"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs text-zinc-400">Bio (AR)</span>
              <input
                type="text"
                dir="rtl"
                maxLength={LIMITS.BIO_MAX}
                value={editBioAr}
                onChange={(e) => setEditBioAr(e.target.value)}
                className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm text-white"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="min-h-[40px] rounded-xl border border-zinc-700 px-4 text-xs text-zinc-300 cursor-pointer"
            >
              {t.reportModal.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] rounded-xl bg-[#00E5FF] px-5 text-xs font-bold text-black cursor-pointer"
            >
              {t.profile.saveProfile}
            </button>
          </div>
        </form>
      )}

      {/* Videos / Saved Tabs */}
      <div className="flex items-center gap-2 border-b border-zinc-800 pb-2">
        <button
          type="button"
          onClick={() => setTab('videos')}
          className={`min-h-[40px] flex items-center gap-2 rounded-xl px-4 text-xs font-semibold cursor-pointer ${
            tab === 'videos' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
          }`}
        >
          <Film className="w-3.5 h-3.5" />
          <span>{t.profile.videosTab}</span>
        </button>
        {isSelf && (
          <button
            type="button"
            onClick={() => setTab('saved')}
            className={`min-h-[40px] flex items-center gap-2 rounded-xl px-4 text-xs font-semibold cursor-pointer ${
              tab === 'saved' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Bookmark className="w-3.5 h-3.5" />
            <span>{t.profile.savedTab}</span>
          </button>
        )}
      </div>

      {tab === 'videos' ? (
        videos.length === 0 ? (
          <div className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-12 text-center text-sm text-zinc-500">
            {t.profile.emptyVideos}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {videos.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => onSelectVideo(v.id)}
                className="text-start rounded-2xl border border-zinc-800 bg-[#0e0e13] overflow-hidden hover:border-[#FF2A7A] cursor-pointer"
              >
                <div className="aspect-[9/14] bg-black">
                  <img src={v.posterUrl} alt={v.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                </div>
                <div className="p-2.5 text-xs font-medium text-white truncate">{v.title}</div>
              </button>
            ))}
          </div>
        )
      ) : savedVideos.length === 0 ? (
        <div className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-12 text-center text-sm text-zinc-500">
          {t.profile.emptySaved}
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
          {savedVideos.map((sv) => (
            <button
              key={sv.videoId}
              type="button"
              onClick={() => onSelectVideo(sv.videoId)}
              className="text-start rounded-2xl border border-zinc-800 bg-[#0e0e13] overflow-hidden hover:border-[#00E5FF] cursor-pointer"
            >
              <div className="aspect-[9/14] bg-black">
                <img src={sv.posterUrl} alt={sv.title} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              </div>
              <div className="p-2.5 space-y-0.5">
                <div className="text-xs font-medium text-white truncate">{sv.title}</div>
                <div className="text-[11px] text-zinc-400">@{sv.creatorHandle}</div>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

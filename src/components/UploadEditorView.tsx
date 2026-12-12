import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Film, Scissors, Sliders, Square, Type, Upload } from 'lucide-react';
import {
  LIMITS,
  type AccountPrivacy,
  type AppLanguage,
  type UserPublic,
  type VideoCategory,
  type VideoFilterStyle,
  type VideoPost,
} from '../types/stiktok';
import { getT } from '../i18n/translations';
import { getAuthToken } from '../lib/authClient';
import { publishVideo } from '../lib/dataService';

interface UploadEditorViewProps {
  lang: AppLanguage;
  currentUser: UserPublic | null;
  onRequireAuth: () => void;
  onPublished: (video: VideoPost) => void;
}

const FILTER_CLASSES: Record<VideoFilterStyle, string> = {
  none: '',
  neon: 'contrast-115 saturate-125 hue-rotate-[-8deg]',
  cinema: 'contrast-110 brightness-95 sepia-[0.18]',
  noir: 'grayscale contrast-125',
  vivid: 'saturate-150 contrast-105',
};

const STUDIO_POSTERS = [
  '/src/assets/images/video_poster_dance_1797029246350.jpg',
  '/src/assets/images/video_poster_music_1797029246261.jpg',
  '/src/assets/images/video_poster_art_1797029247247.jpg',
  '/src/assets/images/video_poster_culinary_1797029246599.jpg',
  '/src/assets/images/video_poster_desert_1797029246928.jpg',
];

export const UploadEditorView: React.FC<UploadEditorViewProps> = ({
  lang,
  currentUser,
  onRequireAuth,
  onPublished,
}) => {
  const t = getT(lang);
  const [mediaBlob, setMediaBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [posterUrl, setPosterUrl] = useState(STUDIO_POSTERS[0]);
  const [recording, setRecording] = useState(false);
  const [filterStyle, setFilterStyle] = useState<VideoFilterStyle>('neon');
  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(15);
  const [textOverlay, setTextOverlay] = useState('');
  const [title, setTitle] = useState('');
  const [titleAr, setTitleAr] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<VideoCategory>('music');
  const [musicTitle, setMusicTitle] = useState('Midnight Synth · Original');
  const [visibility, setVisibility] = useState<AccountPrivacy>('public');
  const [isMonetized, setIsMonetized] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, [previewUrl]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) {
      setError('Video file must be under 25 MB.');
      return;
    }
    setError('');
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setMediaBlob(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const startRecording = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      streamRef.current = stream;
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        void liveVideoRef.current.play();
      }
      chunksRef.current = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: 'video/webm' });
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        setMediaBlob(blob);
        setPreviewUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach((tr) => tr.stop());
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
    } catch {
      setError('Camera or microphone permission was denied or unavailable.');
    }
  };

  const stopRecording = () => {
    mediaRecorderRef.current?.stop();
    setRecording(false);
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!title.trim()) {
      setError('Please enter a video title.');
      return;
    }
    setBusy(true);
    setError('');
    setSuccess(false);

    try {
      let uploadedVideoUrl: string | undefined;
      if (mediaBlob) {
        const token = getAuthToken();
        const resp = await fetch('/api/media/upload', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'X-Requested-With': 'Stiktok',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'Content-Type': mediaBlob.type || 'video/mp4',
          },
          body: mediaBlob,
        });
        if (!resp.ok) {
          const data = (await resp.json().catch(() => ({}))) as { error?: string };
          throw new Error(data.error || 'Video upload failed.');
        }
        const data = (await resp.json()) as { url: string };
        uploadedVideoUrl = data.url;
      }

      const parsedTags = (description.match(/#[\p{L}\p{N}_]+/gu) || [])
        .map((tag) => tag.slice(1))
        .slice(0, LIMITS.HASHTAGS_MAX);

      const created = await publishVideo({
        creator: currentUser,
        title,
        titleAr,
        description,
        hashtags: parsedTags.length > 0 ? parsedTags : [category, 'stiktok'],
        category,
        musicTitle,
        videoUrl: uploadedVideoUrl,
        posterUrl,
        filterStyle,
        trimStart,
        trimEnd: Math.max(trimStart + 1, trimEnd),
        textOverlay,
        durationSec: Math.max(2, trimEnd - trimStart),
        visibility,
        isMonetized,
      });

      setSuccess(true);
      setTitle('');
      setTitleAr('');
      setDescription('');
      setTextOverlay('');
      onPublished(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish video.');
    } finally {
      setBusy(false);
    }
  };

  const filters: VideoFilterStyle[] = ['none', 'neon', 'cinema', 'noir', 'vivid'];
  const categories: VideoCategory[] = ['dance', 'music', 'culinary', 'travel', 'art', 'tech', 'comedy'];

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-8 py-6 pb-24 md:pb-12 space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">{t.create.title}</h1>
        <p className="text-sm text-zinc-400 mt-1">{t.create.subtitle}</p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Live 9:16 Video & Editor Canvas */}
        <div className="lg:col-span-5 space-y-4">
          <div className="relative mx-auto max-w-[340px] aspect-[9/16] rounded-2xl border border-zinc-800 bg-black overflow-hidden">
            {recording ? (
              <video
                ref={liveVideoRef}
                muted
                playsInline
                className={`w-full h-full object-cover ${FILTER_CLASSES[filterStyle]}`}
              />
            ) : previewUrl ? (
              <video
                src={previewUrl}
                controls
                loop
                playsInline
                className={`w-full h-full object-cover ${FILTER_CLASSES[filterStyle]}`}
              />
            ) : (
              <img
                src={posterUrl}
                alt="Studio Preview"
                referrerPolicy="no-referrer"
                className={`w-full h-full object-cover ${FILTER_CLASSES[filterStyle]}`}
              />
            )}

            {textOverlay.trim() && (
              <div className="pointer-events-none absolute top-1/4 inset-x-4 flex justify-center">
                <div className="rounded-xl bg-black/70 border border-white/15 px-3.5 py-2 text-center text-sm font-bold text-white backdrop-blur-sm">
                  {textOverlay}
                </div>
              </div>
            )}
          </div>

          {/* Media Capture / Upload Controls */}
          <div className="flex flex-wrap items-center justify-center gap-2">
            <label className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-[#0e0e13] px-4 text-xs font-semibold text-white hover:border-[#00E5FF] cursor-pointer">
              <Upload className="w-4 h-4 text-[#00E5FF]" />
              <span>{t.create.uploadFile}</span>
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>

            {!recording ? (
              <button
                type="button"
                onClick={() => void startRecording()}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-[#0e0e13] px-4 text-xs font-semibold text-white hover:border-[#FF2A7A] cursor-pointer"
              >
                <Camera className="w-4 h-4 text-[#FF2A7A]" />
                <span>{t.create.recordCamera}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={stopRecording}
                className="min-h-[44px] inline-flex items-center gap-2 rounded-xl bg-[#FF2A7A] px-4 text-xs font-semibold text-white cursor-pointer"
              >
                <Square className="w-4 h-4 fill-white" />
                <span>{t.create.stopRecording}</span>
              </button>
            )}
          </div>

          {/* Poster Backdrop Picker */}
          <div className="flex items-center justify-center gap-2">
            {STUDIO_POSTERS.map((url) => (
              <button
                key={url}
                type="button"
                onClick={() => setPosterUrl(url)}
                className={`w-11 h-14 rounded-lg overflow-hidden border-2 cursor-pointer ${
                  posterUrl === url ? 'border-[#00E5FF]' : 'border-zinc-800 opacity-60 hover:opacity-100'
                }`}
              >
                <img src={url} alt="" referrerPolicy="no-referrer" className="w-full h-full object-cover" />
              </button>
            ))}
          </div>
        </div>

        {/* Right: Editing Tools & Publish Metadata */}
        <form
          onSubmit={(e) => void handlePublish(e)}
          className="lg:col-span-7 rounded-2xl border border-zinc-800 bg-[#0e0e13] p-6 space-y-5"
        >
          {/* Color Grade Filter */}
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
              <Sliders className="w-3.5 h-3.5 text-[#00E5FF]" />
              <span>{t.create.filterLabel}</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {filters.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFilterStyle(f)}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold capitalize cursor-pointer ${
                    filterStyle === f
                      ? 'bg-[#FF2A7A] text-white'
                      : 'border border-zinc-800 bg-[#16161d] text-zinc-300'
                  }`}
                >
                  {f}
                </button>
              ))}
            </div>
          </div>

          {/* Trim Sliders */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-zinc-300">
                <span className="flex items-center gap-1.5">
                  <Scissors className="w-3.5 h-3.5 text-[#00E5FF]" />
                  {t.create.trimStart}
                </span>
                <span className="font-mono-num">{trimStart}s</span>
              </div>
              <input
                type="range"
                min={0}
                max={30}
                value={trimStart}
                onChange={(e) => setTrimStart(Number(e.target.value))}
                className="w-full accent-[#00E5FF]"
              />
            </label>

            <label className="space-y-1.5">
              <div className="flex items-center justify-between text-xs text-zinc-300">
                <span className="flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-[#FF2A7A]" />
                  {t.create.trimEnd}
                </span>
                <span className="font-mono-num">{trimEnd}s</span>
              </div>
              <input
                type="range"
                min={Math.max(2, trimStart + 1)}
                max={60}
                value={Math.max(trimStart + 1, trimEnd)}
                onChange={(e) => setTrimEnd(Number(e.target.value))}
                className="w-full accent-[#FF2A7A]"
              />
            </label>
          </div>

          {/* Overlay Text */}
          <label className="block space-y-1">
            <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
              <Type className="w-3.5 h-3.5 text-[#00E5FF]" />
              {t.create.overlayLabel}
            </span>
            <input
              type="text"
              maxLength={LIMITS.OVERLAY_MAX}
              value={textOverlay}
              onChange={(e) => setTextOverlay(e.target.value)}
              placeholder="e.g. Behind the scenes..."
              className="w-full min-h-[44px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-zinc-300">{t.create.titleEn}</span>
              <input
                type="text"
                required
                maxLength={LIMITS.TITLE_MAX}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-zinc-300">{t.create.titleAr}</span>
              <input
                type="text"
                dir="rtl"
                maxLength={LIMITS.TITLE_MAX}
                value={titleAr}
                onChange={(e) => setTitleAr(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
              />
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-zinc-300">{t.create.descEn}</span>
            <textarea
              rows={2}
              maxLength={LIMITS.DESC_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="#music #stiktok #studio"
              className="w-full rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-zinc-300">{t.create.categoryLabel}</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as VideoCategory)}
                className="w-full min-h-[44px] rounded-xl border border-zinc-800 bg-[#16161d] px-3 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
              >
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {t.categories[cat]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-zinc-300">{t.create.musicLabel}</span>
              <input
                type="text"
                maxLength={100}
                value={musicTitle}
                onChange={(e) => setMusicTitle(e.target.value)}
                className="w-full min-h-[44px] rounded-xl border border-zinc-800 bg-[#16161d] px-3 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-zinc-300">{t.create.visibilityLabel}</span>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as AccountPrivacy)}
                className="w-full min-h-[44px] rounded-xl border border-zinc-800 bg-[#16161d] px-3 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
              >
                <option value="public">Public</option>
                <option value="followers">Followers</option>
                <option value="private">Private</option>
              </select>
            </label>
          </div>

          <label className="flex items-center justify-between rounded-xl border border-zinc-800 bg-[#16161d] px-4 py-3 cursor-pointer">
            <span className="text-xs font-medium text-zinc-200">{t.create.monetizeLabel}</span>
            <input
              type="checkbox"
              checked={isMonetized}
              onChange={(e) => setIsMonetized(e.target.checked)}
              className="accent-[#FF2A7A] w-4 h-4"
            />
          </label>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}

          {success && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{t.create.publishSuccess}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#FF2A7A] to-[#00E5FF] text-black font-bold text-sm hover:opacity-90 disabled:opacity-60 cursor-pointer"
          >
            {busy ? t.create.publishing : t.create.publishBtn}
          </button>
        </form>
      </div>
    </div>
  );
};

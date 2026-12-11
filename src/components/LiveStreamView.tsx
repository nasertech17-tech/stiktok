import React, { useEffect, useRef, useState } from 'react';
import { Gift, Radio, Send, Users, VideoOff } from 'lucide-react';
import type {
  AppLanguage,
  LiveStreamSession,
  PaymentProviderId,
  UserPublic,
} from '../types/stiktok';
import { getT } from '../i18n/translations';
import { auth } from '../lib/firebase';
import { endLiveStream, sendLiveGiftEarning, startLiveStream } from '../lib/dataService';

interface LiveStreamViewProps {
  lang: AppLanguage;
  currentUser: UserPublic | null;
  streams: LiveStreamSession[];
  initialStreamId?: string | null;
  preferredProvider: PaymentProviderId;
  onRequireAuth: () => void;
  onRefreshStreams: () => Promise<void>;
}

interface LiveChatMessage {
  id: string;
  senderHandle: string;
  text: string;
  isGift?: boolean;
}

export const LiveStreamView: React.FC<LiveStreamViewProps> = ({
  lang,
  currentUser,
  streams,
  initialStreamId,
  preferredProvider,
  onRequireAuth,
  onRefreshStreams,
}) => {
  const t = getT(lang);
  const [selectedStreamId, setSelectedStreamId] = useState<string>(
    initialStreamId || streams[0]?.id || '',
  );
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('music');
  const [chatText, setChatText] = useState('');
  const [chatMessages, setChatMessages] = useState<LiveChatMessage[]>([]);
  const [liveViewerCount, setLiveViewerCount] = useState<number>(1);
  const [giftsTotal, setGiftsTotal] = useState<number>(0);
  const [cameraActive, setCameraActive] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const hostVideoRef = useRef<HTMLVideoElement>(null);
  const hostStreamRef = useRef<MediaStream | null>(null);

  const activeStream = streams.find((s) => s.id === selectedStreamId) || streams[0] || null;

  useEffect(() => {
    if (initialStreamId) setSelectedStreamId(initialStreamId);
  }, [initialStreamId]);

  useEffect(() => {
    if (!activeStream) return;
    setLiveViewerCount(activeStream.viewerCount || 1);
    setGiftsTotal(activeStream.giftsTotalUsd || 0);
    setChatMessages([
      {
        id: 'welcome',
        senderHandle: activeStream.hostHandle,
        text: lang === 'ar' ? 'مرحباً بالجميع في البث المباشر!' : 'Welcome everyone to the live session!',
      },
    ]);
  }, [activeStream?.id, lang]);

  // Real WebSocket room connection
  useEffect(() => {
    if (!activeStream) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = async () => {
      if (auth.currentUser) {
        try {
          const token = await auth.currentUser.getIdToken();
          ws.send(
            JSON.stringify({
              type: 'auth',
              token,
              handle: currentUser?.handle || 'creator',
            }),
          );
        } catch {
          // Proceed as guest
        }
      }
      ws.send(JSON.stringify({ type: 'live:join', streamId: activeStream.id }));
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data as string) as {
          type: string;
          streamId?: string;
          viewerCount?: number;
          id?: string;
          senderHandle?: string;
          text?: string;
          giftName?: string;
          amountUsd?: number;
        };
        if (msg.streamId !== activeStream.id) return;
        if (msg.type === 'live:presence' && typeof msg.viewerCount === 'number') {
          setLiveViewerCount(Math.max(1, msg.viewerCount));
        } else if (msg.type === 'live:chat' && msg.text) {
          setChatMessages((prev) => [
            ...prev.slice(-60),
            {
              id: msg.id || `${Date.now()}`,
              senderHandle: msg.senderHandle || 'viewer',
              text: msg.text!,
            },
          ]);
        } else if (msg.type === 'live:gift') {
          const amt = Number(msg.amountUsd) || 5;
          setGiftsTotal((prev) => prev + amt);
          setChatMessages((prev) => [
            ...prev.slice(-60),
            {
              id: `gift_${Date.now()}`,
              senderHandle: msg.senderHandle || 'supporter',
              text: `Sent ${msg.giftName || 'Neon Pulse'} ($${amt})`,
              isGift: true,
            },
          ]);
        }
      } catch {
        // Ignore malformed frame
      }
    };

    return () => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'live:leave', streamId: activeStream.id }));
      }
      ws.close();
    };
  }, [activeStream?.id, currentUser?.handle]);

  useEffect(() => {
    return () => {
      hostStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  const handleGoLive = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      hostStreamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (hostVideoRef.current) {
          hostVideoRef.current.srcObject = stream;
          void hostVideoRef.current.play();
        }
      }, 100);
    } catch {
      setCameraActive(false);
    }

    const created = await startLiveStream(
      currentUser,
      newTitle.trim() || `${currentUser.displayName} Live`,
      newCategory,
    );
    setNewTitle('');
    await onRefreshStreams();
    setSelectedStreamId(created.id);
  };

  const handleEndStream = async () => {
    if (!activeStream) return;
    hostStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    setCameraActive(false);
    if (!activeStream.id.startsWith('showcase_')) {
      await endLiveStream(activeStream.id);
      await onRefreshStreams();
    }
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }
    if (!activeStream || !chatText.trim()) return;
    const text = chatText.trim().slice(0, 300);
    setChatText('');
    wsRef.current?.send(
      JSON.stringify({
        type: 'live:chat',
        streamId: activeStream.id,
        senderHandle: currentUser.handle,
        text,
      }),
    );
  };

  const handleSendGift = async (amountUsd: number, giftName: string) => {
    if (!currentUser || !auth.currentUser) {
      onRequireAuth();
      return;
    }
    if (!activeStream) return;

    const token = await auth.currentUser.getIdToken();
    await fetch('/api/payments/checkout', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        providerId: preferredProvider,
        amountUsd,
        currency: 'USD',
        purpose: 'live_gift',
        targetId: activeStream.id,
      }),
    });

    await sendLiveGiftEarning({
      stream: activeStream,
      sender: currentUser,
      amountUsd,
      providerId: preferredProvider,
    });

    wsRef.current?.send(
      JSON.stringify({
        type: 'live:gift',
        streamId: activeStream.id,
        senderHandle: currentUser.handle,
        giftName,
        amountUsd,
      }),
    );
  };

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-8 py-6 pb-24 md:pb-12 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">{t.live.title}</h1>
          <p className="text-sm text-zinc-400 mt-1">{t.live.subtitle}</p>
        </div>

        {/* Go Live Form */}
        <form onSubmit={(e) => void handleGoLive(e)} className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            maxLength={120}
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder={t.live.streamTitlePlaceholder}
            className="min-h-[42px] w-56 rounded-xl border border-zinc-800 bg-[#0e0e13] px-3.5 text-xs text-white focus:border-[#00E5FF] focus:outline-none"
          />
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value)}
            className="min-h-[42px] rounded-xl border border-zinc-800 bg-[#0e0e13] px-3 text-xs text-white"
          >
            <option value="music">{t.categories.music}</option>
            <option value="art">{t.categories.art}</option>
            <option value="culinary">{t.categories.culinary}</option>
            <option value="tech">{t.categories.tech}</option>
          </select>
          <button
            type="submit"
            className="min-h-[42px] inline-flex items-center gap-2 rounded-xl bg-[#FF2A7A] px-4 text-xs font-bold text-white hover:bg-[#ff4289] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Radio className="w-4 h-4" />
            <span>{t.live.goLive}</span>
          </button>
        </form>
      </div>

      {/* Active Streams Selector */}
      {streams.length > 1 && (
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          {streams.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSelectedStreamId(s.id)}
              className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                activeStream?.id === s.id
                  ? 'bg-[#00E5FF] text-black'
                  : 'border border-zinc-800 bg-[#0e0e13] text-zinc-300'
              }`}
            >
              @{s.hostHandle} · {s.title}
            </button>
          ))}
        </div>
      )}

      {!activeStream ? (
        <div className="rounded-2xl border border-zinc-800 bg-[#0e0e13] p-12 text-center text-sm text-zinc-400">
          {t.live.noActiveStreams}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Broadcast Theater */}
          <div className="lg:col-span-7 relative aspect-[16/10] lg:aspect-auto lg:min-h-[520px] rounded-2xl border border-zinc-800 bg-black overflow-hidden">
            {cameraActive && activeStream.hostId === currentUser?.uid ? (
              <video ref={hostVideoRef} muted playsInline className="w-full h-full object-cover" />
            ) : (
              <img
                src={activeStream.posterUrl || '/src/assets/images/video_poster_music_1797029246261.jpg'}
                alt={activeStream.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover animate-kenburns"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-transparent to-black/45" />

            <div className="absolute top-4 start-4 end-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF2A7A] px-2.5 py-1 text-xs font-bold text-white">
                  <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                  {t.live.liveBadge}
                </span>
                <span className="rounded-lg bg-black/70 border border-white/10 px-2.5 py-1 text-xs font-mono-num text-white flex items-center gap-1.5 backdrop-blur-md">
                  <Users className="w-3.5 h-3.5 text-[#00E5FF]" />
                  {liveViewerCount} {t.live.viewers}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="rounded-lg bg-black/70 border border-white/10 px-2.5 py-1 text-xs font-mono-num text-[#00E5FF] backdrop-blur-md">
                  {t.live.giftsEarned}: ${giftsTotal}
                </span>
                {currentUser?.uid === activeStream.hostId && (
                  <button
                    type="button"
                    onClick={() => void handleEndStream()}
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 text-xs font-bold text-white hover:bg-rose-500 cursor-pointer"
                  >
                    <VideoOff className="w-3.5 h-3.5" />
                    <span>{t.live.endStream}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="absolute bottom-4 start-4 end-4 space-y-1">
              <div className="text-xs font-semibold text-[#00E5FF]">@{activeStream.hostHandle}</div>
              <h2 className="font-display text-xl font-bold text-white">
                {lang === 'ar' && activeStream.titleAr ? activeStream.titleAr : activeStream.title}
              </h2>
            </div>
          </div>

          {/* Live Chat & Supporter Gifts */}
          <div className="lg:col-span-5 rounded-2xl border border-zinc-800 bg-[#0e0e13] flex flex-col min-h-[420px] max-h-[560px]">
            <div className="px-4 py-3 border-b border-zinc-800 flex items-center justify-between">
              <span className="font-display text-sm font-bold text-white">Live Room Chat</span>
              <span className="text-xs font-mono-num text-zinc-400">{preferredProvider.toUpperCase()}</span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`rounded-xl px-3 py-2 text-xs ${
                    msg.isGift
                      ? 'border border-[#FF2A7A]/50 bg-[#FF2A7A]/15 text-white font-semibold'
                      : 'bg-[#16161d] text-zinc-200'
                  }`}
                >
                  <span className="font-semibold text-[#00E5FF] me-2">@{msg.senderHandle}</span>
                  <span>{msg.text}</span>
                </div>
              ))}
            </div>

            {/* Gift Quick Bar */}
            <div className="px-4 py-2.5 border-t border-zinc-800 flex items-center justify-between gap-2">
              <span className="text-xs text-zinc-400 flex items-center gap-1.5">
                <Gift className="w-3.5 h-3.5 text-[#FF2A7A]" />
                {t.live.sendGift}
              </span>
              <div className="flex items-center gap-1.5">
                {[
                  { amount: 1, label: '$1 Spark' },
                  { amount: 5, label: '$5 Pulse' },
                  { amount: 20, label: '$20 Crown' },
                ].map((gift) => (
                  <button
                    key={gift.amount}
                    type="button"
                    onClick={() => void handleSendGift(gift.amount, gift.label)}
                    className="min-h-[34px] rounded-lg border border-zinc-700 bg-[#16161d] px-2.5 text-xs font-mono-num font-semibold text-white hover:border-[#FF2A7A] cursor-pointer"
                  >
                    {gift.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Chat Input */}
            <form onSubmit={(e) => void handleSendChat(e)} className="p-3 border-t border-zinc-800 flex items-center gap-2">
              <input
                type="text"
                maxLength={300}
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder={t.live.chatPlaceholder}
                className="flex-1 min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
              />
              <button
                type="submit"
                disabled={!chatText.trim()}
                className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl bg-[#00E5FF] text-black disabled:opacity-40 cursor-pointer"
                aria-label={t.live.send}
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

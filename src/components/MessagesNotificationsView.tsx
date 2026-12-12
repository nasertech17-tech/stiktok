import React, { useEffect, useRef, useState } from 'react';
import { Bell, CheckCheck, MessageSquare, Send, UserPlus } from 'lucide-react';
import {
  LIMITS,
  type AppLanguage,
  type AppNotification,
  type Conversation,
  type DirectMessage,
  type UserPublic,
} from '../types/stiktok';
import { getT } from '../i18n/translations';
import { auth } from '../lib/firebase';
import {
  getOrCreateConversation,
  listConversations,
  listDirectMessages,
  listNotifications,
  markNotificationRead,
  sendDirectMessage,
} from '../lib/dataService';

interface MessagesNotificationsViewProps {
  lang: AppLanguage;
  currentUser: UserPublic | null;
  creators: UserPublic[];
  blockedIds: Set<string>;
  initialRecipientId?: string | null;
  onRequireAuth: () => void;
}

export const MessagesNotificationsView: React.FC<MessagesNotificationsViewProps> = ({
  lang,
  currentUser,
  creators,
  blockedIds,
  initialRecipientId,
  onRequireAuth,
}) => {
  const t = getT(lang);
  const [tab, setTab] = useState<'messages' | 'notifications'>(
    initialRecipientId ? 'messages' : 'notifications',
  );
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<DirectMessage[]>([]);
  const [msgText, setMsgText] = useState('');
  const [remoteTyping, setRemoteTyping] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    if (!currentUser) return;
    void listNotifications(currentUser.uid).then(setNotifications).catch(() => {});
    void listConversations(currentUser.uid).then(setConversations).catch(() => {});
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser || !initialRecipientId) return;
    const target = creators.find((c) => c.uid === initialRecipientId);
    if (!target || target.uid === currentUser.uid || blockedIds.has(target.uid)) return;
    setTab('messages');
    void getOrCreateConversation(currentUser, target)
      .then((conv) => {
        setSelectedConv(conv);
        setConversations((prev) => (prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]));
      })
      .catch(() => {});
  }, [initialRecipientId, currentUser, creators, blockedIds]);

  useEffect(() => {
    if (!selectedConv) {
      setMessages([]);
      return;
    }
    void listDirectMessages(selectedConv.id).then(setMessages).catch(() => {});

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
    wsRef.current = ws;

    ws.onopen = () => {
      void (async () => {
        const token = await auth.currentUser?.getIdToken().catch(() => undefined);
        if (token && ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'auth', token, handle: currentUser?.handle || 'user' }));
        }
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: 'dm:join', conversationId: selectedConv.id }));
        }
      })();
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data as string) as {
          type: string;
          conversationId?: string;
          id?: string;
          senderId?: string;
          text?: string;
          isTyping?: boolean;
        };
        if (msg.conversationId !== selectedConv.id) return;
        if (msg.type === 'dm:message' && msg.text && msg.senderId) {
          const incomingMsg: DirectMessage = {
            id: msg.id || `${Date.now()}`,
            conversationId: selectedConv.id,
            senderId: msg.senderId,
            text: msg.text,
          };
          setMessages((prev) =>
            prev.some((m) => m.id === incomingMsg.id) ? prev : [...prev, incomingMsg],
          );
        } else if (msg.type === 'dm:typing' && msg.senderId !== currentUser?.uid) {
          setRemoteTyping(Boolean(msg.isTyping));
        }
      } catch {
        // ignore
      }
    };

    return () => {
      ws.close();
    };
  }, [selectedConv?.id, currentUser?.uid, currentUser?.handle]);

  if (!currentUser) {
    return (
      <div className="max-w-md mx-auto px-6 py-20 text-center space-y-4">
        <MessageSquare className="w-10 h-10 text-[#00E5FF] mx-auto" />
        <h2 className="font-display text-xl font-bold text-white">{t.inbox.title}</h2>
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

  const handleMarkAllRead = async () => {
    const unread = notifications.filter((n) => !n.read);
    await Promise.all(unread.map((n) => markNotificationRead(currentUser.uid, n.id)));
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  };

  const handleStartConversation = async (creatorUid: string) => {
    const target = creators.find((c) => c.uid === creatorUid);
    if (!target) return;
    const conv = await getOrCreateConversation(currentUser, target);
    setSelectedConv(conv);
    setConversations((prev) => (prev.some((c) => c.id === conv.id) ? prev : [conv, ...prev]));
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedConv || !msgText.trim()) return;
    const text = msgText.trim().slice(0, LIMITS.MESSAGE_MAX);
    setMsgText('');
    const recipientId = selectedConv.participantIds.find((id) => id !== currentUser.uid) || '';
    const sent = await sendDirectMessage(selectedConv.id, currentUser, recipientId, text);
    setMessages((prev) => [...prev, sent]);
    wsRef.current?.send(
      JSON.stringify({
        type: 'dm:message',
        conversationId: selectedConv.id,
        id: sent.id,
        text,
      }),
    );
    wsRef.current?.send(
      JSON.stringify({ type: 'dm:typing', conversationId: selectedConv.id, isTyping: false }),
    );
  };

  const messageableCreators = creators.filter(
    (c) => c.uid !== currentUser.uid && !blockedIds.has(c.uid) && c.allowMessages !== 'none',
  );

  return (
    <div className="max-w-6xl mx-auto px-4 md:px-8 py-6 pb-24 md:pb-12 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-2xl font-bold text-white">{t.inbox.title}</h1>
        <div className="flex items-center gap-1 rounded-xl border border-zinc-800 bg-[#0e0e13] p-1">
          <button
            type="button"
            onClick={() => setTab('notifications')}
            className={`min-h-[38px] flex items-center gap-2 rounded-lg px-4 text-xs font-semibold cursor-pointer ${
              tab === 'notifications' ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <Bell className="w-3.5 h-3.5" />
            <span>{t.inbox.notificationsTab}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('messages')}
            className={`min-h-[38px] flex items-center gap-2 rounded-lg px-4 text-xs font-semibold cursor-pointer ${
              tab === 'messages' ? 'bg-white text-black' : 'text-zinc-300 hover:text-white'
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>{t.inbox.messagesTab}</span>
          </button>
        </div>
      </div>

      {tab === 'notifications' ? (
        <div className="rounded-2xl border border-zinc-800 bg-[#0e0e13] divide-y divide-zinc-800/80">
          <div className="px-5 py-3.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-400">{t.inbox.notificationsTab}</span>
            {notifications.some((n) => !n.read) && (
              <button
                type="button"
                onClick={() => void handleMarkAllRead()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#00E5FF] hover:underline cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>{t.inbox.markAllRead}</span>
              </button>
            )}
          </div>
          {notifications.length === 0 ? (
            <div className="p-10 text-center text-sm text-zinc-500">{t.inbox.noNotifications}</div>
          ) : (
            notifications.map((n) => (
              <div
                key={n.id}
                className={`px-5 py-4 flex items-center justify-between gap-4 ${
                  n.read ? 'opacity-70' : 'bg-[#16161d]/60'
                }`}
              >
                <div className="space-y-0.5">
                  <div className="text-sm text-white">
                    {lang === 'ar' && n.messageAr ? n.messageAr : n.message}
                  </div>
                  <div className="text-xs text-zinc-400">{n.type}</div>
                </div>
                {!n.read && (
                  <button
                    type="button"
                    onClick={() => {
                      void markNotificationRead(currentUser.uid, n.id);
                      setNotifications((prev) =>
                        prev.map((item) => (item.id === n.id ? { ...item, read: true } : item)),
                      );
                    }}
                    className="text-xs text-[#00E5FF] hover:underline shrink-0 cursor-pointer"
                  >
                    Mark read
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[500px]">
          {/* Conversations Sidebar */}
          <div className="lg:col-span-4 rounded-2xl border border-zinc-800 bg-[#0e0e13] p-4 space-y-4">
            <div className="space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300">
                <UserPlus className="w-3.5 h-3.5 text-[#00E5FF]" />
                <span>{t.inbox.newConversation}</span>
              </label>
              <select
                value=""
                onChange={(e) => {
                  if (e.target.value) void handleStartConversation(e.target.value);
                }}
                className="w-full min-h-[42px] rounded-xl border border-zinc-800 bg-[#16161d] px-3 text-xs text-white"
              >
                <option value="">{t.inbox.selectCreator}</option>
                {messageableCreators.map((c) => (
                  <option key={c.uid} value={c.uid}>
                    @{c.handle} · {c.displayName}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              {conversations.length === 0 ? (
                <div className="text-xs text-zinc-500 py-8 text-center">{t.inbox.noConversations}</div>
              ) : (
                conversations.map((conv) => {
                  const idx = conv.participantIds[0] === currentUser.uid ? 1 : 0;
                  const peerHandle = conv.participantHandles?.[idx] || 'creator';
                  const active = selectedConv?.id === conv.id;
                  return (
                    <button
                      key={conv.id}
                      type="button"
                      onClick={() => setSelectedConv(conv)}
                      className={`w-full text-start rounded-xl px-3.5 py-3 transition-colors cursor-pointer ${
                        active ? 'bg-[#16161d] border border-[#00E5FF]/50' : 'hover:bg-[#16161d]/60'
                      }`}
                    >
                      <div className="text-sm font-semibold text-white">@{peerHandle}</div>
                      <div className="text-xs text-zinc-400 truncate mt-0.5">
                        {conv.lastMessage || '...'}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Active Thread */}
          <div className="lg:col-span-8 rounded-2xl border border-zinc-800 bg-[#0e0e13] flex flex-col min-h-[420px]">
            {!selectedConv ? (
              <div className="flex-1 flex items-center justify-center p-8 text-sm text-zinc-500">
                {t.inbox.noConversations}
              </div>
            ) : (
              <>
                <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
                  <span className="font-display text-sm font-bold text-white">
                    @
                    {selectedConv.participantHandles?.[
                      selectedConv.participantIds[0] === currentUser.uid ? 1 : 0
                    ] || 'creator'}
                  </span>
                  {remoteTyping && <span className="text-xs text-[#00E5FF]">{t.inbox.typing}</span>}
                </div>

                <div className="flex-1 overflow-y-auto p-5 space-y-3">
                  {messages.map((m) => {
                    const isMine = m.senderId === currentUser.uid;
                    return (
                      <div key={m.id} className={`flex ${isMine ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-sm ${
                            isMine
                              ? 'bg-[#FF2A7A] text-white'
                              : 'border border-zinc-800 bg-[#16161d] text-zinc-100'
                          }`}
                        >
                          {m.text}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <form
                  onSubmit={(e) => void handleSendMessage(e)}
                  className="p-3.5 border-t border-zinc-800 flex items-center gap-2"
                >
                  <input
                    type="text"
                    maxLength={LIMITS.MESSAGE_MAX}
                    value={msgText}
                    onChange={(e) => {
                      setMsgText(e.target.value);
                      wsRef.current?.send(
                        JSON.stringify({
                          type: 'dm:typing',
                          conversationId: selectedConv.id,
                          isTyping: e.target.value.length > 0,
                        }),
                      );
                    }}
                    placeholder={t.inbox.typeMessage}
                    className="flex-1 min-h-[44px] rounded-xl border border-zinc-800 bg-[#16161d] px-4 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!msgText.trim()}
                    className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl bg-[#00E5FF] text-black disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

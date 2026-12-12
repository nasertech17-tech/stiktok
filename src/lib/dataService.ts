import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { auth, db, handleFirestoreError, OperationType, storage } from './firebase';
import {
  LIMITS,
  type AccountPrivacy,
  type AdPlacement,
  type AppLanguage,
  type AppNotification,
  type Conversation,
  type CreatorEarning,
  type DirectMessage,
  type LiveStreamSession,
  type MessagePermission,
  type PaymentProviderId,
  type ReportRecord,
  type SavedVideoItem,
  type SubscriptionRecord,
  type SubscriptionTier,
  type UserPrivate,
  type UserPublic,
  type VideoCategory,
  type VideoComment,
  type VideoFilterStyle,
  type VideoPost,
} from '../types/stiktok';
import { SHOWCASE_ADS, SHOWCASE_LIVE, SHOWCASE_VIDEOS } from '../data/showcaseCatalog';

function makeSafeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function sanitizeHandle(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_.]/g, '');
  if (cleaned.length >= LIMITS.HANDLE_MIN) return cleaned.slice(0, LIMITS.HANDLE_MAX);
  return `creator_${Math.random().toString(36).slice(2, 7)}`;
}

function toTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'string') return Date.parse(val) || 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'object' && val !== null && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  return 0;
}

function sortByFieldDesc<T>(items: T[], getter: (item: T) => unknown): T[] {
  return [...items].sort((a, b) => toTimestampMs(getter(b)) - toTimestampMs(getter(a)));
}

export async function apiAuthedFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (
    options.body &&
    !(options.body instanceof Blob) &&
    !(options.body instanceof FormData) &&
    !headers.has('Content-Type')
  ) {
    headers.set('Content-Type', 'application/json');
  }
  const resp = await fetch(url, { ...options, headers });
  const data = (await resp.json().catch(() => ({}))) as T & { error?: string };
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status})`);
  }
  return data;
}

export async function uploadMediaToStorage(uid: string, blob: Blob): Promise<string> {
  const mime = blob.type || 'video/mp4';
  const ext = mime === 'video/webm' ? 'webm' : mime === 'video/quicktime' ? 'mov' : 'mp4';
  try {
    const objectRef = ref(storage, `videos/${uid}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext}`);
    await uploadBytes(objectRef, blob, { contentType: mime });
    return await getDownloadURL(objectRef);
  } catch {
    // Graceful fallback to authenticated local media endpoint if Storage bucket/CORS isn't initialized yet
    const uploaded = await apiAuthedFetch<{ url: string }>('/api/media/upload', {
      method: 'POST',
      headers: { 'Content-Type': mime },
      body: blob,
    });
    return uploaded.url;
  }
}

export async function getUserPublic(uid: string): Promise<UserPublic | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserPublic) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function getUserPrivate(uid: string): Promise<UserPrivate | null> {
  const path = `users_private/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users_private', uid));
    return snap.exists() ? (snap.data() as UserPrivate) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function createUserProfile(input: {
  uid: string;
  email: string;
  handle: string;
  displayName: string;
  bio: string;
  avatarUrl?: string;
  language: AppLanguage;
  interests: string[];
  isCreator: boolean;
}): Promise<{ publicProfile: UserPublic; privateProfile: UserPrivate }> {
  const safeHandle = sanitizeHandle(input.handle);
  const publicData: Record<string, unknown> = {
    uid: input.uid,
    handle: safeHandle,
    displayName: (input.displayName.trim() || safeHandle).slice(0, LIMITS.DISPLAY_NAME_MAX),
    bio: input.bio.trim().slice(0, LIMITS.BIO_MAX),
    avatarUrl: (input.avatarUrl || '/src/assets/images/video_poster_dance_1797029246350.jpg').slice(0, 512),
    isVerified: false,
    isCreator: Boolean(input.isCreator),
    followersCount: 0,
    followingCount: 0,
    likesCount: 0,
    videosCount: 0,
    language: input.language === 'ar' ? 'ar' : 'en',
    interests: input.interests.slice(0, 10).map((i) => String(i).slice(0, 32)),
    privacy: 'public' as AccountPrivacy,
    allowMessages: 'everyone' as MessagePermission,
    isDeleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const privateData: Record<string, unknown> = {
    uid: input.uid,
    email: input.email.slice(0, 256),
    preferredPaymentProvider: 'sandbox' as PaymentProviderId,
    payoutMethodLabel: '',
    notifyLikes: true,
    notifyComments: true,
    notifyFollows: true,
    notifyMessages: true,
    notifyLive: true,
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'users', input.uid), publicData);
    batch.set(doc(db, 'users_private', input.uid), privateData);
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${input.uid}`);
  }

  return {
    publicProfile: publicData as unknown as UserPublic,
    privateProfile: privateData as unknown as UserPrivate,
  };
}

export async function listPublicCreators(max = 30): Promise<UserPublic[]> {
  try {
    const q = query(
      collection(db, 'users'),
      where('isDeleted', '==', false),
      limit(max),
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => d.data() as UserPublic);
    return sortByFieldDesc(list, (u) => u.createdAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<
    Pick<
      UserPublic,
      | 'handle'
      | 'displayName'
      | 'displayNameAr'
      | 'bio'
      | 'bioAr'
      | 'avatarUrl'
      | 'isCreator'
      | 'language'
      | 'interests'
      | 'privacy'
      | 'allowMessages'
    >
  >,
): Promise<void> {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.handle !== undefined) clean.handle = sanitizeHandle(updates.handle);
  if (updates.displayName !== undefined) {
    clean.displayName = updates.displayName.trim().slice(0, LIMITS.DISPLAY_NAME_MAX) || 'Creator';
  }
  if (updates.displayNameAr !== undefined) {
    clean.displayNameAr = updates.displayNameAr.trim().slice(0, LIMITS.DISPLAY_NAME_MAX);
  }
  if (updates.bio !== undefined) clean.bio = updates.bio.trim().slice(0, LIMITS.BIO_MAX);
  if (updates.bioAr !== undefined) clean.bioAr = updates.bioAr.trim().slice(0, LIMITS.BIO_MAX);
  if (updates.avatarUrl !== undefined) clean.avatarUrl = updates.avatarUrl.slice(0, 512);
  if (updates.isCreator !== undefined) clean.isCreator = Boolean(updates.isCreator);
  if (updates.language === 'en' || updates.language === 'ar') clean.language = updates.language;
  if (Array.isArray(updates.interests)) {
    clean.interests = updates.interests.slice(0, 10).map((i) => String(i).slice(0, 32));
  }
  if (updates.privacy) clean.privacy = updates.privacy;
  if (updates.allowMessages) clean.allowMessages = updates.allowMessages;

  try {
    await updateDoc(doc(db, 'users', uid), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function updateUserPrivateSettings(
  uid: string,
  updates: Partial<Omit<UserPrivate, 'uid' | 'email' | 'updatedAt'>>,
): Promise<void> {
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.preferredPaymentProvider !== undefined) {
    clean.preferredPaymentProvider = updates.preferredPaymentProvider;
  }
  if (updates.payoutMethodLabel !== undefined) {
    clean.payoutMethodLabel = updates.payoutMethodLabel.slice(0, 120);
  }
  if (typeof updates.notifyLikes === 'boolean') clean.notifyLikes = updates.notifyLikes;
  if (typeof updates.notifyComments === 'boolean') clean.notifyComments = updates.notifyComments;
  if (typeof updates.notifyFollows === 'boolean') clean.notifyFollows = updates.notifyFollows;
  if (typeof updates.notifyMessages === 'boolean') clean.notifyMessages = updates.notifyMessages;
  if (typeof updates.notifyLive === 'boolean') clean.notifyLive = updates.notifyLive;

  try {
    await updateDoc(doc(db, 'users_private', uid), clean);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users_private/${uid}`);
  }
}

export async function softDeleteAccount(uid: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      isDeleted: true,
      privacy: 'private',
      allowMessages: 'none',
      bio: '',
      bioAr: '',
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(db, 'users_private', uid));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}`);
  }
}

export async function listPublicVideos(max = 30): Promise<VideoPost[]> {
  try {
    const q = query(
      collection(db, 'videos'),
      where('visibility', '==', 'public'),
      where('moderationStatus', '==', 'active'),
      limit(max),
    );
    const snap = await getDocs(q);
    return sortByFieldDesc(
      snap.docs.map((d) => d.data() as VideoPost),
      (v) => v.createdAt,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'videos');
  }
}

export async function listCreatorVideos(creatorId: string, max = 30): Promise<VideoPost[]> {
  const isSelf = auth.currentUser?.uid === creatorId;
  try {
    const q = isSelf
      ? query(collection(db, 'videos'), where('creatorId', '==', creatorId), limit(max))
      : query(
          collection(db, 'videos'),
          where('creatorId', '==', creatorId),
          where('visibility', '==', 'public'),
          where('moderationStatus', '==', 'active'),
          limit(max),
        );
    const snap = await getDocs(q);
    return sortByFieldDesc(
      snap.docs.map((d) => d.data() as VideoPost),
      (v) => v.createdAt,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'videos');
  }
}

export async function publishVideo(input: {
  creator: UserPublic;
  title: string;
  titleAr?: string;
  description?: string;
  hashtags: string[];
  category: VideoCategory;
  musicTitle?: string;
  videoUrl?: string;
  posterUrl: string;
  filterStyle: VideoFilterStyle;
  trimStart: number;
  trimEnd: number;
  textOverlay?: string;
  durationSec: number;
  visibility: AccountPrivacy;
  isMonetized: boolean;
}): Promise<VideoPost> {
  const id = makeSafeId('vid');
  const docData: Record<string, unknown> = {
    id,
    creatorId: input.creator.uid,
    creatorHandle: input.creator.handle.slice(0, LIMITS.HANDLE_MAX),
    creatorName: input.creator.displayName.slice(0, LIMITS.DISPLAY_NAME_MAX),
    creatorAvatar: (input.creator.avatarUrl || '').slice(0, 512),
    title: input.title.trim().slice(0, LIMITS.TITLE_MAX) || 'Untitled Clip',
    ...(input.titleAr?.trim() ? { titleAr: input.titleAr.trim().slice(0, LIMITS.TITLE_MAX) } : {}),
    ...(input.description?.trim() ? { description: input.description.trim().slice(0, LIMITS.DESC_MAX) } : {}),
    hashtags: input.hashtags.slice(0, LIMITS.HASHTAGS_MAX).map((h) => h.replace(/^#/, '').slice(0, 30)),
    category: input.category,
    musicTitle: (input.musicTitle || 'Original Sound').slice(0, 100),
    ...(input.videoUrl ? { videoUrl: input.videoUrl.slice(0, 1024) } : {}),
    posterUrl: input.posterUrl.slice(0, 1024),
    filterStyle: input.filterStyle,
    trimStart: Math.max(0, input.trimStart),
    trimEnd: Math.max(1, input.trimEnd),
    ...(input.textOverlay?.trim() ? { textOverlay: input.textOverlay.trim().slice(0, LIMITS.OVERLAY_MAX) } : {}),
    durationSec: Math.min(600, Math.max(1, Math.round(input.durationSec))),
    visibility: input.visibility,
    isMonetized: Boolean(input.isMonetized),
    moderationStatus: 'active',
    likesCount: 0,
    commentsCount: 0,
    sharesCount: 0,
    savesCount: 0,
    viewsCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'videos', id), docData);
    batch.update(doc(db, 'users', input.creator.uid), {
      videosCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `videos/${id}`);
  }

  return docData as unknown as VideoPost;
}

async function createNotificationSafe(input: {
  recipientId: string;
  actor: UserPublic;
  type: AppNotification['type'];
  targetId: string;
  message: string;
  messageAr: string;
}): Promise<void> {
  if (!input.recipientId || input.recipientId === input.actor.uid || input.recipientId.startsWith('showcase_')) {
    return;
  }
  const id = makeSafeId('notif');
  try {
    await setDoc(doc(db, 'users', input.recipientId, 'notifications', id), {
      id,
      recipientId: input.recipientId,
      actorId: input.actor.uid,
      actorHandle: input.actor.handle.slice(0, 32),
      actorName: input.actor.displayName.slice(0, 64),
      type: input.type,
      targetId: input.targetId.slice(0, 128),
      message: input.message.slice(0, 240),
      messageAr: input.messageAr.slice(0, 240),
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-critical if recipient document isn't provisioned yet
  }
}

export async function isVideoLikedByUser(videoId: string, uid: string): Promise<boolean> {
  const path = `videos/${videoId}/likes/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'videos', videoId, 'likes', uid));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function toggleLikeVideo(
  video: VideoPost,
  uid: string,
  currentlyLiked: boolean,
  actor?: UserPublic | null,
): Promise<boolean> {
  const likeRef = doc(db, 'videos', video.id, 'likes', uid);
  const videoRef = doc(db, 'videos', video.id);
  const nextLiked = !currentlyLiked;

  try {
    const batch = writeBatch(db);
    if (nextLiked) {
      batch.set(likeRef, {
        userId: uid,
        videoId: video.id,
        createdAt: serverTimestamp(),
      });
      batch.update(videoRef, {
        likesCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.delete(likeRef);
      batch.update(videoRef, {
        likesCount: increment(-1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();

    if (nextLiked && actor && video.creatorId !== uid) {
      void createNotificationSafe({
        recipientId: video.creatorId,
        actor,
        type: 'like',
        targetId: video.id,
        message: `@${actor.handle} liked your video "${video.title.slice(0, 40)}"`,
        messageAr: `أعجب @${actor.handle} بفيديوك "${(video.titleAr || video.title).slice(0, 40)}"`,
      });
    }
    return nextLiked;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `videos/${video.id}/likes/${uid}`);
  }
}

export async function listComments(videoId: string): Promise<VideoComment[]> {
  const path = `videos/${videoId}/comments`;
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as VideoComment);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addComment(video: VideoPost, user: UserPublic, text: string): Promise<VideoComment> {
  const cleanText = text.trim().slice(0, LIMITS.COMMENT_MAX);
  const id = makeSafeId('cmt');
  const commentRef = doc(db, 'videos', video.id, 'comments', id);
  const videoRef = doc(db, 'videos', video.id);
  const commentData: Record<string, unknown> = {
    id,
    videoId: video.id,
    userId: user.uid,
    userHandle: user.handle.slice(0, LIMITS.HANDLE_MAX),
    userName: user.displayName.slice(0, LIMITS.DISPLAY_NAME_MAX),
    userAvatar: (user.avatarUrl || '').slice(0, 512),
    text: cleanText,
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(commentRef, commentData);
    batch.update(videoRef, {
      commentsCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    if (video.creatorId !== user.uid) {
      void createNotificationSafe({
        recipientId: video.creatorId,
        actor: user,
        type: 'comment',
        targetId: video.id,
        message: `@${user.handle} commented: "${cleanText.slice(0, 60)}"`,
        messageAr: `علّق @${user.handle}: "${cleanText.slice(0, 60)}"`,
      });
    }
    return commentData as unknown as VideoComment;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `videos/${video.id}/comments/${id}`);
  }
}

export async function toggleSaveVideo(
  video: VideoPost,
  uid: string,
  currentlySaved: boolean,
): Promise<boolean> {
  const saveRef = doc(db, 'users', uid, 'savedVideos', video.id);
  const videoRef = doc(db, 'videos', video.id);
  const nextSaved = !currentlySaved;

  try {
    const batch = writeBatch(db);
    if (nextSaved) {
      batch.set(saveRef, {
        videoId: video.id,
        userId: uid,
        creatorHandle: video.creatorHandle.slice(0, LIMITS.HANDLE_MAX),
        title: video.title.slice(0, LIMITS.TITLE_MAX),
        posterUrl: video.posterUrl.slice(0, 1024),
        savedAt: serverTimestamp(),
      });
    } else {
      batch.delete(saveRef);
    }
    if (!video.isShowcase) {
      batch.update(videoRef, {
        savesCount: increment(nextSaved ? 1 : -1),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return nextSaved;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${uid}/savedVideos/${video.id}`);
  }
}

export async function listSavedVideos(uid: string): Promise<SavedVideoItem[]> {
  const path = `users/${uid}/savedVideos`;
  try {
    const q = query(collection(db, path), orderBy('savedAt', 'desc'), limit(40));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SavedVideoItem);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listFollowingIds(uid: string): Promise<string[]> {
  try {
    const q = query(collection(db, 'follows'), where('followerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => (d.data() as { targetId: string }).targetId);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'follows');
  }
}

export async function toggleFollowCreator(
  follower: UserPublic,
  target: UserPublic,
  currentlyFollowing: boolean,
): Promise<boolean> {
  const followId = `${follower.uid}_${target.uid}`;
  const followRef = doc(db, 'follows', followId);
  const followerRef = doc(db, 'users', follower.uid);
  const targetRef = doc(db, 'users', target.uid);
  const nextFollowing = !currentlyFollowing;

  try {
    const batch = writeBatch(db);
    if (nextFollowing) {
      batch.set(followRef, {
        followerId: follower.uid,
        targetId: target.uid,
        createdAt: serverTimestamp(),
      });
      batch.update(followerRef, { followingCount: increment(1), updatedAt: serverTimestamp() });
      batch.update(targetRef, { followersCount: increment(1), updatedAt: serverTimestamp() });
    } else {
      batch.delete(followRef);
      batch.update(followerRef, { followingCount: increment(-1), updatedAt: serverTimestamp() });
      batch.update(targetRef, { followersCount: increment(-1), updatedAt: serverTimestamp() });
    }
    await batch.commit();

    if (nextFollowing) {
      void createNotificationSafe({
        recipientId: target.uid,
        actor: follower,
        type: 'follow',
        targetId: follower.uid,
        message: `@${follower.handle} started following you`,
        messageAr: `بدأ @${follower.handle} بمتابعتك`,
      });
    }
    return nextFollowing;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `follows/${followId}`);
  }
}

export async function listNotifications(uid: string): Promise<AppNotification[]> {
  const path = `users/${uid}/notifications`;
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(40));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AppNotification);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function markNotificationRead(uid: string, notifId: string): Promise<void> {
  const path = `users/${uid}/notifications/${notifId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'notifications', notifId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listConversations(uid: string): Promise<Conversation[]> {
  try {
    const q = query(
      collection(db, 'conversations'),
      where('participantIds', 'array-contains', uid),
      limit(30),
    );
    const snap = await getDocs(q);
    return sortByFieldDesc(
      snap.docs.map((d) => d.data() as Conversation),
      (c) => c.lastMessageAt,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'conversations');
  }
}

export async function getOrCreateConversation(me: UserPublic, other: UserPublic): Promise<Conversation> {
  const sorted = [me.uid, other.uid].sort();
  const convId = `conv_${sorted[0].slice(0, 24)}_${sorted[1].slice(0, 24)}`.replace(/[^a-zA-Z0-9_-]/g, '');
  const refDoc = doc(db, 'conversations', convId);

  try {
    const snap = await getDoc(refDoc);
    if (snap.exists()) {
      return snap.data() as Conversation;
    }
    const payload = {
      id: convId,
      participantIds: sorted,
      participantHandles: sorted[0] === me.uid ? [me.handle, other.handle] : [other.handle, me.handle],
      participantNames: sorted[0] === me.uid ? [me.displayName, other.displayName] : [other.displayName, me.displayName],
      lastMessage: '',
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(refDoc, payload);
    return payload as unknown as Conversation;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `conversations/${convId}`);
  }
}

export async function listDirectMessages(conversationId: string): Promise<DirectMessage[]> {
  const path = `conversations/${conversationId}/messages`;
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DirectMessage);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function sendDirectMessage(
  conversationId: string,
  sender: UserPublic,
  recipientId: string,
  text: string,
): Promise<DirectMessage> {
  const cleanText = text.trim().slice(0, LIMITS.MESSAGE_MAX);
  const msgId = makeSafeId('msg');
  const msgData = {
    id: msgId,
    conversationId,
    senderId: sender.uid,
    text: cleanText,
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'conversations', conversationId, 'messages', msgId), msgData);
    batch.update(doc(db, 'conversations', conversationId), {
      lastMessage: cleanText.slice(0, 500),
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    if (recipientId && recipientId !== sender.uid) {
      void createNotificationSafe({
        recipientId,
        actor: sender,
        type: 'message',
        targetId: conversationId,
        message: `@${sender.handle}: ${cleanText.slice(0, 60)}`,
        messageAr: `@${sender.handle}: ${cleanText.slice(0, 60)}`,
      });
    }
    return msgData as unknown as DirectMessage;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `conversations/${conversationId}/messages/${msgId}`);
  }
}

export async function listUserSubscriptions(uid: string): Promise<SubscriptionRecord[]> {
  try {
    const q = query(
      collection(db, 'subscriptions'),
      where('subscriberId', '==', uid),
      limit(30),
    );
    const snap = await getDocs(q);
    return sortByFieldDesc(
      snap.docs.map((d) => d.data() as SubscriptionRecord),
      (s) => s.createdAt,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'subscriptions');
  }
}

export async function createSubscription(input: {
  subscriber: UserPublic;
  creatorId: string;
  tier: SubscriptionTier;
  amountUsd: number;
  currency: string;
  providerId: PaymentProviderId;
  providerRef: string;
}): Promise<SubscriptionRecord> {
  const id = makeSafeId('sub');
  const earnId = makeSafeId('earn');
  const fee = Number((input.amountUsd * 0.15).toFixed(2));
  const net = Number((input.amountUsd - fee).toFixed(2));
  const renewsAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const subData: Record<string, unknown> = {
    id,
    subscriberId: input.subscriber.uid,
    creatorId: input.creatorId,
    tier: input.tier,
    status: 'active',
    amountUsd: input.amountUsd,
    currency: input.currency,
    providerId: input.providerId,
    providerRef: input.providerRef.slice(0, 128),
    renewsAt,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'subscriptions', id), subData);
    batch.set(doc(db, 'creator_earnings', earnId), {
      id: earnId,
      creatorId: input.creatorId,
      payerId: input.subscriber.uid,
      source: 'subscription',
      grossAmountUsd: input.amountUsd,
      platformFeeUsd: fee,
      netAmountUsd: net,
      providerId: input.providerId,
      status: 'available',
      note: `${input.tier} subscription from @${input.subscriber.handle}`.slice(0, 200),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return subData as unknown as SubscriptionRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `subscriptions/${id}`);
  }
}

export async function cancelSubscription(subId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'subscriptions', subId), {
      status: 'canceled',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `subscriptions/${subId}`);
  }
}

export async function listActiveAds(): Promise<AdPlacement[]> {
  try {
    const q = query(collection(db, 'ads'), where('status', '==', 'active'), limit(20));
    const snap = await getDocs(q);
    return sortByFieldDesc(
      snap.docs.map((d) => d.data() as AdPlacement),
      (a) => a.createdAt,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'ads');
  }
}

export async function listMyAds(uid: string): Promise<AdPlacement[]> {
  try {
    const q = query(collection(db, 'ads'), where('advertiserId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return sortByFieldDesc(
      snap.docs.map((d) => d.data() as AdPlacement),
      (a) => a.createdAt,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'ads');
  }
}

export async function createAdCampaign(input: {
  advertiser: UserPublic;
  headline: string;
  headlineAr?: string;
  body?: string;
  ctaText: string;
  targetUrl: string;
  mediaUrl: string;
  placement: AdPlacement['placement'];
  budgetUsd: number;
}): Promise<AdPlacement> {
  const id = makeSafeId('ad');
  const adData: Record<string, unknown> = {
    id,
    advertiserId: input.advertiser.uid,
    advertiserName: input.advertiser.displayName.slice(0, 64),
    headline: input.headline.trim().slice(0, 120),
    ...(input.headlineAr?.trim() ? { headlineAr: input.headlineAr.trim().slice(0, 120) } : {}),
    ...(input.body?.trim() ? { body: input.body.trim().slice(0, 240) } : {}),
    ctaText: input.ctaText.trim().slice(0, 40) || 'Learn More',
    targetUrl: input.targetUrl.slice(0, 512),
    mediaUrl: input.mediaUrl.slice(0, 512),
    placement: input.placement,
    budgetUsd: Math.max(10, Math.min(100000, Number(input.budgetUsd) || 50)),
    spentUsd: 0,
    impressions: 0,
    clicks: 0,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'ads', id), adData);
    return adData as unknown as AdPlacement;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `ads/${id}`);
  }
}

export async function toggleAdStatus(ad: AdPlacement): Promise<'active' | 'paused'> {
  const next = ad.status === 'active' ? 'paused' : 'active';
  try {
    await updateDoc(doc(db, 'ads', ad.id), {
      status: next,
      updatedAt: serverTimestamp(),
    });
    return next;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `ads/${ad.id}`);
  }
}

export async function listCreatorEarnings(creatorId: string): Promise<CreatorEarning[]> {
  try {
    const q = query(
      collection(db, 'creator_earnings'),
      where('creatorId', '==', creatorId),
      limit(50),
    );
    const snap = await getDocs(q);
    return sortByFieldDesc(
      snap.docs.map((d) => d.data() as CreatorEarning),
      (e) => e.createdAt,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'creator_earnings');
  }
}

export async function recordPayoutRequest(input: {
  creatorId: string;
  amountUsd: number;
  providerId: PaymentProviderId;
  note: string;
}): Promise<CreatorEarning> {
  const id = makeSafeId('payout');
  const data = {
    id,
    creatorId: input.creatorId,
    source: 'payout' as const,
    grossAmountUsd: input.amountUsd,
    platformFeeUsd: 0,
    netAmountUsd: input.amountUsd,
    providerId: input.providerId,
    status: 'pending_payout' as const,
    note: input.note.slice(0, 200),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'creator_earnings', id), data);
    return data as unknown as CreatorEarning;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `creator_earnings/${id}`);
  }
}

export async function listLiveStreams(): Promise<LiveStreamSession[]> {
  try {
    const q = query(collection(db, 'live_streams'), where('status', '==', 'live'), limit(20));
    const snap = await getDocs(q);
    return sortByFieldDesc(
      snap.docs.map((d) => d.data() as LiveStreamSession),
      (s) => s.startedAt,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'live_streams');
  }
}

export async function startLiveStream(
  host: UserPublic,
  title: string,
  category: string,
): Promise<LiveStreamSession> {
  const id = makeSafeId('live');
  const data = {
    id,
    hostId: host.uid,
    hostHandle: host.handle.slice(0, LIMITS.HANDLE_MAX),
    hostName: host.displayName.slice(0, LIMITS.DISPLAY_NAME_MAX),
    title: title.trim().slice(0, 120) || 'Live Session',
    category: category.slice(0, 40) || 'music',
    status: 'live' as const,
    viewerCount: 1,
    giftsTotalUsd: 0,
    startedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'live_streams', id), data);
    return data as unknown as LiveStreamSession;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `live_streams/${id}`);
  }
}

export async function endLiveStream(streamId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'live_streams', streamId), {
      status: 'ended',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `live_streams/${streamId}`);
  }
}

export async function sendLiveGiftEarning(input: {
  stream: LiveStreamSession;
  sender: UserPublic;
  amountUsd: number;
  providerId: PaymentProviderId;
}): Promise<void> {
  const earnId = makeSafeId('gift');
  const fee = Number((input.amountUsd * 0.15).toFixed(2));
  const net = Number((input.amountUsd - fee).toFixed(2));
  const isShowcaseStream = input.stream.id.startsWith('showcase_');
  const targetCreatorId = input.stream.hostId.startsWith('showcase_')
    ? input.sender.uid
    : input.stream.hostId;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'creator_earnings', earnId), {
      id: earnId,
      creatorId: targetCreatorId,
      payerId: input.sender.uid,
      source: 'live_gift',
      grossAmountUsd: input.amountUsd,
      platformFeeUsd: fee,
      netAmountUsd: net,
      providerId: input.providerId,
      status: 'available',
      note: `Live gift from @${input.sender.handle}`.slice(0, 200),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (!isShowcaseStream) {
      batch.update(doc(db, 'live_streams', input.stream.id), {
        giftsTotalUsd: increment(input.amountUsd),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `creator_earnings/${earnId}`);
  }
}

export async function listBlockedUsers(uid: string): Promise<{ blockedUserId: string; blockedHandle?: string }[]> {
  const path = `users/${uid}/blocked`;
  try {
    const q = query(collection(db, path), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as { blockedUserId: string; blockedHandle?: string });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function blockUser(uid: string, blockedUserId: string, blockedHandle: string): Promise<void> {
  const path = `users/${uid}/blocked/${blockedUserId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'blocked', blockedUserId), {
      userId: uid,
      blockedUserId,
      blockedHandle: blockedHandle.slice(0, 32),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function unblockUser(uid: string, blockedUserId: string): Promise<void> {
  const path = `users/${uid}/blocked/${blockedUserId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'blocked', blockedUserId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function submitReport(input: {
  reporterId: string;
  targetType: ReportRecord['targetType'];
  targetId: string;
  reason: ReportRecord['reason'];
  details?: string;
}): Promise<ReportRecord> {
  const id = makeSafeId('rep');
  const data: Record<string, unknown> = {
    id,
    reporterId: input.reporterId,
    targetType: input.targetType,
    targetId: input.targetId.slice(0, 128),
    reason: input.reason,
    ...(input.details?.trim() ? { details: input.details.trim().slice(0, LIMITS.REPORT_DETAILS_MAX) } : {}),
    status: 'open',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'reports', id), data);
    return data as unknown as ReportRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reports/${id}`);
  }
}

export async function listReports(uid: string, isAdminUser: boolean): Promise<ReportRecord[]> {
  try {
    const q = isAdminUser
      ? query(collection(db, 'reports'), limit(50))
      : query(collection(db, 'reports'), where('reporterId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return sortByFieldDesc(
      snap.docs.map((d) => d.data() as ReportRecord),
      (r) => r.createdAt,
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'reports');
  }
}

export async function moderateReport(
  reportId: string,
  status: 'reviewing' | 'resolved' | 'dismissed',
  moderatorNote: string,
  removeTargetVideoId?: string,
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'reports', reportId), {
      status,
      moderatorNote: moderatorNote.slice(0, 300),
      updatedAt: serverTimestamp(),
    });
    if (removeTargetVideoId && !removeTargetVideoId.startsWith('showcase_')) {
      batch.update(doc(db, 'videos', removeTargetVideoId), {
        moderationStatus: 'removed',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reports/${reportId}`);
  }
}

export async function syncShowcaseToCloud(currentUser: UserPublic): Promise<number> {
  let count = 0;
  try {
    const batch = writeBatch(db);
    for (const vid of SHOWCASE_VIDEOS.slice(0, 4)) {
      const refId = `${vid.id}_${currentUser.uid.slice(0, 12)}`;
      const existing = await getDoc(doc(db, 'videos', refId));
      if (!existing.exists()) {
        batch.set(doc(db, 'videos', refId), {
          id: refId,
          creatorId: currentUser.uid,
          creatorHandle: currentUser.handle.slice(0, 32),
          creatorName: currentUser.displayName.slice(0, 64),
          creatorAvatar: (currentUser.avatarUrl || vid.creatorAvatar || '').slice(0, 512),
          title: vid.title.slice(0, 140),
          ...(vid.titleAr ? { titleAr: vid.titleAr.slice(0, 140) } : {}),
          ...(vid.description ? { description: vid.description.slice(0, 400) } : {}),
          hashtags: (vid.hashtags || []).slice(0, 10),
          category: vid.category,
          musicTitle: (vid.musicTitle || 'Original Sound').slice(0, 100),
          posterUrl: vid.posterUrl.slice(0, 1024),
          filterStyle: vid.filterStyle || 'none',
          durationSec: vid.durationSec || 20,
          visibility: 'public',
          isMonetized: true,
          moderationStatus: 'active',
          likesCount: 0,
          commentsCount: 0,
          sharesCount: 0,
          savesCount: 0,
          viewsCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        count++;
      }
    }
    for (const ad of SHOWCASE_ADS.slice(0, 1)) {
      const adId = `${ad.id}_${currentUser.uid.slice(0, 12)}`;
      const existing = await getDoc(doc(db, 'ads', adId));
      if (!existing.exists()) {
        batch.set(doc(db, 'ads', adId), {
          id: adId,
          advertiserId: currentUser.uid,
          advertiserName: currentUser.displayName.slice(0, 64),
          headline: ad.headline.slice(0, 120),
          ...(ad.headlineAr ? { headlineAr: ad.headlineAr.slice(0, 120) } : {}),
          ...(ad.body ? { body: ad.body.slice(0, 240) } : {}),
          ctaText: ad.ctaText.slice(0, 40),
          targetUrl: ad.targetUrl.slice(0, 512),
          mediaUrl: ad.mediaUrl.slice(0, 512),
          placement: ad.placement,
          budgetUsd: ad.budgetUsd,
          spentUsd: 0,
          impressions: 0,
          clicks: 0,
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        count++;
      }
    }
    for (const stream of SHOWCASE_LIVE.slice(0, 1)) {
      const streamId = `${stream.id}_${currentUser.uid.slice(0, 12)}`;
      const existing = await getDoc(doc(db, 'live_streams', streamId));
      if (!existing.exists()) {
        batch.set(doc(db, 'live_streams', streamId), {
          id: streamId,
          hostId: currentUser.uid,
          hostHandle: currentUser.handle.slice(0, 32),
          hostName: currentUser.displayName.slice(0, 64),
          title: stream.title.slice(0, 120),
          ...(stream.titleAr ? { titleAr: stream.titleAr.slice(0, 120) } : {}),
          category: stream.category.slice(0, 40),
          status: 'live',
          viewerCount: 1,
          giftsTotalUsd: 0,
          ...(stream.posterUrl ? { posterUrl: stream.posterUrl.slice(0, 512) } : {}),
          startedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        count++;
      }
    }
    if (count > 0) {
      await batch.commit();
    }
    return count;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'showcase_sync');
  }
}

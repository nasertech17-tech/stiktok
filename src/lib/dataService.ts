import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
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
import { SHOWCASE_ADS, SHOWCASE_CREATORS, SHOWCASE_LIVE, SHOWCASE_VIDEOS } from '../data/showcaseCatalog';

function makeSafeId(prefix: string): string {
  const rnd = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rnd}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
}

function sanitizeHandle(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_.]/g, '');
  if (cleaned.length >= LIMITS.HANDLE_MIN) return cleaned.slice(0, LIMITS.HANDLE_MAX);
  return `creator_${Math.random().toString(36).slice(2, 7)}`;
}

export async function getUserPublic(uid: string): Promise<UserPublic | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserPublic;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function getUserPrivate(uid: string): Promise<UserPrivate | null> {
  const path = `users_private/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users_private', uid));
    if (!snap.exists()) return null;
    return snap.data() as UserPrivate;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function listPublicCreators(max = 30): Promise<UserPublic[]> {
  const path = 'users';
  try {
    const q = query(collection(db, 'users'), where('isDeleted', '==', false), limit(max));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as UserPublic);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createUserProfile(input: {
  uid: string;
  email: string;
  handle: string;
  displayName: string;
  bio: string;
  avatarUrl: string;
  language: AppLanguage;
  interests: string[];
  isCreator: boolean;
}): Promise<{ publicProfile: UserPublic; privateProfile: UserPrivate }> {
  const safeHandle = sanitizeHandle(input.handle);
  const safeName = (input.displayName.trim() || 'Stiktok Creator').slice(0, LIMITS.DISPLAY_NAME_MAX);
  const safeBio = input.bio.trim().slice(0, LIMITS.BIO_MAX);
  const safeInterests = input.interests.slice(0, 10).map((i) => i.slice(0, 32));
  const safeAvatar = (input.avatarUrl || '/src/assets/images/video_poster_dance_1797029246350.jpg').slice(0, 512);

  const publicDoc: UserPublic = {
    uid: input.uid,
    handle: safeHandle,
    displayName: safeName,
    bio: safeBio,
    avatarUrl: safeAvatar,
    isVerified: false,
    isCreator: input.isCreator,
    followersCount: 0,
    followingCount: 0,
    likesCount: 0,
    videosCount: 0,
    language: input.language,
    interests: safeInterests,
    privacy: 'public',
    allowMessages: 'everyone',
    isDeleted: false,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const privateDoc: UserPrivate = {
    uid: input.uid,
    email: input.email.slice(0, 256),
    preferredPaymentProvider: 'sandbox',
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
    batch.set(doc(db, 'users', input.uid), publicDoc);
    batch.set(doc(db, 'users_private', input.uid), privateDoc);
    await batch.commit();
    return { publicProfile: publicDoc, privateProfile: privateDoc };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${input.uid}`);
  }
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<
    Pick<
      UserPublic,
      'handle' | 'displayName' | 'displayNameAr' | 'bio' | 'bioAr' | 'avatarUrl' | 'isCreator' | 'language' | 'interests' | 'privacy' | 'allowMessages'
    >
  >,
): Promise<void> {
  const path = `users/${uid}`;
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.handle !== undefined) clean.handle = sanitizeHandle(updates.handle);
  if (updates.displayName !== undefined) clean.displayName = updates.displayName.trim().slice(0, LIMITS.DISPLAY_NAME_MAX) || 'Creator';
  if (updates.displayNameAr !== undefined) clean.displayNameAr = updates.displayNameAr.trim().slice(0, LIMITS.DISPLAY_NAME_MAX);
  if (updates.bio !== undefined) clean.bio = updates.bio.trim().slice(0, LIMITS.BIO_MAX);
  if (updates.bioAr !== undefined) clean.bioAr = updates.bioAr.trim().slice(0, LIMITS.BIO_MAX);
  if (updates.avatarUrl !== undefined) clean.avatarUrl = updates.avatarUrl.slice(0, 512);
  if (updates.isCreator !== undefined) clean.isCreator = updates.isCreator;
  if (updates.language !== undefined) clean.language = updates.language;
  if (updates.interests !== undefined) clean.interests = updates.interests.slice(0, 10);
  if (updates.privacy !== undefined) clean.privacy = updates.privacy;
  if (updates.allowMessages !== undefined) clean.allowMessages = updates.allowMessages;

  try {
    await updateDoc(doc(db, 'users', uid), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function updateUserPrivateSettings(
  uid: string,
  updates: Partial<Omit<UserPrivate, 'uid' | 'email' | 'updatedAt'>>,
): Promise<void> {
  const path = `users_private/${uid}`;
  const clean: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (updates.preferredPaymentProvider !== undefined) clean.preferredPaymentProvider = updates.preferredPaymentProvider;
  if (updates.payoutMethodLabel !== undefined) clean.payoutMethodLabel = updates.payoutMethodLabel.slice(0, 120);
  if (updates.notifyLikes !== undefined) clean.notifyLikes = updates.notifyLikes;
  if (updates.notifyComments !== undefined) clean.notifyComments = updates.notifyComments;
  if (updates.notifyFollows !== undefined) clean.notifyFollows = updates.notifyFollows;
  if (updates.notifyMessages !== undefined) clean.notifyMessages = updates.notifyMessages;
  if (updates.notifyLive !== undefined) clean.notifyLive = updates.notifyLive;

  try {
    await updateDoc(doc(db, 'users_private', uid), clean);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function softDeleteAccount(uid: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', uid), {
      isDeleted: true,
      privacy: 'private' as AccountPrivacy,
      allowMessages: 'none' as MessagePermission,
      bio: '',
      bioAr: '',
      updatedAt: serverTimestamp(),
    });
    batch.delete(doc(db, 'users_private', uid));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
  }
}

export async function listPublicVideos(max = 30): Promise<VideoPost[]> {
  const path = 'videos';
  try {
    const q = query(
      collection(db, 'videos'),
      where('visibility', '==', 'public'),
      where('moderationStatus', '==', 'active'),
      orderBy('createdAt', 'desc'),
      limit(max),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as VideoPost);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listCreatorVideos(creatorId: string, max = 30): Promise<VideoPost[]> {
  const path = 'videos';
  try {
    const isSelf = auth.currentUser?.uid === creatorId;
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
    return snap.docs.map((d) => d.data() as VideoPost);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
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
  const videoDoc: VideoPost = {
    id,
    creatorId: input.creator.uid,
    creatorHandle: input.creator.handle.slice(0, LIMITS.HANDLE_MAX),
    creatorName: input.creator.displayName.slice(0, LIMITS.DISPLAY_NAME_MAX),
    creatorAvatar: (input.creator.avatarUrl || '').slice(0, 512),
    title: (input.title.trim() || 'Untitled Clip').slice(0, LIMITS.TITLE_MAX),
    ...(input.titleAr?.trim() ? { titleAr: input.titleAr.trim().slice(0, LIMITS.TITLE_MAX) } : {}),
    ...(input.description?.trim() ? { description: input.description.trim().slice(0, LIMITS.DESC_MAX) } : {}),
    hashtags: input.hashtags.slice(0, LIMITS.HASHTAGS_MAX).map((h) => h.replace(/^#/, '').slice(0, 30)),
    category: input.category,
    musicTitle: (input.musicTitle?.trim() || 'Original Sound').slice(0, 100),
    ...(input.videoUrl ? { videoUrl: input.videoUrl.slice(0, 512) } : {}),
    posterUrl: input.posterUrl.slice(0, 512),
    filterStyle: input.filterStyle,
    trimStart: Math.max(0, Number(input.trimStart) || 0),
    trimEnd: Math.max(1, Number(input.trimEnd) || 15),
    ...(input.textOverlay?.trim() ? { textOverlay: input.textOverlay.trim().slice(0, LIMITS.OVERLAY_MAX) } : {}),
    durationSec: Math.min(600, Math.max(1, Math.round(input.durationSec || 15))),
    visibility: input.visibility,
    isMonetized: input.isMonetized,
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
    batch.set(doc(db, 'videos', id), videoDoc);
    batch.update(doc(db, 'users', input.creator.uid), {
      videosCount: (input.creator.videosCount || 0) + 1,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return videoDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `videos/${id}`);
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
  try {
    const nextLiked = !currentlyLiked;
    const nextCount = Math.max(0, video.likesCount + (nextLiked ? 1 : -1));
    const batch = writeBatch(db);
    if (nextLiked) {
      batch.set(likeRef, { userId: uid, videoId: video.id, createdAt: serverTimestamp() });
    } else {
      batch.delete(likeRef);
    }
    batch.update(videoRef, { likesCount: nextCount, updatedAt: serverTimestamp() });
    await batch.commit();

    if (nextLiked && actor && video.creatorId !== uid) {
      await createNotification({
        recipientId: video.creatorId,
        actor,
        type: 'like',
        targetId: video.id,
        message: `@${actor.handle} liked your video "${video.title.slice(0, 40)}"`,
        messageAr: `أعجب @${actor.handle} بفيديوك "${video.titleAr || video.title.slice(0, 40)}"`,
      });
    }
    return nextLiked;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `videos/${video.id}/likes/${uid}`);
  }
}

export async function listComments(videoId: string): Promise<VideoComment[]> {
  const path = `videos/${videoId}/comments`;
  try {
    const q = query(collection(db, 'videos', videoId, 'comments'), orderBy('createdAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as VideoComment);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function addComment(video: VideoPost, user: UserPublic, text: string): Promise<VideoComment> {
  const commentId = makeSafeId('cmt');
  const cleanText = text.trim().slice(0, LIMITS.COMMENT_MAX);
  const comment: VideoComment = {
    id: commentId,
    videoId: video.id,
    userId: user.uid,
    userHandle: user.handle,
    userName: user.displayName,
    userAvatar: user.avatarUrl || '',
    text: cleanText,
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'videos', video.id, 'comments', commentId), comment);
    batch.update(doc(db, 'videos', video.id), {
      commentsCount: (video.commentsCount || 0) + 1,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    if (video.creatorId !== user.uid) {
      await createNotification({
        recipientId: video.creatorId,
        actor: user,
        type: 'comment',
        targetId: video.id,
        message: `@${user.handle} commented: "${cleanText.slice(0, 60)}"`,
        messageAr: `علّق @${user.handle}: "${cleanText.slice(0, 60)}"`,
      });
    }
    return comment;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `videos/${video.id}/comments/${commentId}`);
  }
}

export async function toggleSaveVideo(video: VideoPost, uid: string, currentlySaved: boolean): Promise<boolean> {
  const saveRef = doc(db, 'users', uid, 'savedVideos', video.id);
  const videoRef = doc(db, 'videos', video.id);
  try {
    const nextSaved = !currentlySaved;
    const batch = writeBatch(db);
    if (nextSaved) {
      const savedDoc: SavedVideoItem = {
        videoId: video.id,
        userId: uid,
        creatorHandle: video.creatorHandle,
        title: video.title.slice(0, LIMITS.TITLE_MAX),
        posterUrl: video.posterUrl.slice(0, 512),
        savedAt: serverTimestamp(),
      };
      batch.set(saveRef, savedDoc);
    } else {
      batch.delete(saveRef);
    }
    if (!video.isShowcase) {
      batch.update(videoRef, {
        savesCount: Math.max(0, (video.savesCount || 0) + (nextSaved ? 1 : -1)),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return nextSaved;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${uid}/savedVideos/${video.id}`);
  }
}

export async function listSavedVideos(uid: string): Promise<SavedVideoItem[]> {
  const path = `users/${uid}/savedVideos`;
  try {
    const q = query(collection(db, 'users', uid, 'savedVideos'), orderBy('savedAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SavedVideoItem);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listFollowingIds(uid: string): Promise<string[]> {
  const path = 'follows';
  try {
    const q = query(collection(db, 'follows'), where('followerId', '==', uid), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => (d.data() as { targetId: string }).targetId);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function toggleFollowCreator(
  follower: UserPublic,
  target: UserPublic,
  currentlyFollowing: boolean,
): Promise<boolean> {
  const followId = `${follower.uid}_${target.uid}`.replace(/[^a-zA-Z0-9_-]/g, '');
  const followRef = doc(db, 'follows', followId);
  try {
    const nextFollowing = !currentlyFollowing;
    const targetExists = (await getDoc(doc(db, 'users', target.uid))).exists();
    if (nextFollowing) {
      if (targetExists) {
        const batch = writeBatch(db);
        batch.set(followRef, {
          followerId: follower.uid,
          targetId: target.uid,
          createdAt: serverTimestamp(),
        });
        batch.update(doc(db, 'users', target.uid), {
          followersCount: (target.followersCount || 0) + 1,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'users', follower.uid), {
          followingCount: (follower.followingCount || 0) + 1,
          updatedAt: serverTimestamp(),
        });
        await batch.commit();

        await createNotification({
          recipientId: target.uid,
          actor: follower,
          type: 'follow',
          targetId: follower.uid,
          message: `@${follower.handle} started following you`,
          messageAr: `بدأ @${follower.handle} بمتابعتك`,
        });
      }
    } else if (targetExists) {
      const batch = writeBatch(db);
      batch.delete(followRef);
      batch.update(doc(db, 'users', target.uid), {
        followersCount: Math.max(0, (target.followersCount || 0) - 1),
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'users', follower.uid), {
        followingCount: Math.max(0, (follower.followingCount || 0) - 1),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
    }
    return nextFollowing;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `follows/${followId}`);
  }
}

export async function createNotification(input: {
  recipientId: string;
  actor: UserPublic;
  type: AppNotification['type'];
  targetId?: string;
  message: string;
  messageAr?: string;
}): Promise<void> {
  const id = makeSafeId('notif');
  const path = `users/${input.recipientId}/notifications/${id}`;
  try {
    await setDoc(doc(db, 'users', input.recipientId, 'notifications', id), {
      id,
      recipientId: input.recipientId,
      actorId: input.actor.uid,
      actorHandle: input.actor.handle.slice(0, 32),
      actorName: input.actor.displayName.slice(0, 64),
      type: input.type,
      targetId: (input.targetId || '').slice(0, 128),
      message: input.message.slice(0, 240),
      ...(input.messageAr ? { messageAr: input.messageAr.slice(0, 240) } : {}),
      read: false,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listNotifications(uid: string): Promise<AppNotification[]> {
  const path = `users/${uid}/notifications`;
  try {
    const q = query(collection(db, 'users', uid, 'notifications'), orderBy('createdAt', 'desc'), limit(40));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AppNotification);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function markNotificationRead(uid: string, notifId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid, 'notifications', notifId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}/notifications/${notifId}`);
  }
}

export async function listConversations(uid: string): Promise<Conversation[]> {
  const path = 'conversations';
  try {
    const q = query(
      collection(db, 'conversations'),
      where('participantIds', 'array-contains', uid),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Conversation);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function getOrCreateConversation(me: UserPublic, other: UserPublic): Promise<Conversation> {
  const sorted = [me.uid, other.uid].sort();
  const convId = `conv_${sorted[0].slice(0, 24)}_${sorted[1].slice(0, 24)}`.replace(/[^a-zA-Z0-9_-]/g, '');
  const ref = doc(db, 'conversations', convId);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) return snap.data() as Conversation;
    const conv: Conversation = {
      id: convId,
      participantIds: sorted,
      participantHandles: sorted[0] === me.uid ? [me.handle, other.handle] : [other.handle, me.handle],
      participantNames: sorted[0] === me.uid ? [me.displayName, other.displayName] : [other.displayName, me.displayName],
      lastMessage: '',
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, conv);
    return conv;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `conversations/${convId}`);
  }
}

export async function listDirectMessages(conversationId: string): Promise<DirectMessage[]> {
  const path = `conversations/${conversationId}/messages`;
  try {
    const q = query(
      collection(db, 'conversations', conversationId, 'messages'),
      orderBy('createdAt', 'asc'),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as DirectMessage);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function sendDirectMessage(
  conversationId: string,
  sender: UserPublic,
  recipientId: string,
  text: string,
): Promise<DirectMessage> {
  const msgId = makeSafeId('msg');
  const cleanText = text.trim().slice(0, LIMITS.MESSAGE_MAX);
  const msgDoc: DirectMessage = {
    id: msgId,
    conversationId,
    senderId: sender.uid,
    text: cleanText,
    createdAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'conversations', conversationId, 'messages', msgId), msgDoc);
    batch.update(doc(db, 'conversations', conversationId), {
      lastMessage: cleanText.slice(0, 500),
      lastMessageAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    if (recipientId && recipientId !== sender.uid && !recipientId.startsWith('showcase_')) {
      await createNotification({
        recipientId,
        actor: sender,
        type: 'message',
        targetId: conversationId,
        message: `@${sender.handle}: ${cleanText.slice(0, 60)}`,
        messageAr: `@${sender.handle}: ${cleanText.slice(0, 60)}`,
      });
    }
    return msgDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `conversations/${conversationId}/messages/${msgId}`);
  }
}

export async function listUserSubscriptions(uid: string): Promise<SubscriptionRecord[]> {
  const path = 'subscriptions';
  try {
    const q = query(collection(db, 'subscriptions'), where('subscriberId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SubscriptionRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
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
  const subId = makeSafeId('sub');
  const record: SubscriptionRecord = {
    id: subId,
    subscriberId: input.subscriber.uid,
    creatorId: input.creatorId,
    tier: input.tier,
    status: 'active',
    amountUsd: input.amountUsd,
    currency: input.currency,
    providerId: input.providerId,
    providerRef: input.providerRef.slice(0, 128),
    renewsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'subscriptions', subId), record);
    // Record creator earning share (85% creator, 15% platform fee) if target creator exists in Firestore
    const creatorSnap = await getDoc(doc(db, 'users', input.creatorId));
    if (creatorSnap.exists()) {
      const earnId = makeSafeId('earn');
      const platformFee = Number((input.amountUsd * 0.15).toFixed(2));
      const net = Number((input.amountUsd - platformFee).toFixed(2));
      await setDoc(doc(db, 'creator_earnings', earnId), {
        id: earnId,
        creatorId: input.creatorId,
        payerId: input.subscriber.uid,
        source: 'subscription',
        grossAmountUsd: input.amountUsd,
        platformFeeUsd: platformFee,
        netAmountUsd: net,
        providerId: input.providerId,
        status: 'available',
        note: `${input.tier} subscription from @${input.subscriber.handle}`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return record;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `subscriptions/${subId}`);
  }
}

export async function cancelSubscription(subId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'subscriptions', subId), {
      status: 'canceled',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `subscriptions/${subId}`);
  }
}

export async function listActiveAds(): Promise<AdPlacement[]> {
  const path = 'ads';
  try {
    const q = query(collection(db, 'ads'), where('status', '==', 'active'), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AdPlacement);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function listMyAds(uid: string): Promise<AdPlacement[]> {
  const path = 'ads';
  try {
    const q = query(collection(db, 'ads'), where('advertiserId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AdPlacement);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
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
  const adDoc: AdPlacement = {
    id,
    advertiserId: input.advertiser.uid,
    advertiserName: input.advertiser.displayName.slice(0, 64),
    headline: input.headline.trim().slice(0, 120),
    ...(input.headlineAr?.trim() ? { headlineAr: input.headlineAr.trim().slice(0, 120) } : {}),
    ...(input.body?.trim() ? { body: input.body.trim().slice(0, 240) } : {}),
    ctaText: input.ctaText.trim().slice(0, 40) || 'Learn More',
    targetUrl: input.targetUrl.trim().slice(0, 512) || '#discover',
    mediaUrl: input.mediaUrl.slice(0, 512),
    placement: input.placement,
    budgetUsd: Math.max(10, Number(input.budgetUsd) || 50),
    spentUsd: 0,
    impressions: 0,
    clicks: 0,
    status: 'active',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'ads', id), adDoc);
    return adDoc;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `ads/${id}`);
  }
}

export async function toggleAdStatus(ad: AdPlacement): Promise<'active' | 'paused'> {
  const nextStatus = ad.status === 'active' ? 'paused' : 'active';
  try {
    await updateDoc(doc(db, 'ads', ad.id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
    return nextStatus;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `ads/${ad.id}`);
  }
}

export async function listCreatorEarnings(creatorId: string): Promise<CreatorEarning[]> {
  const path = 'creator_earnings';
  try {
    const q = query(
      collection(db, 'creator_earnings'),
      where('creatorId', '==', creatorId),
      orderBy('createdAt', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CreatorEarning);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function recordPayoutRequest(input: {
  creatorId: string;
  amountUsd: number;
  providerId: PaymentProviderId;
  note: string;
}): Promise<CreatorEarning> {
  const id = makeSafeId('payout');
  const entry: CreatorEarning = {
    id,
    creatorId: input.creatorId,
    source: 'payout',
    grossAmountUsd: input.amountUsd,
    platformFeeUsd: 0,
    netAmountUsd: input.amountUsd,
    providerId: input.providerId,
    status: 'pending_payout',
    note: input.note.slice(0, 200),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'creator_earnings', id), entry);
    return entry;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `creator_earnings/${id}`);
  }
}

export async function listLiveStreams(): Promise<LiveStreamSession[]> {
  const path = 'live_streams';
  try {
    const q = query(collection(db, 'live_streams'), where('status', '==', 'live'), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as LiveStreamSession);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function startLiveStream(host: UserPublic, title: string, category: string): Promise<LiveStreamSession> {
  const id = makeSafeId('live');
  const stream: LiveStreamSession = {
    id,
    hostId: host.uid,
    hostHandle: host.handle,
    hostName: host.displayName,
    title: title.trim().slice(0, 120) || 'Live Session',
    category: category.slice(0, 40) || 'music',
    status: 'live',
    viewerCount: 1,
    giftsTotalUsd: 0,
    startedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'live_streams', id), stream);
    return stream;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `live_streams/${id}`);
  }
}

export async function endLiveStream(streamId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'live_streams', streamId), {
      status: 'ended',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `live_streams/${streamId}`);
  }
}

export async function sendLiveGiftEarning(input: {
  stream: LiveStreamSession;
  sender: UserPublic;
  amountUsd: number;
  providerId: PaymentProviderId;
}): Promise<void> {
  try {
    const hostExists = (await getDoc(doc(db, 'users', input.stream.hostId))).exists();
    if (hostExists) {
      const earnId = makeSafeId('gift');
      const fee = Number((input.amountUsd * 0.15).toFixed(2));
      const net = Number((input.amountUsd - fee).toFixed(2));
      const batch = writeBatch(db);
      batch.set(doc(db, 'creator_earnings', earnId), {
        id: earnId,
        creatorId: input.stream.hostId,
        payerId: input.sender.uid,
        source: 'live_gift',
        grossAmountUsd: input.amountUsd,
        platformFeeUsd: fee,
        netAmountUsd: net,
        providerId: input.providerId,
        status: 'available',
        note: `Live gift from @${input.sender.handle}`,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (!input.stream.id.startsWith('showcase_')) {
        batch.update(doc(db, 'live_streams', input.stream.id), {
          giftsTotalUsd: (input.stream.giftsTotalUsd || 0) + input.amountUsd,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `live_streams/${input.stream.id}`);
  }
}

export async function listBlockedUsers(uid: string): Promise<{ blockedUserId: string; blockedHandle?: string }[]> {
  const path = `users/${uid}/blocked`;
  try {
    const snap = await getDocs(query(collection(db, 'users', uid, 'blocked'), limit(100)));
    return snap.docs.map((d) => d.data() as { blockedUserId: string; blockedHandle?: string });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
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
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function unblockUser(uid: string, blockedUserId: string): Promise<void> {
  const path = `users/${uid}/blocked/${blockedUserId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'blocked', blockedUserId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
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
  const docData: ReportRecord = {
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
    await setDoc(doc(db, 'reports', id), docData);
    return docData;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reports/${id}`);
  }
}

export async function listReports(uid: string, isAdminUser: boolean): Promise<ReportRecord[]> {
  const path = 'reports';
  try {
    const q = isAdminUser
      ? query(collection(db, 'reports'), orderBy('createdAt', 'desc'), limit(50))
      : query(collection(db, 'reports'), where('reporterId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ReportRecord);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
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
    if (removeTargetVideoId) {
      batch.update(doc(db, 'videos', removeTargetVideoId), {
        moderationStatus: 'removed',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reports/${reportId}`);
  }
}

export async function syncShowcaseToCloud(currentUser: UserPublic): Promise<number> {
  // Explicit user action syncing up to 9 curated showcase items (videos + ad + live) owned/attributed safely
  try {
    const batch = writeBatch(db);
    let count = 0;
    for (const vid of SHOWCASE_VIDEOS.slice(0, 5)) {
      const ref = doc(db, 'videos', vid.id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        batch.set(ref, {
          ...vid,
          creatorId: currentUser.uid,
          creatorHandle: currentUser.handle,
          creatorName: currentUser.displayName,
          creatorAvatar: vid.posterUrl,
          likesCount: 0,
          commentsCount: 0,
          sharesCount: 0,
          savesCount: 0,
          viewsCount: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        count += 1;
      }
    }
    for (const ad of SHOWCASE_ADS.slice(0, 1)) {
      const ref = doc(db, 'ads', ad.id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        batch.set(ref, {
          ...ad,
          advertiserId: currentUser.uid,
          advertiserName: currentUser.displayName,
          spentUsd: 0,
          impressions: 0,
          clicks: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        count += 1;
      }
    }
    for (const live of SHOWCASE_LIVE.slice(0, 1)) {
      const ref = doc(db, 'live_streams', live.id);
      const snap = await getDoc(ref);
      if (!snap.exists()) {
        batch.set(ref, {
          id: live.id,
          hostId: currentUser.uid,
          hostHandle: currentUser.handle,
          hostName: currentUser.displayName,
          title: live.title,
          titleAr: live.titleAr || '',
          category: live.category,
          status: 'live',
          viewerCount: 1,
          giftsTotalUsd: 0,
          startedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        count += 1;
      }
    }
    if (count > 0) await batch.commit();
    return count;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'videos');
  }
}

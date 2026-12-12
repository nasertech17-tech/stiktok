import { apiFetch, setAuthToken } from './authClient';
import {
  type AccountPrivacy,
  type AdPlacement,
  type AppLanguage,
  type AppNotification,
  type Conversation,
  type CreatorEarning,
  type DirectMessage,
  type LiveStreamSession,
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

export interface AuthSessionResponse {
  authenticated?: boolean;
  token?: string;
  user: UserPublic | null;
  privateSettings?: UserPrivate | null;
  isAdmin?: boolean;
  needsOnboarding?: boolean;
}

export async function getSessionMe(): Promise<AuthSessionResponse> {
  const res = await apiFetch<AuthSessionResponse>('/api/auth/me');
  if (res.authenticated && res.token) {
    setAuthToken(res.token);
  } else {
    setAuthToken(null);
  }
  return res;
}

export async function registerAccount(input: {
  email: string;
  password: string;
  handle?: string;
  displayName?: string;
  language: AppLanguage;
}): Promise<AuthSessionResponse> {
  const res = await apiFetch<AuthSessionResponse>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (res.token) setAuthToken(res.token);
  return res;
}

export async function loginAccount(input: {
  email: string;
  password: string;
}): Promise<AuthSessionResponse> {
  const res = await apiFetch<AuthSessionResponse>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  if (res.token) setAuthToken(res.token);
  return res;
}

export async function logoutAccount(): Promise<void> {
  await apiFetch('/api/auth/logout', { method: 'POST' });
  setAuthToken(null);
}

export async function completeOnboarding(input: {
  handle: string;
  displayName: string;
  bio: string;
  avatarUrl?: string;
  language: AppLanguage;
  interests: string[];
  isCreator: boolean;
}): Promise<{ user: UserPublic; privateSettings: UserPrivate }> {
  return apiFetch('/api/users/me/onboarding', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function getUserPublic(uid: string): Promise<UserPublic | null> {
  try {
    const res = await apiFetch<{ user: UserPublic }>(`/api/users/${encodeURIComponent(uid)}`);
    return res.user;
  } catch {
    return null;
  }
}

export async function listPublicCreators(_max = 30): Promise<UserPublic[]> {
  const res = await apiFetch<{ users: UserPublic[] }>('/api/users');
  return res.users;
}

export async function updateUserProfile(
  _uid: string,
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
): Promise<UserPublic> {
  const res = await apiFetch<{ user: UserPublic }>('/api/users/me', {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  return res.user;
}

export async function updateUserPrivateSettings(
  _uid: string,
  updates: Partial<Omit<UserPrivate, 'uid' | 'email' | 'updatedAt'>>,
): Promise<UserPrivate> {
  const res = await apiFetch<{ privateSettings: UserPrivate }>('/api/users/me/private', {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  return res.privateSettings;
}

export async function softDeleteAccount(_uid: string): Promise<void> {
  await apiFetch('/api/users/me', { method: 'DELETE' });
  setAuthToken(null);
}

export async function listPublicVideos(_max = 30): Promise<VideoPost[]> {
  const res = await apiFetch<{ videos: VideoPost[] }>('/api/videos');
  return res.videos;
}

export async function listCreatorVideos(creatorId: string, _max = 30): Promise<VideoPost[]> {
  const res = await apiFetch<{ videos: VideoPost[] }>(`/api/users/${encodeURIComponent(creatorId)}/videos`);
  return res.videos;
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
  const res = await apiFetch<{ video: VideoPost }>('/api/videos', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.video;
}

export async function listMyLikedVideoIds(): Promise<string[]> {
  const res = await apiFetch<{ likedVideoIds: string[] }>('/api/users/me/likes');
  return res.likedVideoIds;
}

export async function toggleLikeVideo(
  video: VideoPost,
  _uid: string,
  _currentlyLiked: boolean,
  _actor?: UserPublic | null,
): Promise<boolean> {
  const res = await apiFetch<{ liked: boolean }>(`/api/videos/${encodeURIComponent(video.id)}/like`, {
    method: 'POST',
  });
  return res.liked;
}

export async function listComments(videoId: string): Promise<VideoComment[]> {
  const res = await apiFetch<{ comments: VideoComment[] }>(`/api/videos/${encodeURIComponent(videoId)}/comments`);
  return res.comments;
}

export async function addComment(video: VideoPost, _user: UserPublic, text: string): Promise<VideoComment> {
  const res = await apiFetch<{ comment: VideoComment }>(`/api/videos/${encodeURIComponent(video.id)}/comments`, {
    method: 'POST',
    body: JSON.stringify({ text }),
  });
  return res.comment;
}

export async function toggleSaveVideo(
  video: VideoPost,
  _uid: string,
  _currentlySaved: boolean,
): Promise<boolean> {
  const res = await apiFetch<{ saved: boolean }>(`/api/videos/${encodeURIComponent(video.id)}/save`, {
    method: 'POST',
    body: JSON.stringify({
      creatorHandle: video.creatorHandle,
      title: video.title,
      posterUrl: video.posterUrl,
    }),
  });
  return res.saved;
}

export async function listSavedVideos(_uid: string): Promise<SavedVideoItem[]> {
  const res = await apiFetch<{ savedVideos: SavedVideoItem[] }>('/api/users/me/saved');
  return res.savedVideos;
}

export async function listFollowingIds(_uid: string): Promise<string[]> {
  const res = await apiFetch<{ followingIds: string[] }>('/api/users/me/following');
  return res.followingIds;
}

export async function toggleFollowCreator(
  _follower: UserPublic,
  target: UserPublic,
  _currentlyFollowing: boolean,
): Promise<boolean> {
  const res = await apiFetch<{ following: boolean }>(`/api/follows/${encodeURIComponent(target.uid)}`, {
    method: 'POST',
  });
  return res.following;
}

export async function listNotifications(_uid: string): Promise<AppNotification[]> {
  const res = await apiFetch<{ notifications: AppNotification[] }>('/api/notifications');
  return res.notifications;
}

export async function markNotificationRead(_uid: string, notifId: string): Promise<void> {
  await apiFetch(`/api/notifications/${encodeURIComponent(notifId)}/read`, { method: 'POST' });
}

export async function listConversations(_uid: string): Promise<Conversation[]> {
  const res = await apiFetch<{ conversations: Conversation[] }>('/api/conversations');
  return res.conversations;
}

export async function getOrCreateConversation(_me: UserPublic, other: UserPublic): Promise<Conversation> {
  const res = await apiFetch<{ conversation: Conversation }>('/api/conversations', {
    method: 'POST',
    body: JSON.stringify({
      targetUid: other.uid,
      targetHandle: other.handle,
      targetName: other.displayName,
    }),
  });
  return res.conversation;
}

export async function listDirectMessages(conversationId: string): Promise<DirectMessage[]> {
  const res = await apiFetch<{ messages: DirectMessage[] }>(
    `/api/conversations/${encodeURIComponent(conversationId)}/messages`,
  );
  return res.messages;
}

export async function sendDirectMessage(
  conversationId: string,
  _sender: UserPublic,
  _recipientId: string,
  text: string,
): Promise<DirectMessage> {
  const res = await apiFetch<{ message: DirectMessage }>(
    `/api/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify({ text }),
    },
  );
  return res.message;
}

export async function listUserSubscriptions(_uid: string): Promise<SubscriptionRecord[]> {
  const res = await apiFetch<{ subscriptions: SubscriptionRecord[] }>('/api/subscriptions');
  return res.subscriptions;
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
  const res = await apiFetch<{ subscription: SubscriptionRecord }>('/api/subscriptions', {
    method: 'POST',
    body: JSON.stringify({
      creatorId: input.creatorId,
      tier: input.tier,
      amountUsd: input.amountUsd,
      currency: input.currency,
      providerId: input.providerId,
      providerRef: input.providerRef,
    }),
  });
  return res.subscription;
}

export async function cancelSubscription(subId: string): Promise<void> {
  await apiFetch(`/api/subscriptions/${encodeURIComponent(subId)}/cancel`, { method: 'POST' });
}

export async function listActiveAds(): Promise<AdPlacement[]> {
  const res = await apiFetch<{ ads: AdPlacement[] }>('/api/ads');
  return res.ads;
}

export async function listMyAds(_uid: string): Promise<AdPlacement[]> {
  const res = await apiFetch<{ ads: AdPlacement[] }>('/api/ads/mine');
  return res.ads;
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
  const res = await apiFetch<{ ad: AdPlacement }>('/api/ads', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.ad;
}

export async function toggleAdStatus(ad: AdPlacement): Promise<'active' | 'paused'> {
  const res = await apiFetch<{ status: 'active' | 'paused' }>(`/api/ads/${encodeURIComponent(ad.id)}/toggle`, {
    method: 'POST',
  });
  return res.status;
}

export async function listCreatorEarnings(_creatorId: string): Promise<CreatorEarning[]> {
  const res = await apiFetch<{ earnings: CreatorEarning[] }>('/api/earnings');
  return res.earnings;
}

export async function recordPayoutRequest(input: {
  creatorId: string;
  amountUsd: number;
  providerId: PaymentProviderId;
  note: string;
}): Promise<CreatorEarning> {
  const res = await apiFetch<{ earning: CreatorEarning }>('/api/earnings/payout', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.earning;
}

export async function listLiveStreams(): Promise<LiveStreamSession[]> {
  const res = await apiFetch<{ streams: LiveStreamSession[] }>('/api/live');
  return res.streams;
}

export async function startLiveStream(
  _host: UserPublic,
  title: string,
  category: string,
): Promise<LiveStreamSession> {
  const res = await apiFetch<{ stream: LiveStreamSession }>('/api/live', {
    method: 'POST',
    body: JSON.stringify({ title, category }),
  });
  return res.stream;
}

export async function endLiveStream(streamId: string): Promise<void> {
  await apiFetch(`/api/live/${encodeURIComponent(streamId)}/end`, { method: 'POST' });
}

export async function sendLiveGiftEarning(input: {
  stream: LiveStreamSession;
  sender: UserPublic;
  amountUsd: number;
  providerId: PaymentProviderId;
}): Promise<void> {
  await apiFetch(`/api/live/${encodeURIComponent(input.stream.id)}/gift`, {
    method: 'POST',
    body: JSON.stringify({
      hostId: input.stream.hostId,
      amountUsd: input.amountUsd,
      providerId: input.providerId,
    }),
  });
}

export async function listBlockedUsers(_uid: string): Promise<{ blockedUserId: string; blockedHandle?: string }[]> {
  const res = await apiFetch<{ blocked: { blockedUserId: string; blockedHandle?: string }[] }>('/api/blocked');
  return res.blocked;
}

export async function blockUser(_uid: string, blockedUserId: string, blockedHandle: string): Promise<void> {
  await apiFetch(`/api/blocked/${encodeURIComponent(blockedUserId)}`, {
    method: 'POST',
    body: JSON.stringify({ blockedHandle }),
  });
}

export async function unblockUser(_uid: string, blockedUserId: string): Promise<void> {
  await apiFetch(`/api/blocked/${encodeURIComponent(blockedUserId)}`, { method: 'DELETE' });
}

export async function submitReport(input: {
  reporterId: string;
  targetType: ReportRecord['targetType'];
  targetId: string;
  reason: ReportRecord['reason'];
  details?: string;
}): Promise<ReportRecord> {
  const res = await apiFetch<{ report: ReportRecord }>('/api/reports', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  return res.report;
}

export async function listReports(_uid: string, _isAdminUser: boolean): Promise<ReportRecord[]> {
  const res = await apiFetch<{ reports: ReportRecord[] }>('/api/reports');
  return res.reports;
}

export async function moderateReport(
  reportId: string,
  status: 'reviewing' | 'resolved' | 'dismissed',
  moderatorNote: string,
  removeTargetVideoId?: string,
): Promise<void> {
  await apiFetch(`/api/reports/${encodeURIComponent(reportId)}/moderate`, {
    method: 'POST',
    body: JSON.stringify({ status, moderatorNote, removeTargetVideoId }),
  });
}

export async function syncShowcaseToCloud(_currentUser: UserPublic): Promise<number> {
  const res = await apiFetch<{ count: number }>('/api/showcase/sync', {
    method: 'POST',
    body: JSON.stringify({
      videos: SHOWCASE_VIDEOS.slice(0, 5),
      ads: SHOWCASE_ADS.slice(0, 1),
      streams: SHOWCASE_LIVE.slice(0, 1),
    }),
  });
  return res.count;
}

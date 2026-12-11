export type AppLanguage = 'en' | 'ar';

export type PaymentProviderId =
  | 'stripe'
  | 'moyasar'
  | 'hyperpay'
  | 'paytabs'
  | 'custom_webhook'
  | 'sandbox';

export type VideoCategory =
  | 'dance'
  | 'music'
  | 'culinary'
  | 'travel'
  | 'art'
  | 'tech'
  | 'comedy';

export type VideoFilterStyle = 'none' | 'neon' | 'cinema' | 'noir' | 'vivid';
export type AccountPrivacy = 'public' | 'followers' | 'private';
export type MessagePermission = 'everyone' | 'followers' | 'none';
export type SubscriptionTier = 'pro_viewer' | 'creator_club' | 'vip_tier';

export const LIMITS = {
  HANDLE_MIN: 2,
  HANDLE_MAX: 32,
  DISPLAY_NAME_MAX: 64,
  BIO_MAX: 240,
  TITLE_MAX: 140,
  DESC_MAX: 400,
  HASHTAGS_MAX: 10,
  COMMENT_MAX: 500,
  MESSAGE_MAX: 1000,
  OVERLAY_MAX: 80,
  REPORT_DETAILS_MAX: 400,
} as const;

export interface UserPublic {
  uid: string;
  handle: string;
  displayName: string;
  displayNameAr?: string;
  bio?: string;
  bioAr?: string;
  avatarUrl?: string;
  isVerified: boolean;
  isCreator: boolean;
  followersCount: number;
  followingCount: number;
  likesCount: number;
  videosCount: number;
  language: AppLanguage;
  interests?: string[];
  privacy: AccountPrivacy;
  allowMessages: MessagePermission;
  isDeleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPrivate {
  uid: string;
  email: string;
  preferredPaymentProvider: PaymentProviderId;
  payoutMethodLabel?: string;
  notifyLikes: boolean;
  notifyComments: boolean;
  notifyFollows: boolean;
  notifyMessages: boolean;
  notifyLive: boolean;
  updatedAt?: unknown;
}

export interface VideoPost {
  id: string;
  creatorId: string;
  creatorHandle: string;
  creatorName: string;
  creatorAvatar?: string;
  title: string;
  titleAr?: string;
  description?: string;
  descriptionAr?: string;
  hashtags?: string[];
  category: VideoCategory;
  musicTitle?: string;
  videoUrl?: string;
  posterUrl: string;
  filterStyle?: VideoFilterStyle;
  trimStart?: number;
  trimEnd?: number;
  textOverlay?: string;
  durationSec?: number;
  visibility: AccountPrivacy;
  isMonetized?: boolean;
  moderationStatus: 'active' | 'flagged' | 'removed';
  likesCount: number;
  commentsCount: number;
  sharesCount: number;
  savesCount: number;
  viewsCount: number;
  isShowcase?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface VideoComment {
  id: string;
  videoId: string;
  userId: string;
  userHandle: string;
  userName: string;
  userAvatar?: string;
  text: string;
  createdAt?: unknown;
}

export interface SavedVideoItem {
  videoId: string;
  userId: string;
  creatorHandle: string;
  title: string;
  posterUrl: string;
  savedAt?: unknown;
}

export interface AppNotification {
  id: string;
  recipientId: string;
  actorId: string;
  actorHandle?: string;
  actorName?: string;
  type: 'like' | 'comment' | 'follow' | 'message' | 'live' | 'subscription' | 'gift' | 'system';
  targetId?: string;
  message: string;
  messageAr?: string;
  read: boolean;
  createdAt?: unknown;
}

export interface Conversation {
  id: string;
  participantIds: string[];
  participantHandles?: string[];
  participantNames?: string[];
  lastMessage: string;
  lastMessageAt?: unknown;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DirectMessage {
  id: string;
  conversationId: string;
  senderId: string;
  text: string;
  createdAt?: unknown;
}

export interface SubscriptionRecord {
  id: string;
  subscriberId: string;
  creatorId: string;
  tier: SubscriptionTier;
  status: 'active' | 'canceled' | 'past_due';
  amountUsd: number;
  currency: string;
  providerId: PaymentProviderId;
  providerRef?: string;
  renewsAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AdPlacement {
  id: string;
  advertiserId: string;
  advertiserName: string;
  headline: string;
  headlineAr?: string;
  body?: string;
  bodyAr?: string;
  ctaText: string;
  ctaTextAr?: string;
  targetUrl: string;
  mediaUrl: string;
  placement: 'in_feed' | 'discover_banner' | 'live_sponsor';
  budgetUsd: number;
  spentUsd: number;
  impressions: number;
  clicks: number;
  status: 'active' | 'paused' | 'pending_review';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface CreatorEarning {
  id: string;
  creatorId: string;
  payerId?: string;
  source: 'ad_revenue' | 'subscription' | 'live_gift' | 'payout';
  grossAmountUsd: number;
  platformFeeUsd: number;
  netAmountUsd: number;
  providerId: PaymentProviderId;
  status: 'available' | 'pending_payout' | 'paid';
  note?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface LiveStreamSession {
  id: string;
  hostId: string;
  hostHandle: string;
  hostName: string;
  title: string;
  titleAr?: string;
  category: string;
  status: 'live' | 'ended';
  viewerCount: number;
  giftsTotalUsd: number;
  startedAt?: unknown;
  updatedAt?: unknown;
  posterUrl?: string;
}

export interface ReportRecord {
  id: string;
  reporterId: string;
  targetType: 'video' | 'comment' | 'user' | 'live';
  targetId: string;
  reason: 'spam' | 'harassment' | 'copyright' | 'misleading' | 'safety';
  details?: string;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  moderatorNote?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentProviderInfo {
  id: PaymentProviderId;
  name: string;
  nameAr: string;
  regions: string[];
  currencies: string[];
  configured: boolean;
  mode: 'live' | 'sandbox';
  envVar: string;
}

export type NavTab =
  | 'feed'
  | 'discover'
  | 'create'
  | 'live'
  | 'inbox'
  | 'studio'
  | 'profile'
  | 'settings';

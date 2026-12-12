import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  AccountPrivacy,
  AdPlacement,
  AppLanguage,
  AppNotification,
  Conversation,
  CreatorEarning,
  DirectMessage,
  LiveStreamSession,
  MessagePermission,
  PaymentProviderId,
  ReportRecord,
  SavedVideoItem,
  SubscriptionRecord,
  SubscriptionTier,
  UserPrivate,
  UserPublic,
  VideoCategory,
  VideoComment,
  VideoFilterStyle,
  VideoPost,
} from './src/types/stiktok';

const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const SESSION_COOKIE_NAME = 'stiktok_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface StoredUserAccount extends UserPublic {
  email: string;
  passwordHash: string;
  passwordSalt: string;
  role: 'user' | 'admin';
  onboardingCompleted: boolean;
}

interface StoredFollow {
  followerId: string;
  targetId: string;
  createdAt: string;
}

interface StoredBlockedEntry {
  blockedUserId: string;
  blockedHandle: string;
  createdAt: string;
}

interface StiktokDatabase {
  users: StoredUserAccount[];
  usersPrivate: UserPrivate[];
  videos: VideoPost[];
  videoLikes: Record<string, string[]>; // videoId -> array of userIds
  videoComments: Record<string, VideoComment[]>;
  savedVideos: Record<string, SavedVideoItem[]>; // uid -> SavedVideoItem[]
  follows: StoredFollow[];
  notifications: Record<string, AppNotification[]>; // recipientId -> notifications
  conversations: Conversation[];
  messages: Record<string, DirectMessage[]>; // conversationId -> DirectMessage[]
  subscriptions: SubscriptionRecord[];
  ads: AdPlacement[];
  creatorEarnings: CreatorEarning[];
  liveStreams: LiveStreamSession[];
  blocked: Record<string, StoredBlockedEntry[]>; // uid -> blocked entries
  reports: ReportRecord[];
}

const dataDir = path.resolve(process.cwd(), 'data');
const dbFilePath = path.resolve(dataDir, 'stiktok-db.json');
const uploadsDir = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(uploadsDir, { recursive: true });

function createEmptyDb(): StiktokDatabase {
  return {
    users: [],
    usersPrivate: [],
    videos: [],
    videoLikes: {},
    videoComments: {},
    savedVideos: {},
    follows: [],
    notifications: {},
    conversations: [],
    messages: {},
    subscriptions: [],
    ads: [],
    creatorEarnings: [],
    liveStreams: [],
    blocked: {},
    reports: [],
  };
}

function loadDatabase(): StiktokDatabase {
  const fallback = createEmptyDb();
  try {
    if (!fs.existsSync(dbFilePath)) return fallback;
    const raw = fs.readFileSync(dbFilePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StiktokDatabase>;
    return {
      ...fallback,
      ...parsed,
    };
  } catch (err) {
    console.warn('Could not read stiktok-db.json, initializing fresh store:', err);
    return fallback;
  }
}

const db: StiktokDatabase = loadDatabase();
let writeChain: Promise<void> = Promise.resolve();

function persistDatabase(): Promise<void> {
  const snapshot = JSON.stringify(db, null, 2);
  const tmpPath = path.resolve(dataDir, `stiktok-db.${crypto.randomBytes(4).toString('hex')}.tmp`);
  writeChain = writeChain
    .then(async () => {
      await fs.promises.writeFile(tmpPath, snapshot, 'utf8');
      await fs.promises.rename(tmpPath, dbFilePath);
    })
    .catch((err) => {
      console.error('Failed to persist database:', err);
    });
  return writeChain;
}

function hashPassword(password: string, salt?: string): { salt: string; hash: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { salt: actualSalt, hash: derived };
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

function signSessionToken(uid: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid, exp: Date.now() + SESSION_TTL_MS }),
    'utf8',
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string | undefined): { uid: string } | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      exp?: number;
    };
    if (!parsed.uid || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    return { uid: parsed.uid };
  } catch {
    return null;
  }
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function setSessionCookie(res: Response, token: string): void {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
    maxAge: SESSION_TTL_MS,
  });
}

function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

function toPublicUser(user: StoredUserAccount): UserPublic {
  return {
    uid: user.uid,
    handle: user.handle,
    displayName: user.displayName,
    ...(user.displayNameAr ? { displayNameAr: user.displayNameAr } : {}),
    ...(user.bio ? { bio: user.bio } : {}),
    ...(user.bioAr ? { bioAr: user.bioAr } : {}),
    ...(user.avatarUrl ? { avatarUrl: user.avatarUrl } : {}),
    isVerified: user.isVerified,
    isCreator: user.isCreator,
    followersCount: user.followersCount,
    followingCount: user.followingCount,
    likesCount: user.likesCount,
    videosCount: user.videosCount,
    language: user.language,
    interests: user.interests || [],
    privacy: user.privacy,
    allowMessages: user.allowMessages,
    isDeleted: user.isDeleted,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function sanitizeHandle(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_.]/g, '');
  if (cleaned.length >= 2) return cleaned.slice(0, 32);
  return `creator_${crypto.randomBytes(3).toString('hex')}`;
}

function makeSafeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function authenticateRequest(req: Request): {
  user: StoredUserAccount;
  token: string;
  viaBearer: boolean;
} | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const verified = verifySessionToken(token);
    if (verified) {
      const user = db.users.find((u) => u.uid === verified.uid && !u.isDeleted);
      if (user) return { user, token, viaBearer: true };
    }
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    const verified = verifySessionToken(cookieToken);
    if (verified) {
      const user = db.users.find((u) => u.uid === verified.uid && !u.isDeleted);
      if (user) return { user, token: cookieToken, viaBearer: false };
    }
  }
  return null;
}

function isSameOriginOrCustomHeader(req: Request): boolean {
  if (req.headers['x-requested-with'] === 'Stiktok') return true;
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
  if (origin && host) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

interface AuthedRequest extends Request {
  authUser?: StoredUserAccount;
  authToken?: string;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const result = authenticateRequest(req);
  if (!result) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());
  if (isMutation && !result.viaBearer && !isSameOriginOrCustomHeader(req)) {
    res.status(403).json({ error: 'Forbidden CSRF validation.' });
    return;
  }
  req.authUser = result.user;
  req.authToken = result.token;
  next();
}

function pushNotification(input: {
  recipientId: string;
  actor: StoredUserAccount;
  type: AppNotification['type'];
  targetId?: string;
  message: string;
  messageAr?: string;
}): void {
  const recipientExists = db.users.some((u) => u.uid === input.recipientId && !u.isDeleted);
  if (!recipientExists || input.recipientId === input.actor.uid) return;
  const list = db.notifications[input.recipientId] || [];
  list.unshift({
    id: makeSafeId('notif'),
    recipientId: input.recipientId,
    actorId: input.actor.uid,
    actorHandle: input.actor.handle.slice(0, 32),
    actorName: input.actor.displayName.slice(0, 64),
    type: input.type,
    targetId: (input.targetId || '').slice(0, 128),
    message: input.message.slice(0, 240),
    ...(input.messageAr ? { messageAr: input.messageAr.slice(0, 240) } : {}),
    read: false,
    createdAt: new Date().toISOString(),
  });
  db.notifications[input.recipientId] = list.slice(0, 80);
}

type PaymentProviderDescriptor = {
  id: PaymentProviderId;
  name: string;
  nameAr: string;
  regions: string[];
  currencies: string[];
  configured: boolean;
  mode: 'live' | 'sandbox';
};

function getPaymentProviders(): PaymentProviderDescriptor[] {
  return [
    {
      id: 'stripe',
      name: 'Stripe',
      nameAr: 'سترايب (Stripe)',
      regions: ['Global', 'US', 'EU', 'UK', 'UAE'],
      currencies: ['USD', 'EUR', 'GBP', 'AED'],
      configured: true,
      mode: 'sandbox',
    },
    {
      id: 'moyasar',
      name: 'Moyasar',
      nameAr: 'ميسر (Moyasar)',
      regions: ['Saudi Arabia', 'GCC'],
      currencies: ['SAR', 'USD', 'AED'],
      configured: true,
      mode: 'sandbox',
    },
    {
      id: 'hyperpay',
      name: 'HyperPay',
      nameAr: 'هايبرباي (HyperPay)',
      regions: ['MENA', 'Saudi Arabia', 'UAE', 'Egypt', 'Jordan'],
      currencies: ['SAR', 'AED', 'EGP', 'USD'],
      configured: true,
      mode: 'sandbox',
    },
    {
      id: 'paytabs',
      name: 'PayTabs',
      nameAr: 'باي تابس (PayTabs)',
      regions: ['MENA', 'GCC', 'Egypt'],
      currencies: ['SAR', 'AED', 'EGP', 'USD'],
      configured: true,
      mode: 'sandbox',
    },
    {
      id: 'custom_webhook',
      name: 'Custom Provider Adapter',
      nameAr: 'مزود دفع مخصص',
      regions: ['Custom'],
      currencies: ['USD', 'SAR', 'AED', 'EUR'],
      configured: true,
      mode: 'sandbox',
    },
    {
      id: 'sandbox',
      name: 'Stiktok Sandbox Adapter',
      nameAr: 'محول الاختبار المحلي',
      regions: ['Preview'],
      currencies: ['USD', 'SAR'],
      configured: true,
      mode: 'sandbox',
    },
  ];
}

const MIME_TO_EXT: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const EXT_TO_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'stiktok', timestamp: new Date().toISOString() });
  });

  // Upload short video or thumbnail media safely to confined uploads directory
  app.post(
    '/api/media/upload',
    requireAuth,
    express.raw({
      type: ['video/mp4', 'video/webm', 'video/quicktime', 'image/jpeg', 'image/png', 'image/webp'],
      limit: '25mb',
    }),
    async (req: AuthedRequest, res) => {
      const contentType = (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      const ext = MIME_TO_EXT[contentType];
      if (!ext) {
        res.status(400).json({ error: 'Unsupported media format.' });
        return;
      }
      const body = req.body as Buffer;
      if (!Buffer.isBuffer(body) || body.length === 0 || body.length > 25 * 1024 * 1024) {
        res.status(400).json({ error: 'Invalid media payload size.' });
        return;
      }
      const filename = `${crypto.randomUUID()}${ext}`;
      const targetPath = path.resolve(uploadsDir, filename);
      if (!targetPath.startsWith(uploadsDir + path.sep)) {
        res.status(400).json({ error: 'Invalid file path.' });
        return;
      }
      await fs.promises.writeFile(targetPath, body);
      res.status(201).json({
        url: `/api/media/${filename}`,
        filename,
        size: body.length,
        contentType,
      });
    },
  );

  // Serve uploaded media with strict filename validation & path confinement
  app.get('/api/media/:filename', (req, res) => {
    const filename = req.params.filename;
    if (!/^[a-f0-9-]+\.(mp4|webm|mov|jpg|png|webp)$/i.test(filename)) {
      res.status(400).json({ error: 'Invalid filename.' });
      return;
    }
    const targetPath = path.resolve(uploadsDir, filename);
    if (!targetPath.startsWith(uploadsDir + path.sep) || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'Media not found.' });
      return;
    }
    const ext = path.extname(filename).toLowerCase();
    res.setHeader('Content-Type', EXT_TO_MIME[ext] || 'application/octet-stream');
    res.setHeader('Accept-Ranges', 'bytes');
    res.sendFile(targetPath);
  });

  app.use(express.json({ limit: '1mb' }));

  // ================= AUTHENTICATION =================

  app.post('/api/auth/register', async (req, res) => {
    const { email, password, handle, displayName, language } = req.body as {
      email?: string;
      password?: string;
      handle?: string;
      displayName?: string;
      language?: AppLanguage;
    };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase().slice(0, 256) : '';
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters.' });
      return;
    }
    const existing = db.users.find((u) => u.email === cleanEmail && !u.isDeleted);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const uid = makeSafeId('usr');
    const now = new Date().toISOString();
    const { salt, hash } = hashPassword(password);
    const isFirstUser = db.users.filter((u) => !u.isDeleted).length === 0;
    const baseHandle = sanitizeHandle(handle || cleanEmail.split('@')[0] || 'creator');
    const handleTaken = db.users.some((u) => u.handle === baseHandle && !u.isDeleted);
    const finalHandle = handleTaken ? `${baseHandle.slice(0, 24)}_${crypto.randomBytes(2).toString('hex')}` : baseHandle;

    const newUser: StoredUserAccount = {
      uid,
      email: cleanEmail,
      passwordHash: hash,
      passwordSalt: salt,
      role: isFirstUser ? 'admin' : 'user',
      onboardingCompleted: false,
      handle: finalHandle,
      displayName: (typeof displayName === 'string' && displayName.trim() ? displayName.trim() : finalHandle).slice(0, 64),
      bio: '',
      avatarUrl: '/src/assets/images/video_poster_dance_1797029246350.jpg',
      isVerified: isFirstUser,
      isCreator: true,
      followersCount: 0,
      followingCount: 0,
      likesCount: 0,
      videosCount: 0,
      language: language === 'ar' ? 'ar' : 'en',
      interests: ['music', 'art', 'travel'],
      privacy: 'public',
      allowMessages: 'everyone',
      isDeleted: false,
      createdAt: now,
      updatedAt: now,
    };

    const privateSettings: UserPrivate = {
      uid,
      email: cleanEmail,
      preferredPaymentProvider: 'sandbox',
      payoutMethodLabel: '',
      notifyLikes: true,
      notifyComments: true,
      notifyFollows: true,
      notifyMessages: true,
      notifyLive: true,
      updatedAt: now,
    };

    db.users.push(newUser);
    db.usersPrivate.push(privateSettings);
    await persistDatabase();

    const token = signSessionToken(uid);
    setSessionCookie(res, token);
    res.status(201).json({
      token,
      user: toPublicUser(newUser),
      privateSettings,
      isAdmin: newUser.role === 'admin',
      needsOnboarding: true,
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || typeof password !== 'string' || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }
    const account = db.users.find((u) => u.email === cleanEmail && !u.isDeleted);
    if (!account || !verifyPassword(password, account.passwordSalt, account.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const privateSettings = db.usersPrivate.find((p) => p.uid === account.uid) || null;
    const token = signSessionToken(account.uid);
    setSessionCookie(res, token);
    res.json({
      token,
      user: toPublicUser(account),
      privateSettings,
      isAdmin: account.role === 'admin',
      needsOnboarding: !account.onboardingCompleted,
    });
  });

  app.post('/api/auth/logout', (_req, res) => {
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', (req, res) => {
    const authResult = authenticateRequest(req);
    if (!authResult) {
      res.json({ authenticated: false, user: null });
      return;
    }
    const { user, token } = authResult;
    const privateSettings = db.usersPrivate.find((p) => p.uid === user.uid) || null;
    res.json({
      authenticated: true,
      token,
      user: toPublicUser(user),
      privateSettings,
      isAdmin: user.role === 'admin',
      needsOnboarding: !user.onboardingCompleted,
    });
  });

  // ================= USERS & SETTINGS =================

  app.get('/api/users', (_req, res) => {
    const list = db.users.filter((u) => !u.isDeleted).slice(0, 50).map(toPublicUser);
    res.json({ users: list });
  });

  app.get('/api/users/:uid', (req, res) => {
    const user = db.users.find((u) => u.uid === req.params.uid && !u.isDeleted);
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    res.json({ user: toPublicUser(user) });
  });

  app.post('/api/users/me/onboarding', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const body = req.body as {
      handle?: string;
      displayName?: string;
      bio?: string;
      avatarUrl?: string;
      language?: AppLanguage;
      interests?: string[];
      isCreator?: boolean;
    };
    const nextHandle = body.handle ? sanitizeHandle(body.handle) : user.handle;
    const handleConflict = db.users.some(
      (u) => u.uid !== user.uid && !u.isDeleted && u.handle === nextHandle,
    );
    user.handle = handleConflict ? `${nextHandle.slice(0, 24)}_${crypto.randomBytes(2).toString('hex')}` : nextHandle;
    user.displayName =
      typeof body.displayName === 'string' && body.displayName.trim()
        ? body.displayName.trim().slice(0, 64)
        : user.displayName;
    user.bio = typeof body.bio === 'string' ? body.bio.trim().slice(0, 240) : user.bio || '';
    if (typeof body.avatarUrl === 'string' && body.avatarUrl.trim()) {
      user.avatarUrl = body.avatarUrl.trim().slice(0, 512);
    }
    if (body.language === 'ar' || body.language === 'en') {
      user.language = body.language;
    }
    if (Array.isArray(body.interests)) {
      user.interests = body.interests.slice(0, 10).map((i) => String(i).slice(0, 32));
    }
    if (typeof body.isCreator === 'boolean') {
      user.isCreator = body.isCreator;
    }
    user.onboardingCompleted = true;
    user.updatedAt = new Date().toISOString();

    let priv = db.usersPrivate.find((p) => p.uid === user.uid);
    if (!priv) {
      priv = {
        uid: user.uid,
        email: user.email,
        preferredPaymentProvider: 'sandbox',
        payoutMethodLabel: '',
        notifyLikes: true,
        notifyComments: true,
        notifyFollows: true,
        notifyMessages: true,
        notifyLive: true,
        updatedAt: user.updatedAt,
      };
      db.usersPrivate.push(priv);
    }

    await persistDatabase();
    res.json({
      user: toPublicUser(user),
      privateSettings: priv,
    });
  });

  app.patch('/api/users/me', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const updates = req.body as Partial<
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
    >;
    if (updates.handle !== undefined) {
      const candidate = sanitizeHandle(updates.handle);
      const conflict = db.users.some((u) => u.uid !== user.uid && !u.isDeleted && u.handle === candidate);
      if (!conflict) user.handle = candidate;
    }
    if (updates.displayName !== undefined) {
      user.displayName = updates.displayName.trim().slice(0, 64) || 'Creator';
    }
    if (updates.displayNameAr !== undefined) user.displayNameAr = updates.displayNameAr.trim().slice(0, 64);
    if (updates.bio !== undefined) user.bio = updates.bio.trim().slice(0, 240);
    if (updates.bioAr !== undefined) user.bioAr = updates.bioAr.trim().slice(0, 240);
    if (updates.avatarUrl !== undefined) user.avatarUrl = updates.avatarUrl.slice(0, 512);
    if (updates.isCreator !== undefined) user.isCreator = Boolean(updates.isCreator);
    if (updates.language === 'en' || updates.language === 'ar') user.language = updates.language;
    if (Array.isArray(updates.interests)) {
      user.interests = updates.interests.slice(0, 10).map((i) => String(i).slice(0, 32));
    }
    if (updates.privacy === 'public' || updates.privacy === 'followers' || updates.privacy === 'private') {
      user.privacy = updates.privacy;
    }
    if (updates.allowMessages === 'everyone' || updates.allowMessages === 'followers' || updates.allowMessages === 'none') {
      user.allowMessages = updates.allowMessages;
    }
    user.updatedAt = new Date().toISOString();
    await persistDatabase();
    res.json({ user: toPublicUser(user) });
  });

  app.patch('/api/users/me/private', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    let priv = db.usersPrivate.find((p) => p.uid === user.uid);
    if (!priv) {
      priv = {
        uid: user.uid,
        email: user.email,
        preferredPaymentProvider: 'sandbox',
        payoutMethodLabel: '',
        notifyLikes: true,
        notifyComments: true,
        notifyFollows: true,
        notifyMessages: true,
        notifyLive: true,
        updatedAt: new Date().toISOString(),
      };
      db.usersPrivate.push(priv);
    }
    const updates = req.body as Partial<Omit<UserPrivate, 'uid' | 'email' | 'updatedAt'>>;
    if (updates.preferredPaymentProvider !== undefined) {
      priv.preferredPaymentProvider = updates.preferredPaymentProvider;
    }
    if (updates.payoutMethodLabel !== undefined) {
      priv.payoutMethodLabel = String(updates.payoutMethodLabel).slice(0, 120);
    }
    if (typeof updates.notifyLikes === 'boolean') priv.notifyLikes = updates.notifyLikes;
    if (typeof updates.notifyComments === 'boolean') priv.notifyComments = updates.notifyComments;
    if (typeof updates.notifyFollows === 'boolean') priv.notifyFollows = updates.notifyFollows;
    if (typeof updates.notifyMessages === 'boolean') priv.notifyMessages = updates.notifyMessages;
    if (typeof updates.notifyLive === 'boolean') priv.notifyLive = updates.notifyLive;
    priv.updatedAt = new Date().toISOString();
    await persistDatabase();
    res.json({ privateSettings: priv });
  });

  app.delete('/api/users/me', requireAuth, async (req: AuthedRequest, res) => {
    const user = req.authUser!;
    user.isDeleted = true;
    user.privacy = 'private' as AccountPrivacy;
    user.allowMessages = 'none' as MessagePermission;
    user.bio = '';
    user.bioAr = '';
    user.updatedAt = new Date().toISOString();
    db.usersPrivate = db.usersPrivate.filter((p) => p.uid !== user.uid);
    await persistDatabase();
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  // ================= VIDEOS & INTERACTIONS =================

  app.get('/api/videos', (_req, res) => {
    const videos = db.videos
      .filter((v) => v.visibility === 'public' && v.moderationStatus === 'active')
      .slice(0, 50);
    res.json({ videos });
  });

  app.get('/api/users/:uid/videos', (req, res) => {
    const authResult = authenticateRequest(req);
    const isSelf = authResult?.user.uid === req.params.uid;
    const videos = db.videos.filter(
      (v) =>
        v.creatorId === req.params.uid &&
        (isSelf || (v.visibility === 'public' && v.moderationStatus === 'active')),
    );
    res.json({ videos });
  });

  app.post('/api/videos', requireAuth, async (req: AuthedRequest, res) => {
    const creator = req.authUser!;
    const body = req.body as {
      title?: string;
      titleAr?: string;
      description?: string;
      hashtags?: string[];
      category?: VideoCategory;
      musicTitle?: string;
      videoUrl?: string;
      posterUrl?: string;
      filterStyle?: VideoFilterStyle;
      trimStart?: number;
      trimEnd?: number;
      textOverlay?: string;
      durationSec?: number;
      visibility?: AccountPrivacy;
      isMonetized?: boolean;
    };
    const now = new Date().toISOString();
    const id = makeSafeId('vid');
    const video: VideoPost = {
      id,
      creatorId: creator.uid,
      creatorHandle: creator.handle.slice(0, 32),
      creatorName: creator.displayName.slice(0, 64),
      creatorAvatar: (creator.avatarUrl || '').slice(0, 512),
      title: (body.title?.trim() || 'Untitled Clip').slice(0, 140),
      ...(body.titleAr?.trim() ? { titleAr: body.titleAr.trim().slice(0, 140) } : {}),
      ...(body.description?.trim() ? { description: body.description.trim().slice(0, 400) } : {}),
      hashtags: (Array.isArray(body.hashtags) ? body.hashtags : [])
        .slice(0, 10)
        .map((h) => String(h).replace(/^#/, '').slice(0, 30)),
      category: body.category || 'music',
      musicTitle: (body.musicTitle?.trim() || 'Original Sound').slice(0, 100),
      ...(body.videoUrl ? { videoUrl: String(body.videoUrl).slice(0, 512) } : {}),
      posterUrl: String(body.posterUrl || '/src/assets/images/video_poster_dance_1797029246350.jpg').slice(0, 512),
      filterStyle: body.filterStyle || 'none',
      trimStart: Math.max(0, Number(body.trimStart) || 0),
      trimEnd: Math.max(1, Number(body.trimEnd) || 15),
      ...(body.textOverlay?.trim() ? { textOverlay: body.textOverlay.trim().slice(0, 80) } : {}),
      durationSec: Math.min(600, Math.max(1, Math.round(Number(body.durationSec) || 15))),
      visibility: body.visibility === 'followers' || body.visibility === 'private' ? body.visibility : 'public',
      isMonetized: Boolean(body.isMonetized),
      moderationStatus: 'active',
      likesCount: 0,
      commentsCount: 0,
      sharesCount: 0,
      savesCount: 0,
      viewsCount: 0,
      createdAt: now,
      updatedAt: now,
    };

    db.videos.unshift(video);
    creator.videosCount = (creator.videosCount || 0) + 1;
    creator.updatedAt = now;
    await persistDatabase();
    res.status(201).json({ video });
  });

  app.get('/api/users/me/likes', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.authUser!.uid;
    const likedVideoIds = Object.entries(db.videoLikes)
      .filter(([, users]) => users.includes(uid))
      .map(([videoId]) => videoId);
    res.json({ likedVideoIds });
  });

  app.post('/api/videos/:id/like', requireAuth, async (req: AuthedRequest, res) => {
    const actor = req.authUser!;
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    const likes = db.videoLikes[video.id] || [];
    const idx = likes.indexOf(actor.uid);
    const nextLiked = idx === -1;
    if (nextLiked) {
      likes.push(actor.uid);
    } else {
      likes.splice(idx, 1);
    }
    db.videoLikes[video.id] = likes;
    video.likesCount = likes.length;
    video.updatedAt = new Date().toISOString();

    if (nextLiked) {
      pushNotification({
        recipientId: video.creatorId,
        actor,
        type: 'like',
        targetId: video.id,
        message: `@${actor.handle} liked your video "${video.title.slice(0, 40)}"`,
        messageAr: `أعجب @${actor.handle} بفيديوك "${video.titleAr || video.title.slice(0, 40)}"`,
      });
    }
    await persistDatabase();
    res.json({ liked: nextLiked, likesCount: video.likesCount });
  });

  app.get('/api/videos/:id/comments', (req, res) => {
    const comments = (db.videoComments[req.params.id] || []).slice(0, 50);
    res.json({ comments });
  });

  app.post('/api/videos/:id/comments', requireAuth, async (req: AuthedRequest, res) => {
    const actor = req.authUser!;
    const video = db.videos.find((v) => v.id === req.params.id);
    if (!video) {
      res.status(404).json({ error: 'Video not found.' });
      return;
    }
    const rawText = (req.body as { text?: string }).text;
    const cleanText = typeof rawText === 'string' ? rawText.trim().slice(0, 500) : '';
    if (!cleanText) {
      res.status(400).json({ error: 'Comment text is required.' });
      return;
    }
    const comment: VideoComment = {
      id: makeSafeId('cmt'),
      videoId: video.id,
      userId: actor.uid,
      userHandle: actor.handle,
      userName: actor.displayName,
      userAvatar: actor.avatarUrl || '',
      text: cleanText,
      createdAt: new Date().toISOString(),
    };
    const list = db.videoComments[video.id] || [];
    list.unshift(comment);
    db.videoComments[video.id] = list;
    video.commentsCount = list.length;
    video.updatedAt = new Date().toISOString();

    pushNotification({
      recipientId: video.creatorId,
      actor,
      type: 'comment',
      targetId: video.id,
      message: `@${actor.handle} commented: "${cleanText.slice(0, 60)}"`,
      messageAr: `علّق @${actor.handle}: "${cleanText.slice(0, 60)}"`,
    });

    await persistDatabase();
    res.status(201).json({ comment });
  });

  app.get('/api/users/me/saved', requireAuth, (req: AuthedRequest, res) => {
    const saved = db.savedVideos[req.authUser!.uid] || [];
    res.json({ savedVideos: saved });
  });

  app.post('/api/videos/:id/save', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.authUser!.uid;
    const videoId = req.params.id;
    const body = req.body as { creatorHandle?: string; title?: string; posterUrl?: string };
    const cloudVideo = db.videos.find((v) => v.id === videoId);
    const list = db.savedVideos[uid] || [];
    const existingIdx = list.findIndex((s) => s.videoId === videoId);
    const nextSaved = existingIdx === -1;

    if (nextSaved) {
      list.unshift({
        videoId,
        userId: uid,
        creatorHandle: (cloudVideo?.creatorHandle || body.creatorHandle || 'creator').slice(0, 32),
        title: (cloudVideo?.title || body.title || 'Saved Video').slice(0, 140),
        posterUrl: (cloudVideo?.posterUrl || body.posterUrl || '/src/assets/images/video_poster_dance_1797029246350.jpg').slice(0, 512),
        savedAt: new Date().toISOString(),
      });
    } else {
      list.splice(existingIdx, 1);
    }
    db.savedVideos[uid] = list;
    if (cloudVideo) {
      cloudVideo.savesCount = Math.max(0, (cloudVideo.savesCount || 0) + (nextSaved ? 1 : -1));
      cloudVideo.updatedAt = new Date().toISOString();
    }
    await persistDatabase();
    res.json({ saved: nextSaved });
  });

  // ================= FOLLOWS =================

  app.get('/api/users/me/following', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.authUser!.uid;
    const followingIds = db.follows.filter((f) => f.followerId === uid).map((f) => f.targetId);
    res.json({ followingIds });
  });

  app.post('/api/follows/:targetId', requireAuth, async (req: AuthedRequest, res) => {
    const follower = req.authUser!;
    const targetId = req.params.targetId;
    if (targetId === follower.uid) {
      res.status(400).json({ error: 'Cannot follow yourself.' });
      return;
    }
    const existingIdx = db.follows.findIndex(
      (f) => f.followerId === follower.uid && f.targetId === targetId,
    );
    const nextFollowing = existingIdx === -1;
    const targetUser = db.users.find((u) => u.uid === targetId && !u.isDeleted);

    if (nextFollowing) {
      db.follows.push({
        followerId: follower.uid,
        targetId,
        createdAt: new Date().toISOString(),
      });
      follower.followingCount = (follower.followingCount || 0) + 1;
      if (targetUser) {
        targetUser.followersCount = (targetUser.followersCount || 0) + 1;
        pushNotification({
          recipientId: targetUser.uid,
          actor: follower,
          type: 'follow',
          targetId: follower.uid,
          message: `@${follower.handle} started following you`,
          messageAr: `بدأ @${follower.handle} بمتابعتك`,
        });
      }
    } else {
      db.follows.splice(existingIdx, 1);
      follower.followingCount = Math.max(0, (follower.followingCount || 0) - 1);
      if (targetUser) {
        targetUser.followersCount = Math.max(0, (targetUser.followersCount || 0) - 1);
      }
    }
    await persistDatabase();
    res.json({ following: nextFollowing });
  });

  // ================= NOTIFICATIONS & DIRECT MESSAGES =================

  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
    const list = (db.notifications[req.authUser!.uid] || []).slice(0, 40);
    res.json({ notifications: list });
  });

  app.post('/api/notifications/:id/read', requireAuth, async (req: AuthedRequest, res) => {
    const list = db.notifications[req.authUser!.uid] || [];
    const target = list.find((n) => n.id === req.params.id);
    if (target) {
      target.read = true;
      await persistDatabase();
    }
    res.json({ ok: true });
  });

  app.get('/api/conversations', requireAuth, (req: AuthedRequest, res) => {
    const uid = req.authUser!.uid;
    const list = db.conversations.filter((c) => c.participantIds.includes(uid));
    res.json({ conversations: list });
  });

  app.post('/api/conversations', requireAuth, async (req: AuthedRequest, res) => {
    const me = req.authUser!;
    const { targetUid, targetHandle, targetName } = req.body as {
      targetUid?: string;
      targetHandle?: string;
      targetName?: string;
    };
    if (!targetUid || targetUid === me.uid) {
      res.status(400).json({ error: 'Invalid conversation recipient.' });
      return;
    }
    const targetUser = db.users.find((u) => u.uid === targetUid && !u.isDeleted);
    const otherHandle = targetUser?.handle || (targetHandle || 'creator').slice(0, 32);
    const otherName = targetUser?.displayName || (targetName || 'Creator').slice(0, 64);

    const sorted = [me.uid, targetUid].sort();
    const convId = `conv_${sorted[0].slice(0, 24)}_${sorted[1].slice(0, 24)}`.replace(/[^a-zA-Z0-9_-]/g, '');
    let conv = db.conversations.find((c) => c.id === convId);
    if (!conv) {
      const now = new Date().toISOString();
      conv = {
        id: convId,
        participantIds: sorted,
        participantHandles: sorted[0] === me.uid ? [me.handle, otherHandle] : [otherHandle, me.handle],
        participantNames: sorted[0] === me.uid ? [me.displayName, otherName] : [otherName, me.displayName],
        lastMessage: '',
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now,
      };
      db.conversations.unshift(conv);
      await persistDatabase();
    }
    res.json({ conversation: conv });
  });

  app.get('/api/conversations/:id/messages', requireAuth, (req: AuthedRequest, res) => {
    const conv = db.conversations.find((c) => c.id === req.params.id);
    if (!conv || !conv.participantIds.includes(req.authUser!.uid)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const messages = (db.messages[conv.id] || []).slice(-100);
    res.json({ messages });
  });

  app.post('/api/conversations/:id/messages', requireAuth, async (req: AuthedRequest, res) => {
    const sender = req.authUser!;
    const conv = db.conversations.find((c) => c.id === req.params.id);
    if (!conv || !conv.participantIds.includes(sender.uid)) {
      res.status(403).json({ error: 'Access denied.' });
      return;
    }
    const rawText = (req.body as { text?: string }).text;
    const cleanText = typeof rawText === 'string' ? rawText.trim().slice(0, 1000) : '';
    if (!cleanText) {
      res.status(400).json({ error: 'Message text is required.' });
      return;
    }
    const now = new Date().toISOString();
    const msg: DirectMessage = {
      id: makeSafeId('msg'),
      conversationId: conv.id,
      senderId: sender.uid,
      text: cleanText,
      createdAt: now,
    };
    const list = db.messages[conv.id] || [];
    list.push(msg);
    db.messages[conv.id] = list;
    conv.lastMessage = cleanText.slice(0, 500);
    conv.lastMessageAt = now;
    conv.updatedAt = now;

    const recipientId = conv.participantIds.find((id) => id !== sender.uid);
    if (recipientId) {
      pushNotification({
        recipientId,
        actor: sender,
        type: 'message',
        targetId: conv.id,
        message: `@${sender.handle}: ${cleanText.slice(0, 60)}`,
        messageAr: `@${sender.handle}: ${cleanText.slice(0, 60)}`,
      });
    }

    await persistDatabase();
    res.status(201).json({ message: msg });
  });

  // ================= LIVE STREAMS =================

  app.get('/api/live', (_req, res) => {
    const streams = db.liveStreams.filter((s) => s.status === 'live').slice(0, 20);
    res.json({ streams });
  });

  app.post('/api/live', requireAuth, async (req: AuthedRequest, res) => {
    const host = req.authUser!;
    const { title, category } = req.body as { title?: string; category?: string };
    const now = new Date().toISOString();
    const stream: LiveStreamSession = {
      id: makeSafeId('live'),
      hostId: host.uid,
      hostHandle: host.handle,
      hostName: host.displayName,
      title: (typeof title === 'string' ? title.trim().slice(0, 120) : '') || 'Live Session',
      category: (typeof category === 'string' ? category.slice(0, 40) : '') || 'music',
      status: 'live',
      viewerCount: 1,
      giftsTotalUsd: 0,
      startedAt: now,
      updatedAt: now,
    };
    db.liveStreams.unshift(stream);
    await persistDatabase();
    res.status(201).json({ stream });
  });

  app.post('/api/live/:id/end', requireAuth, async (req: AuthedRequest, res) => {
    const stream = db.liveStreams.find((s) => s.id === req.params.id);
    if (!stream) {
      res.status(404).json({ error: 'Stream not found.' });
      return;
    }
    if (stream.hostId !== req.authUser!.uid && req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'Only the host can end this stream.' });
      return;
    }
    stream.status = 'ended';
    stream.updatedAt = new Date().toISOString();
    await persistDatabase();
    res.json({ ok: true });
  });

  app.post('/api/live/:id/gift', requireAuth, async (req: AuthedRequest, res) => {
    const sender = req.authUser!;
    const { hostId, amountUsd, providerId } = req.body as {
      hostId?: string;
      amountUsd?: number;
      providerId?: PaymentProviderId;
    };
    const numericAmount = Number(amountUsd);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 10000) {
      res.status(400).json({ error: 'Invalid gift amount.' });
      return;
    }
    const stream = db.liveStreams.find((s) => s.id === req.params.id);
    const actualHostId = stream?.hostId || hostId || '';
    const hostUser = db.users.find((u) => u.uid === actualHostId && !u.isDeleted);
    if (hostUser) {
      const fee = Number((numericAmount * 0.15).toFixed(2));
      const net = Number((numericAmount - fee).toFixed(2));
      const now = new Date().toISOString();
      db.creatorEarnings.unshift({
        id: makeSafeId('gift'),
        creatorId: hostUser.uid,
        payerId: sender.uid,
        source: 'live_gift',
        grossAmountUsd: numericAmount,
        platformFeeUsd: fee,
        netAmountUsd: net,
        providerId: providerId || 'sandbox',
        status: 'available',
        note: `Live gift from @${sender.handle}`,
        createdAt: now,
        updatedAt: now,
      });
    }
    if (stream) {
      stream.giftsTotalUsd = (stream.giftsTotalUsd || 0) + numericAmount;
      stream.updatedAt = new Date().toISOString();
    }
    await persistDatabase();
    res.json({ ok: true });
  });

  // ================= SUBSCRIPTIONS, ADS & EARNINGS =================

  app.get('/api/subscriptions', requireAuth, (req: AuthedRequest, res) => {
    const list = db.subscriptions.filter((s) => s.subscriberId === req.authUser!.uid);
    res.json({ subscriptions: list });
  });

  app.post('/api/subscriptions', requireAuth, async (req: AuthedRequest, res) => {
    const subscriber = req.authUser!;
    const { creatorId, tier, amountUsd, currency, providerId, providerRef } = req.body as {
      creatorId?: string;
      tier?: SubscriptionTier;
      amountUsd?: number;
      currency?: string;
      providerId?: PaymentProviderId;
      providerRef?: string;
    };
    const numericAmount = Number(amountUsd);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 10000) {
      res.status(400).json({ error: 'Invalid subscription amount.' });
      return;
    }
    const now = new Date().toISOString();
    const record: SubscriptionRecord = {
      id: makeSafeId('sub'),
      subscriberId: subscriber.uid,
      creatorId: creatorId || subscriber.uid,
      tier: tier || 'pro_viewer',
      status: 'active',
      amountUsd: numericAmount,
      currency: typeof currency === 'string' ? currency : 'USD',
      providerId: providerId || 'sandbox',
      providerRef: String(providerRef || `ref_${Date.now()}`).slice(0, 128),
      renewsAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10),
      createdAt: now,
      updatedAt: now,
    };
    db.subscriptions.unshift(record);

    const targetCreator = db.users.find((u) => u.uid === record.creatorId && !u.isDeleted);
    if (targetCreator) {
      const fee = Number((numericAmount * 0.15).toFixed(2));
      const net = Number((numericAmount - fee).toFixed(2));
      db.creatorEarnings.unshift({
        id: makeSafeId('earn'),
        creatorId: targetCreator.uid,
        payerId: subscriber.uid,
        source: 'subscription',
        grossAmountUsd: numericAmount,
        platformFeeUsd: fee,
        netAmountUsd: net,
        providerId: record.providerId,
        status: 'available',
        note: `${record.tier} subscription from @${subscriber.handle}`,
        createdAt: now,
        updatedAt: now,
      });
    }
    await persistDatabase();
    res.status(201).json({ subscription: record });
  });

  app.post('/api/subscriptions/:id/cancel', requireAuth, async (req: AuthedRequest, res) => {
    const sub = db.subscriptions.find((s) => s.id === req.params.id);
    if (!sub || sub.subscriberId !== req.authUser!.uid) {
      res.status(404).json({ error: 'Subscription not found.' });
      return;
    }
    sub.status = 'canceled';
    sub.updatedAt = new Date().toISOString();
    await persistDatabase();
    res.json({ ok: true });
  });

  app.get('/api/ads', (_req, res) => {
    const ads = db.ads.filter((a) => a.status === 'active').slice(0, 20);
    res.json({ ads });
  });

  app.get('/api/ads/mine', requireAuth, (req: AuthedRequest, res) => {
    const ads = db.ads.filter((a) => a.advertiserId === req.authUser!.uid);
    res.json({ ads });
  });

  app.post('/api/ads', requireAuth, async (req: AuthedRequest, res) => {
    const advertiser = req.authUser!;
    const body = req.body as {
      headline?: string;
      headlineAr?: string;
      body?: string;
      ctaText?: string;
      targetUrl?: string;
      mediaUrl?: string;
      placement?: AdPlacement['placement'];
      budgetUsd?: number;
    };
    if (!body.headline?.trim()) {
      res.status(400).json({ error: 'Ad headline is required.' });
      return;
    }
    const now = new Date().toISOString();
    const ad: AdPlacement = {
      id: makeSafeId('ad'),
      advertiserId: advertiser.uid,
      advertiserName: advertiser.displayName.slice(0, 64),
      headline: body.headline.trim().slice(0, 120),
      ...(body.headlineAr?.trim() ? { headlineAr: body.headlineAr.trim().slice(0, 120) } : {}),
      ...(body.body?.trim() ? { body: body.body.trim().slice(0, 240) } : {}),
      ctaText: (body.ctaText?.trim() || 'Learn More').slice(0, 40),
      targetUrl: (body.targetUrl?.trim() || '#discover').slice(0, 512),
      mediaUrl: (body.mediaUrl || '/src/assets/images/ad_banner_studio_1797029246684.jpg').slice(0, 512),
      placement: body.placement || 'in_feed',
      budgetUsd: Math.max(10, Number(body.budgetUsd) || 50),
      spentUsd: 0,
      impressions: 0,
      clicks: 0,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };
    db.ads.unshift(ad);
    await persistDatabase();
    res.status(201).json({ ad });
  });

  app.post('/api/ads/:id/toggle', requireAuth, async (req: AuthedRequest, res) => {
    const ad = db.ads.find((a) => a.id === req.params.id);
    if (!ad || (ad.advertiserId !== req.authUser!.uid && req.authUser!.role !== 'admin')) {
      res.status(404).json({ error: 'Ad campaign not found.' });
      return;
    }
    ad.status = ad.status === 'active' ? 'paused' : 'active';
    ad.updatedAt = new Date().toISOString();
    await persistDatabase();
    res.json({ status: ad.status });
  });

  app.get('/api/earnings', requireAuth, (req: AuthedRequest, res) => {
    const earnings = db.creatorEarnings.filter((e) => e.creatorId === req.authUser!.uid);
    res.json({ earnings });
  });

  app.post('/api/earnings/payout', requireAuth, async (req: AuthedRequest, res) => {
    const creator = req.authUser!;
    const { amountUsd, providerId, note } = req.body as {
      amountUsd?: number;
      providerId?: PaymentProviderId;
      note?: string;
    };
    const numericAmount = Number(amountUsd);
    if (!Number.isFinite(numericAmount) || numericAmount < 5 || numericAmount > 50000) {
      res.status(400).json({ error: 'Payout amount must be between $5 and $50,000.' });
      return;
    }
    const now = new Date().toISOString();
    const entry: CreatorEarning = {
      id: makeSafeId('payout'),
      creatorId: creator.uid,
      source: 'payout',
      grossAmountUsd: numericAmount,
      platformFeeUsd: 0,
      netAmountUsd: numericAmount,
      providerId: providerId || 'sandbox',
      status: 'pending_payout',
      note: String(note || 'Creator payout').slice(0, 200),
      createdAt: now,
      updatedAt: now,
    };
    db.creatorEarnings.unshift(entry);
    await persistDatabase();
    res.status(201).json({ earning: entry });
  });

  // ================= BLOCKING, REPORTING & MODERATION =================

  app.get('/api/blocked', requireAuth, (req: AuthedRequest, res) => {
    const list = db.blocked[req.authUser!.uid] || [];
    res.json({ blocked: list });
  });

  app.post('/api/blocked/:targetId', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.authUser!.uid;
    const targetId = req.params.targetId;
    const handle = String((req.body as { blockedHandle?: string }).blockedHandle || targetId).slice(0, 32);
    const list = db.blocked[uid] || [];
    if (!list.some((b) => b.blockedUserId === targetId)) {
      list.push({
        blockedUserId: targetId,
        blockedHandle: handle,
        createdAt: new Date().toISOString(),
      });
      db.blocked[uid] = list;
      await persistDatabase();
    }
    res.json({ ok: true });
  });

  app.delete('/api/blocked/:targetId', requireAuth, async (req: AuthedRequest, res) => {
    const uid = req.authUser!.uid;
    const list = db.blocked[uid] || [];
    db.blocked[uid] = list.filter((b) => b.blockedUserId !== req.params.targetId);
    await persistDatabase();
    res.json({ ok: true });
  });

  app.post('/api/reports', requireAuth, async (req: AuthedRequest, res) => {
    const reporter = req.authUser!;
    const body = req.body as {
      targetType?: ReportRecord['targetType'];
      targetId?: string;
      reason?: ReportRecord['reason'];
      details?: string;
    };
    if (!body.targetId || !body.targetType || !body.reason) {
      res.status(400).json({ error: 'Missing report fields.' });
      return;
    }
    const now = new Date().toISOString();
    const report: ReportRecord = {
      id: makeSafeId('rep'),
      reporterId: reporter.uid,
      targetType: body.targetType,
      targetId: String(body.targetId).slice(0, 128),
      reason: body.reason,
      ...(body.details?.trim() ? { details: body.details.trim().slice(0, 400) } : {}),
      status: 'open',
      createdAt: now,
      updatedAt: now,
    };
    db.reports.unshift(report);
    await persistDatabase();
    res.status(201).json({ report });
  });

  app.get('/api/reports', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const reports =
      user.role === 'admin'
        ? db.reports.slice(0, 50)
        : db.reports.filter((r) => r.reporterId === user.uid).slice(0, 30);
    res.json({ reports });
  });

  app.post('/api/reports/:id/moderate', requireAuth, async (req: AuthedRequest, res) => {
    if (req.authUser!.role !== 'admin') {
      res.status(403).json({ error: 'Admin privileges required.' });
      return;
    }
    const report = db.reports.find((r) => r.id === req.params.id);
    if (!report) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    const { status, moderatorNote, removeTargetVideoId } = req.body as {
      status?: 'reviewing' | 'resolved' | 'dismissed';
      moderatorNote?: string;
      removeTargetVideoId?: string;
    };
    report.status = status || 'resolved';
    report.moderatorNote = String(moderatorNote || '').slice(0, 300);
    report.updatedAt = new Date().toISOString();
    if (removeTargetVideoId) {
      const targetVid = db.videos.find((v) => v.id === removeTargetVideoId);
      if (targetVid) {
        targetVid.moderationStatus = 'removed';
        targetVid.updatedAt = report.updatedAt;
      }
    }
    await persistDatabase();
    res.json({ ok: true });
  });

  app.post('/api/showcase/sync', requireAuth, async (req: AuthedRequest, res) => {
    const creator = req.authUser!;
    const body = req.body as {
      videos?: VideoPost[];
      ads?: AdPlacement[];
      streams?: LiveStreamSession[];
    };
    const now = new Date().toISOString();
    let count = 0;

    for (const vid of (body.videos || []).slice(0, 5)) {
      if (!db.videos.some((v) => v.id === vid.id)) {
        db.videos.push({
          ...vid,
          creatorId: creator.uid,
          creatorHandle: creator.handle,
          creatorName: creator.displayName,
          creatorAvatar: vid.posterUrl,
          likesCount: 0,
          commentsCount: 0,
          sharesCount: 0,
          savesCount: 0,
          viewsCount: 0,
          isShowcase: false,
          createdAt: now,
          updatedAt: now,
        });
        count += 1;
      }
    }
    for (const ad of (body.ads || []).slice(0, 1)) {
      if (!db.ads.some((a) => a.id === ad.id)) {
        db.ads.push({
          ...ad,
          advertiserId: creator.uid,
          advertiserName: creator.displayName,
          spentUsd: 0,
          impressions: 0,
          clicks: 0,
          createdAt: now,
          updatedAt: now,
        });
        count += 1;
      }
    }
    for (const live of (body.streams || []).slice(0, 1)) {
      if (!db.liveStreams.some((s) => s.id === live.id)) {
        db.liveStreams.push({
          id: live.id,
          hostId: creator.uid,
          hostHandle: creator.handle,
          hostName: creator.displayName,
          title: live.title,
          titleAr: live.titleAr || '',
          category: live.category,
          status: 'live',
          viewerCount: 1,
          giftsTotalUsd: 0,
          startedAt: now,
          updatedAt: now,
        });
        count += 1;
      }
    }
    if (count > 0) await persistDatabase();
    res.json({ count });
  });

  // ================= CONFIGURABLE PAYMENT PROVIDERS =================

  app.get('/api/payments/providers', (_req, res) => {
    const providers = getPaymentProviders();
    const defaultProvider: PaymentProviderId = 'sandbox';
    res.json({ defaultProvider, providers });
  });

  app.post('/api/payments/checkout', requireAuth, (req: AuthedRequest, res) => {
    const { providerId, amountUsd, currency } = req.body as {
      providerId?: PaymentProviderId;
      amountUsd?: number;
      currency?: string;
    };
    const providers = getPaymentProviders();
    const selected = providers.find((p) => p.id === providerId) || providers.find((p) => p.id === 'sandbox')!;
    const numericAmount = Number(amountUsd);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 10000) {
      res.status(400).json({ error: 'Invalid payment amount.' });
      return;
    }
    const safeCurrency = typeof currency === 'string' && /^[A-Z]{3,5}$/.test(currency) ? currency : 'USD';
    const providerRef = `stik_${selected.id}_${crypto.randomBytes(6).toString('hex')}`;
    res.status(200).json({
      approved: true,
      providerId: selected.id,
      providerName: selected.name,
      mode: selected.mode,
      providerRef,
      amountUsd: numericAmount,
      currency: safeCurrency,
      processedAt: new Date().toISOString(),
    });
  });

  app.post('/api/payments/payout', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    const { providerId, amountUsd, destinationLabel } = req.body as {
      providerId?: PaymentProviderId;
      amountUsd?: number;
      destinationLabel?: string;
    };
    const numericAmount = Number(amountUsd);
    if (!Number.isFinite(numericAmount) || numericAmount < 5 || numericAmount > 50000) {
      res.status(400).json({ error: 'Payout amount must be between $5 and $50,000.' });
      return;
    }
    const providers = getPaymentProviders();
    const selected = providers.find((p) => p.id === providerId) || providers.find((p) => p.id === 'sandbox')!;
    res.status(200).json({
      payoutId: `po_${crypto.randomBytes(6).toString('hex')}`,
      creatorUid: user.uid,
      providerId: selected.id,
      mode: selected.mode,
      amountUsd: numericAmount,
      destinationLabel: typeof destinationLabel === 'string' ? destinationLabel.slice(0, 120) : 'Configured Account',
      status: 'pending_payout',
      requestedAt: new Date().toISOString(),
    });
  });

  // ================= HTTP + WEBSOCKET SERVER =================

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    try {
      const pathname = new URL(request.url || '/', 'http://localhost').pathname;
      if (pathname === '/ws') {
        wss.handleUpgrade(request, socket, head, (ws) => {
          wss.emit('connection', ws, request);
        });
      } else {
        socket.destroy();
      }
    } catch {
      socket.destroy();
    }
  });

  type ClientMeta = {
    ws: WebSocket;
    uid: string;
    handle: string;
    liveRooms: Set<string>;
    dmRooms: Set<string>;
  };

  const clients = new Map<WebSocket, ClientMeta>();
  const liveRooms = new Map<string, Set<WebSocket>>();
  const dmRooms = new Map<string, Set<WebSocket>>();

  function broadcastToRoom(roomMap: Map<string, Set<WebSocket>>, roomId: string, payload: unknown, exclude?: WebSocket) {
    const members = roomMap.get(roomId);
    if (!members) return;
    const raw = JSON.stringify(payload);
    for (const member of members) {
      if (member !== exclude && member.readyState === WebSocket.OPEN) {
        member.send(raw);
      }
    }
  }

  wss.on('connection', (ws) => {
    const meta: ClientMeta = {
      ws,
      uid: `guest_${crypto.randomBytes(4).toString('hex')}`,
      handle: 'viewer',
      liveRooms: new Set(),
      dmRooms: new Set(),
    };
    clients.set(ws, meta);

    ws.on('message', (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
        const type = typeof msg.type === 'string' ? msg.type : '';

        if (type === 'auth') {
          const token = typeof msg.token === 'string' ? msg.token : '';
          const handle = typeof msg.handle === 'string' ? msg.handle.slice(0, 32) : 'creator';
          const verified = verifySessionToken(token);
          if (verified) {
            const user = db.users.find((u) => u.uid === verified.uid && !u.isDeleted);
            if (user) {
              meta.uid = user.uid;
              meta.handle = user.handle || handle;
              ws.send(JSON.stringify({ type: 'auth:ok', uid: meta.uid }));
              return;
            }
          }
          ws.send(JSON.stringify({ type: 'auth:guest', uid: meta.uid }));
          return;
        }

        if (type === 'live:join' && typeof msg.streamId === 'string') {
          const streamId = msg.streamId.slice(0, 128);
          let set = liveRooms.get(streamId);
          if (!set) {
            set = new Set();
            liveRooms.set(streamId, set);
          }
          set.add(ws);
          meta.liveRooms.add(streamId);
          broadcastToRoom(liveRooms, streamId, {
            type: 'live:presence',
            streamId,
            viewerCount: set.size,
          });
          return;
        }

        if (type === 'live:leave' && typeof msg.streamId === 'string') {
          const streamId = msg.streamId.slice(0, 128);
          const set = liveRooms.get(streamId);
          if (set) {
            set.delete(ws);
            meta.liveRooms.delete(streamId);
            broadcastToRoom(liveRooms, streamId, {
              type: 'live:presence',
              streamId,
              viewerCount: set.size,
            });
          }
          return;
        }

        if (type === 'live:chat' && typeof msg.streamId === 'string' && typeof msg.text === 'string') {
          const streamId = msg.streamId.slice(0, 128);
          broadcastToRoom(liveRooms, streamId, {
            type: 'live:chat',
            streamId,
            id: typeof msg.id === 'string' ? msg.id : crypto.randomUUID(),
            senderId: meta.uid,
            senderHandle: typeof msg.senderHandle === 'string' ? msg.senderHandle.slice(0, 32) : meta.handle,
            text: msg.text.slice(0, 300),
            createdAt: new Date().toISOString(),
          });
          return;
        }

        if (type === 'live:gift' && typeof msg.streamId === 'string') {
          const streamId = msg.streamId.slice(0, 128);
          broadcastToRoom(liveRooms, streamId, {
            type: 'live:gift',
            streamId,
            senderHandle: typeof msg.senderHandle === 'string' ? msg.senderHandle.slice(0, 32) : meta.handle,
            giftName: typeof msg.giftName === 'string' ? msg.giftName.slice(0, 40) : 'Neon Pulse',
            amountUsd: Number(msg.amountUsd) || 5,
            createdAt: new Date().toISOString(),
          });
          return;
        }

        if (type === 'dm:join' && typeof msg.conversationId === 'string') {
          const convId = msg.conversationId.slice(0, 128);
          let set = dmRooms.get(convId);
          if (!set) {
            set = new Set();
            dmRooms.set(convId, set);
          }
          set.add(ws);
          meta.dmRooms.add(convId);
          return;
        }

        if (type === 'dm:message' && typeof msg.conversationId === 'string' && typeof msg.text === 'string') {
          const convId = msg.conversationId.slice(0, 128);
          broadcastToRoom(
            dmRooms,
            convId,
            {
              type: 'dm:message',
              conversationId: convId,
              id: typeof msg.id === 'string' ? msg.id : crypto.randomUUID(),
              senderId: meta.uid,
              text: msg.text.slice(0, 1000),
              createdAt: new Date().toISOString(),
            },
            ws,
          );
          return;
        }

        if (type === 'dm:typing' && typeof msg.conversationId === 'string') {
          const convId = msg.conversationId.slice(0, 128);
          broadcastToRoom(
            dmRooms,
            convId,
            {
              type: 'dm:typing',
              conversationId: convId,
              senderId: meta.uid,
              isTyping: Boolean(msg.isTyping),
            },
            ws,
          );
        }
      } catch {
        // Ignore malformed socket frames
      }
    });

    ws.on('close', () => {
      for (const streamId of meta.liveRooms) {
        const set = liveRooms.get(streamId);
        if (set) {
          set.delete(ws);
          broadcastToRoom(liveRooms, streamId, {
            type: 'live:presence',
            streamId,
            viewerCount: set.size,
          });
        }
      }
      for (const convId of meta.dmRooms) {
        dmRooms.get(convId)?.delete(ws);
      }
      clients.delete(ws);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`import "/@vite/env";
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}
let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = void 0; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return pathname + "?" + queryToInject + (search ? "&" + search.slice(1) : "") + (hash || "");
}
export class ErrorOverlay {}
`);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Stiktok server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Stiktok server:', err);
  process.exit(1);
});

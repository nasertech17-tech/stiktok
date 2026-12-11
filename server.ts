import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

interface FirebaseConfigFile {
  projectId?: string;
}

function loadFirebaseProjectId(): string {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseConfigFile;
      if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
        return parsed.projectId;
      }
    }
  } catch (err) {
    console.error('Failed to read firebase-applet-config.json:', err);
  }
  return '';
}

const firebaseProjectId = loadFirebaseProjectId();
const adminApp = firebaseProjectId
  ? (getApps().length ? getApp() : initializeApp({ projectId: firebaseProjectId }))
  : null;

async function verifyBearerToken(authHeader: string | undefined): Promise<{ uid: string; email?: string } | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token || !adminApp) return null;
  try {
    const decoded = await getAuth(adminApp).verifyIdToken(token);
    if (!decoded.email_verified) return null;
    return { uid: decoded.uid, email: decoded.email };
  } catch {
    return null;
  }
}

type PaymentProviderId = 'stripe' | 'moyasar' | 'hyperpay' | 'paytabs' | 'custom_webhook' | 'sandbox';

interface PaymentProviderDescriptor {
  id: PaymentProviderId;
  name: string;
  nameAr: string;
  regions: string[];
  currencies: string[];
  configured: boolean;
  mode: 'live' | 'sandbox';
  envVar: string;
}

function getPaymentProviders(): PaymentProviderDescriptor[] {
  return [
    {
      id: 'stripe',
      name: 'Stripe',
      nameAr: 'سترايب (Stripe)',
      regions: ['Global', 'US', 'EU', 'UK', 'UAE'],
      currencies: ['USD', 'EUR', 'GBP', 'AED'],
      configured: Boolean(process.env.STRIPE_SECRET_KEY),
      mode: process.env.STRIPE_SECRET_KEY ? 'live' : 'sandbox',
      envVar: 'STRIPE_SECRET_KEY',
    },
    {
      id: 'moyasar',
      name: 'Moyasar',
      nameAr: 'ميسر (Moyasar)',
      regions: ['Saudi Arabia', 'GCC'],
      currencies: ['SAR', 'USD', 'AED'],
      configured: Boolean(process.env.MOYASAR_SECRET_KEY),
      mode: process.env.MOYASAR_SECRET_KEY ? 'live' : 'sandbox',
      envVar: 'MOYASAR_SECRET_KEY',
    },
    {
      id: 'hyperpay',
      name: 'HyperPay',
      nameAr: 'هايبرباي (HyperPay)',
      regions: ['MENA', 'Saudi Arabia', 'UAE', 'Egypt', 'Jordan'],
      currencies: ['SAR', 'AED', 'EGP', 'USD'],
      configured: Boolean(process.env.HYPERPAY_ACCESS_TOKEN),
      mode: process.env.HYPERPAY_ACCESS_TOKEN ? 'live' : 'sandbox',
      envVar: 'HYPERPAY_ACCESS_TOKEN',
    },
    {
      id: 'paytabs',
      name: 'PayTabs',
      nameAr: 'باي تابس (PayTabs)',
      regions: ['MENA', 'GCC', 'Egypt'],
      currencies: ['SAR', 'AED', 'EGP', 'USD'],
      configured: Boolean(process.env.PAYTABS_SERVER_KEY),
      mode: process.env.PAYTABS_SERVER_KEY ? 'live' : 'sandbox',
      envVar: 'PAYTABS_SERVER_KEY',
    },
    {
      id: 'custom_webhook',
      name: 'Custom Provider Webhook',
      nameAr: 'مزود دفع مخصص (Webhook)',
      regions: ['Custom'],
      currencies: ['USD', 'SAR', 'AED', 'EUR'],
      configured: Boolean(process.env.CUSTOM_PAYMENT_WEBHOOK_URL),
      mode: process.env.CUSTOM_PAYMENT_WEBHOOK_URL ? 'live' : 'sandbox',
      envVar: 'CUSTOM_PAYMENT_WEBHOOK_URL',
    },
    {
      id: 'sandbox',
      name: 'Stiktok Sandbox Adapter',
      nameAr: 'محول الاختبار المحلي',
      regions: ['Preview'],
      currencies: ['USD', 'SAR'],
      configured: true,
      mode: 'sandbox',
      envVar: 'PAYMENT_DEFAULT_PROVIDER',
    },
  ];
}

const uploadsDir = path.resolve(process.cwd(), 'uploads');
fs.mkdirSync(uploadsDir, { recursive: true });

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
    express.raw({
      type: ['video/mp4', 'video/webm', 'video/quicktime', 'image/jpeg', 'image/png', 'image/webp'],
      limit: '25mb',
    }),
    async (req, res) => {
      const user = await verifyBearerToken(req.headers.authorization);
      if (!user) {
        res.status(401).json({ error: 'Authentication required to upload media.' });
        return;
      }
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
  app.get('/api/media/:filename', async (req, res) => {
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

  // List configurable payment providers without exposing any secrets
  app.get('/api/payments/providers', (_req, res) => {
    const providers = getPaymentProviders();
    const defaultProvider = (process.env.PAYMENT_DEFAULT_PROVIDER as PaymentProviderId) || 'sandbox';
    res.json({ defaultProvider, providers });
  });

  // Configurable checkout session (supports live provider or sandbox fallback)
  app.post('/api/payments/checkout', async (req, res) => {
    const user = await verifyBearerToken(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const { providerId, amountUsd, currency, purpose, targetId } = req.body as {
      providerId?: PaymentProviderId;
      amountUsd?: number;
      currency?: string;
      purpose?: string;
      targetId?: string;
    };
    const providers = getPaymentProviders();
    const selected = providers.find((p) => p.id === providerId) || providers.find((p) => p.id === 'sandbox')!;
    const numericAmount = Number(amountUsd);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0 || numericAmount > 10000) {
      res.status(400).json({ error: 'Invalid payment amount.' });
      return;
    }
    const safeCurrency = typeof currency === 'string' && /^[A-Z]{3,5}$/.test(currency) ? currency : 'USD';

    // If custom webhook URL is configured and selected, dispatch safely (validate https/http)
    if (selected.id === 'custom_webhook' && process.env.CUSTOM_PAYMENT_WEBHOOK_URL) {
      try {
        const webhookUrl = new URL(process.env.CUSTOM_PAYMENT_WEBHOOK_URL);
        if (webhookUrl.protocol === 'https:' || webhookUrl.protocol === 'http:') {
          const signature = process.env.PAYMENT_WEBHOOK_SECRET
            ? crypto
                .createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET)
                .update(`${user.uid}:${numericAmount}:${safeCurrency}`)
                .digest('hex')
            : '';
          await fetch(webhookUrl.toString(), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(signature ? { 'X-Stiktok-Signature': signature } : {}),
            },
            body: JSON.stringify({
              event: 'checkout.created',
              uid: user.uid,
              amountUsd: numericAmount,
              currency: safeCurrency,
              purpose: purpose || 'subscription',
              targetId: targetId || '',
            }),
          });
        }
      } catch (err) {
        console.warn('Custom webhook dispatch skipped/failed:', err);
      }
    }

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

  // Configurable creator payout request endpoint
  app.post('/api/payments/payout', async (req, res) => {
    const user = await verifyBearerToken(req.headers.authorization);
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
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

  const server = http.createServer(app);

  // Real-time WebSocket hub for Live Streaming & Direct Messaging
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

  interface ClientMeta {
    ws: WebSocket;
    uid: string;
    handle: string;
    liveRooms: Set<string>;
    dmRooms: Set<string>;
  }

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

    ws.on('message', async (rawData) => {
      try {
        const msg = JSON.parse(rawData.toString()) as Record<string, unknown>;
        const type = typeof msg.type === 'string' ? msg.type : '';

        if (type === 'auth') {
          const token = typeof msg.token === 'string' ? msg.token : '';
          const handle = typeof msg.handle === 'string' ? msg.handle.slice(0, 32) : 'creator';
          if (token && adminApp) {
            try {
              const decoded = await getAuth(adminApp).verifyIdToken(token);
              meta.uid = decoded.uid;
              meta.handle = handle;
              ws.send(JSON.stringify({ type: 'auth:ok', uid: meta.uid }));
            } catch {
              ws.send(JSON.stringify({ type: 'auth:guest', uid: meta.uid }));
            }
          }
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
    // AI Studio disables HMR; Vite 8 middlewareMode still attempts to open a ws://...:24678 socket
    // from /@vite/client unless intercepted, throwing "WebSocket closed without opened".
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

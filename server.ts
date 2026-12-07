import crypto from 'crypto';
import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {fileURLToPath} from 'url';
import {WebSocketServer, type WebSocket} from 'ws';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const MEDIA_DIR = path.resolve(__dirname, '.hamy-media');
if (!fs.existsSync(MEDIA_DIR)) {
  fs.mkdirSync(MEDIA_DIR, {recursive: true});
}

const ALIAS_FILE = path.join(MEDIA_DIR, 'username-aliases.json');
const SAFE_USERNAME_RE = /^[a-z0-9_.]{3,30}$/;

function readFirebaseApiKey(): string {
  try {
    const cfgPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as {apiKey?: string};
      return typeof parsed.apiKey === 'string' ? parsed.apiKey : '';
    }
  } catch {
    // Ignore
  }
  return '';
}

const FIREBASE_API_KEY = readFirebaseApiKey();

interface UsernameAliasEntry {
  uid: string;
  email: string;
}

function loadAliases(): Record<string, UsernameAliasEntry> {
  try {
    if (!fs.existsSync(ALIAS_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(ALIAS_FILE, 'utf-8')) as Record<
      string,
      UsernameAliasEntry
    >;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveAliases(aliases: Record<string, UsernameAliasEntry>): void {
  fs.writeFileSync(ALIAS_FILE, JSON.stringify(aliases, null, 2));
}

const ALLOWED_MEDIA_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'audio/webm': 'weba',
  'audio/ogg': 'ogg',
  'audio/opus': 'ogg',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/aac': 'aac',
  'audio/mpeg': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'video/quicktime': 'mov',
  'video/ogg': 'ogv',
  'application/pdf': 'pdf',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'application/zip': 'zip',
  'application/x-zip-compressed': 'zip',
};

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  weba: 'audio/webm',
  webm: 'video/webm',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  aac: 'audio/aac',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  ogv: 'video/ogg',
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
};

const ATTACHMENT_EXTS = new Set(['doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'zip']);

const SAFE_FILENAME_RE =
  /^[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|gif|weba|webm|ogg|m4a|aac|mp3|wav|mp4|mov|ogv|pdf|txt|csv|doc|docx|xls|xlsx|ppt|pptx|zip)$/;
const SAFE_UID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

interface ClientSocket extends WebSocket {
  uid?: string;
}

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const PORT = 3000;

  app.use(express.json({limit: '28mb'}));

  app.get('/api/health', (_req, res) => {
    res.json({ok: true});
  });

  app.post('/api/media', (req, res) => {
    const {dataUrl, fileName} = req.body as {dataUrl?: unknown; fileName?: unknown};
    if (typeof dataUrl !== 'string') {
      res.status(400).json({error: 'Please provide a valid file.'});
      return;
    }

    const base64Marker = ';base64,';
    const markerIdx = dataUrl.indexOf(base64Marker);
    if (!dataUrl.startsWith('data:') || markerIdx === -1) {
      res.status(400).json({error: 'Invalid file encoding.'});
      return;
    }

    const headerPart = dataUrl.slice(5, markerIdx);
    const mime = headerPart.split(';')[0].trim().toLowerCase();
    const base64Body = dataUrl.slice(markerIdx + base64Marker.length).trim();
    const ext = ALLOWED_MEDIA_MIME[mime];
    if (!ext || !/^[A-Za-z0-9+/=]+$/.test(base64Body)) {
      res.status(400).json({error: 'Unsupported file type (use image, audio, video, PDF, or document).'});
      return;
    }

    const buffer = Buffer.from(base64Body, 'base64');
    if (buffer.byteLength === 0 || buffer.byteLength > 18_000_000) {
      res.status(413).json({error: 'File size exceeds the 18MB limit.'});
      return;
    }

    const filename = `${crypto.randomUUID()}.${ext}`;
    const targetPath = path.join(MEDIA_DIR, filename);
    fs.writeFileSync(targetPath, buffer);

    const safeFileName =
      typeof fileName === 'string' && fileName.trim().length > 0
        ? fileName.trim().slice(0, 160)
        : filename;

    res.status(201).json({
      mediaUrl: `/api/media/${filename}`,
      fileName: safeFileName,
      fileSize: buffer.byteLength,
    });
  });

  app.get('/api/media/:filename', (req, res) => {
    const {filename} = req.params;
    if (!SAFE_FILENAME_RE.test(filename)) {
      res.status(400).json({error: 'Invalid filename.'});
      return;
    }

    const filePath = path.join(MEDIA_DIR, filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({error: 'File not found or expired.'});
      return;
    }

    const ext = filename.split('.').pop()?.toLowerCase() ?? 'jpg';
    res.setHeader('Content-Type', EXT_TO_MIME[ext] ?? 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (ATTACHMENT_EXTS.has(ext)) {
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.sendFile(filePath);
  });

  app.get('/api/auth/resolve', (req, res) => {
    const raw = typeof req.query.username === 'string' ? req.query.username.trim().toLowerCase() : '';
    if (!SAFE_USERNAME_RE.test(raw)) {
      res.status(400).json({error: 'Username must be 3 to 30 characters (a-z, 0-9, _, .).'});
      return;
    }
    const aliases = loadAliases();
    const entry = aliases[raw];
    res.json({
      exists: Boolean(entry),
      loginEmail: entry?.email ?? `${raw}@users.hamy.app`,
    });
  });

  app.post('/api/auth/register-alias', async (req, res) => {
    const authHeader = req.headers.authorization ?? '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const rawUsername =
      typeof (req.body as {username?: unknown})?.username === 'string'
        ? ((req.body as {username: string}).username).trim().toLowerCase()
        : '';

    if (!idToken || !FIREBASE_API_KEY) {
      res.status(401).json({error: 'Could not verify identity.'});
      return;
    }
    if (!SAFE_USERNAME_RE.test(rawUsername)) {
      res.status(400).json({error: 'Please enter a valid username (3-30 characters).'});
      return;
    }

    try {
      const verifyResp = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(FIREBASE_API_KEY)}`,
        {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({idToken}),
        },
      );
      if (!verifyResp.ok) {
        res.status(401).json({error: 'Session expired. Please sign in again.'});
        return;
      }
      const data = (await verifyResp.json()) as {
        users?: Array<{localId?: string; email?: string}>;
      };
      const verifiedUser = data.users?.[0];
      if (!verifiedUser?.localId || !verifiedUser?.email) {
        res.status(401).json({error: 'User not verified.'});
        return;
      }

      const aliases = loadAliases();
      const existing = aliases[rawUsername];
      if (existing && existing.uid !== verifiedUser.localId) {
        res.status(409).json({error: 'This username is already taken by another user.'});
        return;
      }

      // Remove prior alias owned by this user so renamed usernames free old handles
      for (const [key, val] of Object.entries(aliases)) {
        if (val.uid === verifiedUser.localId && key !== rawUsername) {
          delete aliases[key];
        }
      }
      aliases[rawUsername] = {
        uid: verifiedUser.localId,
        email: verifiedUser.email,
      };
      saveAliases(aliases);
      res.json({ok: true, username: rawUsername});
    } catch {
      res.status(500).json({error: 'Could not register username.'});
    }
  });

  // WebSocket Server for real-time Voice Call signaling, Typing, & Presence
  const wss = new WebSocketServer({noServer: true});
  const userSockets = new Map<string, Set<ClientSocket>>();

  const broadcastPresence = () => {
    const onlineUids = Array.from(userSockets.keys());
    const payload = JSON.stringify({type: 'presence:update', onlineUids});
    for (const sockets of userSockets.values()) {
      for (const client of sockets) {
        if (client.readyState === 1) {
          client.send(payload);
        }
      }
    }
  };

  const sendToUser = (targetUid: string, data: unknown): boolean => {
    const sockets = userSockets.get(targetUid);
    if (!sockets || sockets.size === 0) return false;
    const payload = JSON.stringify(data);
    let delivered = false;
    for (const client of sockets) {
      if (client.readyState === 1) {
        client.send(payload);
        delivered = true;
      }
    }
    return delivered;
  };

  server.on('upgrade', (request, socket, head) => {
    const reqUrl = new URL(request.url ?? '/', 'http://localhost');
    if (reqUrl.pathname !== '/ws') {
      // Let Vite handle other upgrade paths if any, or close cleanly
      return;
    }

    const uid = reqUrl.searchParams.get('uid') ?? '';
    if (!SAFE_UID_RE.test(uid)) {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      const client = ws as ClientSocket;
      client.uid = uid;
      wss.emit('connection', client, request);
    });
  });

  wss.on('connection', (ws: ClientSocket) => {
    const uid = ws.uid;
    if (!uid) {
      ws.close();
      return;
    }

    if (!userSockets.has(uid)) {
      userSockets.set(uid, new Set());
    }
    userSockets.get(uid)!.add(ws);
    broadcastPresence();

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          toUid?: string;
          chatId?: string;
          [key: string]: unknown;
        };
        if (msg.type === 'ping') {
          if (ws.readyState === 1) {
            ws.send(JSON.stringify({type: 'pong'}));
          }
          return;
        }
        if (!msg.type || typeof msg.toUid !== 'string' || !SAFE_UID_RE.test(msg.toUid)) {
          return;
        }

        const allowedRelayTypes = new Set([
          'typing:state',
          'call:offer',
          'call:answer',
          'call:ice',
          'call:reject',
          'call:hangup',
        ]);
        if (!allowedRelayTypes.has(msg.type)) {
          return;
        }

        const delivered = sendToUser(msg.toUid, {
          ...msg,
          fromUid: uid,
        });

        if (!delivered && msg.type === 'call:offer') {
          ws.send(
            JSON.stringify({
              type: 'call:unavailable',
              toUid: msg.toUid,
              chatId: msg.chatId,
            }),
          );
        }
      } catch {
        // Ignore malformed payloads
      }
    });

    ws.on('close', () => {
      const set = userSockets.get(uid);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          userSockets.delete(uid);
        }
      }
      broadcastPresence();
    });
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
        ws: {server},
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Hamy server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Hamy server:', err);
  process.exit(1);
});

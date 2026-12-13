import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server as SocketIOServer } from 'socket.io';
import type {
  ClientToServerEvents,
  NetworkInfoResponse,
  ServerToClientEvents,
} from '@activity/shared';
import { createDefaultRegistry, type RuleRegistry } from './engine/registry.js';
import { GameEngine } from './engine/gameEngine.js';
import { generateQrSvg, getLanUrls } from './network.js';
import { SocketGameBridge } from './socketHandler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface ActivityServerOptions {
  port?: number;
  host?: string;
  publicUrl?: string | null;
  packsDirs?: string[];
  clientDistDir?: string;
  registry?: RuleRegistry;
}

export interface ActivityServerHandle {
  app: express.Express;
  httpServer: http.Server;
  io: SocketIOServer<ClientToServerEvents, ServerToClientEvents>;
  engine: GameEngine;
  port: number;
  close: () => Promise<void>;
}

export async function createActivityServer(
  options: ActivityServerOptions = {},
): Promise<ActivityServerHandle> {
  const defaultRoot = path.resolve(__dirname, '../../../..');
  const packsDirs = options.packsDirs ?? [
    process.env.PACKS_DIR || path.join(defaultRoot, 'data/packs'),
    process.env.CUSTOM_PACKS_DIR || path.join(defaultRoot, 'custom-packs'),
  ];
  const clientDistDir =
    options.clientDistDir ??
    process.env.CLIENT_DIST_DIR ??
    path.join(defaultRoot, 'packages/client/dist');

  const publicUrl = (options.publicUrl ?? process.env.PUBLIC_URL ?? '').trim() || null;

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());

  const httpServer = http.createServer(app);
  const io = new SocketIOServer<ClientToServerEvents, ServerToClientEvents>(httpServer, {
    cors: {
      origin: '*',
    },
    pingInterval: 10000,
    pingTimeout: 20000,
  });

  const registry = options.registry ?? createDefaultRegistry(packsDirs);

  let bridge!: SocketGameBridge;
  const engine = new GameEngine({
    registry,
    hooks: {
      onStateChange: (state) => bridge?.broadcastState(state),
      onPrivateStateChange: (performerId, privateState) =>
        bridge?.sendPrivateState(performerId, privateState),
      onSfxCue: (cue) => bridge?.broadcastSfxCue(cue),
      onCanvasSync: (strokes) => bridge?.broadcastCanvasSync(strokes),
    },
  });

  bridge = new SocketGameBridge(io, engine);
  bridge.attach();

  // API endpoints
  app.get('/api/health', (_req, res) => {
    const state = engine.getPublicState();
    res.json({
      ok: true,
      roomCode: state.roomCode,
      phase: state.phase,
      players: state.players.length,
    });
  });

  app.get('/api/network-info', (_req, res) => {
    const addr = httpServer.address();
    const resolvedPort =
      typeof addr === 'object' && addr ? addr.port : options.port ?? Number(process.env.PORT ?? 8080);

    const payload: NetworkInfoResponse = {
      lanUrls: getLanUrls(resolvedPort),
      port: resolvedPort,
      publicUrl,
      roomCode: engine.getRoomCode(),
    };
    res.json(payload);
  });

  app.get('/api/qr', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    if (!rawUrl || (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://'))) {
      res.status(400).json({ error: 'Érvénytelen URL a QR kódhoz.' });
      return;
    }

    try {
      const svg = await generateQrSvg(rawUrl);
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(svg);
    } catch {
      res.status(500).json({ error: 'QR kód generálási hiba.' });
    }
  });

  // Serve built Svelte 5 SPA in production
  if (fs.existsSync(clientDistDir)) {
    app.use(express.static(clientDistDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/socket.io')) {
        next();
        return;
      }
      res.sendFile(path.join(clientDistDir, 'index.html'));
    });
  } else {
    app.get('/', (_req, res) => {
      res.send(
        'Activity szerver fut! Fejlesztői módban nyisd meg a Vite kliens URL-t (pl. http://localhost:5173/tv).',
      );
    });
  }

  const targetPort = options.port ?? Number(process.env.PORT ?? 8080);
  const targetHost = options.host ?? '0.0.0.0';

  await new Promise<void>((resolve) => {
    httpServer.listen(targetPort, targetHost, () => resolve());
  });

  const addr = httpServer.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : targetPort;

  return {
    app,
    httpServer,
    io,
    engine,
    port: actualPort,
    close: async () => {
      engine.destroy();
      await new Promise<void>((resolve) => io.close(() => resolve()));
      if (httpServer.listening) {
        await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      }
    },
  };
}

import { afterEach, describe, expect, it } from 'vitest';
import { io as ioClient, type Socket } from 'socket.io-client';
import type {
  ClientToServerEvents,
  CursorPacket,
  PrivatePerformerState,
  PublicGameState,
  ServerToClientEvents,
  StrokePacket,
} from '@activity/shared';
import { createActivityServer, type ActivityServerHandle } from '../app.js';

type TestSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

function waitForEvent<T>(socket: TestSocket, event: keyof ServerToClientEvents): Promise<T> {
  return new Promise((resolve) => {
    socket.once(event as never, ((payload: T) => resolve(payload)) as never);
  });
}

describe('Socket.IO & HTTP Integration', () => {
  let server: ActivityServerHandle | null = null;
  const sockets: TestSocket[] = [];

  afterEach(async () => {
    for (const s of sockets) {
      s.disconnect();
    }
    sockets.length = 0;
    if (server) {
      await server.close();
      server = null;
    }
  });

  it('keeps secret words private to performer, streams strokes to TV, reconnects sessions, and syncs Undo', async () => {
    server = await createActivityServer({ port: 0, host: '127.0.0.1' });
    const baseUrl = `http://127.0.0.1:${server.port}`;

    // Verify HTTP health, loaded Hungarian word packs, & QR endpoints
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.ok).toBe(true);
    const loadedPackIds = server.engine.getPublicState().catalog.wordPacks.map((p) => p.id);
    expect(loadedPackIds).toContain('hard-classic');
    expect(loadedPackIds).toContain('hungarian-idioms');
    expect(loadedPackIds).toContain('absurd-combo');
    const qrRes = await fetch(`${baseUrl}/api/qr?url=${encodeURIComponent(`${baseUrl}/play`)}`);
    expect(qrRes.ok).toBe(true);
    expect(await qrRes.text()).toContain('<svg');

    const connectClient = () => {
      const s: TestSocket = ioClient(baseUrl, { transports: ['websocket'] });
      sockets.push(s);
      return new Promise<TestSocket>((resolve) => s.on('connect', () => resolve(s)));
    };

    const tv = await connectClient();
    const p1 = await connectClient();
    const p2 = await connectClient();

    let latestTvState: PublicGameState | null = null;
    const tvStrokes: StrokePacket[] = [];
    let p1Private: PrivatePerformerState = { turnNumber: 0, card: null };
    let p2Private: PrivatePerformerState = { turnNumber: 0, card: null };

    tv.on('game:state', (s) => (latestTvState = s));
    tv.on('canvas:strokeStart', (stroke) => tvStrokes.push(stroke));
    p1.on('player:privateState', (priv) => (p1Private = priv));
    p2.on('player:privateState', (priv) => (p2Private = priv));

    await new Promise<void>((res) => tv.emit('tv:join', () => res()));

    const p1Ack = await new Promise<{ playerId: string; sessionToken: string }>((res) =>
      p1.emit('player:join', { name: 'Peti' }, (ack) => res(ack.data!)),
    );
    await new Promise<void>((res) =>
      p2.emit('player:join', { name: 'Kati' }, () => res()),
    );

    // Start game & set up a draw round
    await new Promise<void>((res) => p1.emit('host:startGame', () => res()));
    await new Promise<void>((res) =>
      p1.emit('turn:selectSetup', { mode: 'draw', optionId: 'classic-4' }, () => res()),
    );

    // Allow microtasks/socket flush
    await new Promise((r) => setTimeout(r, 60));

    // Secret word delivered ONLY to active performer (p1), NEVER to p2 or TV public state!
    expect(p1Private.card?.word).toBeTruthy();
    expect(p2Private.card).toBeNull();
    expect(JSON.stringify(latestTvState)).not.toContain(p1Private.card!.word);

    // Start round & stream a stylus pressure stroke + live hover cursor from p1 -> arrives on TV
    await new Promise<void>((res) => p1.emit('turn:startRound', () => res()));
    const cursorWait = waitForEvent<CursorPacket | null>(tv, 'canvas:cursor');
    p1.emit('canvas:cursor', {
      x: 0.4,
      y: 0.6,
      color: '#2563eb',
      widthRatio: 0.016,
      drawing: false,
    });
    const receivedCursor = await cursorWait;
    expect(receivedCursor).toMatchObject({ x: 0.4, y: 0.6, drawing: false });

    const strokeWait = waitForEvent<StrokePacket>(tv, 'canvas:strokeStart');
    p1.emit('canvas:strokeStart', {
      strokeId: 'live-1',
      color: '#111827',
      widthRatio: 0.02,
      point: [0.25, 0.5, 0.72],
    });
    const receivedStroke = await strokeWait;
    expect(receivedStroke.strokeId).toBe('live-1');
    expect(receivedStroke.points[0]).toEqual([0.25, 0.5, 0.72]);
    expect(tvStrokes).toHaveLength(1);

    // Simulate phone sleep/reconnect for p1 using sessionToken -> reclaims exact private word!
    p1.disconnect();
    await new Promise((r) => setTimeout(r, 40));
    const p1Reconnected = await connectClient();
    const privateWait = waitForEvent<PrivatePerformerState>(p1Reconnected, 'player:privateState');
    await new Promise<void>((res) =>
      p1Reconnected.emit(
        'player:join',
        { name: 'Peti', sessionToken: p1Ack.sessionToken },
        () => res(),
      ),
    );
    const restoredPrivate = await privateWait;
    expect(restoredPrivate.card?.word).toBe(p1Private.card!.word);

    // Judge success then Undo as Host -> TV syncs back to position 0!
    await new Promise<void>((res) =>
      p1Reconnected.emit('turn:judge', { result: 'success' }, () => res()),
    );
    await new Promise((r) => setTimeout(r, 40));
    expect(latestTvState!.teams[0].position).toBe(4);

    await new Promise<void>((res) => p1Reconnected.emit('host:undo', () => res()));
    await new Promise((r) => setTimeout(r, 40));
    expect(latestTvState!.teams[0].position).toBe(0);
    expect(latestTvState!.phase).toBe('ROUND_ACTIVE');

    // Simulate Host permanently losing localStorage -> fresh phone peeks room & reclaims offline Host seat!
    p1Reconnected.disconnect();
    await new Promise((r) => setTimeout(r, 40));

    const freshPhone = await connectClient();
    const peekStateWait = waitForEvent<PublicGameState>(freshPhone, 'game:state');
    await new Promise<void>((res) => freshPhone.emit('room:peek', () => res()));
    const peeked = await peekStateWait;
    expect(peeked.players.find((p) => p.id === p1Ack.playerId)?.connected).toBe(false);

    const reclaimedPrivateWait = waitForEvent<PrivatePerformerState>(freshPhone, 'player:privateState');
    const reclaimAck = await new Promise<{ ok: boolean; playerId?: string }>((res) =>
      freshPhone.emit('player:reclaimSeat', { playerId: p1Ack.playerId }, (ack) =>
        res({ ok: ack.ok, playerId: ack.data?.playerId }),
      ),
    );
    expect(reclaimAck).toEqual({ ok: true, playerId: p1Ack.playerId });
    const reclaimedPriv = await reclaimedPrivateWait;
    expect(reclaimedPriv.card?.word).toBe(p1Private.card!.word);

    // And when Host disconnects again, p2 can claim Host in 1 tap with no code
    freshPhone.disconnect();
    await new Promise((r) => setTimeout(r, 40));
    const claimAck = await new Promise<boolean>((res) =>
      p2.emit('player:claimHost', {}, (ack) => res(ack.ok)),
    );
    expect(claimAck).toBe(true);
    await new Promise((r) => setTimeout(r, 40));
    expect(latestTvState!.players.find((p) => p.name === 'Kati')?.isHost).toBe(true);
  });
});

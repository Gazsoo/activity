import type { Server, Socket } from 'socket.io';
import {
  AddTeamSchema,
  AddVirtualPlayerSchema,
  ClaimHostSchema,
  CursorUpdateSchema,
  JoinPlayerSchema,
  JudgeRoundSchema,
  KickPlayerSchema,
  MovePlayerSchema,
  ReclaimSeatSchema,
  RemoveTeamSchema,
  ResolveStealSchema,
  SelectTurnSetupSchema,
  StrokeEndSchema,
  StrokePointsSchema,
  StrokeStartSchema,
  SwitchTeamSchema,
  ToggleMidGameRuleSchema,
  TransferHostSchema,
  TriggerRandomRuleSchema,
  UpdateSettingsSchema,
  UpdateTeamSchema,
  type ActionAck,
  type ClientToServerEvents,
  type PrivatePerformerState,
  type PublicGameState,
  type ServerToClientEvents,
} from '@activity/shared';
import type { GameEngine, SfxCue } from './engine/gameEngine.js';

type TypedIO = Server<ClientToServerEvents, ServerToClientEvents>;
type TypedSocket = Socket<ClientToServerEvents, ServerToClientEvents>;

const ROOM_NAME = 'main-room';

export class SocketGameBridge {
  private readonly io: TypedIO;
  private readonly engine: GameEngine;
  private readonly socketToPlayerId = new Map<string, string>();
  private readonly playerIdToSockets = new Map<string, Set<string>>();

  constructor(io: TypedIO, engine: GameEngine) {
    this.io = io;
    this.engine = engine;
  }

  broadcastState(state: PublicGameState): void {
    this.io.to(ROOM_NAME).emit('game:state', state);
  }

  sendPrivateState(performerId: string | null, privateState: PrivatePerformerState): void {
    // Clear private card from non-performers and deliver card ONLY to active performer sockets
    for (const [playerId, socketIds] of this.playerIdToSockets.entries()) {
      const payload: PrivatePerformerState =
        playerId === performerId ? privateState : { turnNumber: privateState.turnNumber, card: null };
      for (const sid of socketIds) {
        this.io.to(sid).emit('player:privateState', payload);
      }
    }
  }

  broadcastSfxCue(cue: SfxCue): void {
    this.io.to(ROOM_NAME).emit('sfx:cue', { cue });
  }

  broadcastCanvasSync(strokes: ReturnType<GameEngine['getStrokes']>): void {
    this.io.to(ROOM_NAME).emit('canvas:sync', strokes);
  }

  attach(): void {
    this.io.on('connection', (socket) => {
      this.bindSocket(socket);
    });
  }

  private bindSocket(socket: TypedSocket): void {
    const safeRun = <T = undefined>(
      cb: ((ack: ActionAck<T>) => void) | undefined,
      fn: () => T,
    ) => {
      try {
        const data = fn();
        cb?.({ ok: true, data });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Ismeretlen hiba történt.';
        cb?.({ ok: false, error: message });
      }
    };

    const requirePlayerId = (): string => {
      const pid = this.socketToPlayerId.get(socket.id);
      if (!pid) {
        throw new Error('Előbb csatlakoznod kell játékosként.');
      }
      return pid;
    };

    socket.on('tv:join', (cb) => {
      safeRun(cb, () => {
        socket.join(ROOM_NAME);
        socket.emit('game:state', this.engine.getPublicState());
        socket.emit('canvas:sync', this.engine.getStrokes());
        return undefined;
      });
    });

    socket.on('room:peek', (cb) => {
      safeRun(cb, () => {
        socket.join(ROOM_NAME);
        socket.emit('game:state', this.engine.getPublicState());
        return undefined;
      });
    });

    socket.on('player:join', (rawPayload, cb) => {
      safeRun(cb, () => {
        const payload = JoinPlayerSchema.parse(rawPayload);
        socket.join(ROOM_NAME);
        const result = this.engine.joinPlayer(payload);

        this.attachPlayerSocket(socket, result.playerId);

        socket.emit('game:state', this.engine.getPublicState());
        socket.emit('player:privateState', this.engine.getPrivateStateForPlayer(result.playerId));
        socket.emit('canvas:sync', this.engine.getStrokes());
        return result;
      });
    });

    socket.on('player:reclaimSeat', (rawPayload, cb) => {
      safeRun(cb, () => {
        const { playerId } = ReclaimSeatSchema.parse(rawPayload);
        socket.join(ROOM_NAME);
        const result = this.engine.reclaimOfflineSeat(playerId);

        this.attachPlayerSocket(socket, result.playerId);

        socket.emit('game:state', this.engine.getPublicState());
        socket.emit('player:privateState', this.engine.getPrivateStateForPlayer(result.playerId));
        socket.emit('canvas:sync', this.engine.getStrokes());
        return result;
      });
    });

    socket.on('player:claimHost', (rawPayload, cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        const { roomCode } = ClaimHostSchema.parse(rawPayload ?? {});
        this.engine.claimHost(playerId, roomCode);
        return undefined;
      });
    });

    socket.on('player:switchTeam', (rawPayload, cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        const { teamId } = SwitchTeamSchema.parse(rawPayload);
        this.engine.switchTeam(playerId, teamId);
        return undefined;
      });
    });

    socket.on('host:updateSettings', (rawPayload, cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        const patch = UpdateSettingsSchema.parse(rawPayload);
        this.engine.updateSettings(playerId, patch);
        return undefined;
      });
    });

    socket.on('host:updateTeam', (rawPayload, cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        const input = UpdateTeamSchema.parse(rawPayload);
        this.engine.updateTeam(playerId, input);
        return undefined;
      });
    });

    socket.on('host:addTeam', (rawPayload, cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        const input = AddTeamSchema.parse(rawPayload ?? {});
        this.engine.addTeam(playerId, input.name);
        return undefined;
      });
    });

    socket.on('host:removeTeam', (rawPayload, cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        const { teamId } = RemoveTeamSchema.parse(rawPayload);
        this.engine.removeTeam(playerId, teamId);
        return undefined;
      });
    });

    socket.on('host:addVirtualPlayer', (rawPayload, cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        const input = AddVirtualPlayerSchema.parse(rawPayload);
        this.engine.addVirtualPlayer(playerId, input);
        return undefined;
      });
    });

    socket.on('host:startGame', (cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        this.engine.startGame(playerId);
        return undefined;
      });
    });

    socket.on('host:resetToLobby', (cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        this.engine.resetToLobby(playerId);
        return undefined;
      });
    });

    socket.on('host:toggleMidGameRule', (rawPayload, cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        const input = ToggleMidGameRuleSchema.parse(rawPayload);
        this.engine.toggleMidGameRule(playerId, input);
        return undefined;
      });
    });

    socket.on('host:triggerRandomRule', (rawPayload, cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        const input = TriggerRandomRuleSchema.parse(rawPayload ?? {});
        this.engine.triggerRandomRule(playerId, input.mode);
        return undefined;
      });
    });

    socket.on('host:togglePause', (cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        this.engine.togglePause(playerId);
        return undefined;
      });
    });

    socket.on('host:undo', (cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        this.engine.undo(playerId);
        return undefined;
      });
    });

    socket.on('host:movePlayer', (rawPayload, cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        const input = MovePlayerSchema.parse(rawPayload);
        this.engine.movePlayer(playerId, input.playerId, input.teamId);
        return undefined;
      });
    });

    socket.on('host:kickPlayer', (rawPayload, cb) => {
      safeRun(cb, () => {
        const hostId = requirePlayerId();
        const { playerId: targetId } = KickPlayerSchema.parse(rawPayload);
        this.engine.kickPlayer(hostId, targetId);

        const targetSockets = this.playerIdToSockets.get(targetId);
        if (targetSockets) {
          for (const sid of targetSockets) {
            this.io.to(sid).emit('player:kicked', {
              reasonHu: 'A Host eltávolított a játékból.',
            });
            this.socketToPlayerId.delete(sid);
          }
          this.playerIdToSockets.delete(targetId);
        }
        return undefined;
      });
    });

    socket.on('host:transferHost', (rawPayload, cb) => {
      safeRun(cb, () => {
        const hostId = requirePlayerId();
        const { playerId: targetId } = TransferHostSchema.parse(rawPayload);
        this.engine.transferHost(hostId, targetId);
        return undefined;
      });
    });

    socket.on('turn:selectSetup', (rawPayload, cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        const input = SelectTurnSetupSchema.parse(rawPayload);
        this.engine.selectTurnSetup(playerId, input);
        return undefined;
      });
    });

    socket.on('turn:redrawCard', (cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        this.engine.redrawCard(playerId);
        return undefined;
      });
    });

    socket.on('turn:startRound', (cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        this.engine.startRound(playerId);
        return undefined;
      });
    });

    socket.on('turn:judge', (rawPayload, cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        const input = JudgeRoundSchema.parse(rawPayload);
        this.engine.judgeRound(playerId, input);
        return undefined;
      });
    });

    socket.on('turn:resolveSteal', (rawPayload, cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        const input = ResolveStealSchema.parse(rawPayload);
        this.engine.resolveSteal(playerId, input);
        return undefined;
      });
    });

    socket.on('turn:nextTurn', (cb) => {
      safeRun(cb, () => {
        const playerId = requirePlayerId();
        this.engine.nextTurn(playerId);
        return undefined;
      });
    });

    // Real-time drawing events
    socket.on('canvas:strokeStart', (rawPayload) => {
      const playerId = this.socketToPlayerId.get(socket.id);
      if (!playerId) return;
      const parsed = StrokeStartSchema.safeParse(rawPayload);
      if (!parsed.success) return;

      const stroke = this.engine.handleStrokeStart(playerId, parsed.data);
      if (stroke) {
        socket.to(ROOM_NAME).emit('canvas:strokeStart', stroke);
      }
    });

    socket.on('canvas:strokePoints', (rawPayload) => {
      const playerId = this.socketToPlayerId.get(socket.id);
      if (!playerId) return;
      const parsed = StrokePointsSchema.safeParse(rawPayload);
      if (!parsed.success) return;

      const delta = this.engine.handleStrokePoints(playerId, parsed.data);
      if (delta) {
        socket.to(ROOM_NAME).emit('canvas:strokePoints', delta);
      }
    });

    socket.on('canvas:strokeEnd', (rawPayload) => {
      const playerId = this.socketToPlayerId.get(socket.id);
      if (!playerId) return;
      const parsed = StrokeEndSchema.safeParse(rawPayload);
      if (!parsed.success) return;

      if (this.engine.handleStrokeEnd(playerId, parsed.data.strokeId)) {
        socket.to(ROOM_NAME).emit('canvas:strokeEnd', { strokeId: parsed.data.strokeId });
      }
    });

    socket.on('canvas:cursor', (rawPayload) => {
      const playerId = this.socketToPlayerId.get(socket.id);
      if (!playerId || !this.engine.canActorDraw(playerId)) return;
      const parsed = CursorUpdateSchema.safeParse(rawPayload);
      if (!parsed.success) return;

      if (parsed.data === null) {
        socket.to(ROOM_NAME).emit('canvas:cursor', null);
      } else {
        socket.to(ROOM_NAME).volatile.emit('canvas:cursor', parsed.data);
      }
    });

    socket.on('canvas:clear', () => {
      const playerId = this.socketToPlayerId.get(socket.id);
      if (!playerId) return;
      if (this.engine.handleCanvasClear(playerId)) {
        this.io.to(ROOM_NAME).emit('canvas:clear');
      }
    });

    socket.on('canvas:undo', () => {
      const playerId = this.socketToPlayerId.get(socket.id);
      if (!playerId) return;
      const removedId = this.engine.handleCanvasUndo(playerId);
      if (removedId) {
        this.io.to(ROOM_NAME).emit('canvas:undo', { strokeId: removedId });
      }
    });

    socket.on('disconnect', () => {
      const playerId = this.socketToPlayerId.get(socket.id);
      this.socketToPlayerId.delete(socket.id);
      if (!playerId) return;

      const set = this.playerIdToSockets.get(playerId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          this.playerIdToSockets.delete(playerId);
          this.engine.disconnectPlayer(playerId);
        }
      }
    });
  }

  private attachPlayerSocket(socket: TypedSocket, playerId: string): void {
    const prevPlayerId = this.socketToPlayerId.get(socket.id);
    if (prevPlayerId && prevPlayerId !== playerId) {
      const prevSet = this.playerIdToSockets.get(prevPlayerId);
      prevSet?.delete(socket.id);
      if (prevSet && prevSet.size === 0) {
        this.playerIdToSockets.delete(prevPlayerId);
      }
    }

    this.socketToPlayerId.set(socket.id, playerId);
    let set = this.playerIdToSockets.get(playerId);
    if (!set) {
      set = new Set();
      this.playerIdToSockets.set(playerId, set);
    }
    set.add(socket.id);
  }
}

import { z } from 'zod';
import type {
  CursorPacket,
  PrivatePerformerState,
  PublicGameState,
  StrokePacket,
  StrokePointDelta,
} from './types.js';

export const ActivityModeSchema = z.enum(['draw', 'explain', 'mime']);
export const DifficultySchema = z.union([z.literal(3), z.literal(4), z.literal(5)]);
export const ModeDifficultySchema = z.object({
  draw: DifficultySchema.optional(),
  explain: DifficultySchema.optional(),
  mime: DifficultySchema.optional(),
});

export const JoinPlayerSchema = z.object({
  name: z.string().trim().min(1).max(24),
  sessionToken: z.string().min(4).max(128).optional(),
  teamId: z.string().min(1).max(32).optional(),
});

export const SwitchTeamSchema = z.object({
  teamId: z.string().min(1).max(32),
});

export const UpdateTeamSchema = z.object({
  teamId: z.string().min(1).max(32),
  name: z.string().trim().min(1).max(24).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
});

export const AddTeamSchema = z.object({
  name: z.string().trim().min(1).max(24).optional(),
});

export const RemoveTeamSchema = z.object({
  teamId: z.string().min(1).max(32),
});

export const AddVirtualPlayerSchema = z.object({
  name: z.string().trim().min(1).max(24),
  teamId: z.string().min(1).max(32),
});

export const UpdateSettingsSchema = z.object({
  scoringStrategyId: z.string().min(1).optional(),
  boardStrategyId: z.string().min(1).optional(),
  boardLength: z.number().int().min(16).max(72).optional(),
  boardThemeId: z.string().min(1).optional(),
  drawingMedium: z.enum(['screen', 'whiteboard']).optional(),
  controllerMode: z.enum(['multi-phone', 'single-phone']).optional(),
  enabledWordPackIds: z.array(z.string().min(1)).min(1).optional(),
  globalRuleIds: z.array(z.string().min(1)).optional(),
  randomRuleFrequency: z.enum(['off', 'special-only', 'every-round']).optional(),
  specialTileBehavior: z.enum(['barrier', 'random-rule', 'open-round']).optional(),
});

export const ToggleMidGameRuleSchema = z.object({
  pluginId: z.string().min(1),
  enabled: z.boolean(),
  remainingRounds: z.number().int().min(1).max(20).optional(),
});

export const TriggerRandomRuleSchema = z.object({
  mode: ActivityModeSchema.optional(),
});

export const SelectTurnSetupSchema = z.object({
  mode: ActivityModeSchema,
  optionId: z.string().min(1),
});

export const JudgeRoundSchema = z.object({
  result: z.enum(['success', 'fail']),
  winningTeamId: z.string().min(1).optional(),
});

export const ResolveStealSchema = z.object({
  stealingTeamId: z.string().min(1).nullable(),
});

export const MovePlayerSchema = z.object({
  playerId: z.string().min(1),
  teamId: z.string().min(1),
});

export const KickPlayerSchema = z.object({
  playerId: z.string().min(1),
});

export const TransferHostSchema = z.object({
  playerId: z.string().min(1),
});

export const ClaimHostSchema = z.object({
  roomCode: z.string().trim().max(12).optional(),
});

export const ReclaimSeatSchema = z.object({
  playerId: z.string().min(1),
});

export const CanvasPointSchema = z.union([
  z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]),
  z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1)]),
]);

export const StrokeStartSchema = z.object({
  strokeId: z.string().min(1).max(64),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  widthRatio: z.number().min(0.001).max(0.12),
  point: CanvasPointSchema,
});

export const StrokePointsSchema = z.object({
  strokeId: z.string().min(1).max(64),
  points: z.array(CanvasPointSchema).min(1).max(200),
});

export const StrokeEndSchema = z.object({
  strokeId: z.string().min(1).max(64),
});

export const CursorUpdateSchema = z
  .object({
    x: z.number().min(0).max(1),
    y: z.number().min(0).max(1),
    color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
    widthRatio: z.number().min(0.001).max(0.12),
    drawing: z.boolean(),
  })
  .nullable();

export const WordPackEntrySchema = z
  .object({
    word: z.string().trim().min(1).max(120),
    difficulty: DifficultySchema.optional(),
    difficultyByMode: ModeDifficultySchema.optional(),
    category: z.string().trim().min(1).max(40),
    modes: z.array(ActivityModeSchema).min(1).optional(),
    forbiddenWords: z.array(z.string().trim().min(1)).optional(),
    openRound: z.boolean().optional(),
    specialChallenge: z.boolean().optional(),
  })
  .superRefine((entry, ctx) => {
    if (entry.difficulty !== undefined) return;
    const modesToCheck: Array<'draw' | 'explain' | 'mime'> = entry.modes ?? [
      'draw',
      'explain',
      'mime',
    ];
    const missing = modesToCheck.filter((m) => entry.difficultyByMode?.[m] === undefined);
    if (missing.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Provide either "difficulty" or "difficultyByMode" covering: ${missing.join(', ')}`,
        path: ['difficultyByMode'],
      });
    }
  });

export const WordPackFileSchema = z.object({
  id: z.string().trim().min(1).max(48),
  nameHu: z.string().trim().min(1).max(64),
  descriptionHu: z.string().trim().min(1).max(180),
  entries: z.array(WordPackEntrySchema).min(1),
});

export type WordPackFile = z.infer<typeof WordPackFileSchema>;

export interface ActionAck<T = undefined> {
  ok: boolean;
  error?: string;
  data?: T;
}

export interface JoinAckData {
  playerId: string;
  sessionToken: string;
  name?: string;
}

export interface ClientToServerEvents {
  'tv:join': (cb?: (ack: ActionAck) => void) => void;
  'room:peek': (cb?: (ack: ActionAck) => void) => void;
  'player:join': (
    payload: z.infer<typeof JoinPlayerSchema>,
    cb?: (ack: ActionAck<JoinAckData>) => void,
  ) => void;
  'player:reclaimSeat': (
    payload: z.infer<typeof ReclaimSeatSchema>,
    cb?: (ack: ActionAck<JoinAckData>) => void,
  ) => void;
  'player:claimHost': (
    payload: z.infer<typeof ClaimHostSchema>,
    cb?: (ack: ActionAck) => void,
  ) => void;
  'player:switchTeam': (
    payload: z.infer<typeof SwitchTeamSchema>,
    cb?: (ack: ActionAck) => void,
  ) => void;
  'host:updateSettings': (
    payload: z.infer<typeof UpdateSettingsSchema>,
    cb?: (ack: ActionAck) => void,
  ) => void;
  'host:updateTeam': (
    payload: z.infer<typeof UpdateTeamSchema>,
    cb?: (ack: ActionAck) => void,
  ) => void;
  'host:addTeam': (
    payload: z.infer<typeof AddTeamSchema>,
    cb?: (ack: ActionAck) => void,
  ) => void;
  'host:removeTeam': (
    payload: z.infer<typeof RemoveTeamSchema>,
    cb?: (ack: ActionAck) => void,
  ) => void;
  'host:addVirtualPlayer': (
    payload: z.infer<typeof AddVirtualPlayerSchema>,
    cb?: (ack: ActionAck) => void,
  ) => void;
  'host:startGame': (cb?: (ack: ActionAck) => void) => void;
  'host:resetToLobby': (cb?: (ack: ActionAck) => void) => void;
  'host:toggleMidGameRule': (
    payload: z.infer<typeof ToggleMidGameRuleSchema>,
    cb?: (ack: ActionAck) => void,
  ) => void;
  'host:triggerRandomRule': (
    payload: z.infer<typeof TriggerRandomRuleSchema>,
    cb?: (ack: ActionAck) => void,
  ) => void;
  'host:togglePause': (cb?: (ack: ActionAck) => void) => void;
  'host:undo': (cb?: (ack: ActionAck) => void) => void;
  'host:movePlayer': (
    payload: z.infer<typeof MovePlayerSchema>,
    cb?: (ack: ActionAck) => void,
  ) => void;
  'host:kickPlayer': (
    payload: z.infer<typeof KickPlayerSchema>,
    cb?: (ack: ActionAck) => void,
  ) => void;
  'host:transferHost': (
    payload: z.infer<typeof TransferHostSchema>,
    cb?: (ack: ActionAck) => void,
  ) => void;
  'turn:selectSetup': (
    payload: z.infer<typeof SelectTurnSetupSchema>,
    cb?: (ack: ActionAck) => void,
  ) => void;
  'turn:redrawCard': (cb?: (ack: ActionAck) => void) => void;
  'turn:startRound': (cb?: (ack: ActionAck) => void) => void;
  'turn:judge': (
    payload: z.infer<typeof JudgeRoundSchema>,
    cb?: (ack: ActionAck) => void,
  ) => void;
  'turn:resolveSteal': (
    payload: z.infer<typeof ResolveStealSchema>,
    cb?: (ack: ActionAck) => void,
  ) => void;
  'turn:nextTurn': (cb?: (ack: ActionAck) => void) => void;
  'canvas:strokeStart': (payload: z.infer<typeof StrokeStartSchema>) => void;
  'canvas:strokePoints': (payload: z.infer<typeof StrokePointsSchema>) => void;
  'canvas:strokeEnd': (payload: z.infer<typeof StrokeEndSchema>) => void;
  'canvas:cursor': (payload: z.infer<typeof CursorUpdateSchema>) => void;
  'canvas:clear': () => void;
  'canvas:undo': () => void;
}

export interface ServerToClientEvents {
  'game:state': (state: PublicGameState) => void;
  'player:privateState': (privateState: PrivatePerformerState) => void;
  'canvas:sync': (strokes: StrokePacket[]) => void;
  'canvas:strokeStart': (stroke: StrokePacket) => void;
  'canvas:strokePoints': (delta: StrokePointDelta) => void;
  'canvas:strokeEnd': (payload: { strokeId: string }) => void;
  'canvas:cursor': (cursor: CursorPacket | null) => void;
  'canvas:clear': () => void;
  'canvas:undo': (payload: { strokeId: string }) => void;
  'sfx:cue': (payload: {
    cue: 'round-start' | 'success' | 'fail' | 'steal' | 'special' | 'undo' | 'victory';
  }) => void;
  'player:kicked': (payload: { reasonHu: string }) => void;
}

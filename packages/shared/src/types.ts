export type ActivityMode = 'draw' | 'explain' | 'mime';

export type DrawingMedium = 'screen' | 'whiteboard';

export type ControllerMode = 'multi-phone' | 'single-phone';

export type GamePhase =
  | 'LOBBY'
  | 'TURN_SETUP'
  | 'PRE_ROUND'
  | 'ROUND_ACTIVE'
  | 'ROUND_RESOLVE'
  | 'STEAL_PHASE'
  | 'SCORING'
  | 'GAME_OVER';

export type TileType =
  | 'start'
  | 'free'
  | 'draw'
  | 'explain'
  | 'mime'
  | 'special'
  | 'finish';

export type RandomRuleFrequency = 'off' | 'special-only' | 'every-round';

export type SpecialTileBehavior = 'barrier' | 'random-rule' | 'open-round';

export type BoardThemeId = 'classic-professional' | string;

export type RuleScope = 'game' | 'mid-game' | 'round';

export type RuleCategory = 'canvas' | 'constraint' | 'scoring' | 'phase';

export type Difficulty = 3 | 4 | 5;

export type ModeDifficultyMap = Partial<Record<ActivityMode, Difficulty>>;

export interface BoardTile {
  index: number;
  type: TileType;
  label?: string;
  isBarrier?: boolean;
}

export interface CanvasConstraints {
  blindOnPhone: boolean;
  fadeAfterMs: number | null;
  singleStroke: boolean;
  maxStrokes: number | null;
  disableEraser: boolean;
  disableUndo: boolean;
}

export const DEFAULT_CANVAS_CONSTRAINTS: Readonly<CanvasConstraints> = {
  blindOnPhone: false,
  fadeAfterMs: null,
  singleStroke: false,
  maxStrokes: null,
  disableEraser: false,
  disableUndo: false,
};

export interface RulePluginMetadata {
  id: string;
  nameHu: string;
  shortDescHu: string;
  icon: string;
  category: RuleCategory;
  compatibleModes: ActivityMode[];
  scopes: RuleScope[];
  bonusPoints: number;
  isHandicap: boolean;
  requiresDigitalCanvas?: boolean;
}

export interface ActiveRuleInstance {
  pluginId: string;
  source: 'global' | 'mid-game' | 'random' | 'tile';
  remainingRounds?: number;
}

export interface ScoringStrategyMetadata {
  id: string;
  nameHu: string;
  descriptionHu: string;
}

export interface BoardStrategyMetadata {
  id: string;
  nameHu: string;
  descriptionHu: string;
}

export interface WordPackMetadata {
  id: string;
  nameHu: string;
  descriptionHu: string;
  wordCount: number;
  isDynamic?: boolean;
}

export interface RegistryCatalog {
  scoringStrategies: ScoringStrategyMetadata[];
  boardStrategies: BoardStrategyMetadata[];
  rulePlugins: RulePluginMetadata[];
  wordPacks: WordPackMetadata[];
}

export interface TurnOption {
  id: string;
  labelHu: string;
  difficulty: Difficulty;
  durationSec: number;
  basePoints: number;
  failPenalty: number;
}

export interface Team {
  id: string;
  name: string;
  color: string;
  position: number;
  score: number;
  playerIds: string[];
  nextPerformerIndex: number;
}

export interface Player {
  id: string;
  name: string;
  teamId: string | null;
  isHost: boolean;
  connected: boolean;
  isVirtual?: boolean;
}

export interface GameSettings {
  scoringStrategyId: string;
  boardStrategyId: string;
  boardLength: number;
  boardThemeId: BoardThemeId;
  drawingMedium: DrawingMedium;
  controllerMode: ControllerMode;
  enabledWordPackIds: string[];
  globalRuleIds: string[];
  randomRuleFrequency: RandomRuleFrequency;
  specialTileBehavior: SpecialTileBehavior;
}

export interface WordCard {
  id: string;
  word: string;
  difficulty: Difficulty;
  category: string;
  packId: string;
  forbiddenWords?: string[];
  isOpenRound?: boolean;
  isSpecialChallenge?: boolean;
}

export interface TurnOutcome {
  result: 'success' | 'fail' | 'stolen';
  winningTeamId: string | null;
  activeTeamDelta: number;
  stealingTeamDelta: number;
  revealedWord: string;
  reasonHu: string;
  stoppedAtBarrier?: boolean;
  clearedBarrier?: boolean;
}

export interface PublicTurnState {
  turnNumber: number;
  teamId: string;
  performerId: string;
  tileIndex: number;
  tileType: TileType;
  allowedModes: ActivityMode[];
  selectedMode: ActivityMode | null;
  availableOptions: TurnOption[];
  selectedOption: TurnOption | null;
  isOpenRound: boolean;
  isBarrierChallenge: boolean;
  activeRules: ActiveRuleInstance[];
  canvasConstraints: CanvasConstraints;
  durationSec: number;
  timerStartedAt: number | null;
  timerEndAt: number | null;
  pausedRemainingMs: number | null;
  cardDifficulty: Difficulty | null;
  lastOutcome: TurnOutcome | null;
}

export interface PrivatePerformerState {
  turnNumber: number;
  card: WordCard | null;
}

export type CanvasPoint = [number, number] | [number, number, number];

export interface StrokePacket {
  strokeId: string;
  color: string;
  widthRatio: number;
  points: CanvasPoint[];
  createdAt: number;
}

export interface StrokePointDelta {
  strokeId: string;
  points: CanvasPoint[];
  timestamp: number;
}

export interface CursorPacket {
  x: number;
  y: number;
  color: string;
  widthRatio: number;
  drawing: boolean;
}

export interface UndoInfo {
  canUndo: boolean;
  count: number;
  lastLabelHu: string | null;
}

export interface GameToast {
  id: number;
  message: string;
  kind: 'info' | 'success' | 'warning' | 'undo';
}

export interface PublicGameState {
  roomCode: string;
  phase: GamePhase;
  settings: GameSettings;
  tiles: BoardTile[];
  teams: Team[];
  players: Player[];
  activeTeamIndex: number;
  midGameRules: ActiveRuleInstance[];
  turn: PublicTurnState | null;
  winnerTeamId: string | null;
  undo: UndoInfo;
  lastToast: GameToast | null;
  catalog: RegistryCatalog;
}

export interface NetworkInfoResponse {
  lanUrls: string[];
  port: number;
  publicUrl: string | null;
  roomCode: string;
}

export const MODE_LABELS_HU: Record<ActivityMode, string> = {
  draw: 'Rajzolás',
  explain: 'Körülírás',
  mime: 'Mutogatás',
};

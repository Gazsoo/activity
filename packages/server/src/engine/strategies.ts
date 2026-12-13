import type {
  ActiveRuleInstance,
  ActivityMode,
  BoardStrategyMetadata,
  BoardTile,
  CanvasConstraints,
  Difficulty,
  GameSettings,
  RulePluginMetadata,
  ScoringStrategyMetadata,
  Team,
  TurnOption,
  WordCard,
  WordPackMetadata,
} from '@activity/shared';

export interface TurnContext {
  turnNumber: number;
  team: Team;
  teams: Team[];
  tile: BoardTile;
  mode: ActivityMode | null;
  option: TurnOption | null;
  settings: GameSettings;
  activeRules: ActiveRuleInstance[];
  isBarrierChallenge: boolean;
}

export interface MovementResolution {
  newPosition: number;
  stoppedAtBarrier: boolean;
}

export interface MutableTurnConfig {
  durationSec: number;
  isOpenRound: boolean;
  bonusPoints: number;
}

export interface TileLandingEffect {
  triggerRandomRule: boolean;
  triggerOpenRound: boolean;
  bannerHu?: string;
}

export interface IScoringStrategy {
  readonly meta: ScoringStrategyMetadata;
  getTurnOptions(ctx: TurnContext): TurnOption[];
  calculateSuccessPoints(ctx: TurnContext, option: TurnOption): number;
  calculateFailDelta(ctx: TurnContext, option: TurnOption): number;
}

export interface IBoardStrategy {
  readonly meta: BoardStrategyMetadata;
  generateTiles(length: number): BoardTile[];
  getAllowedModesForTile(tile: BoardTile): ActivityMode[];
  isBarrierTile(tile: BoardTile, settings: GameSettings): boolean;
  resolveMovement(
    fromPos: number,
    delta: number,
    tiles: BoardTile[],
    settings: GameSettings,
  ): MovementResolution;
  getTileLandingEffect(tile: BoardTile, settings: GameSettings): TileLandingEffect;
}

export interface IRulePlugin {
  readonly meta: RulePluginMetadata;
  modifyTurnConfig?(ctx: TurnContext, config: MutableTurnConfig): void;
  getCanvasConstraints?(ctx: TurnContext): Partial<CanvasConstraints>;
  modifyScoreDelta?(ctx: TurnContext, result: 'success' | 'fail', currentDelta: number): number;
  shouldEnterStealPhase?(ctx: TurnContext): boolean;
}

export interface IWordProviderStrategy {
  readonly meta: WordPackMetadata;
  drawCard(
    difficulty: Difficulty,
    mode: ActivityMode,
    usedIds: Set<string>,
    rng: () => number,
    options?: { specialOnly?: boolean },
  ): WordCard | null;
}

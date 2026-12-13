import crypto from 'node:crypto';
import {
  DEFAULT_CANVAS_CONSTRAINTS,
  type ActiveRuleInstance,
  type ActivityMode,
  type BoardTile,
  type CanvasConstraints,
  type Difficulty,
  type GamePhase,
  type GameSettings,
  type GameToast,
  type Player,
  type PrivatePerformerState,
  type PublicGameState,
  type PublicTurnState,
  type StrokePacket,
  type StrokePointDelta,
  type Team,
  type TurnOption,
  type TurnOutcome,
  type WordCard,
} from '@activity/shared';
import type { RuleRegistry } from './registry.js';
import type { MutableTurnConfig, TurnContext } from './strategies.js';

export type SfxCue = 'round-start' | 'success' | 'fail' | 'steal' | 'special' | 'undo' | 'victory';

interface InternalPlayer extends Player {
  sessionToken: string;
}

interface EngineSnapshot {
  labelHu: string;
  phase: GamePhase;
  teamProgress: Array<{
    id: string;
    position: number;
    score: number;
    nextPerformerIndex: number;
  }>;
  activeTeamIndex: number;
  turnNumber: number;
  midGameRules: ActiveRuleInstance[];
  turn: PublicTurnState | null;
  currentCard: WordCard | null;
  winnerTeamId: string | null;
  usedWordIds: string[];
  strokes: StrokePacket[];
}

export interface GameEngineHooks {
  onStateChange?: (state: PublicGameState) => void;
  onPrivateStateChange?: (performerId: string | null, privateState: PrivatePerformerState) => void;
  onSfxCue?: (cue: SfxCue) => void;
  onCanvasSync?: (strokes: StrokePacket[]) => void;
}

export interface GameEngineOptions {
  registry: RuleRegistry;
  roomCode?: string;
  hooks?: GameEngineHooks;
  rng?: () => number;
  now?: () => number;
}

const DEFAULT_TEAM_PRESETS = [
  { id: 'team-red', name: 'Piros csapat', color: '#e63946' },
  { id: 'team-blue', name: 'Kék csapat', color: '#2563eb' },
  { id: 'team-green', name: 'Zöld csapat', color: '#16a34a' },
  { id: 'team-yellow', name: 'Sárga csapat', color: '#eab308' },
];

const MAX_UNDO_STEPS = 20;

function generateRoomCode(rng: () => number): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += letters[Math.floor(rng() * letters.length)];
  }
  return out;
}

function deepClone<T>(value: T): T {
  return structuredClone(value);
}

export class GameEngine {
  private readonly registry: RuleRegistry;
  private readonly hooks: GameEngineHooks;
  private readonly rng: () => number;
  private readonly now: () => number;

  private readonly roomCode: string;
  private phase: GamePhase = 'LOBBY';
  private settings: GameSettings;
  private tiles: BoardTile[] = [];
  private teams: Team[] = [];
  private players = new Map<string, InternalPlayer>();
  private tokenToPlayerId = new Map<string, string>();

  private activeTeamIndex = 0;
  private turnNumber = 0;
  private midGameRules: ActiveRuleInstance[] = [];
  private turn: PublicTurnState | null = null;
  private currentCard: WordCard | null = null;
  private winnerTeamId: string | null = null;
  private usedWordIds = new Set<string>();
  private strokes: StrokePacket[] = [];
  private strokeLockedBySingleStroke = false;

  private undoStack: EngineSnapshot[] = [];
  private toastSeq = 0;
  private lastToast: GameToast | null = null;
  private roundTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: GameEngineOptions) {
    this.registry = options.registry;
    this.hooks = options.hooks ?? {};
    this.rng = options.rng ?? Math.random;
    this.now = options.now ?? Date.now;
    this.roomCode = options.roomCode ?? generateRoomCode(this.rng);

    const availablePackIds = this.registry.getAllWordProviders().map((p) => p.meta.id);
    const defaultPacks = availablePackIds.length > 0 ? availablePackIds : ['absurd-combo'];

    this.settings = {
      scoringStrategyId: 'classic',
      boardStrategyId: 'classic-oval',
      boardLength: 42,
      boardThemeId: 'classic-professional',
      drawingMedium: 'screen',
      controllerMode: 'multi-phone',
      enabledWordPackIds: defaultPacks,
      globalRuleIds: [],
      randomRuleFrequency: 'special-only',
      specialTileBehavior: 'barrier',
    };

    this.teams = DEFAULT_TEAM_PRESETS.slice(0, 2).map((preset) => ({
      id: preset.id,
      name: preset.name,
      color: preset.color,
      position: 0,
      score: 0,
      playerIds: [],
      nextPerformerIndex: 0,
    }));

    this.rebuildBoardTiles();
  }

  destroy(): void {
    this.clearRoundTimer();
  }

  getRoomCode(): string {
    return this.roomCode;
  }

  getPublicState(): PublicGameState {
    return {
      roomCode: this.roomCode,
      phase: this.phase,
      settings: deepClone(this.settings),
      tiles: deepClone(this.tiles),
      teams: deepClone(this.teams),
      players: Array.from(this.players.values()).map(({ sessionToken: _t, ...pub }) => ({ ...pub })),
      activeTeamIndex: this.activeTeamIndex,
      midGameRules: deepClone(this.midGameRules),
      turn: this.turn ? deepClone(this.turn) : null,
      winnerTeamId: this.winnerTeamId,
      undo: {
        canUndo: this.undoStack.length > 0,
        count: this.undoStack.length,
        lastLabelHu:
          this.undoStack.length > 0
            ? this.undoStack[this.undoStack.length - 1].labelHu
            : null,
      },
      lastToast: this.lastToast ? { ...this.lastToast } : null,
      catalog: this.registry.getCatalog(),
    };
  }

  getPrivateStateForPlayer(playerId: string): PrivatePerformerState {
    const player = this.players.get(playerId);
    const isDesignatedViewer =
      this.turn !== null &&
      (this.settings.controllerMode === 'single-phone'
        ? Boolean(player?.isHost)
        : this.turn.performerId === playerId);
    const canViewCard =
      isDesignatedViewer &&
      (this.phase === 'PRE_ROUND' ||
        this.phase === 'ROUND_ACTIVE' ||
        this.phase === 'ROUND_RESOLVE');

    return {
      turnNumber: this.turn?.turnNumber ?? 0,
      card: canViewCard && this.currentCard ? deepClone(this.currentCard) : null,
    };
  }

  getStrokes(): StrokePacket[] {
    return deepClone(this.strokes);
  }

  // ---------------------------------------------------------------------------
  // Players & Teams
  // ---------------------------------------------------------------------------

  joinPlayer(input: {
    name: string;
    sessionToken?: string;
    teamId?: string;
  }): { playerId: string; sessionToken: string } {
    // Reconnect by existing sessionToken
    if (input.sessionToken) {
      const existingId = this.tokenToPlayerId.get(input.sessionToken);
      if (existingId) {
        const existing = this.players.get(existingId);
        if (existing) {
          existing.connected = true;
          if (input.name.trim()) {
            existing.name = input.name.trim();
          }
          this.ensureHostAssigned();
          this.emitState();
          this.emitPrivateState();
          return { playerId: existing.id, sessionToken: existing.sessionToken };
        }
      }
    }

    const playerId = `p-${crypto.randomBytes(6).toString('hex')}`;
    const sessionToken = input.sessionToken ?? crypto.randomBytes(16).toString('hex');

    const targetTeam = this.resolveJoinTeam(input.teamId);
    const hasAnyHost = Array.from(this.players.values()).some((p) => p.isHost);

    const player: InternalPlayer = {
      id: playerId,
      name: input.name.trim(),
      teamId: targetTeam.id,
      isHost: !hasAnyHost,
      connected: true,
      sessionToken,
    };

    this.players.set(playerId, player);
    this.tokenToPlayerId.set(sessionToken, playerId);
    targetTeam.playerIds.push(playerId);

    this.emitState();
    return { playerId, sessionToken };
  }

  disconnectPlayer(playerId: string): void {
    const player = this.players.get(playerId);
    if (!player) return;
    player.connected = false;
    this.emitState();
  }

  /**
   * Reclaims an offline player's exact seat (team, Host role, active performer word)
   * from a new phone/browser after lost localStorage, rotating the sessionToken safely.
   */
  reclaimOfflineSeat(targetPlayerId: string): {
    playerId: string;
    sessionToken: string;
    name: string;
  } {
    const target = this.players.get(targetPlayerId);
    if (!target || target.isVirtual) {
      throw new Error('A kiválasztott játékos nem található.');
    }
    if (target.connected) {
      throw new Error('Ez a játékos jelenleg aktív (online), nem vehető át a helye.');
    }

    // Rotate session token so the lost device/token can no longer hijack the seat
    this.tokenToPlayerId.delete(target.sessionToken);
    const freshToken = crypto.randomBytes(16).toString('hex');
    target.sessionToken = freshToken;
    target.connected = true;
    this.tokenToPlayerId.set(freshToken, target.id);

    this.setToast(`🔄 ${target.name} visszacsatlakozott a helyére!`, 'info');
    this.emitState();
    this.emitPrivateState();
    return {
      playerId: target.id,
      sessionToken: freshToken,
      name: target.name,
    };
  }

  /**
   * Lets any connected player claim Host:
   * - Free 1-tap takeover whenever no Host is currently connected.
   * - Requires the 4-letter TV roomCode if the current Host is still online.
   */
  claimHost(playerId: string, roomCode?: string): void {
    const claimant = this.players.get(playerId);
    if (!claimant) {
      throw new Error('Ismeretlen játékos.');
    }
    if (claimant.isHost) {
      return;
    }

    const hasConnectedHost = Array.from(this.players.values()).some(
      (p) => p.isHost && p.connected,
    );

    if (hasConnectedHost) {
      const normalized = (roomCode ?? '').trim().toUpperCase();
      if (!normalized || normalized !== this.roomCode) {
        throw new Error(
          'A jelenlegi Host még aktív — az átvételhez add meg a TV-n látható 4 betűs szobakódot!',
        );
      }
    }

    for (const p of this.players.values()) {
      p.isHost = p.id === claimant.id;
    }
    this.setToast(`👑 ${claimant.name} átvette a Host szerepet!`, 'info');
    this.emitState();
    this.emitPrivateState();
  }

  switchTeam(playerId: string, teamId: string): void {
    if (this.phase !== 'LOBBY') {
      throw new Error('Csapatot csak a lobbiban lehet önállóan váltani (a Host bármikor áthelyezhet).');
    }
    this.assignPlayerToTeam(playerId, teamId);
    this.emitState();
  }

  movePlayer(hostId: string, playerId: string, teamId: string): void {
    this.assertHost(hostId);
    this.assignPlayerToTeam(playerId, teamId);
    this.emitState();
  }

  kickPlayer(hostId: string, playerId: string): void {
    this.assertHost(hostId);
    if (hostId === playerId) {
      throw new Error('A Host nem rúghatja ki saját magát.');
    }
    const player = this.players.get(playerId);
    if (!player) return;

    this.removePlayerFromAllTeams(playerId);
    this.players.delete(playerId);
    this.tokenToPlayerId.delete(player.sessionToken);
    this.ensureHostAssigned();

    // If kicked player was the active performer, pick another teammate
    if (this.turn && this.turn.performerId === playerId) {
      const team = this.teams.find((t) => t.id === this.turn?.teamId);
      if (team && team.playerIds.length > 0) {
        this.turn.performerId = team.playerIds[0];
      }
    }

    this.emitState();
    this.emitPrivateState();
  }

  addVirtualPlayer(hostId: string, input: { name: string; teamId: string }): string {
    this.assertHost(hostId);
    const team = this.teams.find((t) => t.id === input.teamId);
    if (!team) {
      throw new Error('A kiválasztott csapat nem található.');
    }
    const cleanName = input.name.trim();
    if (!cleanName) {
      throw new Error('Adj meg egy játékosnevet.');
    }

    const playerId = `v-${crypto.randomBytes(5).toString('hex')}`;
    const player: InternalPlayer = {
      id: playerId,
      name: cleanName,
      teamId: team.id,
      isHost: false,
      connected: true,
      isVirtual: true,
      sessionToken: `virtual-${playerId}`,
    };

    this.players.set(playerId, player);
    team.playerIds.push(playerId);
    this.emitState();
    return playerId;
  }

  transferHost(hostId: string, targetPlayerId: string): void {
    this.assertHost(hostId);
    const target = this.players.get(targetPlayerId);
    if (!target || target.isVirtual) {
      throw new Error('A kiválasztott játékos nem található vagy virtuális játékos.');
    }
    for (const p of this.players.values()) {
      p.isHost = p.id === targetPlayerId;
    }
    this.setToast(`${target.name} lett az új játékmester (Host).`, 'info');
    this.emitState();
    this.emitPrivateState();
  }

  addTeam(hostId: string, customName?: string): void {
    this.assertHost(hostId);
    if (this.phase !== 'LOBBY') {
      throw new Error('Csapatot csak a játék indítása előtt lehet hozzáadni.');
    }
    if (this.teams.length >= 4) {
      throw new Error('Legfeljebb 4 csapat lehet egy játékban.');
    }

    const usedIds = new Set(this.teams.map((t) => t.id));
    const preset =
      DEFAULT_TEAM_PRESETS.find((p) => !usedIds.has(p.id)) ?? {
        id: `team-${crypto.randomBytes(3).toString('hex')}`,
        name: `Csapat ${this.teams.length + 1}`,
        color: '#9333ea',
      };

    this.teams.push({
      id: preset.id,
      name: customName?.trim() || preset.name,
      color: preset.color,
      position: 0,
      score: 0,
      playerIds: [],
      nextPerformerIndex: 0,
    });
    this.emitState();
  }

  removeTeam(hostId: string, teamId: string): void {
    this.assertHost(hostId);
    if (this.phase !== 'LOBBY') {
      throw new Error('Csapatot csak a játék indítása előtt lehet törölni.');
    }
    if (this.teams.length <= 2) {
      throw new Error('Legalább 2 csapat szükséges a játékhoz.');
    }

    const idx = this.teams.findIndex((t) => t.id === teamId);
    if (idx === -1) return;
    const [removed] = this.teams.splice(idx, 1);

    // Move displaced players to the first remaining team
    const fallback = this.teams[0];
    for (const pid of removed.playerIds) {
      const player = this.players.get(pid);
      if (player) {
        player.teamId = fallback.id;
        fallback.playerIds.push(pid);
      }
    }
    this.emitState();
  }

  updateTeam(hostId: string, input: { teamId: string; name?: string; color?: string }): void {
    this.assertHost(hostId);
    const team = this.teams.find((t) => t.id === input.teamId);
    if (!team) {
      throw new Error('A csapat nem található.');
    }
    if (input.name?.trim()) team.name = input.name.trim();
    if (input.color) team.color = input.color;
    this.emitState();
  }

  // ---------------------------------------------------------------------------
  // Lobby Settings & Mid-Game Rule Injection
  // ---------------------------------------------------------------------------

  updateSettings(hostId: string, patch: Partial<GameSettings>): void {
    this.assertHost(hostId);

    if (patch.scoringStrategyId !== undefined) {
      this.registry.getScoringStrategy(patch.scoringStrategyId);
      this.settings.scoringStrategyId = patch.scoringStrategyId;
    }
    if (patch.boardStrategyId !== undefined) {
      this.registry.getBoardStrategy(patch.boardStrategyId);
      this.settings.boardStrategyId = patch.boardStrategyId;
    }
    if (patch.boardLength !== undefined) {
      this.settings.boardLength = patch.boardLength;
    }
    if (patch.boardThemeId !== undefined) {
      this.settings.boardThemeId = patch.boardThemeId;
    }
    if (patch.drawingMedium !== undefined) {
      this.settings.drawingMedium = patch.drawingMedium;
    }
    if (patch.controllerMode !== undefined) {
      this.settings.controllerMode = patch.controllerMode;
    }
    if (patch.enabledWordPackIds !== undefined) {
      const validIds = patch.enabledWordPackIds.filter((id) => this.registry.getWordProvider(id));
      if (validIds.length === 0) {
        throw new Error('Legalább egy érvényes szócsomagot ki kell választani.');
      }
      this.settings.enabledWordPackIds = validIds;
    }
    if (patch.globalRuleIds !== undefined) {
      this.settings.globalRuleIds = patch.globalRuleIds.filter((id) =>
        Boolean(this.registry.getRulePlugin(id)),
      );
    }
    if (patch.randomRuleFrequency !== undefined) {
      this.settings.randomRuleFrequency = patch.randomRuleFrequency;
    }
    if (patch.specialTileBehavior !== undefined) {
      this.settings.specialTileBehavior = patch.specialTileBehavior;
    }

    if (this.phase === 'LOBBY') {
      this.rebuildBoardTiles();
    } else if (this.turn && (this.phase === 'TURN_SETUP' || this.phase === 'PRE_ROUND')) {
      this.recomputeCurrentTurnRules();
    }

    this.emitState();
  }

  toggleMidGameRule(
    hostId: string,
    input: { pluginId: string; enabled: boolean; remainingRounds?: number },
  ): void {
    this.assertHost(hostId);
    const plugin = this.registry.getRulePlugin(input.pluginId);
    if (!plugin) {
      throw new Error(`Ismeretlen szabály: ${input.pluginId}`);
    }

    if (this.phase !== 'LOBBY') {
      this.pushUndoSnapshot('Szabálymódosítás előtt');
    }

    this.midGameRules = this.midGameRules.filter((r) => r.pluginId !== input.pluginId);
    if (input.enabled) {
      this.midGameRules.push({
        pluginId: input.pluginId,
        source: 'mid-game',
        remainingRounds: input.remainingRounds,
      });
      this.setToast(`Aktív szabály hozzáadva: ${plugin.meta.icon} ${plugin.meta.nameHu}`, 'info');
    } else {
      this.setToast(`Szabály kikapcsolva: ${plugin.meta.nameHu}`, 'info');
    }

    if (this.turn && (this.phase === 'TURN_SETUP' || this.phase === 'PRE_ROUND')) {
      this.recomputeCurrentTurnRules();
    }
    this.emitState();
  }

  triggerRandomRule(hostId: string, preferredMode?: ActivityMode): void {
    this.assertHost(hostId);
    const mode: ActivityMode =
      preferredMode ?? this.turn?.selectedMode ?? this.turn?.allowedModes[0] ?? 'draw';

    const existingIds = new Set<string>([
      ...this.settings.globalRuleIds,
      ...this.midGameRules.map((r) => r.pluginId),
      ...(this.turn?.activeRules.map((r) => r.pluginId) ?? []),
    ]);

    const picked = this.registry.pickRandomRule(mode, existingIds, this.rng, {
      allowDigitalCanvasRules: this.settings.drawingMedium === 'screen',
    });
    if (!picked) {
      throw new Error('Nincs több új, ehhez a módhoz illő véletlen nehezítés.');
    }

    if (this.phase !== 'LOBBY') {
      this.pushUndoSnapshot('Véletlen szabály előtt');
    }

    this.midGameRules.push({
      pluginId: picked.meta.id,
      source: 'random',
      remainingRounds: 1,
    });

    if (this.turn && (this.phase === 'TURN_SETUP' || this.phase === 'PRE_ROUND')) {
      this.recomputeCurrentTurnRules();
    }

    this.setToast(`Véletlen nehezítés kisorsolva: ${picked.meta.icon} ${picked.meta.nameHu}!`, 'warning');
    this.hooks.onSfxCue?.('special');
    this.emitState();
  }

  // ---------------------------------------------------------------------------
  // Game Lifecycle
  // ---------------------------------------------------------------------------

  startGame(hostId: string): void {
    this.assertHost(hostId);
    if (this.phase !== 'LOBBY' && this.phase !== 'GAME_OVER') {
      throw new Error('A játék már folyamatban van.');
    }

    if (this.settings.controllerMode === 'single-phone') {
      if (this.teams.length < 2) {
        throw new Error('Legalább 2 csapat szükséges az indításhoz.');
      }
      this.teams = this.teams.map((t) => ({
        ...t,
        position: 0,
        score: 0,
        nextPerformerIndex: 0,
      }));
    } else {
      const activeTeams = this.teams.filter((t) => t.playerIds.length > 0);
      if (activeTeams.length < 2) {
        throw new Error('Legalább 2 csapatban kell játékosnak lennie az indításhoz.');
      }

      // Keep only populated teams for play if more than 2 exist and some are empty
      this.teams = activeTeams.map((t) => ({
        ...t,
        position: 0,
        score: 0,
        nextPerformerIndex: 0,
      }));
    }

    this.clearRoundTimer();
    this.rebuildBoardTiles();
    this.activeTeamIndex = 0;
    this.turnNumber = 0;
    this.midGameRules = [];
    this.winnerTeamId = null;
    this.usedWordIds.clear();
    this.strokes = [];
    this.strokeLockedBySingleStroke = false;
    this.undoStack = [];
    this.currentCard = null;

    this.beginTurn();
  }

  resetToLobby(hostId: string): void {
    this.assertHost(hostId);
    this.clearRoundTimer();
    this.phase = 'LOBBY';
    this.turn = null;
    this.currentCard = null;
    this.winnerTeamId = null;
    this.midGameRules = [];
    this.strokes = [];
    this.strokeLockedBySingleStroke = false;
    this.undoStack = [];
    for (const team of this.teams) {
      team.position = 0;
      team.score = 0;
      team.nextPerformerIndex = 0;
    }
    this.setToast('Visszatérés a lobbiba.', 'info');
    this.emitState();
    this.emitPrivateState();
    this.hooks.onCanvasSync?.([]);
  }

  selectTurnSetup(actorId: string, input: { mode: ActivityMode; optionId: string }): void {
    this.assertPerformerOrHost(actorId);
    if (this.phase !== 'TURN_SETUP' || !this.turn) {
      throw new Error('Most nem lehet módot vagy pontszámot választani.');
    }

    if (!this.turn.allowedModes.includes(input.mode)) {
      throw new Error('Ez a játékmód ezen a mezőn nem választható.');
    }

    const option = this.turn.availableOptions.find((o) => o.id === input.optionId);
    if (!option) {
      throw new Error('Érvénytelen nehézségi / licit opció.');
    }

    this.pushUndoSnapshot(`${this.getActiveTeam().name} választása előtt`);

    this.turn.selectedMode = input.mode;
    this.turn.selectedOption = option;

    // Resolve tile effect + random rule rolling now that mode is known
    const board = this.registry.getBoardStrategy(this.settings.boardStrategyId);
    const tile = this.tiles[this.turn.tileIndex];
    const tileEffect = board.getTileLandingEffect(tile, this.settings);

    const turnRolledRules: ActiveRuleInstance[] = [];
    const shouldRollRandom =
      this.settings.randomRuleFrequency === 'every-round' ||
      (this.settings.randomRuleFrequency === 'special-only' && tileEffect.triggerRandomRule);

    if (shouldRollRandom) {
      const exclude = new Set<string>([
        ...this.settings.globalRuleIds,
        ...this.midGameRules.map((r) => r.pluginId),
      ]);
      const rolled = this.registry.pickRandomRule(input.mode, exclude, this.rng, {
        allowDigitalCanvasRules: this.settings.drawingMedium === 'screen',
      });
      if (rolled) {
        turnRolledRules.push({
          pluginId: rolled.meta.id,
          source: tileEffect.triggerRandomRule ? 'tile' : 'random',
        });
      }
    }

    this.turn.isOpenRound = !this.turn.isBarrierChallenge && tileEffect.triggerOpenRound;
    this.turn.activeRules = this.composeTurnRules(input.mode, turnRolledRules);

    this.applyRulesToTurnConfig();

    const card = this.drawWordCard(option.difficulty, input.mode, {
      specialOnly: this.turn.isBarrierChallenge,
    });
    this.currentCard = card;
    this.usedWordIds.add(card.id);
    this.turn.cardCategory = card.category;
    this.turn.cardDifficulty = card.difficulty;
    if (card.isOpenRound && !this.turn.isBarrierChallenge) {
      this.turn.isOpenRound = true;
    }

    this.phase = 'PRE_ROUND';

    if (this.turn.isBarrierChallenge) {
      this.setToast('🚧 S-SOROMPÓ FELADVÁNY — találd ki az áttöréshez!', 'warning');
      this.hooks.onSfxCue?.('special');
    } else if (turnRolledRules.length > 0) {
      const plugin = this.registry.getRulePlugin(turnRolledRules[0].pluginId);
      if (plugin) {
        this.setToast(`Extra szabály ebben a körben: ${plugin.meta.icon} ${plugin.meta.nameHu}!`, 'warning');
        this.hooks.onSfxCue?.('special');
      }
    } else if (this.turn.isOpenRound) {
      this.setToast('NYÍLT KÖR — minden csapat tippelhet egyszerre!', 'warning');
      this.hooks.onSfxCue?.('special');
    }

    this.emitState();
    this.emitPrivateState();
  }

  redrawCard(actorId: string): void {
    this.assertPerformerOrHost(actorId);
    if (this.phase !== 'PRE_ROUND' || !this.turn || !this.turn.selectedMode || !this.turn.selectedOption) {
      throw new Error('Kártyát csak a kör indítása előtt lehet újrakeverni.');
    }

    this.pushUndoSnapshot('Előző kártya visszaállítása');
    const card = this.drawWordCard(this.turn.selectedOption.difficulty, this.turn.selectedMode, {
      specialOnly: this.turn.isBarrierChallenge,
    });
    this.currentCard = card;
    this.usedWordIds.add(card.id);
    this.turn.cardCategory = card.category;
    this.turn.cardDifficulty = card.difficulty;

    this.setToast('Új kártya húzva!', 'info');
    this.emitState();
    this.emitPrivateState();
  }

  startRound(actorId: string): void {
    this.assertPerformerOrHost(actorId);
    if (this.phase !== 'PRE_ROUND' || !this.turn) {
      throw new Error('A kör nem indítható ebben a fázisban.');
    }

    this.strokes = [];
    this.strokeLockedBySingleStroke = false;
    this.hooks.onCanvasSync?.([]);

    const startTs = this.now();
    this.turn.timerStartedAt = startTs;
    this.turn.timerEndAt = startTs + this.turn.durationSec * 1000;
    this.turn.pausedRemainingMs = null;
    this.phase = 'ROUND_ACTIVE';

    this.scheduleRoundTimer(this.turn.durationSec * 1000);
    this.hooks.onSfxCue?.('round-start');
    this.emitState();
    this.emitPrivateState();
  }

  togglePause(hostId: string): void {
    this.assertHost(hostId);
    if (this.phase !== 'ROUND_ACTIVE' || !this.turn) {
      throw new Error('Szüneteltetni csak aktív kör közben lehet.');
    }

    if (this.turn.pausedRemainingMs === null) {
      const remaining = Math.max(0, (this.turn.timerEndAt ?? this.now()) - this.now());
      this.clearRoundTimer();
      this.turn.pausedRemainingMs = remaining;
      this.turn.timerEndAt = null;
      this.setToast('Időzítő megállítva.', 'info');
    } else {
      const remaining = this.turn.pausedRemainingMs;
      this.turn.pausedRemainingMs = null;
      this.turn.timerEndAt = this.now() + remaining;
      this.scheduleRoundTimer(remaining);
      this.setToast('Időzítő folytatva!', 'info');
    }

    this.emitState();
  }

  judgeRound(
    actorId: string,
    input: { result: 'success' | 'fail'; winningTeamId?: string },
  ): void {
    this.assertPerformerOrHost(actorId);
    if ((this.phase !== 'ROUND_ACTIVE' && this.phase !== 'ROUND_RESOLVE') || !this.turn || !this.turn.selectedOption) {
      throw new Error('Most nincs elbírálható kör.');
    }

    this.pushUndoSnapshot(`${this.getActiveTeam().name} körének elbírálása előtt`);
    this.clearRoundTimer();
    this.turn.timerEndAt = null;
    this.turn.pausedRemainingMs = null;

    const ctx = this.buildTurnContext();
    const scoring = this.registry.getScoringStrategy(this.settings.scoringStrategyId);
    const activeTeam = this.getActiveTeam();
    const option = this.turn.selectedOption;
    const revealedWord = this.currentCard?.word ?? '';

    if (input.result === 'success') {
      const handicapBonus = this.computeHandicapBonusPoints();
      let delta = scoring.calculateSuccessPoints(ctx, option) + handicapBonus;

      for (const active of this.turn.activeRules) {
        const plugin = this.registry.getRulePlugin(active.pluginId);
        if (plugin?.modifyScoreDelta) {
          delta = plugin.modifyScoreDelta(ctx, 'success', delta);
        }
      }
      delta = Math.max(1, delta);

      const winnerTeam =
        this.turn.isOpenRound && input.winningTeamId
          ? this.teams.find((t) => t.id === input.winningTeamId) ?? activeTeam
          : activeTeam;

      const board = this.registry.getBoardStrategy(this.settings.boardStrategyId);
      const finishIndex = this.tiles.length - 1;
      const move = board.resolveMovement(winnerTeam.position, delta, this.tiles, this.settings);
      const actualSteps = move.newPosition - winnerTeam.position;
      const clearedBarrier =
        this.turn.isBarrierChallenge && winnerTeam.id === activeTeam.id && !move.stoppedAtBarrier;

      winnerTeam.position = move.newPosition;
      winnerTeam.score += delta;

      const bonusNote = handicapBonus > 0 ? ` (+${handicapBonus} nehezítés bónusz!)` : '';
      let reasonHu = `${winnerTeam.name} kitalálta! +${actualSteps} lépés${bonusNote}`;
      if (move.stoppedAtBarrier) {
        reasonHu = `🚧 ${winnerTeam.name} megállt az S-sorompónál! Csak egy nehezebb S-feladvánnyal juthat át!`;
      } else if (clearedBarrier) {
        reasonHu = `🚧💥 ${winnerTeam.name} áttörte az S-sorompót! +${actualSteps} lépés${bonusNote}`;
      }

      const outcome: TurnOutcome = {
        result: 'success',
        winningTeamId: winnerTeam.id,
        activeTeamDelta: winnerTeam.id === activeTeam.id ? actualSteps : 0,
        stealingTeamDelta: winnerTeam.id !== activeTeam.id ? actualSteps : 0,
        revealedWord,
        reasonHu,
        stoppedAtBarrier: move.stoppedAtBarrier,
        clearedBarrier,
      };
      this.turn.lastOutcome = outcome;

      if (winnerTeam.position >= finishIndex) {
        this.winnerTeamId = winnerTeam.id;
        this.phase = 'GAME_OVER';
        this.hooks.onSfxCue?.('victory');
        this.setToast(`🏆 ${winnerTeam.name} megnyerte a játékot!`, 'success');
      } else {
        this.phase = 'SCORING';
        if (move.stoppedAtBarrier) {
          this.hooks.onSfxCue?.('special');
          this.setToast(`🚧 ${winnerTeam.name} elérte az S-sorompót!`, 'warning');
        } else if (clearedBarrier) {
          this.hooks.onSfxCue?.('success');
          this.setToast(`🚧💥 ${winnerTeam.name} áttörte az S-sorompót!`, 'success');
        } else {
          this.hooks.onSfxCue?.('success');
        }
      }

      this.emitState();
      this.emitPrivateState();
      return;
    }

    // Fail branch — check if any active plugin triggers STEAL_PHASE (e.g. Rablás)
    const shouldSteal =
      !this.turn.isOpenRound &&
      this.turn.activeRules.some((r) => this.registry.getRulePlugin(r.pluginId)?.shouldEnterStealPhase?.(ctx));

    if (shouldSteal) {
      this.phase = 'STEAL_PHASE';
      this.hooks.onSfxCue?.('steal');
      this.setToast('RABLÁS! A többi csapat tehet 1-1 gyors tippet!', 'warning');
      this.emitState();
      this.emitPrivateState();
      return;
    }

    this.applyFailOutcome(ctx, activeTeam, option, revealedWord, null);
  }

  resolveSteal(actorId: string, input: { stealingTeamId: string | null }): void {
    this.assertPerformerOrHost(actorId);
    if (this.phase !== 'STEAL_PHASE' || !this.turn || !this.turn.selectedOption) {
      throw new Error('Most nincs rablási fázis.');
    }

    this.pushUndoSnapshot('Rablás elbírálása előtt');
    const ctx = this.buildTurnContext();
    const activeTeam = this.getActiveTeam();
    const option = this.turn.selectedOption;
    const revealedWord = this.currentCard?.word ?? '';

    const stealingTeam = input.stealingTeamId
      ? this.teams.find((t) => t.id === input.stealingTeamId && t.id !== activeTeam.id) ?? null
      : null;

    this.applyFailOutcome(ctx, activeTeam, option, revealedWord, stealingTeam);
  }

  nextTurn(actorId: string): void {
    this.assertPerformerOrHost(actorId);
    if (this.phase !== 'SCORING') {
      throw new Error('Csak a pontozás után lehet a következő körre lépni.');
    }

    this.pushUndoSnapshot('Előző kör eredménye');

    // Decrement temporary mid-game rules
    const nextMidGame: ActiveRuleInstance[] = [];
    for (const rule of this.midGameRules) {
      if (rule.remainingRounds === undefined) {
        nextMidGame.push(rule);
      } else if (rule.remainingRounds > 1) {
        nextMidGame.push({ ...rule, remainingRounds: rule.remainingRounds - 1 });
      }
    }
    this.midGameRules = nextMidGame;

    // Rotate performer on the team that just played, then advance to next team
    const currentTeam = this.getActiveTeam();
    if (currentTeam.playerIds.length > 0) {
      currentTeam.nextPerformerIndex =
        (currentTeam.nextPerformerIndex + 1) % currentTeam.playerIds.length;
    }
    this.activeTeamIndex = (this.activeTeamIndex + 1) % this.teams.length;

    this.beginTurn();
  }

  undo(hostId: string): void {
    this.assertHost(hostId);
    const snap = this.undoStack.pop();
    if (!snap) {
      throw new Error('Nincs több visszavonható lépés.');
    }

    this.clearRoundTimer();
    this.phase = snap.phase;
    this.activeTeamIndex = Math.min(snap.activeTeamIndex, Math.max(0, this.teams.length - 1));
    this.turnNumber = snap.turnNumber;
    this.midGameRules = deepClone(snap.midGameRules);
    this.turn = snap.turn ? deepClone(snap.turn) : null;
    this.currentCard = snap.currentCard ? deepClone(snap.currentCard) : null;
    this.winnerTeamId = snap.winnerTeamId;
    this.usedWordIds = new Set(snap.usedWordIds);
    this.strokes = deepClone(snap.strokes);
    this.strokeLockedBySingleStroke = false;

    // Restore team progress while preserving any live roster edits
    for (const savedTeam of snap.teamProgress) {
      const liveTeam = this.teams.find((t) => t.id === savedTeam.id);
      if (liveTeam) {
        liveTeam.position = savedTeam.position;
        liveTeam.score = savedTeam.score;
        liveTeam.nextPerformerIndex = savedTeam.nextPerformerIndex;
      }
    }

    // If restored into ROUND_ACTIVE, resume timer cleanly from remaining duration
    if (this.phase === 'ROUND_ACTIVE' && this.turn) {
      const resumeMs =
        this.turn.pausedRemainingMs ??
        Math.max(10000, this.turn.durationSec * 1000);
      this.turn.pausedRemainingMs = null;
      this.turn.timerStartedAt = this.now();
      this.turn.timerEndAt = this.now() + resumeMs;
      this.scheduleRoundTimer(resumeMs);
    }

    this.setToast(`↩️ Visszalépés: ${snap.labelHu}`, 'undo');
    this.hooks.onSfxCue?.('undo');
    this.hooks.onCanvasSync?.(this.getStrokes());
    this.emitState();
    this.emitPrivateState();
  }

  // ---------------------------------------------------------------------------
  // Real-Time Drawing Canvas Handling
  // ---------------------------------------------------------------------------

  handleStrokeStart(
    actorId: string,
    payload: { strokeId: string; color: string; widthRatio: number; point: [number, number] },
  ): StrokePacket | null {
    if (!this.canDraw(actorId) || !this.turn) return null;

    const constraints = this.turn.canvasConstraints;
    if (constraints.singleStroke && this.strokeLockedBySingleStroke) {
      return null;
    }
    if (constraints.maxStrokes !== null && this.strokes.length >= constraints.maxStrokes) {
      return null;
    }

    const packet: StrokePacket = {
      strokeId: payload.strokeId,
      color: payload.color,
      widthRatio: payload.widthRatio,
      points: [payload.point],
      createdAt: this.now(),
    };
    this.strokes.push(packet);
    return packet;
  }

  handleStrokePoints(
    actorId: string,
    payload: { strokeId: string; points: Array<[number, number]> },
  ): StrokePointDelta | null {
    if (!this.canDraw(actorId)) return null;
    const stroke = this.strokes.find((s) => s.strokeId === payload.strokeId);
    if (!stroke) return null;

    stroke.points.push(...payload.points);
    return {
      strokeId: payload.strokeId,
      points: payload.points,
      timestamp: this.now(),
    };
  }

  handleStrokeEnd(actorId: string, strokeId: string): boolean {
    if (!this.canDraw(actorId) || !this.turn) return false;
    const exists = this.strokes.some((s) => s.strokeId === strokeId);
    if (!exists) return false;

    if (this.turn.canvasConstraints.singleStroke) {
      this.strokeLockedBySingleStroke = true;
    }
    return true;
  }

  handleCanvasClear(actorId: string): boolean {
    if (!this.canDraw(actorId) || !this.turn) return false;
    if (this.turn.canvasConstraints.disableEraser) return false;

    this.strokes = [];
    this.strokeLockedBySingleStroke = false;
    return true;
  }

  handleCanvasUndo(actorId: string): string | null {
    if (!this.canDraw(actorId) || !this.turn) return null;
    if (this.turn.canvasConstraints.disableUndo) return null;

    const removed = this.strokes.pop();
    return removed ? removed.strokeId : null;
  }

  // ---------------------------------------------------------------------------
  // Internal Helpers
  // ---------------------------------------------------------------------------

  private beginTurn(): void {
    this.clearRoundTimer();
    this.turnNumber += 1;
    this.strokes = [];
    this.strokeLockedBySingleStroke = false;
    this.currentCard = null;

    const team = this.getActiveTeam();
    const performerId =
      team.playerIds[team.nextPerformerIndex % Math.max(1, team.playerIds.length)] ?? '';

    const board = this.registry.getBoardStrategy(this.settings.boardStrategyId);
    const tile = this.tiles[team.position] ?? this.tiles[0];
    const allowedModes = board.getAllowedModesForTile(tile);
    const isBarrierChallenge = board.isBarrierTile(tile, this.settings);

    const baseCtx: TurnContext = {
      turnNumber: this.turnNumber,
      team,
      teams: this.teams,
      tile,
      mode: allowedModes.length === 1 ? allowedModes[0] : null,
      option: null,
      settings: this.settings,
      activeRules: [],
      isBarrierChallenge,
    };

    const scoring = this.registry.getScoringStrategy(this.settings.scoringStrategyId);
    const availableOptions = scoring.getTurnOptions(baseCtx);
    const defaultMode = allowedModes.length === 1 ? allowedModes[0] : null;
    const activeRules = defaultMode ? this.composeTurnRules(defaultMode, []) : [];

    this.turn = {
      turnNumber: this.turnNumber,
      teamId: team.id,
      performerId,
      tileIndex: tile.index,
      tileType: tile.type,
      allowedModes,
      selectedMode: defaultMode,
      availableOptions,
      selectedOption: null,
      isOpenRound: false,
      isBarrierChallenge,
      activeRules,
      canvasConstraints: { ...DEFAULT_CANVAS_CONSTRAINTS },
      durationSec: availableOptions[0]?.durationSec ?? 60,
      timerStartedAt: null,
      timerEndAt: null,
      pausedRemainingMs: null,
      cardCategory: null,
      cardDifficulty: null,
      lastOutcome: null,
    };

    this.phase = 'TURN_SETUP';
    this.hooks.onCanvasSync?.([]);
    this.emitState();
    this.emitPrivateState();
  }

  private applyFailOutcome(
    ctx: TurnContext,
    activeTeam: Team,
    option: TurnOption,
    revealedWord: string,
    stealingTeam: Team | null,
  ): void {
    const scoring = this.registry.getScoringStrategy(this.settings.scoringStrategyId);
    let failDelta = scoring.calculateFailDelta(ctx, option);

    for (const active of this.turn?.activeRules ?? []) {
      const plugin = this.registry.getRulePlugin(active.pluginId);
      if (plugin?.modifyScoreDelta) {
        failDelta = plugin.modifyScoreDelta(ctx, 'fail', failDelta);
      }
    }

    if (failDelta < 0) {
      activeTeam.position = Math.max(0, activeTeam.position + failDelta);
      activeTeam.score = Math.max(0, activeTeam.score + failDelta);
    }

    let stealingDelta = 0;
    let stealStoppedAtBarrier = false;
    const board = this.registry.getBoardStrategy(this.settings.boardStrategyId);
    const finishIndex = this.tiles.length - 1;
    if (stealingTeam) {
      const rawSteal = Math.max(1, Math.ceil(option.basePoints / 2));
      const move = board.resolveMovement(stealingTeam.position, rawSteal, this.tiles, this.settings);
      stealingDelta = move.newPosition - stealingTeam.position;
      stealStoppedAtBarrier = move.stoppedAtBarrier;
      stealingTeam.position = move.newPosition;
      stealingTeam.score += rawSteal;
    }

    const penaltyText = failDelta < 0 ? ` (${failDelta} büntető lépés)` : '';
    const barrierFailNote = this.turn?.isBarrierChallenge
      ? ' Nem sikerült áttörni az S-sorompón!'
      : '';
    const stealBarrierNote = stealStoppedAtBarrier ? ' (🚧 megállt az S-sorompónál!)' : '';
    const outcome: TurnOutcome = {
      result: stealingTeam ? 'stolen' : 'fail',
      winningTeamId: stealingTeam ? stealingTeam.id : null,
      activeTeamDelta: failDelta,
      stealingTeamDelta: stealingDelta,
      revealedWord,
      stoppedAtBarrier: stealStoppedAtBarrier,
      reasonHu: stealingTeam
        ? `🏴‍☠️ ${stealingTeam.name} elrabolta! +${stealingDelta} lépés${stealBarrierNote}${penaltyText}`
        : `Nem sikerült kitalálni.${barrierFailNote}${penaltyText}`,
    };

    if (this.turn) {
      this.turn.lastOutcome = outcome;
    }

    if (stealingTeam && stealingTeam.position >= finishIndex) {
      this.winnerTeamId = stealingTeam.id;
      this.phase = 'GAME_OVER';
      this.hooks.onSfxCue?.('victory');
      this.setToast(`🏆 ${stealingTeam.name} rablással megnyerte a játékot!`, 'success');
    } else {
      this.phase = 'SCORING';
      this.hooks.onSfxCue?.(stealingTeam ? 'success' : 'fail');
    }

    this.emitState();
    this.emitPrivateState();
  }

  private composeTurnRules(
    mode: ActivityMode,
    turnSpecific: ActiveRuleInstance[],
  ): ActiveRuleInstance[] {
    const byId = new Map<string, ActiveRuleInstance>();

    const tryAdd = (instance: ActiveRuleInstance) => {
      const plugin = this.registry.getRulePlugin(instance.pluginId);
      if (!plugin) return;
      if (!plugin.meta.compatibleModes.includes(mode)) return;
      if (this.settings.drawingMedium === 'whiteboard' && plugin.meta.requiresDigitalCanvas) return;
      if (!byId.has(instance.pluginId)) {
        byId.set(instance.pluginId, { ...instance });
      }
    };

    for (const id of this.settings.globalRuleIds) {
      tryAdd({ pluginId: id, source: 'global' });
    }
    for (const rule of this.midGameRules) {
      tryAdd(rule);
    }
    for (const rule of turnSpecific) {
      tryAdd(rule);
    }

    return Array.from(byId.values());
  }

  private recomputeCurrentTurnRules(): void {
    if (!this.turn) return;
    const mode = this.turn.selectedMode ?? (this.turn.allowedModes.length === 1 ? this.turn.allowedModes[0] : null);
    if (!mode) return;

    const existingTurnSpecific = this.turn.activeRules.filter(
      (r) => r.source === 'random' || r.source === 'tile',
    );
    this.turn.activeRules = this.composeTurnRules(mode, existingTurnSpecific);
    this.applyRulesToTurnConfig();
  }

  private applyRulesToTurnConfig(): void {
    if (!this.turn) return;
    const ctx = this.buildTurnContext();

    const config: MutableTurnConfig = {
      durationSec: this.turn.selectedOption?.durationSec ?? 60,
      isOpenRound: this.turn.isOpenRound,
      bonusPoints: 0,
    };

    const constraints: CanvasConstraints = { ...DEFAULT_CANVAS_CONSTRAINTS };

    for (const active of this.turn.activeRules) {
      const plugin = this.registry.getRulePlugin(active.pluginId);
      if (!plugin) continue;

      plugin.modifyTurnConfig?.(ctx, config);
      if (plugin.getCanvasConstraints) {
        Object.assign(constraints, plugin.getCanvasConstraints(ctx));
      }
    }

    this.turn.durationSec = Math.max(10, config.durationSec);
    this.turn.isOpenRound = config.isOpenRound;
    this.turn.canvasConstraints = constraints;
  }

  private computeHandicapBonusPoints(): number {
    if (!this.turn) return 0;
    let bonus = 0;
    for (const active of this.turn.activeRules) {
      const plugin = this.registry.getRulePlugin(active.pluginId);
      if (plugin) {
        bonus += plugin.meta.bonusPoints;
      }
    }
    return bonus;
  }

  private drawWordCard(
    difficulty: Difficulty,
    mode: ActivityMode,
    options?: { specialOnly?: boolean },
  ): WordCard {
    const providers = this.settings.enabledWordPackIds
      .map((id) => this.registry.getWordProvider(id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));

    const activeProviders = providers.length > 0 ? providers : this.registry.getAllWordProviders();
    const shuffled = [...activeProviders].sort(() => this.rng() - 0.5);

    for (const provider of shuffled) {
      const card = provider.drawCard(difficulty, mode, this.usedWordIds, this.rng, options);
      if (card) return card;
    }

    return {
      id: `fallback:${this.now()}`,
      word: options?.specialOnly ? 'imposztor-szindróma' : 'halogatás',
      difficulty,
      category: options?.specialOnly ? '🚧 S-Feladvány' : 'Alap',
      packId: 'fallback',
      isSpecialChallenge: Boolean(options?.specialOnly),
    };
  }

  private buildTurnContext(): TurnContext {
    const team = this.getActiveTeam();
    const tile = this.tiles[this.turn?.tileIndex ?? team.position] ?? this.tiles[0];
    return {
      turnNumber: this.turn?.turnNumber ?? this.turnNumber,
      team,
      teams: this.teams,
      tile,
      mode: this.turn?.selectedMode ?? null,
      option: this.turn?.selectedOption ?? null,
      settings: this.settings,
      activeRules: this.turn?.activeRules ?? [],
      isBarrierChallenge: this.turn?.isBarrierChallenge ?? false,
    };
  }

  private scheduleRoundTimer(ms: number): void {
    this.clearRoundTimer();
    this.roundTimer = setTimeout(() => {
      if (this.phase === 'ROUND_ACTIVE' && this.turn) {
        this.phase = 'ROUND_RESOLVE';
        this.turn.timerEndAt = null;
        this.hooks.onSfxCue?.('fail');
        this.setToast('⏰ Lejárt az idő! Bíráljátok el a kört!', 'warning');
        this.emitState();
      }
    }, Math.max(0, ms));
  }

  private clearRoundTimer(): void {
    if (this.roundTimer) {
      clearTimeout(this.roundTimer);
      this.roundTimer = null;
    }
  }

  private pushUndoSnapshot(labelHu: string): void {
    const snap: EngineSnapshot = {
      labelHu,
      phase: this.phase,
      teamProgress: this.teams.map((t) => ({
        id: t.id,
        position: t.position,
        score: t.score,
        nextPerformerIndex: t.nextPerformerIndex,
      })),
      activeTeamIndex: this.activeTeamIndex,
      turnNumber: this.turnNumber,
      midGameRules: deepClone(this.midGameRules),
      turn: this.turn ? deepClone(this.turn) : null,
      currentCard: this.currentCard ? deepClone(this.currentCard) : null,
      winnerTeamId: this.winnerTeamId,
      usedWordIds: Array.from(this.usedWordIds),
      strokes: deepClone(this.strokes),
    };

    this.undoStack.push(snap);
    if (this.undoStack.length > MAX_UNDO_STEPS) {
      this.undoStack.shift();
    }
  }

  private rebuildBoardTiles(): void {
    const board = this.registry.getBoardStrategy(this.settings.boardStrategyId);
    this.tiles = board.generateTiles(this.settings.boardLength);
  }

  private getActiveTeam(): Team {
    return this.teams[this.activeTeamIndex % this.teams.length];
  }

  private resolveJoinTeam(preferredTeamId?: string): Team {
    if (preferredTeamId) {
      const explicit = this.teams.find((t) => t.id === preferredTeamId);
      if (explicit) return explicit;
    }
    // Auto-balance to the team with fewest players
    return [...this.teams].sort((a, b) => a.playerIds.length - b.playerIds.length)[0];
  }

  private assignPlayerToTeam(playerId: string, teamId: string): void {
    const player = this.players.get(playerId);
    const targetTeam = this.teams.find((t) => t.id === teamId);
    if (!player || !targetTeam) {
      throw new Error('Játékos vagy csapat nem található.');
    }
    this.removePlayerFromAllTeams(playerId);
    player.teamId = targetTeam.id;
    targetTeam.playerIds.push(playerId);
  }

  private removePlayerFromAllTeams(playerId: string): void {
    for (const team of this.teams) {
      team.playerIds = team.playerIds.filter((id) => id !== playerId);
    }
  }

  private ensureHostAssigned(): void {
    const realPlayers = Array.from(this.players.values()).filter((p) => !p.isVirtual);
    const hasConnectedHost = realPlayers.some((p) => p.isHost && p.connected);
    if (hasConnectedHost) return;
    const anyHost = realPlayers.some((p) => p.isHost);
    if (anyHost) return;

    const first = realPlayers[0];
    if (first) {
      first.isHost = true;
    }
  }

  private assertHost(playerId: string): void {
    const player = this.players.get(playerId);
    if (!player?.isHost) {
      throw new Error('Ehhez a művelethez Host jogosultság szükséges.');
    }
  }

  private assertPerformerOrHost(playerId: string): void {
    const player = this.players.get(playerId);
    if (!player) {
      throw new Error('Ismeretlen játékos.');
    }
    const isPerformer = this.turn !== null && this.turn.performerId === playerId;
    if (!isPerformer && !player.isHost) {
      throw new Error('Csak a soron lévő előadó vagy a Host hajthatja végre ezt a műveletet.');
    }
  }

  private canDraw(actorId: string): boolean {
    if (this.settings.drawingMedium === 'whiteboard') {
      return false;
    }
    if (this.phase !== 'ROUND_ACTIVE' || !this.turn || this.turn.selectedMode !== 'draw') {
      return false;
    }
    if (this.turn.pausedRemainingMs !== null) {
      return false;
    }
    const actor = this.players.get(actorId);
    if (!actor) return false;
    if (this.settings.controllerMode === 'single-phone' && actor.isHost) {
      return true;
    }
    if (this.turn.performerId === actorId) return true;

    // Host fallback if active performer disconnected
    const performer = this.players.get(this.turn.performerId);
    return actor.isHost && (!performer || !performer.connected);
  }

  private setToast(message: string, kind: GameToast['kind']): void {
    this.toastSeq += 1;
    this.lastToast = { id: this.toastSeq, message, kind };
  }

  private emitState(): void {
    this.hooks.onStateChange?.(this.getPublicState());
  }

  private emitPrivateState(): void {
    const recipientId =
      this.settings.controllerMode === 'single-phone'
        ? Array.from(this.players.values()).find((p) => p.isHost && !p.isVirtual)?.id ?? null
        : this.turn?.performerId ?? null;
    const privateState: PrivatePerformerState = recipientId
      ? this.getPrivateStateForPlayer(recipientId)
      : { turnNumber: 0, card: null };
    this.hooks.onPrivateStateChange?.(recipientId, privateState);
  }
}

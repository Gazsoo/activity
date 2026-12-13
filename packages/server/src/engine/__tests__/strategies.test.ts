import { describe, expect, it } from 'vitest';
import { ClassicScoringStrategy } from '../scoring/classicScoring.js';
import { TimeAuctionScoringStrategy } from '../scoring/timeAuctionScoring.js';
import { ClassicOvalBoardStrategy } from '../boards/classicOvalBoard.js';
import { createDefaultRegistry } from '../registry.js';
import type { TurnContext } from '../strategies.js';
import type { GameSettings } from '@activity/shared';

function mockSettings(overrides: Partial<GameSettings> = {}): GameSettings {
  return {
    scoringStrategyId: 'classic',
    boardStrategyId: 'classic-oval',
    boardLength: 42,
    boardThemeId: 'classic-professional',
    drawingMedium: 'screen',
    controllerMode: 'multi-phone',
    enabledWordPackIds: ['absurd-combo'],
    globalRuleIds: [],
    randomRuleFrequency: 'special-only',
    specialTileBehavior: 'random-rule',
    ...overrides,
  };
}

function mockContext(overrides: Partial<TurnContext> = {}): TurnContext {
  const team = {
    id: 'team-red',
    name: 'Piros',
    color: '#e63946',
    position: 0,
    score: 0,
    playerIds: ['p1'],
    nextPerformerIndex: 0,
  };
  return {
    turnNumber: 1,
    team,
    teams: [
      team,
      {
        id: 'team-blue',
        name: 'Kék',
        color: '#2563eb',
        position: 0,
        score: 0,
        playerIds: ['p2'],
        nextPerformerIndex: 0,
      },
    ],
    tile: { index: 0, type: 'start', label: 'START' },
    mode: 'draw',
    option: null,
    settings: mockSettings(),
    activeRules: [],
    isBarrierChallenge: false,
    ...overrides,
  };
}

describe('Scoring Strategies', () => {
  it('ClassicScoringStrategy returns 3/4/5 point options with 0 fail penalty', () => {
    const strategy = new ClassicScoringStrategy();
    const ctx = mockContext();
    const options = strategy.getTurnOptions(ctx);

    expect(options.map((o) => o.basePoints)).toEqual([3, 4, 5]);
    expect(options.every((o) => o.durationSec === 60)).toBe(true);
    expect(strategy.calculateSuccessPoints(ctx, options[2])).toBe(5);
    expect(strategy.calculateFailDelta(ctx, options[2])).toBe(0);
  });

  it('TimeAuctionScoringStrategy scales points inversely with time and applies -2 fail penalty', () => {
    const strategy = new TimeAuctionScoringStrategy();
    const ctx = mockContext();
    const options = strategy.getTurnOptions(ctx);

    expect(options.map((o) => [o.durationSec, o.basePoints])).toEqual([
      [60, 2],
      [40, 4],
      [25, 6],
    ]);
    expect(strategy.calculateSuccessPoints(ctx, options[2])).toBe(6);
    expect(strategy.calculateFailDelta(ctx, options[2])).toBe(-2);
  });
});

describe('ClassicOvalBoardStrategy', () => {
  it('generates START, 2 green free tiles, special S tiles, and CÉL finish tile', () => {
    const board = new ClassicOvalBoardStrategy();
    for (const length of [24, 42, 56]) {
      const tiles = board.generateTiles(length);
      expect(tiles).toHaveLength(length);
      expect(tiles[0].type).toBe('start');
      expect(tiles[1].type).toBe('free');
      expect(tiles[2].type).toBe('free');
      expect(tiles[length - 1].type).toBe('finish');
      expect(tiles.some((t) => t.type === 'special')).toBe(true);
      expect(tiles.some((t) => t.type === 'draw')).toBe(true);
      expect(tiles.some((t) => t.type === 'explain')).toBe(true);
      expect(tiles.some((t) => t.type === 'mime')).toBe(true);
    }
  });

  it('locks colored tiles to their single mode and opens free/start/special tiles', () => {
    const board = new ClassicOvalBoardStrategy();
    expect(board.getAllowedModesForTile({ index: 3, type: 'draw' })).toEqual(['draw']);
    expect(board.getAllowedModesForTile({ index: 4, type: 'explain' })).toEqual(['explain']);
    expect(board.getAllowedModesForTile({ index: 5, type: 'mime' })).toEqual(['mime']);
    expect(board.getAllowedModesForTile({ index: 1, type: 'free' })).toEqual([
      'draw',
      'explain',
      'mime',
    ]);
  });

  it('respects specialTileBehavior on S tiles and enforces barrier movement clamping', () => {
    const board = new ClassicOvalBoardStrategy();
    const tiles = board.generateTiles(24);
    const barrierTile = tiles.find((t) => t.isBarrier)!;
    expect(barrierTile).toBeDefined();

    // Moving across the barrier stops squarely ON the barrier tile
    const halted = board.resolveMovement(
      barrierTile.index - 2,
      5,
      tiles,
      mockSettings({ specialTileBehavior: 'barrier' }),
    );
    expect(halted).toEqual({ newPosition: barrierTile.index, stoppedAtBarrier: true });

    // Once standing ON the barrier tile, winning breaks cleanly past it
    const cleared = board.resolveMovement(
      barrierTile.index,
      5,
      tiles,
      mockSettings({ specialTileBehavior: 'barrier' }),
    );
    expect(cleared).toEqual({ newPosition: barrierTile.index + 5, stoppedAtBarrier: false });

    expect(
      board.getTileLandingEffect(barrierTile, mockSettings({ specialTileBehavior: 'random-rule' })),
    ).toMatchObject({ triggerRandomRule: true, triggerOpenRound: false });

    expect(
      board.getTileLandingEffect(barrierTile, mockSettings({ specialTileBehavior: 'open-round' })),
    ).toMatchObject({ triggerRandomRule: false, triggerOpenRound: true });
  });

  it('ClassicScoringStrategy forces harder S challenge when on an active barrier', () => {
    const strategy = new ClassicScoringStrategy();
    const options = strategy.getTurnOptions(mockContext({ isBarrierChallenge: true }));
    expect(options).toHaveLength(1);
    expect(options[0].difficulty).toBe(5);
    expect(options[0].id).toBe('barrier-s');
  });
});

describe('RuleRegistry & Starter Plugins', () => {
  it('only rolls mode-compatible round handicaps', () => {
    const registry = createDefaultRegistry([]);

    const drawRule = registry.pickRandomRule('draw', new Set(), () => 0.1);
    expect(drawRule?.meta.compatibleModes).toContain('draw');

    const explainRule = registry.pickRandomRule('explain', new Set(), () => 0.1);
    expect(explainRule?.meta.id).toBe('five-word-limit');

    const mimeRule = registry.pickRandomRule('mime', new Set(), () => 0.1);
    expect(mimeRule?.meta.id).toBe('three-statues');
  });

  it('excludes screen-only canvas handicaps when allowDigitalCanvasRules is false (whiteboard mode)', () => {
    const registry = createDefaultRegistry([]);
    const picked = registry.pickRandomRule('draw', new Set(), () => 0, {
      allowDigitalCanvasRules: false,
    });
    expect(picked?.meta.id).toBe('single-stroke');
    expect(picked?.meta.requiresDigitalCanvas).toBeFalsy();
  });

  it('supports plugging in a brand-new custom rule strategy dynamically', () => {
    const registry = createDefaultRegistry([]);
    registry.registerRulePlugin({
      meta: {
        id: 'custom-mirror',
        nameHu: 'Tükörrajz',
        shortDescHu: 'Minden vonal tükrözve jelenik meg!',
        icon: 'sparkle',
        category: 'canvas',
        compatibleModes: ['draw'],
        scopes: ['mid-game', 'round'],
        bonusPoints: 2,
        isHandicap: true,
      },
    });

    expect(registry.getCatalog().rulePlugins.some((p) => p.id === 'custom-mirror')).toBe(true);
  });
});

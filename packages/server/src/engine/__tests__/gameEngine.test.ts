import { afterEach, describe, expect, it } from 'vitest';
import { createDefaultRegistry } from '../registry.js';
import { GameEngine } from '../gameEngine.js';

function createTestGame() {
  const registry = createDefaultRegistry([]);
  const sfxLog: string[] = [];
  const engine = new GameEngine({
    registry,
    roomCode: 'TEST',
    rng: () => 0.25,
    hooks: {
      onSfxCue: (cue) => sfxLog.push(cue),
    },
  });

  const p1 = engine.joinPlayer({ name: 'Anna' }); // Host, team-red
  const p2 = engine.joinPlayer({ name: 'Béla' }); // team-blue
  return { engine, p1, p2, sfxLog };
}

describe('GameEngine', () => {
  const enginesToCleanup: GameEngine[] = [];

  afterEach(() => {
    while (enginesToCleanup.length > 0) {
      enginesToCleanup.pop()?.destroy();
    }
  });

  it('runs a full turn lifecycle and advances pawn + rotates team', () => {
    const { engine, p1 } = createTestGame();
    enginesToCleanup.push(engine);

    engine.startGame(p1.playerId);
    let state = engine.getPublicState();
    expect(state.phase).toBe('TURN_SETUP');
    expect(state.turn?.performerId).toBe(p1.playerId);

    // Select 4-point draw turn
    engine.selectTurnSetup(p1.playerId, { mode: 'draw', optionId: 'classic-4' });
    state = engine.getPublicState();
    expect(state.phase).toBe('PRE_ROUND');
    expect(engine.getPrivateStateForPlayer(p1.playerId).card?.word).toBeTruthy();

    // Start round -> judge success
    engine.startRound(p1.playerId);
    expect(engine.getPublicState().phase).toBe('ROUND_ACTIVE');

    engine.judgeRound(p1.playerId, { result: 'success' });
    state = engine.getPublicState();
    expect(state.phase).toBe('SCORING');
    expect(state.teams[0].position).toBe(4);
    expect(state.teams[0].score).toBe(4);
    expect(state.turn?.lastOutcome?.result).toBe('success');

    // Advance to team-blue
    engine.nextTurn(p1.playerId);
    state = engine.getPublicState();
    expect(state.phase).toBe('TURN_SETUP');
    expect(state.activeTeamIndex).toBe(1);
  });

  it('supports Undo/Rollback cleanly after scoring and misunderstanding', () => {
    const { engine, p1, sfxLog } = createTestGame();
    enginesToCleanup.push(engine);

    engine.startGame(p1.playerId);
    engine.selectTurnSetup(p1.playerId, { mode: 'explain', optionId: 'classic-5' });
    engine.startRound(p1.playerId);
    engine.judgeRound(p1.playerId, { result: 'success' });
    expect(engine.getPublicState().teams[0].position).toBe(5);

    // Move to next turn, then realize a misunderstanding happened!
    engine.nextTurn(p1.playerId);
    expect(engine.getPublicState().activeTeamIndex).toBe(1);
    expect(engine.getPublicState().undo.canUndo).toBe(true);

    // Undo #1 -> back to SCORING of team 0
    engine.undo(p1.playerId);
    expect(engine.getPublicState().phase).toBe('SCORING');
    expect(engine.getPublicState().activeTeamIndex).toBe(0);
    expect(engine.getPublicState().teams[0].position).toBe(5);

    // Undo #2 -> back before judgeRound (position restored to 0!)
    engine.undo(p1.playerId);
    expect(engine.getPublicState().phase).toBe('ROUND_ACTIVE');
    expect(engine.getPublicState().teams[0].position).toBe(0);
    expect(engine.getPublicState().teams[0].score).toBe(0);
    expect(sfxLog).toContain('undo');

    // Re-judge as fail instead
    engine.judgeRound(p1.playerId, { result: 'fail' });
    expect(engine.getPublicState().phase).toBe('SCORING');
    expect(engine.getPublicState().teams[0].position).toBe(0);
  });

  it('applies mid-game rule injection, canvas constraints, bonus points, and round expiration', () => {
    const { engine, p1 } = createTestGame();
    enginesToCleanup.push(engine);

    engine.startGame(p1.playerId);

    // Inject Vakrajz + Egy vonal for 1 round mid-game!
    engine.toggleMidGameRule(p1.playerId, {
      pluginId: 'blind-draw',
      enabled: true,
      remainingRounds: 1,
    });
    engine.toggleMidGameRule(p1.playerId, {
      pluginId: 'single-stroke',
      enabled: true,
      remainingRounds: 1,
    });

    engine.selectTurnSetup(p1.playerId, { mode: 'draw', optionId: 'classic-3' });
    let state = engine.getPublicState();
    expect(state.turn?.canvasConstraints.blindOnPhone).toBe(true);
    expect(state.turn?.canvasConstraints.singleStroke).toBe(true);
    expect(state.turn?.canvasConstraints.disableEraser).toBe(true);

    engine.startRound(p1.playerId);

    // First stroke succeeds, lifting pen locks canvas (Egy vonal!)
    const s1 = engine.handleStrokeStart(p1.playerId, {
      strokeId: 's1',
      color: '#111827',
      widthRatio: 0.015,
      point: [0.1, 0.1],
    });
    expect(s1).not.toBeNull();
    expect(engine.handleStrokeEnd(p1.playerId, 's1')).toBe(true);

    // Second stroke is rejected by singleStroke constraint!
    const s2 = engine.handleStrokeStart(p1.playerId, {
      strokeId: 's2',
      color: '#111827',
      widthRatio: 0.015,
      point: [0.2, 0.2],
    });
    expect(s2).toBeNull();

    // Clear & Undo are also blocked by constraints
    expect(engine.handleCanvasClear(p1.playerId)).toBe(false);
    expect(engine.handleCanvasUndo(p1.playerId)).toBeNull();

    // Surviving both handicaps gives 3 base + 2 bonus = 5 steps!
    engine.judgeRound(p1.playerId, { result: 'success' });
    expect(engine.getPublicState().teams[0].position).toBe(5);

    // Advancing turn expires the 1-round mid-game rules
    engine.nextTurn(p1.playerId);
    expect(engine.getPublicState().midGameRules).toHaveLength(0);
  });

  it('triggers Rablás (STEAL_PHASE) and Büntetőpont (-2) when active', () => {
    const { engine, p1 } = createTestGame();
    enginesToCleanup.push(engine);

    engine.updateSettings(p1.playerId, {
      globalRuleIds: ['steal-round', 'fail-penalty'],
    });
    engine.startGame(p1.playerId);

    // Move team 0 forward first so we can observe -2 penalty cleanly
    engine.selectTurnSetup(p1.playerId, { mode: 'draw', optionId: 'classic-5' });
    engine.startRound(p1.playerId);
    engine.judgeRound(p1.playerId, { result: 'success' });
    expect(engine.getPublicState().teams[0].position).toBe(5);

    engine.nextTurn(p1.playerId);
    // Team 1 fails a 4-point round -> enters STEAL_PHASE
    engine.selectTurnSetup(p1.playerId, { mode: 'explain', optionId: 'classic-4' });
    engine.startRound(p1.playerId);
    engine.judgeRound(p1.playerId, { result: 'fail' });
    expect(engine.getPublicState().phase).toBe('STEAL_PHASE');

    // Team 0 steals half points (ceil(4/2) = 2) -> 5 + 2 = 7
    engine.resolveSteal(p1.playerId, { stealingTeamId: 'team-red' });
    const state = engine.getPublicState();
    expect(state.phase).toBe('SCORING');
    expect(state.teams[0].position).toBe(7);
    expect(state.teams[1].position).toBe(0); // Clamped at 0 even with -2 penalty
    expect(state.turn?.lastOutcome?.result).toBe('stolen');
  });

  it('halts a team at an S barrier line until they solve a harder S challenge, then allows winning at CÉL', () => {
    const { engine, p1 } = createTestGame();
    enginesToCleanup.push(engine);

    engine.updateSettings(p1.playerId, {
      boardLength: 16,
      specialTileBehavior: 'barrier',
    });
    engine.startGame(p1.playerId);

    const barrierIndex = engine.getPublicState().tiles.findIndex((t) => t.isBarrier);
    expect(barrierIndex).toBe(10); // round(16 * 0.6) = 10

    const handBackFromTeam2 = () => {
      const t2Mode = engine.getPublicState().turn!.allowedModes[0];
      engine.selectTurnSetup(p1.playerId, { mode: t2Mode, optionId: 'classic-3' });
      engine.startRound(p1.playerId);
      engine.judgeRound(p1.playerId, { result: 'fail' });
      engine.nextTurn(p1.playerId);
    };

    // Turn 1: Team Red moves 0 -> 5
    engine.selectTurnSetup(p1.playerId, { mode: 'draw', optionId: 'classic-5' });
    engine.startRound(p1.playerId);
    engine.judgeRound(p1.playerId, { result: 'success' });
    expect(engine.getPublicState().teams[0].position).toBe(5);
    engine.nextTurn(p1.playerId);
    handBackFromTeam2();

    // Turn 2: Team Red moves 5 -> 9 (4 pts)
    let state = engine.getPublicState();
    engine.selectTurnSetup(p1.playerId, { mode: state.turn!.allowedModes[0], optionId: 'classic-4' });
    engine.startRound(p1.playerId);
    engine.judgeRound(p1.playerId, { result: 'success' });
    expect(engine.getPublicState().teams[0].position).toBe(9);
    engine.nextTurn(p1.playerId);
    handBackFromTeam2();

    // Turn 3: Team Red earns +5 from tile 9 (would be 14), but MUST HALT at S barrier tile 10!
    state = engine.getPublicState();
    engine.selectTurnSetup(p1.playerId, { mode: state.turn!.allowedModes[0], optionId: 'classic-5' });
    engine.startRound(p1.playerId);
    engine.judgeRound(p1.playerId, { result: 'success' });
    state = engine.getPublicState();
    expect(state.teams[0].position).toBe(barrierIndex);
    expect(state.turn?.lastOutcome?.stoppedAtBarrier).toBe(true);
    engine.nextTurn(p1.playerId);
    handBackFromTeam2();

    // Turn 4: Team Red is ON the S barrier -> MUST solve harder S challenge!
    state = engine.getPublicState();
    expect(state.turn?.isBarrierChallenge).toBe(true);
    expect(state.turn?.availableOptions).toHaveLength(1);
    expect(state.turn?.availableOptions[0].id).toBe('barrier-s');
    expect(state.turn?.availableOptions[0].difficulty).toBe(5);

    // If Team Red FAILS the S challenge, they remain stuck at the S barrier (10)
    engine.selectTurnSetup(p1.playerId, { mode: 'draw', optionId: 'barrier-s' });
    expect(engine.getPrivateStateForPlayer(p1.playerId).card?.isSpecialChallenge).toBe(true);
    engine.startRound(p1.playerId);
    engine.judgeRound(p1.playerId, { result: 'fail' });
    expect(engine.getPublicState().teams[0].position).toBe(barrierIndex);
    engine.nextTurn(p1.playerId);
    handBackFromTeam2();

    // Turn 5: Still on S barrier -> succeed -> breaks through 10 + 5 = 15 (CÉL = GAME_OVER!)
    state = engine.getPublicState();
    expect(state.turn?.isBarrierChallenge).toBe(true);
    engine.selectTurnSetup(p1.playerId, { mode: 'explain', optionId: 'barrier-s' });
    engine.startRound(p1.playerId);
    engine.judgeRound(p1.playerId, { result: 'success' });

    const finalState = engine.getPublicState();
    expect(finalState.phase).toBe('GAME_OVER');
    expect(finalState.winnerTeamId).toBe('team-red');
    expect(finalState.teams[0].position).toBe(15);
    expect(finalState.turn?.lastOutcome?.clearedBarrier).toBe(true);
  });

  it('respects whiteboard drawingMedium by disabling screen canvas strokes and digital-only rules', () => {
    const { engine, p1 } = createTestGame();
    enginesToCleanup.push(engine);

    engine.updateSettings(p1.playerId, {
      drawingMedium: 'whiteboard',
      globalRuleIds: ['fading-ink'],
    });
    engine.startGame(p1.playerId);

    engine.selectTurnSetup(p1.playerId, { mode: 'draw', optionId: 'classic-4' });
    const state = engine.getPublicState();
    // fading-ink requires digital canvas -> automatically omitted in whiteboard mode
    expect(state.turn?.activeRules.some((r) => r.pluginId === 'fading-ink')).toBe(false);

    engine.startRound(p1.playerId);
    // Screen strokes are ignored when using physical whiteboard
    const stroke = engine.handleStrokeStart(p1.playerId, {
      strokeId: 'wb-1',
      color: '#111827',
      widthRatio: 0.02,
      point: [0.5, 0.5],
    });
    expect(stroke).toBeNull();
  });

  it('allows claiming Host when offline, or with the TV roomCode when Host is online', () => {
    const { engine, p1, p2 } = createTestGame();
    enginesToCleanup.push(engine);

    // While Host p1 is online, claiming without valid roomCode fails
    expect(() => engine.claimHost(p2.playerId)).toThrow(/szobakód/i);
    expect(() => engine.claimHost(p2.playerId, 'NOPE')).toThrow(/szobakód/i);

    // Claiming with the exact TV roomCode (case-insensitive) succeeds even while Host is online
    engine.claimHost(p2.playerId, 'test');
    let players = engine.getPublicState().players;
    expect(players.find((p) => p.id === p2.playerId)?.isHost).toBe(true);
    expect(players.find((p) => p.id === p1.playerId)?.isHost).toBe(false);

    // When Host p2 disconnects, p1 can take Host with zero code needed
    engine.disconnectPlayer(p2.playerId);
    engine.claimHost(p1.playerId);
    players = engine.getPublicState().players;
    expect(players.find((p) => p.id === p1.playerId)?.isHost).toBe(true);
    expect(players.find((p) => p.id === p2.playerId)?.isHost).toBe(false);
  });

  it('reclaims an offline seat with a rotated sessionToken and rejects reclaiming online seats', () => {
    const { engine, p1 } = createTestGame();
    enginesToCleanup.push(engine);

    engine.startGame(p1.playerId);
    engine.selectTurnSetup(p1.playerId, { mode: 'draw', optionId: 'classic-4' });
    const secretWord = engine.getPrivateStateForPlayer(p1.playerId).card!.word;

    // Cannot reclaim while player is online
    expect(() => engine.reclaimOfflineSeat(p1.playerId)).toThrow(/aktív/i);

    // Host loses phone / localStorage -> disconnects
    engine.disconnectPlayer(p1.playerId);
    const reclaimed = engine.reclaimOfflineSeat(p1.playerId);
    expect(reclaimed.playerId).toBe(p1.playerId);
    expect(reclaimed.sessionToken).not.toBe(p1.sessionToken);
    expect(engine.getPublicState().players.find((p) => p.id === p1.playerId)?.connected).toBe(true);
    expect(engine.getPublicState().players.find((p) => p.id === p1.playerId)?.isHost).toBe(true);
    expect(engine.getPrivateStateForPlayer(p1.playerId).card?.word).toBe(secretWord);

    // Old lost token no longer maps to p1 (joining with it creates a distinct seat)
    const staleJoin = engine.joinPlayer({ name: 'OldDevice', sessionToken: p1.sessionToken });
    expect(staleJoin.playerId).not.toBe(p1.playerId);
  });

  it('supports single-phone pass-and-play mode with 1 connected phone, optional virtual players, and shared drawing', () => {
    const registry = createDefaultRegistry([]);
    const engine = new GameEngine({
      registry,
      roomCode: 'PASS',
      rng: () => 0.25,
    });
    enginesToCleanup.push(engine);

    // Only ONE physical phone connects!
    const host = engine.joinPlayer({ name: 'Közös Telefon' });
    engine.updateSettings(host.playerId, { controllerMode: 'single-phone' });

    // Optional virtual player on Team Blue (while Team Red has host, and Team Blue gets a virtual name)
    const vBlueId = engine.addVirtualPlayer(host.playerId, { name: 'Dóra', teamId: 'team-blue' });
    expect(engine.getPublicState().players.find((p) => p.id === vBlueId)?.isVirtual).toBe(true);

    // Cannot transfer Host to a virtual player
    expect(() => engine.transferHost(host.playerId, vBlueId)).toThrow(/virtuális/i);

    // Starts cleanly with 1 phone
    engine.startGame(host.playerId);
    expect(engine.getPublicState().phase).toBe('TURN_SETUP');

    // Team Red turn -> advance to Team Blue (Dóra's turn!)
    engine.selectTurnSetup(host.playerId, { mode: 'explain', optionId: 'classic-3' });
    engine.startRound(host.playerId);
    engine.judgeRound(host.playerId, { result: 'success' });
    engine.nextTurn(host.playerId);

    // Now it's Team Blue (Dóra's) turn, yet the single shared Host phone receives the secret word AND can draw!
    expect(engine.getPublicState().activeTeamIndex).toBe(1);
    expect(engine.getPublicState().turn?.performerId).toBe(vBlueId);
    engine.selectTurnSetup(host.playerId, { mode: 'draw', optionId: 'classic-4' });
    expect(engine.getPrivateStateForPlayer(host.playerId).card?.word).toBeTruthy();

    engine.startRound(host.playerId);
    const stroke = engine.handleStrokeStart(host.playerId, {
      strokeId: 'shared-1',
      color: '#111827',
      widthRatio: 0.02,
      point: [0.4, 0.4],
    });
    expect(stroke).not.toBeNull();
  });
});

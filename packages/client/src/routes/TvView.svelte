<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import {
    DEFAULT_CANVAS_CONSTRAINTS,
    MODE_LABELS_HU,
    type CursorPacket,
    type NetworkInfoResponse,
    type PublicGameState,
    type RulePluginMetadata,
    type StrokePacket,
  } from '@activity/shared';
  import { createActivitySocket, type ActivitySocket } from '../lib/socket.js';
  import { getBoardTheme } from '../lib/board-themes/registry.js';
  import { soundEngine } from '../lib/soundEngine.js';
  import MirroredCanvas from '../components/canvas/MirroredCanvas.svelte';
  import AppIcon from '../components/ui/AppIcon.svelte';

  let socket: ActivitySocket | null = null;
  let gameState = $state<PublicGameState | null>(null);
  let strokes = $state<StrokePacket[]>([]);
  let liveCursor = $state<CursorPacket | null>(null);
  let cursorIdleTimer: ReturnType<typeof setTimeout> | null = null;
  let networkInfo = $state<NetworkInfoResponse | null>(null);
  let qrSvg = $state<string>('');
  let connected = $state(false);
  let audioEnabled = $state(false);
  let remainingMs = $state(0);
  let lastTickSecond = -1;

  const joinUrl = $derived.by(() => {
    if (networkInfo?.publicUrl) {
      return `${networkInfo.publicUrl.replace(/\/$/, '')}/play`;
    }
    const host = window.location.hostname;
    const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
    if (!isLocal) {
      return `${window.location.origin}/play`;
    }
    if (networkInfo && networkInfo.lanUrls.length > 0) {
      return `${networkInfo.lanUrls[0]}/play`;
    }
    return `${window.location.origin}/play`;
  });

  const activeTheme = $derived(
    getBoardTheme(gameState?.settings.boardThemeId ?? 'classic-professional'),
  );

  const activeTeam = $derived(
    gameState ? gameState.teams[gameState.activeTeamIndex] ?? null : null,
  );

  const activePerformer = $derived(
    gameState && gameState.turn
      ? gameState.players.find((p) => p.id === gameState!.turn!.performerId) ?? null
      : null,
  );

  const performerDisplayName = $derived(
    activePerformer?.name ?? (activeTeam ? `${activeTeam.name} előadója` : '—'),
  );

  const activeRuleMetas = $derived.by(() => {
    if (!gameState) return [] as RulePluginMetadata[];
    const byId = new Map(gameState.catalog.rulePlugins.map((r) => [r.id, r]));
    const ids = gameState.turn
      ? gameState.turn.activeRules.map((r) => r.pluginId)
      : [...gameState.settings.globalRuleIds, ...gameState.midGameRules.map((r) => r.pluginId)];
    const unique = Array.from(new Set(ids));
    return unique
      .map((id) => byId.get(id))
      .filter((r): r is RulePluginMetadata => Boolean(r));
  });

  const isDrawStageActive = $derived(
    gameState !== null &&
      (gameState.phase === 'ROUND_ACTIVE' || gameState.phase === 'ROUND_RESOLVE') &&
      gameState.turn?.selectedMode === 'draw' &&
      gameState.settings.drawingMedium === 'screen',
  );

  const isOverlayCenterActive = $derived(
    gameState !== null &&
      gameState.phase !== 'LOBBY' &&
      (gameState.phase === 'ROUND_ACTIVE' ||
        gameState.phase === 'ROUND_RESOLVE' ||
        gameState.phase === 'STEAL_PHASE' ||
        gameState.phase === 'SCORING' ||
        gameState.phase === 'GAME_OVER'),
  );

  const remainingSec = $derived(Math.ceil(remainingMs / 1000));
  const timerProgress = $derived.by(() => {
    const total = (gameState?.turn?.durationSec ?? 60) * 1000;
    if (total <= 0) return 0;
    return Math.max(0, Math.min(1, remainingMs / total));
  });

  async function refreshQr(url: string) {
    try {
      const res = await fetch(`/api/qr?url=${encodeURIComponent(url)}`);
      if (res.ok) {
        qrSvg = await res.text();
      }
    } catch {
      // Ignore transient offline QR errors
    }
  }

  $effect(() => {
    const url = joinUrl;
    if (url) {
      void refreshQr(url);
    }
  });

  function toggleAudio() {
    audioEnabled = soundEngine.toggle();
  }

  function modeBadgeColor(mode: string | null | undefined): string {
    if (mode === 'draw') return '#5fb3d9';
    if (mode === 'explain') return '#f7d117';
    if (mode === 'mime') return '#e64a33';
    return '#00994d';
  }

  let timerInterval: ReturnType<typeof setInterval> | null = null;

  onMount(async () => {
    try {
      const res = await fetch('/api/network-info');
      if (res.ok) {
        networkInfo = (await res.json()) as NetworkInfoResponse;
      }
    } catch {
      // Fallback to window.location.origin
    }

    socket = createActivitySocket();

    socket.on('connect', () => {
      connected = true;
      socket?.emit('tv:join');
    });

    socket.on('disconnect', () => {
      connected = false;
    });

    socket.on('game:state', (state) => {
      gameState = state;
      if (state.turn?.pausedRemainingMs !== null && state.turn?.pausedRemainingMs !== undefined) {
        remainingMs = state.turn.pausedRemainingMs;
      } else if (state.turn?.timerEndAt) {
        remainingMs = Math.max(0, state.turn.timerEndAt - Date.now());
      } else if (state.turn) {
        remainingMs = state.turn.durationSec * 1000;
      }
      if (state.phase !== 'ROUND_ACTIVE') {
        liveCursor = null;
      }
    });

    socket.on('canvas:sync', (allStrokes) => {
      strokes = allStrokes;
    });

    socket.on('canvas:cursor', (cursor) => {
      liveCursor = cursor;
      if (cursorIdleTimer) clearTimeout(cursorIdleTimer);
      if (cursor) {
        cursorIdleTimer = setTimeout(() => {
          liveCursor = null;
        }, 2500);
      }
    });

    socket.on('canvas:strokeStart', (stroke) => {
      strokes = [...strokes, stroke];
    });

    socket.on('canvas:strokePoints', (delta) => {
      strokes = strokes.map((s) =>
        s.strokeId === delta.strokeId
          ? { ...s, points: [...s.points, ...delta.points] }
          : s,
      );
    });

    socket.on('canvas:clear', () => {
      strokes = [];
    });

    socket.on('canvas:undo', ({ strokeId }) => {
      strokes = strokes.filter((s) => s.strokeId !== strokeId);
    });

    socket.on('sfx:cue', ({ cue }) => {
      soundEngine.playCue(cue);
    });

    timerInterval = setInterval(() => {
      if (!gameState?.turn) return;
      if (gameState.phase === 'ROUND_ACTIVE') {
        if (gameState.turn.pausedRemainingMs !== null) {
          remainingMs = gameState.turn.pausedRemainingMs;
          return;
        }
        if (gameState.turn.timerEndAt) {
          const next = Math.max(0, gameState.turn.timerEndAt - Date.now());
          remainingMs = next;
          const sec = Math.ceil(next / 1000);
          if (sec !== lastTickSecond && sec > 0 && sec <= 10) {
            lastTickSecond = sec;
            soundEngine.playTick(sec <= 5);
          }
        }
      } else {
        lastTickSecond = -1;
      }
    }, 100);
  });

  onDestroy(() => {
    if (timerInterval) clearInterval(timerInterval);
    if (cursorIdleTimer) clearTimeout(cursorIdleTimer);
    socket?.disconnect();
  });
</script>

<div class="tv-shell">
  <!-- Top HUD Bar -->
  <header class="tv-topbar">
    <div class="brand-pill">
      <span class="brand-dot" class:online={connected}></span>
      <strong>ACTIVITY</strong>
      {#if gameState}
        <span class="room-code">SZOBA: {gameState.roomCode}</span>
      {/if}
    </div>

    {#if gameState}
      <div class="team-scoreboard">
        {#each gameState.teams as team, idx (team.id)}
          <div
            class="team-chip"
            class:active={gameState.phase !== 'LOBBY' && idx === gameState.activeTeamIndex}
            style="--team-color: {team.color};"
          >
            <span class="team-swatch"></span>
            <span class="team-name">{team.name}</span>
            <span class="team-pos">{team.position}/{Math.max(1, gameState.tiles.length - 1)}</span>
          </div>
        {/each}
      </div>
    {/if}

    <div class="top-actions">
      <button class="audio-btn" class:enabled={audioEnabled} onclick={toggleAudio}>
        <AppIcon name={audioEnabled ? 'speaker-on' : 'speaker-off'} size={17} />
        <span>{audioEnabled ? 'Hang be' : 'Hang ki'}</span>
      </button>
    </div>
  </header>

  <!-- Main Stage -->
  <main class="tv-stage">
    {#if !gameState}
      <div class="loading-box">Csatlakozás a szerverhez...</div>
    {:else}
      <!-- Board Layer (Pluggable BoardTheme Renderer!) -->
      <div class="board-frame">
        {#if activeTheme}
          {@const BoardComponent = activeTheme.component}
          <BoardComponent
            tiles={gameState.tiles}
            teams={gameState.teams}
            activeTeamIndex={gameState.activeTeamIndex}
            highlightedTileIndex={gameState.turn?.tileIndex ?? null}
            compactCenter={isOverlayCenterActive || gameState.phase === 'LOBBY'}
            showBarriers={gameState.settings.specialTileBehavior === 'barrier'}
          />
        {/if}

        <!-- Center Stage Overlay (inside/above the board island) -->
        {#if gameState.phase === 'LOBBY'}
          <section class="lobby-overlay">
            <div class="lobby-left">
              <div class="lobby-kicker">CSATLAKOZZ TELEFONNAL</div>
              <h1>Activity Party</h1>
              <p class="lobby-sub">
                Olvasd be a QR-kódot a telefonoddal — a Host telefonról indítható a játék és
                állíthatók a szabályok!
              </p>

              <div class="qr-card">
                {#if qrSvg}
                  <div class="qr-svg">{@html qrSvg}</div>
                {:else}
                  <div class="qr-placeholder">QR betöltés...</div>
                {/if}
                <div class="qr-url">{joinUrl}</div>
              </div>
            </div>

            <div class="lobby-right">
              <div class="lobby-section-title">Csapatok ({gameState.players.length} játékos)</div>
              <div class="lobby-teams-grid">
                {#each gameState.teams as team (team.id)}
                  <div class="lobby-team-card" style="border-top-color: {team.color};">
                    <div class="lobby-team-header">
                      <span class="dot" style="background: {team.color};"></span>
                      <strong>{team.name}</strong>
                    </div>
                    <div class="lobby-player-list">
                      {#if team.playerIds.length === 0}
                        <span class="empty-team">Várakozás játékosokra...</span>
                      {:else}
                        {#each team.playerIds as pid (pid)}
                          {@const p = gameState.players.find((pl) => pl.id === pid)}
                          {#if p}
                            <span class="player-pill" class:offline={!p.connected}>
                              {#if p.isHost}
                                <AppIcon name="crown" size={14} color="#f7d117" />
                              {/if}
                              {p.name}
                            </span>
                          {/if}
                        {/each}
                      {/if}
                    </div>
                  </div>
                {/each}
              </div>

              <div class="lobby-rules-summary">
                <span>
                  Pontozás:
                  <strong>
                    {gameState.catalog.scoringStrategies.find(
                      (s) => s.id === gameState!.settings.scoringStrategyId,
                    )?.nameHu ?? gameState.settings.scoringStrategyId}
                  </strong>
                </span>
                <span>
                  Pálya: <strong>{gameState.settings.boardLength} mező</strong>
                </span>
                <span class="summary-chip">
                  Vezérlés:
                  <strong class="inline-flex">
                    <AppIcon
                      name={gameState.settings.controllerMode === 'single-phone' ? 'handshake' : 'phones'}
                      size={16}
                    />
                    {gameState.settings.controllerMode === 'single-phone'
                      ? 'Egy telefon (Kézről kézre)'
                      : 'Több telefon'}
                  </strong>
                </span>
                <span class="summary-chip">
                  Rajzolás:
                  <strong class="inline-flex">
                    <AppIcon
                      name={gameState.settings.drawingMedium === 'whiteboard' ? 'whiteboard' : 'phone'}
                      size={16}
                    />
                    {gameState.settings.drawingMedium === 'whiteboard'
                      ? 'Fizikai rajztábla'
                      : 'Telefonos képernyő'}
                  </strong>
                </span>
                {#if activeRuleMetas.length > 0}
                  <div class="rule-badges">
                    {#each activeRuleMetas as rule (rule.id)}
                      <span class="rule-badge">
                        <AppIcon name={rule.icon} size={15} />
                        {rule.nameHu}
                      </span>
                    {/each}
                  </div>
                {/if}
              </div>
            </div>
          </section>
        {:else if gameState.phase === 'TURN_SETUP' || gameState.phase === 'PRE_ROUND'}
          <section class="turn-banner-overlay">
            <div class="turn-banner-card" style="border-color: {activeTeam?.color ?? '#fff'};">
              <div class="turn-team-pill" style="background: {activeTeam?.color ?? '#333'};">
                {activeTeam?.name} következik!
              </div>
              <div class="turn-performer">
                Előadó: <strong>{performerDisplayName}</strong>
              </div>

              {#if gameState.turn?.isBarrierChallenge}
                <div class="barrier-banner inline-flex">
                  <AppIcon name="barricade" size={20} color="#f7d117" />
                  <span>S-SOROMPÓ! Csak nehezebb S-feladvánnyal juthatsz át a vonalon!</span>
                </div>
              {/if}

              {#if gameState.phase === 'TURN_SETUP'}
                <div class="turn-hint">
                  {#if gameState.turn?.allowedModes.length === 1}
                    Mező módja:
                    <span
                      class="mode-tag"
                      style="background: {modeBadgeColor(gameState.turn.allowedModes[0])};"
                    >
                      {MODE_LABELS_HU[gameState.turn.allowedModes[0]]}
                    </span>
                    — Válassz pontszámot a telefonodon!
                  {:else}
                    Szabad választás! Válassz módot és pontszámot a telefonodon!
                  {/if}
                </div>
              {:else if gameState.turn}
                <div class="turn-ready-row">
                  {#if gameState.turn.selectedMode}
                    <span
                      class="mode-tag big"
                      style="background: {modeBadgeColor(gameState.turn.selectedMode)};"
                    >
                      {MODE_LABELS_HU[gameState.turn.selectedMode]}
                    </span>
                  {/if}
                  {#if gameState.turn.selectedOption}
                    <span class="points-tag">{gameState.turn.selectedOption.labelHu}</span>
                  {/if}
                  {#if gameState.turn.cardCategory}
                    <span class="category-tag">Téma: {gameState.turn.cardCategory}</span>
                  {/if}
                </div>
                {#if gameState.turn.isOpenRound}
                  <div class="open-round-banner inline-flex">
                    <AppIcon name="fire" size={20} />
                    <span>NYÍLT KÖR — MINDEN CSAPAT TIPPELHET!</span>
                  </div>
                {/if}
                {#if activeRuleMetas.length > 0}
                  <div class="active-rules-callout">
                    {#each activeRuleMetas as rule (rule.id)}
                      <div class="rule-callout-item">
                        <span class="rule-icon">
                          <AppIcon name={rule.icon} size={28} color="#f7d117" />
                        </span>
                        <div>
                          <strong>{rule.nameHu}</strong>
                          <div class="rule-desc">{rule.shortDescHu}</div>
                        </div>
                      </div>
                    {/each}
                  </div>
                {/if}
                <div class="waiting-start">Készülj fel — az előadó hamarosan indítja az órát!</div>
              {/if}
            </div>
          </section>
        {:else if isDrawStageActive && gameState.turn}
          <!-- HUGE Mirrored Drawing Canvas Stage -->
          <section class="draw-stage-overlay">
            <div class="draw-stage-sidebar">
              <div class="timer-circle" class:urgent={remainingSec <= 10}>
                <svg viewBox="0 0 120 120">
                  <circle cx="60" cy="60" r="52" class="timer-track" />
                  <circle
                    cx="60"
                    cy="60"
                    r="52"
                    class="timer-fill"
                    style="stroke-dasharray: 326.7; stroke-dashoffset: {326.7 * (1 - timerProgress)};"
                  />
                </svg>
                <div class="timer-num">
                  {gameState.phase === 'ROUND_RESOLVE' ? '0' : remainingSec}
                </div>
              </div>

              {#if gameState.turn.pausedRemainingMs !== null}
                <div class="pause-pill inline-flex">
                  <AppIcon name="pause" size={16} weight="bold" />
                  <span>SZÜNET</span>
                </div>
              {/if}

              <div class="sidebar-meta">
                <div class="mode-tag big inline-flex" style="background: #5fb3d9;">
                  <AppIcon name="draw" size={18} />
                  <span>RAJZOLÁS</span>
                </div>
                <div class="meta-team" style="color: {activeTeam?.color};">
                  {activeTeam?.name} • {performerDisplayName}
                </div>
                {#if gameState.turn.cardCategory}
                  <div class="meta-cat">Téma: {gameState.turn.cardCategory}</div>
                {/if}
                {#if gameState.turn.selectedOption}
                  <div class="meta-pts">{gameState.turn.selectedOption.labelHu}</div>
                {/if}
              </div>

              {#if gameState.turn.isBarrierChallenge}
                <div class="barrier-banner compact inline-flex">
                  <AppIcon name="barricade" size={17} color="#f7d117" />
                  <span>S-SOROMPÓ!</span>
                </div>
              {/if}

              {#if gameState.turn.isOpenRound}
                <div class="open-round-banner compact inline-flex">
                  <AppIcon name="fire" size={17} />
                  <span>NYÍLT KÖR!</span>
                </div>
              {/if}

              {#if activeRuleMetas.length > 0}
                <div class="sidebar-rules">
                  {#each activeRuleMetas as rule (rule.id)}
                    <div class="sidebar-rule-chip">
                      <strong class="inline-flex">
                        <AppIcon name={rule.icon} size={16} color="#f7d117" />
                        <span>{rule.nameHu}</span>
                      </strong>
                      <span>{rule.shortDescHu}</span>
                    </div>
                  {/each}
                </div>
              {/if}

              {#if gameState.phase === 'ROUND_RESOLVE'}
                <div class="time-up-banner inline-flex">
                  <AppIcon name="timer" size={18} />
                  <span>LEJÁRT AZ IDŐ!</span>
                </div>
              {/if}
            </div>

            <div class="draw-stage-canvas">
              <MirroredCanvas
                {strokes}
                cursor={liveCursor}
                constraints={gameState.turn.canvasConstraints ?? DEFAULT_CANVAS_CONSTRAINTS}
              />
            </div>
          </section>
        {:else if (gameState.phase === 'ROUND_ACTIVE' || gameState.phase === 'ROUND_RESOLVE') && gameState.turn}
          <!-- Explain / Mime Big Timer Stage -->
          <section class="action-stage-overlay">
            <div class="action-card">
              <div class="action-top">
                <span
                  class="mode-tag huge inline-flex"
                  style="background: {modeBadgeColor(gameState.turn.selectedMode)};"
                >
                  <AppIcon
                    name={gameState.turn.selectedMode === 'draw'
                      ? 'whiteboard'
                      : gameState.turn.selectedMode === 'explain'
                        ? 'explain'
                        : 'mime'}
                    size={26}
                  />
                  <span>
                    {gameState.turn.selectedMode === 'draw'
                      ? 'RAJZOLÁS (FIZIKAI TÁBLA)'
                      : gameState.turn.selectedMode === 'explain'
                        ? 'KÖRÜLÍRÁS'
                        : 'MUTOGATÁS'}
                  </span>
                </span>
                {#if gameState.turn.isBarrierChallenge}
                  <span class="barrier-banner inline inline-flex">
                    <AppIcon name="barricade" size={20} color="#f7d117" />
                    <span>S-SOROMPÓ FELADVÁNY!</span>
                  </span>
                {/if}
                {#if gameState.turn.isOpenRound}
                  <span class="open-round-banner inline inline-flex">
                    <AppIcon name="fire" size={20} />
                    <span>NYÍLT KÖR — MINDENKI TIPPEL!</span>
                  </span>
                {/if}
              </div>

              <div class="timer-circle huge" class:urgent={remainingSec <= 10}>
                <svg viewBox="0 0 120 120">
                  <circle cx="60" cy="60" r="52" class="timer-track" />
                  <circle
                    cx="60"
                    cy="60"
                    r="52"
                    class="timer-fill"
                    style="stroke-dasharray: 326.7; stroke-dashoffset: {326.7 * (1 - timerProgress)};"
                  />
                </svg>
                <div class="timer-num huge">
                  {gameState.phase === 'ROUND_RESOLVE' ? '0' : remainingSec}
                </div>
              </div>

              {#if gameState.turn.pausedRemainingMs !== null}
                <div class="pause-pill inline-flex">
                  <AppIcon name="pause" size={16} weight="bold" />
                  <span>IDŐZÍTŐ MEGÁLLÍTVA</span>
                </div>
              {:else if gameState.phase === 'ROUND_RESOLVE'}
                <div class="time-up-banner inline-flex">
                  <AppIcon name="timer" size={18} />
                  <span>LEJÁRT AZ IDŐ — ELBÍRÁLÁS!</span>
                </div>
              {/if}

              <div class="action-meta">
                <strong>{activeTeam?.name}</strong> • {performerDisplayName}
                {#if gameState.turn.cardCategory}
                  • Téma: <strong>{gameState.turn.cardCategory}</strong>
                {/if}
              </div>

              {#if activeRuleMetas.length > 0}
                <div class="active-rules-callout">
                  {#each activeRuleMetas as rule (rule.id)}
                    <div class="rule-callout-item">
                      <span class="rule-icon">
                        <AppIcon name={rule.icon} size={28} color="#f7d117" />
                      </span>
                      <div>
                        <strong>{rule.nameHu}</strong>
                        <div class="rule-desc">{rule.shortDescHu}</div>
                      </div>
                    </div>
                  {/each}
                </div>
              {/if}
            </div>
          </section>
        {:else if gameState.phase === 'STEAL_PHASE'}
          <section class="result-overlay">
            <div class="result-card steal">
              <div class="result-icon steal">
                <AppIcon name="sword" size={64} color="#fb923c" />
              </div>
              <h2>RABLÁSI LEHETŐSÉG!</h2>
              <p>
                A többi csapat tehet <strong>1-1 azonnali tippet</strong> a pontok feléért!
              </p>
              <div class="result-sub">Az előadó vagy a Host telefonján jelöld meg a nyertest.</div>
            </div>
          </section>
        {:else if gameState.phase === 'SCORING' && gameState.turn?.lastOutcome}
          {@const out = gameState.turn.lastOutcome}
          <section class="result-overlay">
            <div class="result-card" class:success={out.result !== 'fail'} class:fail={out.result === 'fail'}>
              <div class="result-icon">
                <AppIcon
                  name={out.result === 'success' ? 'check' : out.result === 'stolen' ? 'sword' : 'x-circle'}
                  size={64}
                  color={out.result === 'success' ? '#4ade80' : out.result === 'stolen' ? '#fb923c' : '#f87171'}
                />
              </div>
              <div class="revealed-word-label">A feladvány ez volt:</div>
              <div class="revealed-word">{out.revealedWord}</div>
              <div class="result-reason">{out.reasonHu}</div>
              <div class="result-sub">A következő kör indítása a telefonról...</div>
            </div>
          </section>
        {:else if gameState.phase === 'GAME_OVER'}
          {@const winner = gameState.teams.find((t) => t.id === gameState!.winnerTeamId)}
          <section class="result-overlay">
            <div class="result-card victory" style="border-color: {winner?.color ?? '#f7d117'};">
              <div class="result-icon">
                <AppIcon name="trophy" size={72} color="#f7d117" />
              </div>
              <h2>{winner?.name ?? 'Győztes csapat'} NYERT!</h2>
              {#if gameState.turn?.lastOutcome?.revealedWord}
                <div class="revealed-word-label">Utolsó feladvány:</div>
                <div class="revealed-word">{gameState.turn.lastOutcome.revealedWord}</div>
              {/if}
              <div class="final-standings">
                {#each [...gameState.teams].sort((a, b) => b.position - a.position) as team (team.id)}
                  <div class="standing-row">
                    <span class="dot" style="background: {team.color};"></span>
                    <strong>{team.name}</strong>
                    <span>{team.position} mező ({team.score} pont)</span>
                  </div>
                {/each}
              </div>
            </div>
          </section>
        {/if}
      </div>
    {/if}
  </main>

  <!-- Toast Banner -->
  {#if gameState?.lastToast}
    {#key gameState.lastToast.id}
      <div class="tv-toast kind-{gameState.lastToast.kind}">
        {gameState.lastToast.message}
      </div>
    {/key}
  {/if}
</div>

<style>
  .tv-shell {
    height: 100vh;
    width: 100vw;
    overflow: hidden;
    display: flex;
    flex-direction: column;
    background: radial-gradient(circle at center, #261414 0%, #11131a 100%);
    position: relative;
  }

  .tv-topbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 10px 20px;
    background: rgba(17, 24, 39, 0.92);
    border-bottom: 2px solid rgba(255, 255, 255, 0.08);
    flex-shrink: 0;
  }

  .brand-pill {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 1.15rem;
    letter-spacing: 1px;
  }

  .brand-dot {
    width: 11px;
    height: 11px;
    border-radius: 50%;
    background: #ef4444;
  }

  .brand-dot.online {
    background: #22c55e;
    box-shadow: 0 0 8px #22c55e;
  }

  .room-code {
    font-size: 0.9rem;
    padding: 3px 9px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.1);
    color: #fde68a;
    font-weight: 700;
  }

  .team-scoreboard {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
    justify-content: center;
  }

  .team-chip {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 14px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.07);
    border: 2px solid transparent;
    font-size: 1rem;
    transition: transform 0.25s ease, border-color 0.25s ease;
  }

  .team-chip.active {
    border-color: var(--team-color);
    background: rgba(255, 255, 255, 0.16);
    transform: scale(1.06);
  }

  .team-swatch,
  .dot {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--team-color);
    display: inline-block;
    flex-shrink: 0;
  }

  .team-name {
    font-weight: 700;
  }

  .team-pos {
    color: #fde68a;
    font-weight: 800;
  }

  .audio-btn {
    border: 1px solid rgba(255, 255, 255, 0.2);
    background: rgba(255, 255, 255, 0.08);
    color: #f9fafb;
    padding: 6px 14px;
    border-radius: 999px;
    font-size: 0.92rem;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }

  .inline-flex {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
  }

  .summary-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .audio-btn.enabled {
    background: #047857;
    border-color: #34d399;
  }

  .tv-stage {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 12px;
  }

  .loading-box {
    font-size: 1.5rem;
    color: #d1d5db;
  }

  .board-frame {
    position: relative;
    width: 100%;
    height: 100%;
    max-width: 1600px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  /* Lobby Overlay */
  .lobby-overlay {
    position: absolute;
    inset: 4% 6%;
    background: rgba(17, 24, 39, 0.94);
    border: 4px solid #f7d117;
    border-radius: 28px;
    padding: 28px 36px;
    display: grid;
    grid-template-columns: 380px 1fr;
    gap: 32px;
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65);
    overflow: hidden;
  }

  .lobby-left {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    justify-content: center;
  }

  .lobby-kicker {
    font-size: 0.85rem;
    font-weight: 800;
    letter-spacing: 2px;
    color: #f7d117;
  }

  .lobby-left h1 {
    margin: 6px 0 8px;
    font-size: 2.5rem;
    color: #fff;
  }

  .lobby-sub {
    margin: 0 0 18px;
    color: #d1d5db;
    font-size: 0.98rem;
    line-height: 1.45;
  }

  .qr-card {
    background: #ffffff;
    padding: 16px;
    border-radius: 18px;
    color: #111827;
    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.35);
    width: 100%;
    max-width: 290px;
  }

  .qr-svg :global(svg) {
    width: 100%;
    height: auto;
    display: block;
  }

  .qr-url {
    margin-top: 8px;
    font-size: 0.92rem;
    font-weight: 800;
    word-break: break-all;
    color: #1f2937;
  }

  .lobby-right {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: 0;
  }

  .lobby-section-title {
    font-size: 1.2rem;
    font-weight: 800;
    margin-bottom: 12px;
    color: #fde68a;
  }

  .lobby-teams-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 14px;
    flex: 1;
    align-content: start;
  }

  .lobby-team-card {
    background: rgba(255, 255, 255, 0.06);
    border-radius: 14px;
    border-top: 5px solid #fff;
    padding: 14px;
  }

  .lobby-team-header {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 1.1rem;
    margin-bottom: 10px;
  }

  .lobby-player-list {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .empty-team {
    color: #9ca3af;
    font-size: 0.9rem;
    font-style: italic;
  }

  .player-pill {
    padding: 5px 11px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.13);
    font-weight: 600;
    font-size: 0.95rem;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .player-pill.offline {
    opacity: 0.45;
    text-decoration: line-through;
  }

  .lobby-rules-summary {
    margin-top: 16px;
    padding-top: 14px;
    border-top: 1px solid rgba(255, 255, 255, 0.12);
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 16px;
    font-size: 0.95rem;
    color: #d1d5db;
  }

  .rule-badges {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .rule-badge {
    background: rgba(247, 209, 23, 0.18);
    border: 1px solid rgba(247, 209, 23, 0.6);
    color: #fef08a;
    padding: 4px 10px;
    border-radius: 999px;
    font-weight: 700;
    font-size: 0.85rem;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  /* Turn Banner inside Center Island */
  .turn-banner-overlay {
    position: absolute;
    inset: 22% 18%;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
  }

  .turn-banner-card {
    background: rgba(17, 24, 39, 0.93);
    border: 4px solid #ffffff;
    border-radius: 24px;
    padding: 22px 30px;
    text-align: center;
    max-width: 680px;
    width: 100%;
    box-shadow: 0 18px 45px rgba(0, 0, 0, 0.55);
  }

  .turn-team-pill {
    display: inline-block;
    padding: 6px 18px;
    border-radius: 999px;
    font-weight: 900;
    font-size: 1.15rem;
    color: #fff;
    margin-bottom: 10px;
  }

  .turn-performer {
    font-size: 1.6rem;
    margin-bottom: 12px;
  }

  .turn-hint,
  .waiting-start {
    color: #d1d5db;
    font-size: 1.05rem;
    margin-top: 10px;
  }

  .turn-ready-row {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 10px;
    margin: 10px 0;
  }

  .mode-tag {
    display: inline-block;
    padding: 4px 12px;
    border-radius: 999px;
    color: #111827;
    font-weight: 900;
    font-size: 0.95rem;
  }

  .mode-tag.big {
    padding: 7px 16px;
    font-size: 1.1rem;
  }

  .mode-tag.huge {
    padding: 10px 24px;
    font-size: 1.45rem;
  }

  .points-tag,
  .category-tag {
    padding: 6px 14px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.14);
    font-weight: 700;
  }

  .open-round-banner {
    margin: 10px auto;
    padding: 8px 18px;
    border-radius: 12px;
    background: linear-gradient(90deg, #b91c1c, #ea580c);
    color: #fff;
    font-weight: 900;
    letter-spacing: 0.8px;
  }

  .open-round-banner.compact {
    font-size: 0.95rem;
    text-align: center;
    margin: 0;
  }

  .open-round-banner.inline {
    margin: 0;
    font-size: 1.05rem;
  }

  .barrier-banner {
    margin: 8px auto;
    padding: 9px 18px;
    border-radius: 12px;
    background: linear-gradient(90deg, #581c87, #9333ea);
    border: 2px solid #f7d117;
    color: #fef08a;
    font-weight: 900;
    letter-spacing: 0.6px;
  }

  .barrier-banner.compact {
    font-size: 0.92rem;
    text-align: center;
    margin: 0;
    width: 100%;
  }

  .barrier-banner.inline {
    margin: 0;
    font-size: 1.02rem;
  }

  .active-rules-callout {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 12px;
    text-align: left;
  }

  .rule-callout-item {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 14px;
    border-radius: 12px;
    background: rgba(247, 209, 23, 0.15);
    border: 2px solid rgba(247, 209, 23, 0.65);
  }

  .rule-icon {
    font-size: 1.7rem;
  }

  .rule-desc {
    font-size: 0.9rem;
    color: #fef9c3;
  }

  /* Expanded Drawing Stage */
  .draw-stage-overlay {
    position: absolute;
    inset: 3% 4%;
    background: rgba(17, 24, 39, 0.96);
    border: 4px solid #5fb3d9;
    border-radius: 26px;
    padding: 18px;
    display: grid;
    grid-template-columns: 270px 1fr;
    gap: 18px;
    box-shadow: 0 24px 65px rgba(0, 0, 0, 0.7);
  }

  .draw-stage-sidebar {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 14px;
    padding: 8px 4px;
    overflow-y: auto;
  }

  .draw-stage-canvas {
    min-width: 0;
    min-height: 0;
    height: 100%;
  }

  .sidebar-meta {
    text-align: center;
    display: flex;
    flex-direction: column;
    gap: 6px;
    align-items: center;
  }

  .meta-team {
    font-weight: 800;
    font-size: 1.08rem;
  }

  .meta-cat,
  .meta-pts {
    font-size: 0.95rem;
    color: #d1d5db;
  }

  .sidebar-rules {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .sidebar-rule-chip {
    background: rgba(247, 209, 23, 0.15);
    border: 2px solid #f7d117;
    border-radius: 12px;
    padding: 9px 11px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-size: 0.86rem;
  }

  /* Timer Ring */
  .timer-circle {
    position: relative;
    width: 148px;
    height: 148px;
    flex-shrink: 0;
  }

  .timer-circle.huge {
    width: 220px;
    height: 220px;
  }

  .timer-circle svg {
    width: 100%;
    height: 100%;
    transform: rotate(-90deg);
  }

  .timer-track {
    fill: none;
    stroke: rgba(255, 255, 255, 0.15);
    stroke-width: 10;
  }

  .timer-fill {
    fill: none;
    stroke: #22c55e;
    stroke-width: 10;
    stroke-linecap: round;
    transition: stroke-dashoffset 0.15s linear, stroke 0.2s ease;
  }

  .timer-circle.urgent .timer-fill {
    stroke: #ef4444;
  }

  .timer-num {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 3.1rem;
    font-weight: 900;
    font-variant-numeric: tabular-nums;
  }

  .timer-num.huge {
    font-size: 4.8rem;
  }

  .timer-circle.urgent .timer-num {
    color: #fca5a5;
  }

  .pause-pill {
    padding: 6px 14px;
    border-radius: 999px;
    background: #eab308;
    color: #111827;
    font-weight: 900;
  }

  .time-up-banner {
    padding: 8px 16px;
    border-radius: 12px;
    background: #dc2626;
    color: #fff;
    font-weight: 900;
    text-align: center;
  }

  /* Explain / Mime Active Stage */
  .action-stage-overlay,
  .result-overlay {
    position: absolute;
    inset: 8% 12%;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .action-card,
  .result-card {
    background: rgba(17, 24, 39, 0.95);
    border: 4px solid #f7d117;
    border-radius: 28px;
    padding: 32px 44px;
    text-align: center;
    max-width: 780px;
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    box-shadow: 0 24px 65px rgba(0, 0, 0, 0.7);
  }

  .action-top {
    display: flex;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
    justify-content: center;
  }

  .action-meta {
    font-size: 1.25rem;
    color: #e5e7eb;
  }

  .result-card.success {
    border-color: #22c55e;
  }

  .result-card.fail {
    border-color: #ef4444;
  }

  .result-card.steal {
    border-color: #f97316;
  }

  .result-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    line-height: 1;
  }

  .revealed-word-label {
    font-size: 1rem;
    color: #9ca3af;
    text-transform: uppercase;
    letter-spacing: 1.5px;
  }

  .revealed-word {
    font-size: 2.8rem;
    font-weight: 900;
    color: #fef08a;
  }

  .result-reason {
    font-size: 1.45rem;
    font-weight: 700;
  }

  .result-sub {
    font-size: 0.98rem;
    color: #9ca3af;
  }

  .final-standings {
    width: 100%;
    max-width: 420px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    margin-top: 8px;
  }

  .standing-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 16px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.08);
  }

  .tv-toast {
    position: fixed;
    bottom: 20px;
    left: 50%;
    transform: translateX(-50%);
    padding: 12px 24px;
    border-radius: 999px;
    font-weight: 800;
    font-size: 1.05rem;
    background: #1f2937;
    border: 2px solid #9ca3af;
    color: #fff;
    box-shadow: 0 12px 30px rgba(0, 0, 0, 0.5);
    z-index: 50;
  }

  .tv-toast.kind-undo {
    background: #312e81;
    border-color: #818cf8;
  }

  .tv-toast.kind-warning {
    background: #7c2d12;
    border-color: #fb923c;
  }

  .tv-toast.kind-success {
    background: #064e3b;
    border-color: #34d399;
  }
</style>

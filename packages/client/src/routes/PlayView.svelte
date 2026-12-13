<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import {
    DEFAULT_CANVAS_CONSTRAINTS,
    MODE_LABELS_HU,
    type ActionAck,
    type ActivityMode,
    type CanvasPoint,
    type CursorPacket,
    type PrivatePerformerState,
    type PublicGameState,
    type RulePluginMetadata,
    type StrokePacket,
  } from '@activity/shared';
  import { createActivitySocket, type ActivitySocket } from '../lib/socket.js';
  import DrawingCanvas from '../components/canvas/DrawingCanvas.svelte';
  import HostDrawer from '../components/play/HostDrawer.svelte';
  import LobbySetup from '../components/play/LobbySetup.svelte';
  import AppIcon from '../components/ui/AppIcon.svelte';

  const STORAGE_TOKEN_KEY = 'activity_session_token';
  const STORAGE_NAME_KEY = 'activity_player_name';

  let socket: ActivitySocket | null = null;
  let connected = $state(false);
  let gameState = $state<PublicGameState | null>(null);
  let privateState = $state<PrivatePerformerState>({ turnNumber: 0, card: null });
  let strokes = $state<StrokePacket[]>([]);

  let nameInput = $state('');
  let myPlayerId = $state<string | null>(null);
  let joined = $state(false);
  let errorBanner = $state<string | null>(null);
  let showHostDrawer = $state(false);
  let showOpenRoundWinnerPicker = $state(false);
  let showClaimHostModal = $state(false);
  let claimRoomCodeInput = $state('');
  let claimModalError = $state<string | null>(null);
  let claimingHost = $state(false);

  // Single-phone pass-and-play UI state
  let revealedCardKey = $state<string | null>(null);
  let hideWordDuringRound = $state(false);

  // Turn setup local selection
  let pickedMode = $state<ActivityMode>('draw');
  let remainingMs = $state(0);

  const me = $derived(
    gameState && myPlayerId
      ? gameState.players.find((p) => p.id === myPlayerId) ?? null
      : null,
  );

  const isHost = $derived(Boolean(me?.isHost));
  const isSinglePhone = $derived(gameState?.settings.controllerMode === 'single-phone');
  const isHostOffline = $derived(
    Boolean(
      gameState &&
        gameState.players.length > 0 &&
        !gameState.players.some((p) => p.isHost && p.connected),
    ),
  );
  const offlinePlayers = $derived(
    gameState ? gameState.players.filter((p) => !p.connected && !p.isVirtual) : [],
  );
  const isMyTurn = $derived(
    Boolean(gameState?.turn && myPlayerId && gameState.turn.performerId === myPlayerId),
  );
  const isPerformerDevice = $derived(isMyTurn || (isSinglePhone && isHost));
  const canControlTurn = $derived(isPerformerDevice || isHost);
  const isDrawingScreenActive = $derived(
    Boolean(
      joined &&
        gameState &&
        (gameState.phase === 'ROUND_ACTIVE' || gameState.phase === 'ROUND_RESOLVE') &&
        gameState.turn?.selectedMode === 'draw' &&
        gameState.settings.drawingMedium === 'screen' &&
        isPerformerDevice,
    ),
  );

  const activeTeam = $derived(
    gameState ? gameState.teams[gameState.activeTeamIndex] ?? null : null,
  );

  const activePerformer = $derived(
    gameState?.turn
      ? gameState.players.find((p) => p.id === gameState!.turn!.performerId) ?? null
      : null,
  );

  const performerDisplayName = $derived(
    activePerformer?.name ?? (activeTeam ? `${activeTeam.name} előadója` : 'Előadó'),
  );

  const currentCardKey = $derived(
    gameState?.turn && privateState.card
      ? `${gameState.turn.turnNumber}:${privateState.card.id}`
      : null,
  );

  const isPreRoundWordRevealed = $derived(
    !isSinglePhone || (currentCardKey !== null && revealedCardKey === currentCardKey),
  );

  const activeRuleMetas = $derived.by(() => {
    if (!gameState?.turn) return [] as RulePluginMetadata[];
    const byId = new Map(gameState.catalog.rulePlugins.map((r) => [r.id, r]));
    return gameState.turn.activeRules
      .map((r) => byId.get(r.pluginId))
      .filter((r): r is RulePluginMetadata => Boolean(r));
  });

  const remainingSec = $derived(Math.ceil(remainingMs / 1000));

  function showError(msg: string) {
    errorBanner = msg;
    setTimeout(() => {
      if (errorBanner === msg) errorBanner = null;
    }, 4500);
  }

  function handleAck(ack?: ActionAck<unknown>) {
    if (ack && !ack.ok && ack.error) {
      showError(ack.error);
    }
  }

  function joinGame(overrideName?: string, overrideToken?: string) {
    const cleanName = (overrideName ?? nameInput).trim();
    if (!cleanName || !socket) return;

    socket.emit(
      'player:join',
      {
        name: cleanName,
        sessionToken: overrideToken ?? localStorage.getItem(STORAGE_TOKEN_KEY) ?? undefined,
      },
      (ack) => {
        if (!ack.ok || !ack.data) {
          showError(ack.error ?? 'Nem sikerült csatlakozni.');
          return;
        }
        myPlayerId = ack.data.playerId;
        localStorage.setItem(STORAGE_TOKEN_KEY, ack.data.sessionToken);
        localStorage.setItem(STORAGE_NAME_KEY, cleanName);
        joined = true;
        errorBanner = null;
      },
    );
  }

  function reclaimSeat(targetPlayerId: string) {
    if (!socket) return;
    socket.emit('player:reclaimSeat', { playerId: targetPlayerId }, (ack) => {
      if (!ack.ok || !ack.data) {
        showError(ack.error ?? 'Nem sikerült átvenni a helyet.');
        return;
      }
      myPlayerId = ack.data.playerId;
      localStorage.setItem(STORAGE_TOKEN_KEY, ack.data.sessionToken);
      if (ack.data.name) {
        localStorage.setItem(STORAGE_NAME_KEY, ack.data.name);
        nameInput = ack.data.name;
      }
      joined = true;
      errorBanner = null;
    });
  }

  function claimHostNow(roomCode?: string) {
    if (!socket || claimingHost) return;
    claimingHost = true;
    claimModalError = null;
    let settled = false;

    const timeoutId = setTimeout(() => {
      if (settled) return;
      settled = true;
      claimingHost = false;
      const msg =
        'A szerver nem válaszolt a Host átvételére — ha frissült a kód, indítsd újra a szervert (npm start)!';
      claimModalError = msg;
      showError(msg);
    }, 3500);

    const payload = roomCode && roomCode.trim() ? { roomCode: roomCode.trim() } : {};
    socket.emit('player:claimHost', payload, (ack) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      claimingHost = false;
      if (!ack?.ok) {
        const msg = ack?.error ?? 'Nem sikerült átvenni a Host szerepet.';
        claimModalError = msg;
        showError(msg);
        return;
      }
      showClaimHostModal = false;
      claimRoomCodeInput = '';
      claimModalError = null;
      errorBanner = null;
    });
  }

  function switchTeam(teamId: string) {
    socket?.emit('player:switchTeam', { teamId }, handleAck);
  }

  function addVirtualPlayer(teamId: string, name: string) {
    const raw = name.trim();
    if (!raw || !socket) return;
    socket.emit('host:addVirtualPlayer', { name: raw, teamId }, handleAck);
  }

  function updateSettings(patch: Parameters<ActivitySocket['emit']>[1]) {
    socket?.emit('host:updateSettings', patch as never, handleAck);
  }

  function togglePack(packId: string) {
    if (!gameState) return;
    const current = gameState.settings.enabledWordPackIds;
    const exists = current.includes(packId);
    const next = exists ? current.filter((id) => id !== packId) : [...current, packId];
    if (next.length === 0) {
      showError('Legalább 1 szócsomagnak aktívnak kell maradnia!');
      return;
    }
    updateSettings({ enabledWordPackIds: next });
  }

  function toggleGlobalRule(pluginId: string) {
    if (!gameState) return;
    const current = gameState.settings.globalRuleIds;
    const next = current.includes(pluginId)
      ? current.filter((id) => id !== pluginId)
      : [...current, pluginId];
    updateSettings({ globalRuleIds: next });
  }

  function selectOption(optionId: string) {
    const allowed = gameState?.turn?.allowedModes ?? ['draw'];
    const mode = allowed.includes(pickedMode) ? pickedMode : allowed[0];
    socket?.emit('turn:selectSetup', { mode, optionId }, handleAck);
  }

  function onJudgeSuccess() {
    if (gameState?.turn?.isOpenRound) {
      showOpenRoundWinnerPicker = true;
      return;
    }
    socket?.emit('turn:judge', { result: 'success' }, handleAck);
  }

  function judgeOpenRoundWinner(winningTeamId: string) {
    showOpenRoundWinnerPicker = false;
    socket?.emit('turn:judge', { result: 'success', winningTeamId }, handleAck);
  }

  function onJudgeFail() {
    showOpenRoundWinnerPicker = false;
    socket?.emit('turn:judge', { result: 'fail' }, handleAck);
  }

  // Canvas callbacks (optimistic local echo + socket stream)
  function handleStrokeStart(payload: {
    strokeId: string;
    color: string;
    widthRatio: number;
    point: CanvasPoint;
  }) {
    const packet: StrokePacket = {
      strokeId: payload.strokeId,
      color: payload.color,
      widthRatio: payload.widthRatio,
      points: [payload.point],
      createdAt: Date.now(),
    };
    strokes = [...strokes, packet];
    socket?.emit('canvas:strokeStart', payload);
  }

  function handleStrokePoints(payload: { strokeId: string; points: CanvasPoint[] }) {
    strokes = strokes.map((s) =>
      s.strokeId === payload.strokeId ? { ...s, points: [...s.points, ...payload.points] } : s,
    );
    socket?.emit('canvas:strokePoints', payload);
  }

  function handleStrokeEnd(strokeId: string) {
    socket?.emit('canvas:strokeEnd', { strokeId });
  }

  function handleCursorMove(cursor: CursorPacket | null) {
    if (cursor === null) {
      // Always deliver cursor-hide reliably
      socket?.emit('canvas:cursor', null);
    } else {
      socket?.volatile.emit('canvas:cursor', cursor);
    }
  }

  function handleCanvasClear() {
    strokes = [];
    socket?.emit('canvas:clear');
  }

  function handleCanvasUndo() {
    strokes = strokes.slice(0, -1);
    socket?.emit('canvas:undo');
  }

  let timerInterval: ReturnType<typeof setInterval> | null = null;

  onMount(() => {
    const savedName = localStorage.getItem(STORAGE_NAME_KEY) ?? '';
    const savedToken = localStorage.getItem(STORAGE_TOKEN_KEY) ?? '';
    nameInput = savedName;

    socket = createActivitySocket();

    socket.on('connect', () => {
      connected = true;
      const token = localStorage.getItem(STORAGE_TOKEN_KEY);
      const name = localStorage.getItem(STORAGE_NAME_KEY);
      if (token && name) {
        joinGame(name, token);
      } else {
        socket?.emit('room:peek');
      }
    });

    socket.on('disconnect', () => {
      connected = false;
    });

    socket.on('game:state', (state) => {
      gameState = state;
      if (state.turn) {
        if (!state.turn.allowedModes.includes(pickedMode)) {
          pickedMode = state.turn.allowedModes[0];
        }
        if (state.turn.pausedRemainingMs !== null) {
          remainingMs = state.turn.pausedRemainingMs;
        } else if (state.turn.timerEndAt) {
          remainingMs = Math.max(0, state.turn.timerEndAt - Date.now());
        } else {
          remainingMs = state.turn.durationSec * 1000;
        }
      }
      if (state.phase !== 'ROUND_ACTIVE' && state.phase !== 'ROUND_RESOLVE') {
        showOpenRoundWinnerPicker = false;
        hideWordDuringRound = false;
      }
    });

    socket.on('player:privateState', (priv) => {
      privateState = priv;
    });

    socket.on('canvas:sync', (allStrokes) => {
      strokes = allStrokes;
    });

    socket.on('canvas:clear', () => {
      strokes = [];
    });

    socket.on('canvas:undo', ({ strokeId }) => {
      strokes = strokes.filter((s) => s.strokeId !== strokeId);
    });

    socket.on('player:kicked', ({ reasonHu }) => {
      localStorage.removeItem(STORAGE_TOKEN_KEY);
      joined = false;
      myPlayerId = null;
      showError(reasonHu);
    });

    timerInterval = setInterval(() => {
      if (gameState?.phase === 'ROUND_ACTIVE' && gameState.turn) {
        if (gameState.turn.pausedRemainingMs !== null) {
          remainingMs = gameState.turn.pausedRemainingMs;
        } else if (gameState.turn.timerEndAt) {
          remainingMs = Math.max(0, gameState.turn.timerEndAt - Date.now());
        }
      }
    }, 150);

    // If socket connected immediately with saved credentials
    if (socket.connected) {
      if (savedToken && savedName) {
        joinGame(savedName, savedToken);
      } else {
        socket.emit('room:peek');
      }
    }
  });

  onDestroy(() => {
    if (timerInterval) clearInterval(timerInterval);
    socket?.disconnect();
  });
</script>

<div class="play-shell">
  <!-- Compact Mobile Header -->
  <header class="play-header" class:compact-header={isDrawingScreenActive}>
    <div class="header-left">
      <span class="conn-dot" class:online={connected}></span>
      <strong>ACTIVITY</strong>
      {#if me}
        <span class="me-badge">
          {#if me.isHost}
            <AppIcon name="crown" size={14} color="#f7d117" />
          {/if}
          <span>{me.name}</span>
        </span>
      {/if}
    </div>

    {#if isHost && joined && gameState}
      <button type="button" class="host-btn" onclick={() => (showHostDrawer = true)}>
        <AppIcon name="gear" size={16} />
        <span>Host</span>
      </button>
    {:else if joined && gameState}
      <button
        type="button"
        class="claim-mini-btn"
        title="Host átvétele"
        disabled={claimingHost}
        onclick={() => {
          claimModalError = null;
          if (isHostOffline) {
            claimHostNow();
          } else {
            showClaimHostModal = true;
          }
        }}
      >
        <AppIcon name="crown" size={15} color="#f7d117" />
        <span>{claimingHost ? '...' : isHostOffline ? 'Átvétel' : 'Host?'}</span>
      </button>
    {/if}
  </header>

  {#if joined && !isHost && isHostOffline}
    <div class="host-offline-banner">
      <span class="inline-flex">
        <AppIcon name="warning" size={17} color="#fbbf24" />
        <span>A Host lecsatlakozott!</span>
      </span>
      <button
        type="button"
        class="btn-claim-inline"
        disabled={claimingHost}
        onclick={() => claimHostNow()}
      >
        <AppIcon name="crown" size={15} weight="bold" />
        <span>{claimingHost ? 'Átvétel...' : 'Host átvétele'}</span>
      </button>
    </div>
  {/if}

  {#if errorBanner}
    <div class="error-banner">{errorBanner}</div>
  {/if}

  <main class="play-main" class:draw-fullbleed={isDrawingScreenActive}>
    {#if !joined}
      <!-- Join Form -->
      <section class="card join-card">
        <h1 class="inline-flex"><AppIcon name="dice" size={28} color="#f7d117" /> Csatlakozás</h1>
        <p class="muted">Add meg a neved, hogy beszállj a játékba!</p>
        <form
          onsubmit={(e) => {
            e.preventDefault();
            joinGame();
          }}
        >
          <input
            type="text"
            placeholder="Neved (pl. Bence)"
            maxlength="24"
            bind:value={nameInput}
            required
          />
          <button type="submit" class="btn-primary big" disabled={!connected || !nameInput.trim()}>
            Csatlakozás a szobához
          </button>
        </form>
      </section>

      {#if offlinePlayers.length > 0 && gameState}
        <section class="card reclaim-card">
          <h3 class="inline-flex">
            <AppIcon name="refresh" size={18} color="#f7d117" />
            <span>Elveszett a munkameneted?</span>
          </h3>
          <p class="muted small">
            Ha lemerült a telefonod vagy bezártad a böngészőt, egy kattintással visszaveheted a
            korábbi helyed (csapatod és Host jogod is megmarad):
          </p>
          <div class="reclaim-list">
            {#each offlinePlayers as player (player.id)}
              {@const team = gameState.teams.find((t) => t.id === player.teamId)}
              <div class="reclaim-row">
                <div class="reclaim-info">
                  <strong class="inline-flex">
                    {#if player.isHost}
                      <AppIcon name="crown" size={15} color="#f7d117" />
                    {/if}
                    <span>{player.name}</span>
                  </strong>
                  {#if team}
                    <span class="reclaim-team">
                      <span class="swatch" style="background: {team.color};"></span>
                      {team.name}
                    </span>
                  {/if}
                </div>
                <button
                  type="button"
                  class="btn-reclaim"
                  disabled={!connected}
                  onclick={() => reclaimSeat(player.id)}
                >
                  Ez vagyok én
                </button>
              </div>
            {/each}
          </div>
        </section>
      {/if}
    {:else if !gameState}
      <div class="card center">Szinkronizálás...</div>
    {:else if gameState.phase === 'LOBBY'}
      <LobbySetup
        {gameState}
        {me}
        {isHost}
        onSwitchTeam={switchTeam}
        onAddTeam={() => socket?.emit('host:addTeam', {}, handleAck)}
        onRemoveTeam={(teamId) => socket?.emit('host:removeTeam', { teamId }, handleAck)}
        onAddVirtualPlayer={addVirtualPlayer}
        onRemoveVirtualPlayer={(playerId) =>
          socket?.emit('host:kickPlayer', { playerId }, handleAck)}
        onUpdateSettings={(patch) => updateSettings(patch)}
        onTogglePack={togglePack}
        onToggleGlobalRule={toggleGlobalRule}
        onStartGame={() => socket?.emit('host:startGame', handleAck)}
      />
    {:else if gameState.phase === 'TURN_SETUP' && gameState.turn}
      <!-- Turn Setup -->
      <section class="card">
        <div class="turn-pill" style="background: {activeTeam?.color};">
          {activeTeam?.name} • {performerDisplayName}
        </div>

        {#if canControlTurn}
          {#if isSinglePhone}
            <div class="handoff-banner inline-flex">
              <AppIcon name="handshake" size={20} />
              <span>Add át a telefont: <strong>{activeTeam?.name}</strong> — {performerDisplayName}!</span>
            </div>
          {/if}
          <h2>
            {isSinglePhone
              ? `${performerDisplayName} következik!`
              : isMyTurn
                ? 'Te jössz!'
                : `Választás (${performerDisplayName} helyett)`}
          </h2>

          {#if gameState.turn.isBarrierChallenge}
            <div class="barrier-alert inline-flex">
              <AppIcon name="barricade" size={22} color="#f7d117" />
              <span>
                <strong>S-SOROMPÓ!</strong> Nem léphetsz át a vonalon, amíg meg nem oldasz egy
                nehezebb S-feladványt!
              </span>
            </div>
          {/if}

          {#if gameState.turn.allowedModes.length > 1}
            <div class="field">
              <span>Válassz játékmódot (Szabad mező!)</span>
              <div class="mode-grid">
                {#each gameState.turn.allowedModes as mode (mode)}
                  <button
                    type="button"
                    class="mode-btn mode-{mode} inline-flex"
                    class:selected={pickedMode === mode}
                    onclick={() => (pickedMode = mode)}
                  >
                    <AppIcon name={mode} size={18} />
                    <span>{MODE_LABELS_HU[mode]}</span>
                  </button>
                {/each}
              </div>
            </div>
          {:else}
            <div class="locked-mode">
              Kötelező mód ezen a mezőn:
              <strong>{MODE_LABELS_HU[gameState.turn.allowedModes[0]]}</strong>
            </div>
          {/if}

          <div class="field">
            <span>Válassz nehézséget / licitet</span>
            <div class="options-stack">
              {#each gameState.turn.availableOptions as opt (opt.id)}
                <button
                  type="button"
                  class="option-btn"
                  onclick={() => selectOption(opt.id)}
                >
                  <strong>{opt.labelHu}</strong>
                </button>
              {/each}
            </div>
          </div>
        {:else}
          <div class="center wait-box">
            <div class="big-icon"><AppIcon name="hourglass" size={48} color="#f7d117" /></div>
            <p>
              <strong>{performerDisplayName}</strong> választja a feladvány nehézségét...
            </p>
          </div>
        {/if}
      </section>
    {:else if gameState.phase === 'PRE_ROUND' && gameState.turn}
      <!-- Pre-Round Secret Reveal -->
      <section class="card">
        <div class="turn-pill" style="background: {activeTeam?.color};">
          {activeTeam?.name} • {MODE_LABELS_HU[gameState.turn.selectedMode ?? 'draw']}
        </div>

        {#if isPerformerDevice && privateState.card}
          {#if !isPreRoundWordRevealed}
            <div class="privacy-veil">
              <div class="big-icon"><AppIcon name="handshake" size={50} color="#f7d117" /></div>
              <h3>Add át a telefont: {performerDisplayName}</h3>
              <p class="muted small">
                Csak az előadó nézze a képernyőt! Ha készen állsz, koppints a feladvány
                megtekintéséhez.
              </p>
              <button
                type="button"
                class="btn-primary big inline-flex"
                onclick={() => (revealedCardKey = currentCardKey)}
              >
                <AppIcon name="eye" size={20} />
                <span>Feladvány mutatása</span>
              </button>
            </div>
          {:else}
            <div class="secret-card" class:barrier-card={gameState.turn.isBarrierChallenge}>
              <span class="secret-kicker inline-flex">
                {#if gameState.turn.isBarrierChallenge}
                  <AppIcon name="barricade" size={14} color="#7e22ce" />
                  <span>S-FELADVÁNY • {privateState.card.category}</span>
                {:else}
                  <span>TITKOS FELADVÁNY • {privateState.card.category}</span>
                {/if}
              </span>
              <div class="secret-word">{privateState.card.word}</div>
              {#if privateState.card.forbiddenWords && privateState.card.forbiddenWords.length > 0}
                <div class="forbidden-hint">
                  Ne mondd ki a szót vagy részeit!
                </div>
              {/if}
            </div>

            {#if gameState.turn.isOpenRound}
              <div class="alert-box inline-flex">
                <AppIcon name="fire" size={18} />
                <span>NYÍLT KÖR — minden csapat tippelhet egyszerre!</span>
              </div>
            {/if}

            {#if activeRuleMetas.length > 0}
              <div class="rules-box">
                {#each activeRuleMetas as r (r.id)}
                  <div class="rule-item">
                    <strong class="inline-flex">
                      <AppIcon name={r.icon} size={17} color="#f7d117" />
                      <span>{r.nameHu}</span>
                    </strong>
                    <span>{r.shortDescHu}</span>
                  </div>
                {/each}
              </div>
            {/if}

            <div class="action-row">
              <button
                type="button"
                class="btn-secondary inline-flex"
                onclick={() => socket?.emit('turn:redrawCard', handleAck)}
              >
                <AppIcon name="refresh" size={17} />
                <span>Másik kártya</span>
              </button>
              <button
                type="button"
                class="btn-primary big inline-flex"
                onclick={() => socket?.emit('turn:startRound', handleAck)}
              >
                <AppIcon name="play" size={20} weight="fill" />
                <span>INDÍTÁS ({gameState.turn.durationSec} mp)</span>
              </button>
            </div>
          {/if}
        {:else if isHost}
          <div class="center wait-box">
            <p>
              <strong>{performerDisplayName}</strong> nézi a titkos feladványt...
            </p>
            <button
              type="button"
              class="btn-primary inline-flex"
              onclick={() => socket?.emit('turn:startRound', handleAck)}
            >
              <AppIcon name="play" size={18} weight="fill" />
              <span>Indítás Hostként</span>
            </button>
          </div>
        {:else}
          <div class="center wait-box">
            <div class="big-icon"><AppIcon name="eye" size={48} color="#5fb3d9" /></div>
            <p>
              <strong>{performerDisplayName}</strong> hamarosan indítja a kört!
              Figyeld a TV-t!
            </p>
            {#if gameState.turn.isOpenRound}
              <div class="alert-box inline-flex">
                <AppIcon name="fire" size={18} />
                <span>NYÍLT KÖR — TE IS TIPPELHETSZ!</span>
              </div>
            {/if}
          </div>
        {/if}
      </section>
    {:else if (gameState.phase === 'ROUND_ACTIVE' || gameState.phase === 'ROUND_RESOLVE') && gameState.turn}
      <!-- Active Round -->
      {#if isPerformerDevice && gameState.turn.selectedMode === 'draw' && gameState.settings.drawingMedium === 'screen'}
        <section class="draw-controller">
          <div class="draw-top-bar">
            <div class="draw-word-chip">
              <small>FELADVÁNY</small>
              <strong>{privateState.card?.word ?? '...'}</strong>
            </div>

            <div class="draw-top-right">
              <div class="mini-timer" class:urgent={remainingSec <= 10}>
                {gameState.phase === 'ROUND_RESOLVE' ? '0s' : `${remainingSec}s`}
              </div>

              {#if !showOpenRoundWinnerPicker}
                <div class="judge-inline-desktop">
                  <button type="button" class="btn-fail compact-judge inline-flex" onclick={onJudgeFail}>
                    <AppIcon name="x-circle" size={18} />
                    <span>Passz</span>
                  </button>
                  <button
                    type="button"
                    class="btn-success compact-judge inline-flex"
                    onclick={onJudgeSuccess}
                  >
                    <AppIcon name="check" size={18} />
                    <span>Kitalálták!</span>
                  </button>
                </div>
              {/if}
            </div>
          </div>

          <div class="draw-canvas-flex">
            <DrawingCanvas
              {strokes}
              constraints={gameState.turn.canvasConstraints ?? DEFAULT_CANVAS_CONSTRAINTS}
              disabled={gameState.phase !== 'ROUND_ACTIVE' || gameState.turn.pausedRemainingMs !== null}
              onStrokeStart={handleStrokeStart}
              onStrokePoints={handleStrokePoints}
              onStrokeEnd={handleStrokeEnd}
              onCursorMove={handleCursorMove}
              onClear={handleCanvasClear}
              onUndo={handleCanvasUndo}
            />
          </div>

          {#if showOpenRoundWinnerPicker}
            <div class="open-winner-picker">
              <strong>Melyik csapat találta ki?</strong>
              <div class="winner-btns">
                {#each gameState.teams as t (t.id)}
                  <button
                    type="button"
                    class="team-win-btn"
                    style="background: {t.color};"
                    onclick={() => judgeOpenRoundWinner(t.id)}
                  >
                    {t.name}
                  </button>
                {/each}
              </div>
            </div>
          {:else}
            <div class="judge-bar judge-mobile-only">
              <button type="button" class="btn-fail inline-flex" onclick={onJudgeFail}>
                <AppIcon name="x-circle" size={20} />
                <span>Passz / Hiba</span>
              </button>
              <button type="button" class="btn-success inline-flex" onclick={onJudgeSuccess}>
                <AppIcon name="check" size={20} />
                <span>Kitalálták!</span>
              </button>
            </div>
          {/if}
        </section>
      {:else if canControlTurn}
        <section class="card active-performer-card">
          <div class="round-head">
            <span class="mode-pill inline-flex">
              <AppIcon
                name={gameState.turn.selectedMode === 'draw' &&
                gameState.settings.drawingMedium === 'whiteboard'
                  ? 'whiteboard'
                  : (gameState.turn.selectedMode ?? 'explain')}
                size={17}
              />
              <span>
                {gameState.turn.selectedMode === 'draw' && gameState.settings.drawingMedium === 'whiteboard'
                  ? 'Rajzolás (Whiteboard)'
                  : MODE_LABELS_HU[gameState.turn.selectedMode ?? 'explain']}
              </span>
            </span>
            <span class="big-timer inline-flex" class:urgent={remainingSec <= 10}>
              {#if gameState.phase === 'ROUND_RESOLVE'}
                <AppIcon name="timer" size={26} />
                <span>0 mp</span>
              {:else}
                <span>{remainingSec} mp</span>
              {/if}
            </span>
          </div>

          {#if gameState.turn.selectedMode === 'draw' && gameState.settings.drawingMedium === 'whiteboard' && isPerformerDevice}
            <div class="whiteboard-note inline-flex">
              <AppIcon name="whiteboard" size={18} />
              <span>Használd a fizikai rajztáblát — a TV csak az időt mutatja!</span>
            </div>
          {/if}

          {#if isPerformerDevice && privateState.card}
            {#if hideWordDuringRound}
              <button
                type="button"
                class="secret-hidden-box inline-flex"
                onclick={() => (hideWordDuringRound = false)}
              >
                <AppIcon name="eye-slash" size={20} />
                <span>Feladvány elrejtve — koppints a megtekintéshez</span>
              </button>
            {:else}
              <div class="secret-card" class:barrier-card={gameState.turn.isBarrierChallenge}>
                <span class="secret-kicker inline-flex">
                  {#if gameState.turn.isBarrierChallenge}
                    <AppIcon name="barricade" size={14} color="#7e22ce" />
                    <span>S-FELADVÁNY • {privateState.card.category}</span>
                  {:else}
                    <span>{privateState.card.category}</span>
                  {/if}
                </span>
                <div class="secret-word">{privateState.card.word}</div>
                <button
                  type="button"
                  class="hide-word-btn inline-flex"
                  onclick={() => (hideWordDuringRound = true)}
                >
                  <AppIcon name="eye-slash" size={15} />
                  <span>Szó elrejtése (asztalra tételhez)</span>
                </button>
              </div>
            {/if}
          {:else}
            <div class="center muted">
              Host vezérlő nézet ({performerDisplayName} előadása folyamatban)
            </div>
          {/if}

          {#if activeRuleMetas.length > 0}
            <div class="rules-box">
              {#each activeRuleMetas as r (r.id)}
                <div class="rule-item">
                  <strong class="inline-flex">
                    <AppIcon name={r.icon} size={17} color="#f7d117" />
                    <span>{r.nameHu}</span>
                  </strong>
                  <span>{r.shortDescHu}</span>
                </div>
              {/each}
            </div>
          {/if}

          {#if showOpenRoundWinnerPicker}
            <div class="open-winner-picker">
              <strong>Melyik csapat találta ki?</strong>
              <div class="winner-btns">
                {#each gameState.teams as t (t.id)}
                  <button
                    type="button"
                    class="team-win-btn"
                    style="background: {t.color};"
                    onclick={() => judgeOpenRoundWinner(t.id)}
                  >
                    {t.name}
                  </button>
                {/each}
              </div>
            </div>
          {:else}
            <div class="judge-bar">
              <button type="button" class="btn-fail inline-flex" onclick={onJudgeFail}>
                <AppIcon name="x-circle" size={20} />
                <span>Nem sikerült</span>
              </button>
              <button type="button" class="btn-success inline-flex" onclick={onJudgeSuccess}>
                <AppIcon name="check" size={20} />
                <span>Kitalálták!</span>
              </button>
            </div>
          {/if}
        </section>
      {:else}
        <section class="card center wait-box">
          <div class="big-timer inline-flex" class:urgent={remainingSec <= 10}>
            {#if gameState.phase === 'ROUND_RESOLVE'}
              <AppIcon name="timer" size={26} />
              <span>0 mp</span>
            {:else}
              <span>{remainingSec} mp</span>
            {/if}
          </div>
          <h3>{performerDisplayName} • {MODE_LABELS_HU[gameState.turn.selectedMode ?? 'draw']}</h3>
          <p class="muted">Nézd a TV-t és kiabáljátok be a tippeket!</p>
          {#if activeRuleMetas.length > 0}
            <div class="rules-box">
              {#each activeRuleMetas as r (r.id)}
                <div class="rule-item">
                  <strong class="inline-flex">
                    <AppIcon name={r.icon} size={17} color="#f7d117" />
                    <span>{r.nameHu}</span>
                  </strong>
                  <span>{r.shortDescHu}</span>
                </div>
              {/each}
            </div>
          {/if}
        </section>
      {/if}
    {:else if gameState.phase === 'STEAL_PHASE'}
      <section class="card center">
        <div class="big-icon"><AppIcon name="sword" size={56} color="#fb923c" /></div>
        <h2>Rablási fázis!</h2>
        <p class="muted">A többi csapat tehet 1-1 gyors tippet a pont feléért.</p>
        {#if canControlTurn}
          <div class="winner-btns">
            {#each gameState.teams.filter((t) => t.id !== activeTeam?.id) as team (team.id)}
              <button
                type="button"
                class="team-win-btn"
                style="background: {team.color};"
                onclick={() =>
                  socket?.emit('turn:resolveSteal', { stealingTeamId: team.id }, handleAck)}
              >
                {team.name} elrabolta!
              </button>
            {/each}
            <button
              type="button"
              class="btn-secondary"
              onclick={() => socket?.emit('turn:resolveSteal', { stealingTeamId: null }, handleAck)}
            >
              Senki nem találta el
            </button>
          </div>
        {/if}
      </section>
    {:else if gameState.phase === 'SCORING' && gameState.turn?.lastOutcome}
      {@const out = gameState.turn.lastOutcome}
      <section class="card center">
        <div class="big-icon">
          <AppIcon
            name={out.result === 'success' ? 'check' : out.result === 'stolen' ? 'sword' : 'x-circle'}
            size={56}
            color={out.result === 'success' ? '#4ade80' : out.result === 'stolen' ? '#fb923c' : '#f87171'}
          />
        </div>
        <div class="muted small">A feladvány ez volt:</div>
        <h2 class="reveal-word">{out.revealedWord}</h2>
        <p>{out.reasonHu}</p>

        {#if canControlTurn}
          <button
            type="button"
            class="btn-primary big inline-flex"
            onclick={() => socket?.emit('turn:nextTurn', handleAck)}
          >
            <span>Következő kör</span>
            <AppIcon name="arrow-right" size={20} weight="bold" />
          </button>
        {/if}

        {#if isHost && gameState.undo.canUndo}
          <button
            type="button"
            class="btn-undo-inline inline-flex"
            onclick={() => socket?.emit('host:undo', handleAck)}
          >
            <AppIcon name="undo" size={18} weight="bold" />
            <span>Félreértés volt — Visszalépés</span>
          </button>
        {/if}
      </section>
    {:else if gameState.phase === 'GAME_OVER'}
      {@const winner = gameState.teams.find((t) => t.id === gameState!.winnerTeamId)}
      <section class="card center">
        <div class="big-icon"><AppIcon name="trophy" size={62} color="#f7d117" /></div>
        <h2>{winner?.name ?? 'Győztes'} nyert!</h2>
        <div class="standings-mini">
          {#each [...gameState.teams].sort((a, b) => b.position - a.position) as t (t.id)}
            <div class="standing-chip">
              <span class="swatch" style="background: {t.color};"></span>
              <strong>{t.name}</strong>
              <span>{t.position} mező</span>
            </div>
          {/each}
        </div>
        {#if isHost}
          <button
            type="button"
            class="btn-primary big inline-flex"
            onclick={() => socket?.emit('host:resetToLobby', handleAck)}
          >
            <AppIcon name="refresh" size={18} weight="bold" />
            <span>Új játék (Lobbi)</span>
          </button>
        {/if}
      </section>
    {/if}
  </main>

  {#if showClaimHostModal}
    <div class="modal-backdrop" role="dialog" aria-modal="true" aria-label="Host átvétele">
      <div class="modal-card">
        <h3 class="inline-flex">
          <AppIcon name="crown" size={20} color="#f7d117" />
          <span>Host szerep átvétele</span>
        </h3>
        {#if isHostOffline}
          <p class="muted small">A Host jelenleg offline — kód nélkül átveheted a szerepet!</p>
        {:else}
          <p class="muted small">
            A jelenlegi Host még aktívnak látszik. Add meg a TV-n látható 4 betűs szobakódot a
            Host szerep átvételéhez:
          </p>
        {/if}

        {#if claimModalError}
          <div class="modal-error">{claimModalError}</div>
        {/if}

        <form
          onsubmit={(e) => {
            e.preventDefault();
            claimHostNow(isHostOffline ? undefined : claimRoomCodeInput);
          }}
        >
          {#if !isHostOffline}
            <input
              type="text"
              class="code-input"
              placeholder="Pl. ABCD"
              maxlength="6"
              bind:value={claimRoomCodeInput}
              required
            />
          {/if}
          <div class="modal-actions">
            <button
              type="button"
              class="btn-secondary"
              onclick={() => {
                showClaimHostModal = false;
                claimRoomCodeInput = '';
                claimModalError = null;
              }}
            >
              Mégse
            </button>
            <button
              type="submit"
              class="btn-primary inline-flex"
              disabled={claimingHost || (!isHostOffline && !claimRoomCodeInput.trim())}
            >
              <AppIcon name="crown" size={16} />
              <span>{claimingHost ? 'Folyamatban...' : 'Átvétel'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  {/if}

  {#if showHostDrawer && gameState && myPlayerId}
    <HostDrawer
      {gameState}
      {myPlayerId}
      onClose={() => (showHostDrawer = false)}
      onUndo={() => {
        socket?.emit('host:undo', handleAck);
        showHostDrawer = false;
      }}
      onTogglePause={() => socket?.emit('host:togglePause', handleAck)}
      onToggleMidGameRule={(pluginId, enabled, remainingRounds) =>
        socket?.emit('host:toggleMidGameRule', { pluginId, enabled, remainingRounds }, handleAck)}
      onTriggerRandomRule={() => socket?.emit('host:triggerRandomRule', {}, handleAck)}
      onSelectBoardTheme={(boardThemeId) => updateSettings({ boardThemeId })}
      onSelectDrawingMedium={(drawingMedium) => updateSettings({ drawingMedium })}
      onMovePlayer={(playerId, teamId) =>
        socket?.emit('host:movePlayer', { playerId, teamId }, handleAck)}
      onKickPlayer={(playerId) => socket?.emit('host:kickPlayer', { playerId }, handleAck)}
      onTransferHost={(playerId) => {
        socket?.emit('host:transferHost', { playerId }, handleAck);
        showHostDrawer = false;
      }}
      onResetToLobby={() => {
        socket?.emit('host:resetToLobby', handleAck);
        showHostDrawer = false;
      }}
    />
  {/if}
</div>

<style>
  .play-shell {
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    background: #0f172a;
    color: #f8fafc;
  }

  .play-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    background: #1e293b;
    border-bottom: 1px solid rgba(255, 255, 255, 0.08);
    position: sticky;
    top: 0;
    z-index: 20;
  }

  .header-left {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .conn-dot {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: #ef4444;
  }

  .conn-dot.online {
    background: #22c55e;
  }

  .me-badge {
    font-size: 0.85rem;
    padding: 3px 9px;
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.12);
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .inline-flex {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
  }

  .host-btn {
    border: 1px solid #f7d117;
    background: rgba(247, 209, 23, 0.16);
    color: #fef08a;
    padding: 6px 12px;
    border-radius: 999px;
    font-weight: 800;
    font-size: 0.86rem;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .claim-mini-btn {
    border: 1px solid rgba(255, 255, 255, 0.25);
    background: rgba(255, 255, 255, 0.08);
    color: #fde68a;
    padding: 5px 11px;
    border-radius: 999px;
    font-weight: 800;
    font-size: 0.82rem;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .host-offline-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 16px;
    background: linear-gradient(90deg, #78350f, #92400e);
    border-bottom: 2px solid #f59e0b;
    color: #fef3c7;
    font-weight: 800;
    font-size: 0.9rem;
  }

  .btn-claim-inline {
    border: none;
    background: #f7d117;
    color: #111827;
    padding: 7px 12px;
    border-radius: 999px;
    font-weight: 900;
    font-size: 0.84rem;
    flex-shrink: 0;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .reclaim-card {
    border-color: rgba(247, 209, 23, 0.45);
  }

  .reclaim-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .reclaim-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 12px;
    background: #0f172a;
    border: 1px solid rgba(255, 255, 255, 0.08);
  }

  .reclaim-info {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .reclaim-team {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 0.8rem;
    color: #94a3b8;
  }

  .btn-reclaim {
    border: 1px solid #f7d117;
    background: rgba(247, 209, 23, 0.16);
    color: #fef08a;
    padding: 8px 12px;
    border-radius: 10px;
    font-weight: 800;
    font-size: 0.84rem;
    flex-shrink: 0;
  }

  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.72);
    z-index: 70;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
  }

  .modal-card {
    background: #1e293b;
    border: 2px solid #f7d117;
    border-radius: 18px;
    padding: 20px;
    width: 100%;
    max-width: 380px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .modal-card form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .code-input {
    padding: 12px 14px;
    border-radius: 10px;
    border: 2px solid #475569;
    background: #0f172a;
    color: #fef08a;
    font-size: 1.35rem;
    font-weight: 900;
    letter-spacing: 4px;
    text-transform: uppercase;
    text-align: center;
  }

  .modal-actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }

  .modal-error {
    background: #991b1b;
    color: #fee2e2;
    padding: 9px 12px;
    border-radius: 10px;
    font-size: 0.86rem;
    font-weight: 700;
    line-height: 1.35;
  }

  .error-banner {
    background: #991b1b;
    color: #fee2e2;
    padding: 10px 16px;
    font-weight: 700;
    text-align: center;
    font-size: 0.9rem;
  }

  .play-header.compact-header {
    padding: 7px 14px;
  }

  .play-main {
    flex: 1;
    width: 100%;
    max-width: 560px;
    margin: 0 auto;
    padding: 14px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .play-main.draw-fullbleed {
    max-width: none;
    padding: 8px 10px;
    gap: 8px;
    height: calc(100dvh - 48px);
    overflow: hidden;
  }

  .card {
    background: #1e293b;
    border-radius: 18px;
    padding: 18px;
    border: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .card.center {
    text-align: center;
    align-items: center;
  }

  .join-card form {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .join-card input {
    padding: 14px 16px;
    border-radius: 12px;
    border: 2px solid #334155;
    background: #0f172a;
    color: #fff;
    font-size: 1.05rem;
  }

  h1,
  h2,
  h3 {
    margin: 0;
  }

  .muted {
    color: #94a3b8;
  }

  .small {
    font-size: 0.85rem;
  }

  .btn-primary {
    border: none;
    background: linear-gradient(135deg, #d6331b, #ea580c);
    color: #fff;
    padding: 13px 18px;
    border-radius: 14px;
    font-weight: 900;
    font-size: 1rem;
  }

  .btn-primary.big {
    padding: 16px 20px;
    font-size: 1.08rem;
    width: 100%;
  }

  .btn-secondary {
    border: 1px solid #475569;
    background: #334155;
    color: #fff;
    padding: 12px 16px;
    border-radius: 12px;
    font-weight: 700;
  }

  .btn-undo-inline {
    border: 2px solid #818cf8;
    background: #312e81;
    color: #fff;
    padding: 11px 16px;
    border-radius: 12px;
    font-weight: 800;
    width: 100%;
  }

  .swatch {
    width: 14px;
    height: 14px;
    border-radius: 50%;
    display: inline-block;
    flex-shrink: 0;
  }

  .handoff-banner {
    background: linear-gradient(135deg, #1d4ed8, #0369a1);
    border: 2px solid #7dd3fc;
    color: #f0f9ff;
    padding: 11px 14px;
    border-radius: 12px;
    font-size: 0.94rem;
    text-align: center;
  }

  .privacy-veil {
    background: #0f172a;
    border: 2px dashed #f7d117;
    border-radius: 16px;
    padding: 24px 16px;
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    gap: 10px;
  }

  .hide-word-btn {
    margin-top: 12px;
    border: 1px solid rgba(17, 24, 39, 0.2);
    background: rgba(17, 24, 39, 0.08);
    color: #374151;
    padding: 6px 12px;
    border-radius: 999px;
    font-size: 0.78rem;
    font-weight: 700;
  }

  .secret-hidden-box {
    border: 2px dashed #475569;
    background: #0f172a;
    color: #cbd5e1;
    padding: 24px 16px;
    border-radius: 16px;
    font-weight: 800;
    font-size: 0.96rem;
    width: 100%;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .field > span {
    font-weight: 800;
    font-size: 0.9rem;
    color: #fde68a;
  }

  .turn-pill {
    align-self: flex-start;
    padding: 5px 14px;
    border-radius: 999px;
    font-weight: 900;
    font-size: 0.9rem;
    color: #fff;
  }

  .mode-grid {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 8px;
  }

  .mode-btn {
    padding: 14px 6px;
    border-radius: 12px;
    border: 2px solid transparent;
    font-weight: 800;
    font-size: 0.88rem;
    color: #111827;
  }

  .mode-btn.mode-draw {
    background: #5fb3d9;
  }
  .mode-btn.mode-explain {
    background: #f7d117;
  }
  .mode-btn.mode-mime {
    background: #e64a33;
    color: #fff;
  }

  .mode-btn.selected {
    border-color: #ffffff;
    box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.35);
    transform: translateY(-2px);
  }

  .locked-mode {
    padding: 10px 14px;
    border-radius: 10px;
    background: #0f172a;
    font-size: 0.95rem;
  }

  .whiteboard-note {
    padding: 9px 12px;
    border-radius: 10px;
    background: rgba(95, 179, 217, 0.16);
    border: 1px solid #5fb3d9;
    color: #e0f2fe;
    font-size: 0.88rem;
    font-weight: 700;
    text-align: center;
  }

  .options-stack {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .option-btn {
    padding: 16px;
    border-radius: 14px;
    border: 2px solid #475569;
    background: #0f172a;
    color: #fff;
    font-size: 1rem;
    text-align: left;
  }

  .option-btn:hover {
    border-color: #f7d117;
  }

  .secret-card {
    background: linear-gradient(135deg, #fffdf7, #fef3c7);
    color: #111827;
    border-radius: 16px;
    padding: 20px 16px;
    text-align: center;
    border: 3px solid #f7d117;
  }

  .secret-kicker {
    font-size: 0.78rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 1px;
    color: #92400e;
  }

  .secret-word {
    font-size: 2rem;
    font-weight: 900;
    margin-top: 6px;
    line-height: 1.2;
  }

  .forbidden-hint {
    margin-top: 8px;
    font-size: 0.82rem;
    color: #991b1b;
    font-weight: 700;
  }

  .alert-box {
    background: linear-gradient(90deg, #b91c1c, #ea580c);
    padding: 10px 14px;
    border-radius: 12px;
    font-weight: 900;
    text-align: center;
    font-size: 0.92rem;
  }

  .barrier-alert {
    background: linear-gradient(135deg, #581c87, #7e22ce);
    border: 2px solid #f7d117;
    color: #fef08a;
    padding: 11px 14px;
    border-radius: 12px;
    font-size: 0.9rem;
    line-height: 1.4;
  }

  .secret-card.barrier-card {
    border-color: #9333ea;
    box-shadow: 0 0 0 3px rgba(247, 209, 23, 0.55);
  }

  .rules-box {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
  }

  .rule-item {
    background: rgba(247, 209, 23, 0.14);
    border: 2px solid rgba(247, 209, 23, 0.65);
    border-radius: 12px;
    padding: 10px 12px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    text-align: left;
    font-size: 0.88rem;
  }

  .action-row {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  /* Full-height Full-bleed Drawing Controller */
  .draw-controller {
    display: flex;
    flex-direction: column;
    gap: 8px;
    flex: 1;
    height: 100%;
    min-height: 0;
  }

  .draw-top-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    background: #1e293b;
    padding: 8px 14px;
    border-radius: 12px;
    flex-shrink: 0;
  }

  .draw-top-right {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .judge-inline-desktop {
    display: none;
    align-items: center;
    gap: 8px;
  }

  .compact-judge {
    padding: 9px 14px !important;
    font-size: 0.92rem !important;
    border-radius: 10px !important;
  }

  @media (min-width: 760px) {
    .judge-inline-desktop {
      display: inline-flex;
    }

    .judge-mobile-only {
      display: none !important;
    }
  }

  .draw-word-chip {
    display: flex;
    flex-direction: column;
  }

  .draw-word-chip small {
    font-size: 0.68rem;
    color: #94a3b8;
    font-weight: 800;
  }

  .draw-word-chip strong {
    font-size: 1.15rem;
    color: #fef08a;
  }

  .mini-timer {
    font-size: 1.5rem;
    font-weight: 900;
    padding: 4px 12px;
    border-radius: 10px;
    background: #0f172a;
    color: #4ade80;
    font-variant-numeric: tabular-nums;
  }

  .mini-timer.urgent,
  .big-timer.urgent {
    color: #f87171;
  }

  .draw-canvas-flex {
    flex: 1;
    min-height: 0;
  }

  .judge-bar {
    display: grid;
    grid-template-columns: 1fr 1.4fr;
    gap: 10px;
    width: 100%;
  }

  .btn-success {
    border: none;
    background: #16a34a;
    color: #fff;
    padding: 15px 12px;
    border-radius: 14px;
    font-weight: 900;
    font-size: 1.05rem;
  }

  .btn-fail {
    border: none;
    background: #dc2626;
    color: #fff;
    padding: 15px 12px;
    border-radius: 14px;
    font-weight: 900;
    font-size: 1rem;
  }

  .open-winner-picker {
    background: #0f172a;
    border: 2px solid #f7d117;
    border-radius: 14px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    text-align: center;
  }

  .winner-btns {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: 100%;
  }

  .team-win-btn {
    border: none;
    color: #fff;
    padding: 14px;
    border-radius: 12px;
    font-weight: 900;
    font-size: 1rem;
  }

  .round-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }

  .mode-pill {
    padding: 6px 14px;
    border-radius: 999px;
    background: #334155;
    font-weight: 800;
  }

  .big-timer {
    font-size: 2.2rem;
    font-weight: 900;
    color: #4ade80;
    font-variant-numeric: tabular-nums;
  }

  .wait-box {
    padding: 20px 10px;
  }

  .big-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    line-height: 1;
  }

  .reveal-word {
    font-size: 2rem;
    color: #fef08a;
  }

  .standings-mini {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .standing-chip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 14px;
    border-radius: 12px;
    background: #0f172a;
  }
</style>

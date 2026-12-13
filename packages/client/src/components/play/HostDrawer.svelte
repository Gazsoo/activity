<script lang="ts">
  import type { DrawingMedium, PublicGameState } from '@activity/shared';
  import { BOARD_THEMES } from '../../lib/board-themes/registry.js';
  import AppIcon from '../ui/AppIcon.svelte';

  interface Props {
    gameState: PublicGameState;
    myPlayerId: string;
    onClose: () => void;
    onUndo: () => void;
    onTogglePause: () => void;
    onToggleMidGameRule: (pluginId: string, enabled: boolean, remainingRounds?: number) => void;
    onTriggerRandomRule: () => void;
    onSelectBoardTheme: (themeId: string) => void;
    onSelectDrawingMedium: (medium: DrawingMedium) => void;
    onMovePlayer: (playerId: string, teamId: string) => void;
    onKickPlayer: (playerId: string) => void;
    onTransferHost: (playerId: string) => void;
    onResetToLobby: () => void;
  }

  let {
    gameState,
    myPlayerId,
    onClose,
    onUndo,
    onTogglePause,
    onToggleMidGameRule,
    onTriggerRandomRule,
    onSelectBoardTheme,
    onSelectDrawingMedium,
    onMovePlayer,
    onKickPlayer,
    onTransferHost,
    onResetToLobby,
  }: Props = $props();

  const activeMidGameIds = $derived(new Set(gameState.midGameRules.map((r) => r.pluginId)));
</script>

<div class="drawer-backdrop" role="dialog" aria-modal="true" aria-label="Host vezérlőpult">
  <div class="drawer-panel">
    <div class="drawer-header">
      <h2 class="inline-title"><AppIcon name="crown" size={20} color="#f7d117" /> Host Vezérlőpult</h2>
      <button type="button" class="close-btn" aria-label="Bezárás" onclick={onClose}>
        <AppIcon name="x" size={18} weight="bold" />
      </button>
    </div>

    <div class="drawer-scroll">
      <!-- Undo / Rollback Section -->
      <section class="drawer-section">
        <h3 class="inline-title"><AppIcon name="undo" size={17} /> Visszalépés (Félreértés esetén)</h3>
        <p class="section-hint">
          Visszaállítja a bábuk pozícióját, a pontszámokat és a kör állapotát az előző lépésre.
        </p>
        <button
          type="button"
          class="btn-undo"
          disabled={!gameState.undo.canUndo}
          onclick={onUndo}
        >
          <AppIcon name="undo" size={18} weight="bold" />
          <span>
            {#if gameState.undo.canUndo}
              Visszalépés ({gameState.undo.count}) — {gameState.undo.lastLabelHu}
            {:else}
              Nincs visszavonható lépés
            {/if}
          </span>
        </button>

        {#if gameState.phase === 'ROUND_ACTIVE'}
          <button type="button" class="btn-secondary inline-btn" onclick={onTogglePause}>
            <AppIcon name={gameState.turn?.pausedRemainingMs !== null ? 'play' : 'pause'} size={18} />
            <span>
              {gameState.turn?.pausedRemainingMs !== null
                ? 'Időzítő folytatása'
                : 'Időzítő szüneteltetése'}
            </span>
          </button>
        {/if}
      </section>

      <!-- Mid-Game Extra Rules Section -->
      <section class="drawer-section">
        <div class="section-row">
          <h3 class="inline-title"><AppIcon name="lightning" size={17} /> Szabályok játék közben</h3>
          <button type="button" class="btn-chaos" onclick={onTriggerRandomRule}>
            <AppIcon name="dice" size={15} />
            <span>Véletlen nehezítés</span>
          </button>
        </div>
        <p class="section-hint">
          Kapcsold be vagy ki bármelyik extra szabályt — a következő (vagy előkészületi) körben
          azonnal érvénybe lép!
        </p>

        <div class="rule-list">
          {#each gameState.catalog.rulePlugins.filter(
            (p) => gameState.settings.drawingMedium === 'screen' || !p.requiresDigitalCanvas,
          ) as plugin (plugin.id)}
            {@const isMidActive = activeMidGameIds.has(plugin.id)}
            {@const isGlobal = gameState.settings.globalRuleIds.includes(plugin.id)}
            <div class="rule-row" class:active={isMidActive || isGlobal}>
              <div class="rule-info">
                <strong class="inline-title">
                  <AppIcon name={plugin.icon} size={17} color="#fde68a" />
                  {plugin.nameHu}
                </strong>
                <span>{plugin.shortDescHu}</span>
                {#if isGlobal}
                  <em class="tag-global">Globálisan aktív</em>
                {/if}
              </div>

              {#if !isGlobal}
                <div class="rule-actions">
                  {#if isMidActive}
                    <button
                      type="button"
                      class="pill-btn off"
                      onclick={() => onToggleMidGameRule(plugin.id, false)}
                    >
                      Ki
                    </button>
                  {:else}
                    <button
                      type="button"
                      class="pill-btn"
                      onclick={() => onToggleMidGameRule(plugin.id, true, 1)}
                    >
                      1 körre
                    </button>
                    <button
                      type="button"
                      class="pill-btn perm"
                      onclick={() => onToggleMidGameRule(plugin.id, true)}
                    >
                      Tartós
                    </button>
                  {/if}
                </div>
              {/if}
            </div>
          {/each}
        </div>
      </section>

      <!-- Drawing Medium Switcher -->
      <section class="drawer-section">
        <h3 class="inline-title"><AppIcon name="draw" size={17} /> Rajzolás módja</h3>
        <div class="medium-row">
          <button
            type="button"
            class="theme-chip"
            class:selected={gameState.settings.drawingMedium === 'screen'}
            onclick={() => onSelectDrawingMedium('screen')}
          >
            <strong class="inline-title"><AppIcon name="phone" size={17} /> Telefon képernyő</strong>
            <span>Élő rajzolás a TV-re</span>
          </button>
          <button
            type="button"
            class="theme-chip"
            class:selected={gameState.settings.drawingMedium === 'whiteboard'}
            onclick={() => onSelectDrawingMedium('whiteboard')}
          >
            <strong class="inline-title"><AppIcon name="whiteboard" size={17} /> Fizikai tábla</strong>
            <span>Whiteboard / papír használata</span>
          </button>
        </div>
      </section>

      <!-- Board Theme Switcher (Ready for Modern Theme later!) -->
      <section class="drawer-section">
        <h3 class="inline-title"><AppIcon name="palette" size={17} /> TV Tábla kinézet</h3>
        <div class="theme-list">
          {#each BOARD_THEMES as theme (theme.id)}
            <button
              type="button"
              class="theme-chip"
              class:selected={gameState.settings.boardThemeId === theme.id}
              onclick={() => onSelectBoardTheme(theme.id)}
            >
              <strong>{theme.nameHu}</strong>
              <span>{theme.descriptionHu}</span>
            </button>
          {/each}
        </div>
      </section>

      <!-- Player Management -->
      <section class="drawer-section">
        <h3 class="inline-title"><AppIcon name="users" size={17} /> Játékosok kezelése</h3>
        <div class="players-admin-list">
          {#each gameState.players as player (player.id)}
            <div class="player-admin-row">
              <div class="inline-title">
                {#if player.isHost}
                  <AppIcon name="crown" size={15} color="#f7d117" />
                {/if}
                <strong>{player.name}</strong>
                <span class="status-dot" class:online={player.connected}>
                  {player.connected ? 'online' : 'offline'}
                </span>
              </div>
              <div class="player-admin-controls">
                <select
                  aria-label="{player.name} csapata"
                  value={player.teamId ?? ''}
                  onchange={(e) => onMovePlayer(player.id, e.currentTarget.value)}
                >
                  {#each gameState.teams as team (team.id)}
                    <option value={team.id}>{team.name}</option>
                  {/each}
                </select>
                {#if player.id !== myPlayerId}
                  {#if !player.isVirtual}
                    <button
                      type="button"
                      class="mini-btn"
                      title="Host átadása"
                      aria-label="Host átadása"
                      onclick={() => onTransferHost(player.id)}
                    >
                      <AppIcon name="crown" size={15} color="#f7d117" />
                    </button>
                  {/if}
                  <button
                    type="button"
                    class="mini-btn danger"
                    title="Eltávolítás"
                    aria-label="Eltávolítás"
                    onclick={() => onKickPlayer(player.id)}
                  >
                    <AppIcon name="x" size={14} weight="bold" />
                  </button>
                {/if}
              </div>
            </div>
          {/each}
        </div>
      </section>

      <!-- Danger Zone -->
      <section class="drawer-section">
        <button type="button" class="btn-danger inline-btn" onclick={onResetToLobby}>
          <AppIcon name="home" size={18} />
          <span>Játék megszakítása / Vissza a lobbiba</span>
        </button>
      </section>
    </div>
  </div>
</div>

<style>
  .drawer-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.72);
    z-index: 60;
    display: flex;
    align-items: flex-end;
    justify-content: center;
  }

  .drawer-panel {
    width: 100%;
    max-width: 560px;
    max-height: 88vh;
    background: #111827;
    border-top: 3px solid #f7d117;
    border-radius: 22px 22px 0 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }

  .drawer-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 20px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  }

  .drawer-header h2 {
    margin: 0;
    font-size: 1.2rem;
  }

  .close-btn {
    border: none;
    background: rgba(255, 255, 255, 0.1);
    color: #fff;
    width: 34px;
    height: 34px;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .drawer-scroll {
    overflow-y: auto;
    padding: 16px 20px 28px;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .drawer-section {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .drawer-section h3 {
    margin: 0;
    font-size: 1rem;
    color: #fde68a;
  }

  .section-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .section-hint {
    margin: 0;
    font-size: 0.85rem;
    color: #9ca3af;
  }

  .btn-undo {
    padding: 13px 16px;
    border-radius: 12px;
    border: 2px solid #818cf8;
    background: #312e81;
    color: #fff;
    font-weight: 800;
    font-size: 0.96rem;
    text-align: left;
    display: inline-flex;
    align-items: center;
    gap: 10px;
  }

  .inline-title {
    display: inline-flex;
    align-items: center;
    gap: 7px;
  }

  .inline-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }

  .btn-secondary {
    padding: 12px 16px;
    border-radius: 12px;
    border: 1px solid rgba(255, 255, 255, 0.2);
    background: #1f2937;
    color: #fff;
    font-weight: 700;
  }

  .btn-chaos {
    border: 1px solid #f59e0b;
    background: #78350f;
    color: #fef3c7;
    padding: 7px 12px;
    border-radius: 999px;
    font-weight: 800;
    font-size: 0.82rem;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .btn-danger {
    padding: 12px 16px;
    border-radius: 12px;
    border: 1px solid #ef4444;
    background: rgba(185, 28, 28, 0.25);
    color: #fecaca;
    font-weight: 800;
  }

  .rule-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .rule-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
    border-radius: 12px;
    background: #1f2937;
    border: 1px solid rgba(255, 255, 255, 0.08);
  }

  .rule-row.active {
    border-color: #f7d117;
    background: rgba(247, 209, 23, 0.12);
  }

  .rule-info {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 0.85rem;
  }

  .rule-info span {
    color: #d1d5db;
    font-size: 0.78rem;
  }

  .tag-global {
    font-style: normal;
    color: #86efac;
    font-size: 0.75rem;
    font-weight: 700;
  }

  .rule-actions {
    display: flex;
    gap: 6px;
    flex-shrink: 0;
  }

  .pill-btn {
    border: 1px solid rgba(255, 255, 255, 0.25);
    background: rgba(255, 255, 255, 0.08);
    color: #fff;
    padding: 6px 10px;
    border-radius: 8px;
    font-size: 0.78rem;
    font-weight: 700;
  }

  .pill-btn.perm {
    background: #065f46;
    border-color: #34d399;
  }

  .pill-btn.off {
    background: #991b1b;
    border-color: #f87171;
  }

  .theme-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .medium-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .theme-chip {
    text-align: left;
    padding: 10px 14px;
    border-radius: 12px;
    background: #1f2937;
    border: 2px solid transparent;
    color: #fff;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .theme-chip.selected {
    border-color: #5fb3d9;
  }

  .theme-chip span {
    font-size: 0.8rem;
    color: #9ca3af;
  }

  .players-admin-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .player-admin-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 9px 12px;
    border-radius: 10px;
    background: #1f2937;
  }

  .status-dot {
    font-size: 0.75rem;
    margin-left: 6px;
    color: #f87171;
  }

  .status-dot.online {
    color: #4ade80;
  }

  .player-admin-controls {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .player-admin-controls select {
    background: #111827;
    color: #fff;
    border: 1px solid #4b5563;
    border-radius: 8px;
    padding: 4px 8px;
    font-size: 0.82rem;
  }

  .mini-btn {
    border: none;
    background: rgba(255, 255, 255, 0.12);
    color: #fff;
    border-radius: 8px;
    padding: 5px 8px;
  }

  .mini-btn.danger {
    background: rgba(220, 38, 38, 0.4);
  }
</style>

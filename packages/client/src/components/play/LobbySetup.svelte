<script lang="ts">
  import type { GameSettings, Player, PublicGameState } from '@activity/shared';
  import AppIcon from '../ui/AppIcon.svelte';

  interface Props {
    gameState: PublicGameState;
    me: Player | null;
    isHost: boolean;
    onSwitchTeam: (teamId: string) => void;
    onAddTeam: () => void;
    onRemoveTeam: (teamId: string) => void;
    onAddVirtualPlayer: (teamId: string, name: string) => void;
    onRemoveVirtualPlayer: (playerId: string) => void;
    onUpdateSettings: (patch: Partial<GameSettings>) => void;
    onTogglePack: (packId: string) => void;
    onToggleGlobalRule: (pluginId: string) => void;
    onStartGame: () => void;
  }

  let {
    gameState,
    me,
    isHost,
    onSwitchTeam,
    onAddTeam,
    onRemoveTeam,
    onAddVirtualPlayer,
    onRemoveVirtualPlayer,
    onUpdateSettings,
    onTogglePack,
    onToggleGlobalRule,
    onStartGame,
  }: Props = $props();

  let step = $state<1 | 2>(1);
  let showAdvanced = $state(false);
  let openInfoKey = $state<string | null>(null);
  let virtualPlayerInputs = $state<Record<string, string>>({});

  const isSinglePhone = $derived(gameState.settings.controllerMode === 'single-phone');

  const populatedTeamCount = $derived(
    gameState.teams.filter((t) => t.playerIds.length > 0).length,
  );

  const canStart = $derived(
    isSinglePhone ? gameState.teams.length >= 2 : populatedTeamCount >= 2,
  );

  const allPackIds = $derived(gameState.catalog.wordPacks.map((p) => p.id));

  interface PresetDef {
    id: 'classic' | 'hardcore' | 'quick';
    nameHu: string;
    icon: string;
    accent: string;
    tags: string[];
    infoHu: string;
    buildPatch: () => Partial<GameSettings>;
  }

  const presets: PresetDef[] = [
    {
      id: 'classic',
      nameHu: 'Klasszikus',
      icon: 'dice',
      accent: '#f7d117',
      tags: ['3/4/5 pont', '42 mező', 'S-sorompó'],
      infoHu:
        'Eredeti Activity szabályok 60 mp-es körökkel, S-sorompókkal és kemény magyar feladványokkal.',
      buildPatch: () => {
        const classicPacks = allPackIds.filter((id) => id !== 'absurd-combo');
        return {
          scoringStrategyId: 'classic',
          boardLength: 42,
          specialTileBehavior: 'barrier',
          randomRuleFrequency: 'off',
          globalRuleIds: [],
          enabledWordPackIds: classicPacks.length > 0 ? classicPacks : allPackIds,
        };
      },
    },
    {
      id: 'hardcore',
      nameHu: 'Hardcore / Káosz',
      icon: 'fire',
      accent: '#f97316',
      tags: ['Idő-licit', 'Rablás', 'Büntetőpont'],
      infoHu:
        'Kockázatos idő-licit (+2/+4/+6 vagy -2), Rablás hiba esetén, S-sorompó és minden magyar csomag + Abszurd Kombó.',
      buildPatch: () => ({
        scoringStrategyId: 'time-auction',
        boardLength: 42,
        specialTileBehavior: 'barrier',
        randomRuleFrequency: 'special-only',
        globalRuleIds: ['steal-round', 'fail-penalty'],
        enabledWordPackIds: allPackIds,
      }),
    },
    {
      id: 'quick',
      nameHu: 'Gyors Menet',
      icon: 'lightning',
      accent: '#38bdf8',
      tags: ['24 mező', '3/4/5 pont', 'Minden körben csavar'],
      infoHu:
        'Rövid, pörgős 24 mezős pálya, ahol minden körben egy véletlen nehezítés sorsolódik ki (+1 bónusz pontért).',
      buildPatch: () => ({
        scoringStrategyId: 'classic',
        boardLength: 24,
        specialTileBehavior: 'barrier',
        randomRuleFrequency: 'every-round',
        globalRuleIds: [],
        enabledWordPackIds: allPackIds,
      }),
    },
  ];

  const activePresetId = $derived.by((): 'classic' | 'hardcore' | 'quick' | 'custom' => {
    const s = gameState.settings;
    const hasHardcoreGlobals =
      s.globalRuleIds.includes('steal-round') && s.globalRuleIds.includes('fail-penalty');
    if (
      s.scoringStrategyId === 'classic' &&
      s.boardLength === 42 &&
      s.specialTileBehavior === 'barrier' &&
      s.randomRuleFrequency === 'off' &&
      s.globalRuleIds.length === 0
    ) {
      return 'classic';
    }
    if (
      s.scoringStrategyId === 'time-auction' &&
      s.boardLength === 42 &&
      s.specialTileBehavior === 'barrier' &&
      hasHardcoreGlobals
    ) {
      return 'hardcore';
    }
    if (
      s.scoringStrategyId === 'classic' &&
      s.boardLength === 24 &&
      s.specialTileBehavior === 'barrier' &&
      s.randomRuleFrequency === 'every-round' &&
      s.globalRuleIds.length === 0
    ) {
      return 'quick';
    }
    return 'custom';
  });

  function toggleInfo(key: string) {
    openInfoKey = openInfoKey === key ? null : key;
  }

  function submitVirtual(teamId: string) {
    const raw = (virtualPlayerInputs[teamId] ?? '').trim();
    if (!raw) return;
    onAddVirtualPlayer(teamId, raw);
    virtualPlayerInputs = { ...virtualPlayerInputs, [teamId]: '' };
  }

  const activeSpecialInfo: Record<string, string> = {
    barrier:
      'Az S-sorompó nyíl megállítja a bábut — csak egy extra nehéz S-feladvány megoldásával lehet átlépni rajta.',
    'random-rule':
      'S mezőre lépve véletlen nehezítést kapsz a körre (+1 bónusz lépésért).',
    'open-round': 'S mezőn minden csapat egyszerre tippelhet (Nyílt kör)!',
  };
</script>

{#if !isHost}
  <!-- Non-Host Clean Lobby View -->
  <section class="card">
    <div class="section-head">
      <h2>Csapatválasztás</h2>
      <span class="muted small">{gameState.players.length} játékos</span>
    </div>

    <div class="teams-list">
      {#each gameState.teams as team (team.id)}
        {@const isMine = me?.teamId === team.id}
        <button
          type="button"
          class="team-card clickable"
          class:mine={isMine}
          style="border-left-color: {team.color};"
          onclick={() => onSwitchTeam(team.id)}
        >
          <div class="team-card-top">
            <span class="team-title">
              <span class="swatch" style="background: {team.color};"></span>
              <strong>{team.name}</strong>
              {#if isMine}
                <span class="mine-tag">Itt vagy</span>
              {/if}
            </span>
            <span class="muted small">{team.playerIds.length} fő</span>
          </div>
          <div class="team-members">
            {#if team.playerIds.length === 0}
              <span class="muted small">Koppints a belépéshez</span>
            {:else}
              {#each team.playerIds as pid (pid)}
                {@const p = gameState.players.find((pl) => pl.id === pid)}
                {#if p}
                  <span class="member-pill">
                    {#if p.isHost}
                      <AppIcon name="crown" size={13} color="#f7d117" />
                    {/if}
                    <span>{p.name}</span>
                  </span>
                {/if}
              {/each}
            {/if}
          </div>
        </button>
      {/each}
    </div>
  </section>

  <section class="card wait-summary">
    <div class="summary-pills">
      <span class="pill">
        <AppIcon name={isSinglePhone ? 'handshake' : 'phones'} size={15} />
        {isSinglePhone ? 'Egy telefon' : 'Több telefon'}
      </span>
      <span class="pill">
        <AppIcon name={gameState.settings.drawingMedium === 'whiteboard' ? 'whiteboard' : 'phone'} size={15} />
        {gameState.settings.drawingMedium === 'whiteboard' ? 'Fizikai tábla' : 'Képernyőn rajz'}
      </span>
      <span class="pill">
        <AppIcon name="dice" size={15} />
        {gameState.settings.boardLength} mező
      </span>
    </div>
    <p class="muted small center">Várakozás a Hostra a játék indításához...</p>
  </section>
{:else}
  <!-- Host 2-Step Guided Setup -->
  <div class="wizard-shell">
    <!-- Top Stepper -->
    <nav class="stepper" aria-label="Beállítás lépései">
      <button type="button" class="step-tab" class:active={step === 1} onclick={() => (step = 1)}>
        <span class="step-num">1</span>
        <span>Csapatok</span>
      </button>
      <div class="step-divider"></div>
      <button type="button" class="step-tab" class:active={step === 2} onclick={() => (step = 2)}>
        <span class="step-num">2</span>
        <span>Játék & Indítás</span>
      </button>
    </nav>

    {#if step === 1}
      <!-- STEP 1: Devices + Teams -->
      <section class="card compact">
        <div class="tile-group">
          <div class="mini-label">Vezérlés</div>
          <div class="choice-2">
            <button
              type="button"
              class="visual-tile"
              class:active={isSinglePhone}
              onclick={() => onUpdateSettings({ controllerMode: 'single-phone' })}
            >
              <AppIcon name="handshake" size={26} color={isSinglePhone ? '#111827' : '#f7d117'} />
              <strong>Egy telefon</strong>
              <span>Kézről kézre</span>
            </button>
            <button
              type="button"
              class="visual-tile"
              class:active={!isSinglePhone}
              onclick={() => onUpdateSettings({ controllerMode: 'multi-phone' })}
            >
              <AppIcon name="phones" size={26} color={!isSinglePhone ? '#111827' : '#5fb3d9'} />
              <strong>Több telefon</strong>
              <span>Mindenki sajátján</span>
            </button>
          </div>
        </div>

        <div class="tile-group">
          <div class="mini-label">Rajzolás</div>
          <div class="choice-2">
            <button
              type="button"
              class="visual-tile"
              class:active={gameState.settings.drawingMedium === 'screen'}
              onclick={() => onUpdateSettings({ drawingMedium: 'screen' })}
            >
              <AppIcon
                name="phone"
                size={26}
                color={gameState.settings.drawingMedium === 'screen' ? '#111827' : '#5fb3d9'}
              />
              <strong>Képernyőn</strong>
              <span>Élőben a TV-n</span>
            </button>
            <button
              type="button"
              class="visual-tile"
              class:active={gameState.settings.drawingMedium === 'whiteboard'}
              onclick={() => onUpdateSettings({ drawingMedium: 'whiteboard' })}
            >
              <AppIcon
                name="whiteboard"
                size={26}
                color={gameState.settings.drawingMedium === 'whiteboard' ? '#111827' : '#fde68a'}
              />
              <strong>Fizikai táblán</strong>
              <span>Whiteboard / papír</span>
            </button>
          </div>
        </div>
      </section>

      <section class="card compact">
        <div class="section-head">
          <h2 class="inline-flex"><AppIcon name="users" size={19} color="#fde68a" /> Csapatok</h2>
          {#if gameState.teams.length < 4}
            <button type="button" class="mini-action" onclick={onAddTeam}>
              <AppIcon name="plus" size={14} weight="bold" />
              <span>Csapat</span>
            </button>
          {/if}
        </div>

        <div class="teams-list">
          {#each gameState.teams as team (team.id)}
            {@const isMine = me?.teamId === team.id}
            <div class="team-card" class:mine={isMine && !isSinglePhone} style="border-left-color: {team.color};">
              <div class="team-card-top">
                <button type="button" class="team-select-btn" onclick={() => onSwitchTeam(team.id)}>
                  <span class="swatch" style="background: {team.color};"></span>
                  <strong>{team.name}</strong>
                  {#if isMine && !isSinglePhone}
                    <span class="mine-tag">Te</span>
                  {/if}
                </button>
                {#if gameState.teams.length > 2}
                  <button
                    type="button"
                    class="remove-team-btn"
                    aria-label="Csapat törlése"
                    onclick={() => onRemoveTeam(team.id)}
                  >
                    <AppIcon name="x" size={14} weight="bold" />
                  </button>
                {/if}
              </div>

              <div class="team-members">
                {#if team.playerIds.length === 0}
                  <span class="muted small">
                    {isSinglePhone ? 'Nevek nélkül is indítható' : 'Várakozás játékosokra...'}
                  </span>
                {:else}
                  {#each team.playerIds as pid (pid)}
                    {@const p = gameState.players.find((pl) => pl.id === pid)}
                    {#if p}
                      <span class="member-pill">
                        {#if p.isHost}
                          <AppIcon name="crown" size={13} color="#f7d117" />
                        {/if}
                        <span>{p.name}</span>
                        {#if p.isVirtual}
                          <button
                            type="button"
                            class="pill-remove"
                            aria-label="{p.name} törlése"
                            onclick={() => onRemoveVirtualPlayer(p.id)}
                          >
                            <AppIcon name="x" size={11} weight="bold" />
                          </button>
                        {/if}
                      </span>
                    {/if}
                  {/each}
                {/if}
              </div>

              {#if isSinglePhone}
                <form
                  class="virtual-add-row"
                  onsubmit={(e) => {
                    e.preventDefault();
                    submitVirtual(team.id);
                  }}
                >
                  <input
                    type="text"
                    placeholder="Játékos neve (opcionális)"
                    maxlength="24"
                    value={virtualPlayerInputs[team.id] ?? ''}
                    oninput={(e) => {
                      virtualPlayerInputs = {
                        ...virtualPlayerInputs,
                        [team.id]: e.currentTarget.value,
                      };
                    }}
                  />
                  <button
                    type="submit"
                    class="mini-action"
                    disabled={!(virtualPlayerInputs[team.id] ?? '').trim()}
                  >
                    <AppIcon name="plus" size={13} weight="bold" />
                    <span>Név</span>
                  </button>
                </form>
              {/if}
            </div>
          {/each}
        </div>
      </section>

      <!-- Sticky Bottom Bar (Step 1) -->
      <div class="sticky-bar">
        <button type="button" class="btn-primary big inline-flex" onclick={() => (step = 2)}>
          <span>Tovább a szabályokhoz</span>
          <AppIcon name="arrow-right" size={19} weight="bold" />
        </button>
      </div>
    {:else}
      <!-- STEP 2: 1-Tap Presets + Word Pack Chips + Collapsed Fine-Tuning -->
      <section class="card compact">
        <div class="section-head">
          <h2>Játékmód</h2>
          {#if activePresetId === 'custom'}
            <span class="custom-pill">Egyéni</span>
          {/if}
        </div>

        <div class="preset-stack">
          {#each presets as preset (preset.id)}
            {@const selected = activePresetId === preset.id}
            {@const infoKey = `preset:${preset.id}`}
            <div class="preset-wrap">
              <div class="preset-card" class:selected style="--accent: {preset.accent};">
                <button
                  type="button"
                  class="preset-main"
                  onclick={() => onUpdateSettings(preset.buildPatch())}
                >
                  <span class="preset-icon">
                    <AppIcon name={preset.icon} size={28} color={preset.accent} />
                  </span>
                  <div class="preset-copy">
                    <strong>{preset.nameHu}</strong>
                    <div class="preset-tags">
                      {#each preset.tags as tag (tag)}
                        <span>{tag}</span>
                      {/each}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  class="info-btn"
                  class:open={openInfoKey === infoKey}
                  aria-label="{preset.nameHu} leírása"
                  onclick={() => toggleInfo(infoKey)}
                >
                  <AppIcon name="info" size={18} />
                </button>
              </div>
              {#if openInfoKey === infoKey}
                <div class="info-drawer">{preset.infoHu}</div>
              {/if}
            </div>
          {/each}
        </div>
      </section>

      <!-- Compact Word Pack Chips -->
      <section class="card compact">
        <div class="mini-label">Szócsomagok</div>
        <div class="chip-grid">
          {#each gameState.catalog.wordPacks as pack (pack.id)}
            {@const enabled = gameState.settings.enabledWordPackIds.includes(pack.id)}
            {@const infoKey = `pack:${pack.id}`}
            <div class="chip-pill" class:active={enabled}>
              <button type="button" class="chip-toggle" onclick={() => onTogglePack(pack.id)}>
                {#if enabled}
                  <AppIcon name="check" size={15} color="#4ade80" />
                {/if}
                <span>{pack.nameHu}</span>
                {#if !pack.isDynamic}
                  <small>{pack.wordCount}</small>
                {/if}
              </button>
              <button
                type="button"
                class="chip-info"
                aria-label="{pack.nameHu} leírása"
                onclick={() => toggleInfo(infoKey)}
              >
                <AppIcon name="info" size={15} />
              </button>
            </div>
          {/each}
        </div>
        {#each gameState.catalog.wordPacks as pack (pack.id)}
          {#if openInfoKey === `pack:${pack.id}`}
            <div class="info-drawer">{pack.descriptionHu}</div>
          {/if}
        {/each}
      </section>

      <!-- Collapsed Custom Fine-Tuning Accordion -->
      <section class="card compact accordion-card">
        <button
          type="button"
          class="accordion-trigger"
          onclick={() => (showAdvanced = !showAdvanced)}
        >
          <span class="inline-flex">
            <AppIcon name="gear" size={18} color="#94a3b8" />
            <strong>Egyéni finomhangolás</strong>
          </span>
          <AppIcon name={showAdvanced ? 'caret-down' : 'caret-right'} size={18} />
        </button>

        {#if showAdvanced}
          <div class="advanced-body">
            <!-- Scoring -->
            <div class="adv-block">
              <div class="adv-head">
                <span>Pontozás</span>
                <button
                  type="button"
                  class="chip-info"
                  aria-label="Pontozás leírása"
                  onclick={() => toggleInfo('adv:scoring')}
                >
                  <AppIcon name="info" size={15} />
                </button>
              </div>
              <div class="seg-row">
                {#each gameState.catalog.scoringStrategies as s (s.id)}
                  <button
                    type="button"
                    class="seg-btn"
                    class:active={gameState.settings.scoringStrategyId === s.id}
                    onclick={() => onUpdateSettings({ scoringStrategyId: s.id })}
                  >
                    {s.id === 'classic' ? 'Klasszikus (3/4/5)' : 'Idő-licit'}
                  </button>
                {/each}
              </div>
              {#if openInfoKey === 'adv:scoring'}
                <div class="info-drawer">
                  {gameState.catalog.scoringStrategies.find(
                    (s) => s.id === gameState.settings.scoringStrategyId,
                  )?.descriptionHu}
                </div>
              {/if}
            </div>

            <!-- Board length -->
            <div class="adv-block">
              <div class="adv-head"><span>Pályahossz</span></div>
              <div class="seg-row">
                {#each [24, 42, 56] as len (len)}
                  <button
                    type="button"
                    class="seg-btn"
                    class:active={gameState.settings.boardLength === len}
                    onclick={() => onUpdateSettings({ boardLength: len })}
                  >
                    {len === 24 ? 'Gyors (24)' : len === 42 ? 'Normál (42)' : 'Hosszú (56)'}
                  </button>
                {/each}
              </div>
            </div>

            <!-- Special S tile -->
            <div class="adv-block">
              <div class="adv-head">
                <span>„S” mező</span>
                <button
                  type="button"
                  class="chip-info"
                  aria-label="S mező leírása"
                  onclick={() => toggleInfo('adv:special')}
                >
                  <AppIcon name="info" size={15} />
                </button>
              </div>
              <div class="seg-row">
                <button
                  type="button"
                  class="seg-btn inline-flex"
                  class:active={gameState.settings.specialTileBehavior === 'barrier'}
                  onclick={() => onUpdateSettings({ specialTileBehavior: 'barrier' })}
                >
                  <AppIcon name="barricade" size={15} />
                  <span>Sorompó</span>
                </button>
                <button
                  type="button"
                  class="seg-btn inline-flex"
                  class:active={gameState.settings.specialTileBehavior === 'random-rule'}
                  onclick={() => onUpdateSettings({ specialTileBehavior: 'random-rule' })}
                >
                  <AppIcon name="dice" size={15} />
                  <span>Csavar</span>
                </button>
                <button
                  type="button"
                  class="seg-btn inline-flex"
                  class:active={gameState.settings.specialTileBehavior === 'open-round'}
                  onclick={() => onUpdateSettings({ specialTileBehavior: 'open-round' })}
                >
                  <AppIcon name="fire" size={15} />
                  <span>Nyílt kör</span>
                </button>
              </div>
              {#if openInfoKey === 'adv:special'}
                <div class="info-drawer">
                  {activeSpecialInfo[gameState.settings.specialTileBehavior]}
                </div>
              {/if}
            </div>

            <!-- Random rule frequency -->
            <div class="adv-block">
              <div class="adv-head"><span>Véletlen nehezítések</span></div>
              <div class="seg-row">
                <button
                  type="button"
                  class="seg-btn"
                  class:active={gameState.settings.randomRuleFrequency === 'off'}
                  onclick={() => onUpdateSettings({ randomRuleFrequency: 'off' })}
                >
                  Ki
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  class:active={gameState.settings.randomRuleFrequency === 'special-only'}
                  onclick={() => onUpdateSettings({ randomRuleFrequency: 'special-only' })}
                >
                  S mezőn
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  class:active={gameState.settings.randomRuleFrequency === 'every-round'}
                  onclick={() => onUpdateSettings({ randomRuleFrequency: 'every-round' })}
                >
                  Minden körben
                </button>
              </div>
            </div>

            <!-- Global Extra Rules (compact chips with info button) -->
            <div class="adv-block">
              <div class="adv-head"><span>Kezdő extra szabályok</span></div>
              <div class="chip-grid">
                {#each gameState.catalog.rulePlugins.filter(
                  (p) =>
                    p.scopes.includes('game') &&
                    (gameState.settings.drawingMedium === 'screen' || !p.requiresDigitalCanvas),
                ) as plugin (plugin.id)}
                  {@const active = gameState.settings.globalRuleIds.includes(plugin.id)}
                  {@const infoKey = `rule:${plugin.id}`}
                  <div class="chip-pill" class:active>
                    <button
                      type="button"
                      class="chip-toggle"
                      onclick={() => onToggleGlobalRule(plugin.id)}
                    >
                      <AppIcon name={plugin.icon} size={16} color={active ? '#4ade80' : '#f7d117'} />
                      <span>{plugin.nameHu}</span>
                    </button>
                    <button
                      type="button"
                      class="chip-info"
                      aria-label="{plugin.nameHu} leírása"
                      onclick={() => toggleInfo(infoKey)}
                    >
                      <AppIcon name="info" size={15} />
                    </button>
                  </div>
                {/each}
              </div>
              {#each gameState.catalog.rulePlugins as plugin (plugin.id)}
                {#if openInfoKey === `rule:${plugin.id}`}
                  <div class="info-drawer">{plugin.shortDescHu}</div>
                {/if}
              {/each}
            </div>
          </div>
        {/if}
      </section>

      <!-- Sticky Bottom Bar (Step 2) -->
      <div class="sticky-bar step2-bar">
        <button
          type="button"
          class="btn-back"
          aria-label="Vissza a csapatokhoz"
          onclick={() => (step = 1)}
        >
          <AppIcon name="arrow-left" size={20} weight="bold" />
        </button>
        <div class="start-wrap">
          <button
            type="button"
            class="btn-primary big inline-flex"
            disabled={!canStart}
            onclick={onStartGame}
          >
            <AppIcon name="rocket" size={20} />
            <span>
              {canStart ? 'JÁTÉK INDÍTÁSA' : 'Kell játékos min. 2 csapatba'}
            </span>
          </button>
        </div>
      </div>
    {/if}
  </div>
{/if}

<style>
  .wizard-shell {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding-bottom: 84px;
  }

  .stepper {
    display: grid;
    grid-template-columns: 1fr 20px 1fr;
    align-items: center;
    background: #1e293b;
    padding: 6px;
    border-radius: 14px;
    border: 1px solid rgba(255, 255, 255, 0.08);
  }

  .step-tab {
    border: none;
    background: transparent;
    color: #94a3b8;
    padding: 9px 10px;
    border-radius: 10px;
    font-weight: 800;
    font-size: 0.9rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
  }

  .step-tab.active {
    background: #0f172a;
    color: #f8fafc;
    box-shadow: inset 0 0 0 1px rgba(247, 209, 23, 0.55);
  }

  .step-num {
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: rgba(255, 255, 255, 0.12);
    font-size: 0.78rem;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .step-tab.active .step-num {
    background: #f7d117;
    color: #111827;
  }

  .step-divider {
    height: 2px;
    background: rgba(255, 255, 255, 0.12);
    border-radius: 2px;
  }

  .card {
    background: #1e293b;
    border-radius: 18px;
    padding: 16px;
    border: 1px solid rgba(255, 255, 255, 0.08);
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .card.compact {
    padding: 14px 15px;
  }

  h2 {
    margin: 0;
    font-size: 1.05rem;
  }

  .section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .mini-label {
    font-size: 0.78rem;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.8px;
    color: #94a3b8;
  }

  .tile-group {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .choice-2 {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .visual-tile {
    border: 2px solid #334155;
    background: #0f172a;
    color: #f8fafc;
    border-radius: 14px;
    padding: 12px 10px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    text-align: center;
  }

  .visual-tile strong {
    font-size: 0.92rem;
    margin-top: 2px;
  }

  .visual-tile span {
    font-size: 0.74rem;
    color: #94a3b8;
  }

  .visual-tile.active {
    background: #f7d117;
    border-color: #f7d117;
    color: #111827;
  }

  .visual-tile.active span {
    color: #374151;
  }

  .teams-list {
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .team-card {
    background: #0f172a;
    border-radius: 14px;
    border-left: 6px solid #fff;
    padding: 11px 12px;
    border-top: 1px solid rgba(255, 255, 255, 0.06);
    border-right: 1px solid rgba(255, 255, 255, 0.06);
    border-bottom: 1px solid rgba(255, 255, 255, 0.06);
    text-align: left;
    color: #fff;
    width: 100%;
  }

  .team-card.clickable {
    display: flex;
    flex-direction: column;
  }

  .team-card.mine {
    box-shadow: 0 0 0 2px #f7d117;
  }

  .team-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .team-title,
  .team-select-btn {
    border: none;
    background: transparent;
    color: #fff;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 0.98rem;
    padding: 0;
    flex: 1;
    text-align: left;
  }

  .swatch {
    width: 13px;
    height: 13px;
    border-radius: 50%;
    display: inline-block;
    flex-shrink: 0;
  }

  .mine-tag {
    font-size: 0.7rem;
    padding: 2px 7px;
    border-radius: 999px;
    background: #f7d117;
    color: #111827;
    font-weight: 800;
  }

  .remove-team-btn {
    border: none;
    background: rgba(239, 68, 68, 0.22);
    color: #fecaca;
    border-radius: 8px;
    padding: 4px 7px;
    display: inline-flex;
    align-items: center;
  }

  .team-members {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 8px;
  }

  .member-pill {
    padding: 4px 10px;
    border-radius: 999px;
    background: #1e293b;
    font-size: 0.84rem;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .pill-remove {
    border: none;
    background: rgba(239, 68, 68, 0.3);
    color: #fecaca;
    border-radius: 50%;
    width: 18px;
    height: 18px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .virtual-add-row {
    display: flex;
    gap: 8px;
    margin-top: 9px;
  }

  .virtual-add-row input {
    flex: 1;
    min-width: 0;
    padding: 8px 10px;
    border-radius: 10px;
    border: 1px solid #334155;
    background: #1e293b;
    color: #fff;
    font-size: 0.86rem;
  }

  .mini-action {
    border: 1px solid #5fb3d9;
    background: rgba(95, 179, 217, 0.15);
    color: #bae6fd;
    padding: 5px 11px;
    border-radius: 999px;
    font-weight: 800;
    font-size: 0.8rem;
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  /* Presets */
  .preset-stack {
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .preset-wrap {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .preset-card {
    display: flex;
    align-items: center;
    background: #0f172a;
    border: 2px solid #334155;
    border-radius: 14px;
    overflow: hidden;
  }

  .preset-card.selected {
    border-color: var(--accent);
    background: rgba(255, 255, 255, 0.05);
    box-shadow: 0 0 0 1px var(--accent);
  }

  .preset-main {
    flex: 1;
    border: none;
    background: transparent;
    color: #fff;
    padding: 12px 10px 12px 13px;
    display: flex;
    align-items: center;
    gap: 12px;
    text-align: left;
  }

  .preset-icon {
    width: 40px;
    height: 40px;
    border-radius: 12px;
    background: rgba(255, 255, 255, 0.07);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .preset-copy {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .preset-copy strong {
    font-size: 0.98rem;
  }

  .preset-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .preset-tags span {
    font-size: 0.72rem;
    color: #cbd5e1;
    background: rgba(255, 255, 255, 0.08);
    padding: 2px 7px;
    border-radius: 999px;
    font-weight: 600;
  }

  .info-btn {
    border: none;
    background: transparent;
    color: #94a3b8;
    padding: 12px 13px;
    align-self: stretch;
    display: inline-flex;
    align-items: center;
  }

  .info-btn.open {
    color: #f7d117;
  }

  .info-drawer {
    background: #0b1220;
    border-left: 3px solid #f7d117;
    border-radius: 8px;
    padding: 8px 11px;
    font-size: 0.82rem;
    color: #cbd5e1;
    line-height: 1.4;
  }

  .custom-pill {
    font-size: 0.74rem;
    padding: 3px 9px;
    border-radius: 999px;
    background: rgba(148, 163, 184, 0.2);
    color: #cbd5e1;
    font-weight: 700;
  }

  /* Compact Chips */
  .chip-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .chip-pill {
    display: inline-flex;
    align-items: center;
    background: #0f172a;
    border: 1.5px solid #334155;
    border-radius: 999px;
    overflow: hidden;
  }

  .chip-pill.active {
    border-color: #22c55e;
    background: rgba(34, 197, 94, 0.14);
  }

  .chip-toggle {
    border: none;
    background: transparent;
    color: #f8fafc;
    padding: 7px 6px 7px 11px;
    font-size: 0.84rem;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .chip-toggle small {
    color: #94a3b8;
    font-weight: 700;
  }

  .chip-info {
    border: none;
    background: transparent;
    color: #94a3b8;
    padding: 7px 9px 7px 4px;
    display: inline-flex;
    align-items: center;
  }

  /* Accordion */
  .accordion-trigger {
    border: none;
    background: transparent;
    color: #e2e8f0;
    width: 100%;
    padding: 2px 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 0.94rem;
  }

  .advanced-body {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding-top: 10px;
    border-top: 1px solid rgba(255, 255, 255, 0.08);
  }

  .adv-block {
    display: flex;
    flex-direction: column;
    gap: 7px;
  }

  .adv-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 0.82rem;
    font-weight: 800;
    color: #fde68a;
  }

  .seg-row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(85px, 1fr));
    gap: 7px;
  }

  .seg-btn {
    border: 1px solid #475569;
    background: #0f172a;
    color: #e2e8f0;
    padding: 9px 7px;
    border-radius: 10px;
    font-weight: 700;
    font-size: 0.82rem;
  }

  .seg-btn.active {
    background: #f7d117;
    color: #111827;
    border-color: #f7d117;
  }

  /* Sticky Bottom Bar */
  .sticky-bar {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 12px 14px calc(12px + env(safe-area-inset-bottom, 0px));
    background: rgba(15, 23, 42, 0.95);
    border-top: 1px solid rgba(255, 255, 255, 0.1);
    backdrop-filter: blur(8px);
    z-index: 30;
    display: flex;
    justify-content: center;
  }

  .sticky-bar > * {
    max-width: 532px;
  }

  .step2-bar {
    gap: 10px;
  }

  .start-wrap {
    flex: 1;
    max-width: 472px;
  }

  .btn-back {
    border: 1px solid #475569;
    background: #1e293b;
    color: #fff;
    width: 52px;
    border-radius: 14px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .btn-primary {
    border: none;
    background: linear-gradient(135deg, #d6331b, #ea580c);
    color: #fff;
    padding: 14px 18px;
    border-radius: 14px;
    font-weight: 900;
    font-size: 1rem;
    width: 100%;
  }

  .inline-flex {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
  }

  .muted {
    color: #94a3b8;
  }

  .small {
    font-size: 0.83rem;
  }

  .center {
    text-align: center;
    margin: 0;
  }

  .wait-summary {
    align-items: center;
  }

  .summary-pills {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
  }

  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 5px 11px;
    border-radius: 999px;
    background: #0f172a;
    border: 1px solid rgba(255, 255, 255, 0.1);
    font-size: 0.82rem;
    font-weight: 700;
  }
</style>

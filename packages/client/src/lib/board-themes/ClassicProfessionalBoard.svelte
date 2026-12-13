<script lang="ts">
  import type { BoardTile, Team } from '@activity/shared';
  import {
    BOARD_VIEWBOX,
    buildStadiumTileGeometries,
    getPawnOffset,
    type TileGeometry,
  } from './stadiumGeometry.js';

  interface Props {
    tiles: BoardTile[];
    teams: Team[];
    activeTeamIndex: number;
    highlightedTileIndex?: number | null;
    compactCenter?: boolean;
    showBarriers?: boolean;
  }

  let {
    tiles,
    teams,
    activeTeamIndex,
    highlightedTileIndex = null,
    compactCenter = false,
    showBarriers = true,
  }: Props = $props();

  const geometries = $derived(buildStadiumTileGeometries(Math.max(16, tiles.length)));

  const pawnPlacements = $derived.by(() => {
    const groups = new Map<number, Team[]>();
    for (const team of teams) {
      const idx = Math.max(0, Math.min(tiles.length - 1, team.position));
      const arr = groups.get(idx) ?? [];
      arr.push(team);
      groups.set(idx, arr);
    }

    const result: Array<{
      team: Team;
      x: number;
      y: number;
      isActive: boolean;
    }> = [];

    const activeId = teams[activeTeamIndex]?.id;
    for (const [tileIdx, group] of groups.entries()) {
      const geo: TileGeometry | undefined = geometries[tileIdx];
      if (!geo) continue;
      group.forEach((team, slot) => {
        const off = getPawnOffset(slot, group.length);
        result.push({
          team,
          x: geo.pawnAnchor.x + off.dx,
          y: geo.pawnAnchor.y + off.dy,
          isActive: team.id === activeId,
        });
      });
    }
    return result;
  });

  function tileFill(tile: BoardTile): string {
    switch (tile.type) {
      case 'free':
        return '#00994d';
      case 'special':
        return '#f7d117';
      case 'start':
      case 'finish':
        return '#fffdf7';
      default:
        return '#ffffff';
    }
  }

  function wedgeColor(tile: BoardTile): string | null {
    switch (tile.type) {
      case 'draw':
        return '#5fb3d9';
      case 'explain':
        return '#f7d117';
      case 'mime':
        return '#e64a33';
      default:
        return null;
    }
  }
</script>

<svg
  class="classic-board-svg"
  viewBox="0 0 {BOARD_VIEWBOX.width} {BOARD_VIEWBOX.height}"
  preserveAspectRatio="xMidYMid meet"
  aria-label="Klasszikus Activity játéktábla"
>
  <defs>
    <filter id="pawnShadow" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="4" stdDeviation="3" flood-color="#000000" flood-opacity="0.45" />
    </filter>
    <radialGradient id="boardVignette" cx="50%" cy="50%" r="72%">
      <stop offset="0%" stop-color="#df3e24" />
      <stop offset="100%" stop-color="#c22914" />
    </radialGradient>
  </defs>

  <!-- Classic Piatnik Vermilion Red Board Base -->
  <rect
    x="0"
    y="0"
    width={BOARD_VIEWBOX.width}
    height={BOARD_VIEWBOX.height}
    rx="22"
    fill="url(#boardVignette)"
    stroke="#8b1b0c"
    stroke-width="6"
  />

  <!-- Outer Crisp Stadium Ring Frame -->
  <rect
    x={BOARD_VIEWBOX.cx - BOARD_VIEWBOX.halfStraight - BOARD_VIEWBOX.rOuter - 5}
    y={BOARD_VIEWBOX.cy - BOARD_VIEWBOX.rOuter - 5}
    width={(BOARD_VIEWBOX.halfStraight + BOARD_VIEWBOX.rOuter + 5) * 2}
    height={(BOARD_VIEWBOX.rOuter + 5) * 2}
    rx={BOARD_VIEWBOX.rOuter + 5}
    fill="#ffffff"
    stroke="#18181b"
    stroke-width="3"
  />

  <!-- Stadium Track Tiles -->
  {#each tiles as tile, i (tile.index)}
    {@const geo = geometries[i]}
    {#if geo}
      {@const wColor = wedgeColor(tile)}
      {@const isHighlighted = highlightedTileIndex === tile.index}
      <g class="tile-group" class:highlighted={isHighlighted}>
        <path
          d={geo.cellPath}
          fill={tileFill(tile)}
          stroke="#18181b"
          stroke-width={isHighlighted ? 4 : 2}
        />

        <!-- Iconic Activity Colored Wedge -->
        {#if wColor}
          <path d={geo.wedgePath} fill={wColor} stroke="#18181b" stroke-width="1.5" />
        {/if}

        <!-- START / CÉL / S / Mode Icon -->
        {#if tile.type === 'start'}
          <text
            x={geo.center.x}
            y={geo.center.y}
            text-anchor="middle"
            dominant-baseline="central"
            transform="rotate(-90 {geo.center.x} {geo.center.y})"
            class="tile-label start-label"
          >
            START
          </text>
        {:else if tile.type === 'finish'}
          <text
            x={geo.center.x}
            y={geo.center.y}
            text-anchor="middle"
            dominant-baseline="central"
            transform="rotate(-90 {geo.center.x} {geo.center.y})"
            class="tile-label finish-label"
          >
            CÉL
          </text>
        {:else if tile.type === 'special'}
          <text
            x={geo.center.x}
            y={geo.center.y}
            text-anchor="middle"
            dominant-baseline="central"
            transform="rotate({geo.center.outwardDeg + 90} {geo.center.x} {geo.center.y})"
            class="tile-special-s"
          >
            S
          </text>
        {:else if tile.type === 'free'}
          <text
            x={geo.center.x}
            y={geo.center.y}
            text-anchor="middle"
            dominant-baseline="central"
            transform="rotate(-90 {geo.center.x} {geo.center.y})"
            class="tile-free-star"
          >
            ★
          </text>
        {:else if tile.type === 'draw'}
          <!-- Pencil Icon pointing radially outward -->
          <g
            transform="translate({geo.iconAnchor.x}, {geo.iconAnchor.y}) rotate({geo.iconAnchor.outwardDeg + 90})"
          >
            <polygon points="0,-13 -5,-4 5,-4" fill="#fde68a" stroke="#18181b" stroke-width="1.4" />
            <polygon points="0,-13 -2,-9 2,-9" fill="#18181b" />
            <rect x="-5" y="-4" width="10" height="14" fill="#5fb3d9" stroke="#18181b" stroke-width="1.4" />
          </g>
        {:else if tile.type === 'explain'}
          <!-- Lips / Mouth Icon -->
          <g
            transform="translate({geo.iconAnchor.x}, {geo.iconAnchor.y}) rotate({geo.iconAnchor.outwardDeg + 90})"
          >
            <path
              d="M -11,0 Q -5,-8 0,-4 Q 5,-8 11,0 Q 5,8 0,6 Q -5,8 -11,0 Z"
              fill="#fffdf7"
              stroke="#18181b"
              stroke-width="1.6"
            />
            <path d="M -9,0 Q 0,2 9,0" fill="none" stroke="#18181b" stroke-width="1.3" />
          </g>
        {:else if tile.type === 'mime'}
          <!-- Open Hand Icon -->
          <g
            transform="translate({geo.iconAnchor.x}, {geo.iconAnchor.y}) rotate({geo.iconAnchor.outwardDeg + 90})"
          >
            <path
              d="M -7,9 L -7,-2 C -7,-4 -4,-4 -4,-1 L -4,-9 C -4,-11 -1,-11 -1,-8 L -1,-10 C -1,-12 2,-12 2,-9 L 2,-8 C 2,-10 5,-10 5,-7 L 5,-3 C 6,-5 9,-4 8,-1 L 6,9 Z"
              fill="#fffdf7"
              stroke="#18181b"
              stroke-width="1.5"
              stroke-linejoin="round"
            />
          </g>
        {/if}
      </g>
    {/if}
  {/each}

  <!-- Inner Stadium Island -->
  <rect
    x={BOARD_VIEWBOX.cx - BOARD_VIEWBOX.halfStraight - BOARD_VIEWBOX.rInner + 4}
    y={BOARD_VIEWBOX.cy - BOARD_VIEWBOX.rInner + 4}
    width={(BOARD_VIEWBOX.halfStraight + BOARD_VIEWBOX.rInner - 4) * 2}
    height={(BOARD_VIEWBOX.rInner - 4) * 2}
    rx={BOARD_VIEWBOX.rInner - 4}
    fill="#d6331b"
    stroke="#ffffff"
    stroke-width="5"
  />
  <rect
    x={BOARD_VIEWBOX.cx - BOARD_VIEWBOX.halfStraight - BOARD_VIEWBOX.rInner + 9}
    y={BOARD_VIEWBOX.cy - BOARD_VIEWBOX.rInner + 9}
    width={(BOARD_VIEWBOX.halfStraight + BOARD_VIEWBOX.rInner - 9) * 2}
    height={(BOARD_VIEWBOX.rInner - 9) * 2}
    rx={BOARD_VIEWBOX.rInner - 9}
    fill="none"
    stroke="#18181b"
    stroke-width="2"
  />

  <!-- Centerpiece Logo & Legend (hidden/dimmed when drawing canvas expands over center) -->
  {#if !compactCenter}
    <g class="center-branding">
      <!-- Retro ACTIVITY Professional Title -->
      <text x="600" y="295" text-anchor="middle" class="logo-main">ACTIVITY</text>
      <text x="720" y="340" text-anchor="middle" class="logo-sub">hardcore</text>

      <!-- Iconic Bottom-Right 3-Card Mode Legend -->
      <g transform="translate(760, 405)">
        <!-- Draw -->
        <rect x="0" y="0" width="160" height="36" rx="4" fill="#ffffff" stroke="#18181b" stroke-width="2" />
        <polygon points="8,18 42,6 42,30" fill="#5fb3d9" stroke="#18181b" stroke-width="1.4" />
        <text x="52" y="23" class="legend-text">RAJZOLÁS</text>

        <!-- Explain -->
        <rect x="0" y="44" width="160" height="36" rx="4" fill="#ffffff" stroke="#18181b" stroke-width="2" />
        <polygon points="8,62 42,50 42,74" fill="#f7d117" stroke="#18181b" stroke-width="1.4" />
        <text x="52" y="67" class="legend-text">KÖRÜLÍRÁS</text>

        <!-- Mime -->
        <rect x="0" y="88" width="160" height="36" rx="4" fill="#ffffff" stroke="#18181b" stroke-width="2" />
        <polygon points="8,106 42,94 42,118" fill="#e64a33" stroke="#18181b" stroke-width="1.4" />
        <text x="52" y="111" class="legend-text">MUTOGATÁS</text>
      </g>
    </g>
  {/if}

  <!-- Authentic Purple S Barrier Arrow Lines (drawn across the exit edge of each S barrier tile) -->
  {#if showBarriers}
    {#each tiles as tile, i (tile.index)}
      {@const geo = geometries[i]}
      {#if tile.isBarrier && geo}
        {@const b = geo.barrierArrow}
        <g class="barrier-arrow-group">
          <!-- High-contrast white backing line so barrier cuts visibly across white track -->
          <line
            x1={b.x1}
            y1={b.y1}
            x2={b.x2}
            y2={b.y2}
            stroke="#ffffff"
            stroke-width="11"
            stroke-linecap="round"
          />
          <!-- Iconic Activity Professional plum-purple barrier shaft -->
          <line
            x1={b.x1}
            y1={b.y1}
            x2={b.x2}
            y2={b.y2}
            stroke="#6b1d5f"
            stroke-width="6.5"
            stroke-linecap="round"
          />
          <!-- Sharp Arrowhead pointing inward to the S emblem -->
          <polygon
            points="10,0 -10,-9 -6,0 -10,9"
            fill="#6b1d5f"
            stroke="#ffffff"
            stroke-width="1.5"
            transform="translate({b.x2}, {b.y2}) rotate({b.angleDeg})"
          />
          <!-- Golden-Teal S Emblem at the Arrow Tip -->
          {#if !compactCenter}
            <text
              x={b.badgeX}
              y={b.badgeY}
              text-anchor="middle"
              dominant-baseline="central"
              class="center-s-icon"
            >
              S
            </text>
          {/if}
        </g>
      {/if}
    {/each}
  {/if}

  <!-- Animated Team Pawns -->
  {#each pawnPlacements as p (p.team.id)}
    <g
      class="team-pawn"
      class:active-pawn={p.isActive}
      style="transform: translate({p.x}px, {p.y}px);"
      filter="url(#pawnShadow)"
    >
      {#if p.isActive}
        <circle cx="0" cy="0" r="22" fill="none" stroke="#ffffff" stroke-width="3" class="pawn-pulse" />
      {/if}
      <!-- Pawn Body -->
      <circle cx="0" cy="0" r="15" fill={p.team.color} stroke="#ffffff" stroke-width="3.2" />
      <circle cx="-4" cy="-5" r="4.2" fill="#ffffff" opacity="0.45" />
      <text x="0" y="1" text-anchor="middle" dominant-baseline="central" class="pawn-initial">
        {p.team.name.slice(0, 1).toUpperCase()}
      </text>
    </g>
  {/each}
</svg>

<style>
  .classic-board-svg {
    width: 100%;
    height: 100%;
    display: block;
    user-select: none;
  }

  .tile-label {
    font-size: 20px;
    font-weight: 900;
    letter-spacing: 1px;
  }

  .start-label {
    fill: #007a3d;
  }

  .finish-label {
    fill: #b91c1c;
  }

  .tile-free-star {
    font-size: 26px;
    fill: #fef08a;
  }

  .tile-special-s {
    font-size: 28px;
    font-weight: 900;
    fill: #1d4ed8;
    stroke: #ffffff;
    stroke-width: 1.5px;
    paint-order: stroke;
  }

  .logo-main {
    font-size: 86px;
    font-weight: 900;
    letter-spacing: 3px;
    fill: #f7d117;
    stroke: #0e7490;
    stroke-width: 7px;
    paint-order: stroke;
  }

  .logo-sub {
    font-size: 38px;
    font-weight: 700;
    font-style: italic;
    fill: #fffdf7;
    letter-spacing: 2px;
  }

  .center-s-icon {
    font-size: 38px;
    font-weight: 900;
    fill: #f7d117;
    stroke: #0e7490;
    stroke-width: 4px;
    paint-order: stroke;
  }

  .legend-text {
    font-size: 15px;
    font-weight: 800;
    fill: #18181b;
    letter-spacing: 0.6px;
  }

  .team-pawn {
    transition: transform 0.65s cubic-bezier(0.34, 1.56, 0.64, 1);
  }

  .pawn-initial {
    font-size: 13px;
    font-weight: 900;
    fill: #ffffff;
    text-shadow: 0 1px 2px rgba(0, 0, 0, 0.5);
  }

  .pawn-pulse {
    animation: pulseRing 1.5s ease-in-out infinite;
    transform-origin: center;
  }

  @keyframes pulseRing {
    0%,
    100% {
      opacity: 0.95;
      stroke-width: 3;
    }
    50% {
      opacity: 0.35;
      stroke-width: 5;
    }
  }
</style>

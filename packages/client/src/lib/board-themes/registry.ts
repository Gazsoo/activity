import type { Component } from 'svelte';
import type { BoardThemeId, BoardTile, Team } from '@activity/shared';
import ClassicProfessionalBoard from './ClassicProfessionalBoard.svelte';

export interface BoardRendererProps {
  tiles: BoardTile[];
  teams: Team[];
  activeTeamIndex: number;
  highlightedTileIndex?: number | null;
  compactCenter?: boolean;
  showBarriers?: boolean;
}

export interface BoardThemeDefinition {
  id: BoardThemeId;
  nameHu: string;
  descriptionHu: string;
  component: Component<BoardRendererProps>;
}

/**
 * Pluggable Board Theme registry.
 * To add a Modern Look theme later, create a Svelte component accepting
 * BoardRendererProps and register it here — the Host theme switcher picks it up automatically.
 */
export const BOARD_THEMES: BoardThemeDefinition[] = [
  {
    id: 'classic-professional',
    nameHu: 'Klasszikus Activity tábla',
    descriptionHu: 'Hagyományos piros-fehér ovális pálya ikonikus ceruza, száj és kéz mezőkkel.',
    component: ClassicProfessionalBoard,
  },
];

export function getBoardTheme(id: BoardThemeId): BoardThemeDefinition {
  return BOARD_THEMES.find((t) => t.id === id) ?? BOARD_THEMES[0];
}

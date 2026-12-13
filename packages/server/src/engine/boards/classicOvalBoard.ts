import type { ActivityMode, BoardTile, GameSettings, TileType } from '@activity/shared';
import type { IBoardStrategy, TileLandingEffect } from '../strategies.js';

const MODE_CYCLE: TileType[] = ['draw', 'explain', 'mime'];

/**
 * Traditional Activity Professional stadium loop board:
 * - Tile 0: START
 * - Tiles 1-2: Green Free-Choice spaces (choose any mode)
 * - Repeating Blue (Rajzolás), Yellow (Körülírás), Red (Mutogatás) spaces
 * - Gold "S" Special spaces distributed cleanly around the loop
 * - Final tile: CÉL (Finish)
 */
export class ClassicOvalBoardStrategy implements IBoardStrategy {
  readonly meta = {
    id: 'classic-oval',
    nameHu: 'Klasszikus Activity pálya',
    descriptionHu:
      'Hagyományos ovális pálya START és CÉL mezővel, zöld szabad választással és speciális S mezőkkel.',
  };

  generateTiles(length: number): BoardTile[] {
    const clampedLength = Math.max(16, Math.min(72, Math.round(length)));
    const tiles: BoardTile[] = [];

    // Place special 'S' tiles at pleasing intervals (around every 7th tile after the start zone)
    const specialStep = Math.max(6, Math.floor((clampedLength - 4) / 5));

    let modeCounter = 0;
    for (let i = 0; i < clampedLength; i++) {
      if (i === 0) {
        tiles.push({ index: i, type: 'start', label: 'START' });
        continue;
      }
      if (i === clampedLength - 1) {
        tiles.push({ index: i, type: 'finish', label: 'CÉL' });
        continue;
      }
      if (i === 1 || i === 2) {
        tiles.push({ index: i, type: 'free', label: 'SZABAD' });
        continue;
      }

      const isSpecial = i >= 6 && i < clampedLength - 3 && (i - 2) % specialStep === 0;
      if (isSpecial) {
        tiles.push({ index: i, type: 'special', label: 'S' });
        continue;
      }

      const type = MODE_CYCLE[modeCounter % MODE_CYCLE.length];
      modeCounter++;
      tiles.push({ index: i, type });
    }

    return tiles;
  }

  getAllowedModesForTile(tile: BoardTile): ActivityMode[] {
    switch (tile.type) {
      case 'draw':
        return ['draw'];
      case 'explain':
        return ['explain'];
      case 'mime':
        return ['mime'];
      case 'start':
      case 'free':
      case 'special':
      case 'finish':
      default:
        return ['draw', 'explain', 'mime'];
    }
  }

  getTileLandingEffect(tile: BoardTile, settings: GameSettings): TileLandingEffect {
    if (tile.type !== 'special') {
      return { triggerRandomRule: false, triggerOpenRound: false };
    }

    if (settings.specialTileBehavior === 'open-round') {
      return {
        triggerRandomRule: false,
        triggerOpenRound: true,
        bannerHu: 'S mező: NYÍLT KÖR — minden csapat tippelhet!',
      };
    }

    return {
      triggerRandomRule: true,
      triggerOpenRound: false,
      bannerHu: 'S mező: VÉLETLEN NEHEZÍTÉS aktív!',
    };
  }
}

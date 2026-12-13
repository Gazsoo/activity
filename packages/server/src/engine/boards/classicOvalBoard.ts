import type { ActivityMode, BoardTile, GameSettings, TileType } from '@activity/shared';
import type { IBoardStrategy, MovementResolution, TileLandingEffect } from '../strategies.js';

const MODE_CYCLE: TileType[] = ['draw', 'explain', 'mime'];

/**
 * Traditional Activity Professional stadium loop board:
 * - Tile 0: START
 * - Tiles 1-2: Green Free-Choice spaces (choose any mode)
 * - Repeating Blue (Rajzolás), Yellow (Körülírás), Red (Mutogatás) spaces
 * - Gold "S" Barrier spaces with purple arrow lines that halt movement until
 *   the team solves a harder S-labeled challenge!
 * - Final tile: CÉL (Finish)
 */
export class ClassicOvalBoardStrategy implements IBoardStrategy {
  readonly meta = {
    id: 'classic-oval',
    nameHu: 'Klasszikus Activity pálya',
    descriptionHu:
      'Hagyományos ovális pálya START és CÉL mezővel, zöld szabad választással és S-sorompókkal.',
  };

  generateTiles(length: number): BoardTile[] {
    const clampedLength = Math.max(16, Math.min(72, Math.round(length)));
    const tiles: BoardTile[] = [];

    // Place iconic S barrier lines authentically around the loop:
    // 1 barrier on short boards (<32), 2 on classic boards (32-49), 3 on marathon boards (50+)
    const barrierIndices = new Set<number>();
    if (clampedLength < 32) {
      barrierIndices.add(Math.round(clampedLength * 0.6));
    } else if (clampedLength < 50) {
      barrierIndices.add(Math.round(clampedLength * 0.38)); // bottom-right curve (classic S tile)
      barrierIndices.add(Math.round(clampedLength * 0.69)); // bottom-left curve (purple S arrow!)
    } else {
      barrierIndices.add(Math.round(clampedLength * 0.28));
      barrierIndices.add(Math.round(clampedLength * 0.55));
      barrierIndices.add(Math.round(clampedLength * 0.78));
    }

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

      if (barrierIndices.has(i)) {
        tiles.push({ index: i, type: 'special', label: 'S', isBarrier: true });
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

  isBarrierTile(tile: BoardTile, settings: GameSettings): boolean {
    return Boolean(tile.isBarrier && settings.specialTileBehavior === 'barrier');
  }

  resolveMovement(
    fromPos: number,
    delta: number,
    tiles: BoardTile[],
    settings: GameSettings,
  ): MovementResolution {
    const finishIndex = Math.max(0, tiles.length - 1);
    if (delta <= 0) {
      return {
        newPosition: Math.max(0, fromPos + delta),
        stoppedAtBarrier: false,
      };
    }

    const rawTarget = Math.min(finishIndex, fromPos + delta);

    // Authentic Activity Professional rule: a team cannot cross an S barrier arrow line
    // in a single move; they halt ON the S tile and must clear an S-labeled harder challenge
    // on their next turn to cross over it.
    if (settings.specialTileBehavior === 'barrier') {
      for (let idx = fromPos + 1; idx <= rawTarget; idx++) {
        if (tiles[idx]?.isBarrier) {
          return {
            newPosition: idx,
            stoppedAtBarrier: true,
          };
        }
      }
    }

    return {
      newPosition: rawTarget,
      stoppedAtBarrier: false,
    };
  }

  getTileLandingEffect(tile: BoardTile, settings: GameSettings): TileLandingEffect {
    if (tile.type !== 'special') {
      return { triggerRandomRule: false, triggerOpenRound: false };
    }

    if (settings.specialTileBehavior === 'barrier') {
      return {
        triggerRandomRule: false,
        triggerOpenRound: false,
        bannerHu: '🚧 S-SOROMPÓ! Oldj meg egy nehezebb S-feladványt az átjutáshoz!',
      };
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

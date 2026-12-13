import type { TurnOption } from '@activity/shared';
import type { IScoringStrategy, TurnContext } from '../strategies.js';

export class ClassicScoringStrategy implements IScoringStrategy {
  readonly meta = {
    id: 'classic',
    nameHu: 'Klasszikus (3 / 4 / 5 pont)',
    descriptionHu: '60 másodperc minden szóra, 3–5 pontos nehézségi szinttel és büntetőpont nélkül.',
  };

  getTurnOptions(ctx: TurnContext): TurnOption[] {
    if (ctx.isBarrierChallenge) {
      return [
        {
          id: 'barrier-s',
          labelHu: '🚧 S-Feladvány • Sorompó áttörés (+5 lépés • 60 mp)',
          difficulty: 5,
          durationSec: 60,
          basePoints: 5,
          failPenalty: 0,
        },
      ];
    }

    return [
      {
        id: 'classic-3',
        labelHu: '3 pont • Közepes (60 mp)',
        difficulty: 3,
        durationSec: 60,
        basePoints: 3,
        failPenalty: 0,
      },
      {
        id: 'classic-4',
        labelHu: '4 pont • Nehéz (60 mp)',
        difficulty: 4,
        durationSec: 60,
        basePoints: 4,
        failPenalty: 0,
      },
      {
        id: 'classic-5',
        labelHu: '5 pont • Kemény (60 mp)',
        difficulty: 5,
        durationSec: 60,
        basePoints: 5,
        failPenalty: 0,
      },
    ];
  }

  calculateSuccessPoints(_ctx: TurnContext, option: TurnOption): number {
    return option.basePoints;
  }

  calculateFailDelta(_ctx: TurnContext, option: TurnOption): number {
    return option.failPenalty;
  }
}

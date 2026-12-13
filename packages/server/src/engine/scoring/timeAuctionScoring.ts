import type { TurnOption } from '@activity/shared';
import type { IScoringStrategy, TurnContext } from '../strategies.js';

export class TimeAuctionScoringStrategy implements IScoringStrategy {
  readonly meta = {
    id: 'time-auction',
    nameHu: 'Idő-licit (Kockázat)',
    descriptionHu:
      'Vállalj kevesebb időt nagyobb jutalomért! 60 mp = +2, 40 mp = +4, 25 mp = +6 pont — hiba esetén -2 lépés!',
  };

  getTurnOptions(ctx: TurnContext): TurnOption[] {
    if (ctx.isBarrierChallenge) {
      return [
        {
          id: 'barrier-s-45',
          labelHu: '🚧 S-Feladvány • 45 mp (+4 / -2)',
          difficulty: 5,
          durationSec: 45,
          basePoints: 4,
          failPenalty: -2,
        },
        {
          id: 'barrier-s-30',
          labelHu: '🚧 S-Feladvány Extrém • 30 mp (+6 / -2)',
          difficulty: 5,
          durationSec: 30,
          basePoints: 6,
          failPenalty: -2,
        },
      ];
    }

    return [
      {
        id: 'bid-60',
        labelHu: '60 mp • Biztonsági (+2 / -2)',
        difficulty: 3,
        durationSec: 60,
        basePoints: 2,
        failPenalty: -2,
      },
      {
        id: 'bid-40',
        labelHu: '40 mp • Merész (+4 / -2)',
        difficulty: 4,
        durationSec: 40,
        basePoints: 4,
        failPenalty: -2,
      },
      {
        id: 'bid-25',
        labelHu: '25 mp • Extrém (+6 / -2)',
        difficulty: 5,
        durationSec: 25,
        basePoints: 6,
        failPenalty: -2,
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

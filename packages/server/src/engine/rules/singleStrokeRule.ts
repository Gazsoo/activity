import type { CanvasConstraints } from '@activity/shared';
import type { IRulePlugin, TurnContext } from '../strategies.js';

export const singleStrokeRule: IRulePlugin = {
  meta: {
    id: 'single-stroke',
    nameHu: 'Egy vonal',
    shortDescHu: 'Nem emelheted fel az ujjad — ha elengeded a képernyőt, lezár a rajztábla! (+1 bónusz)',
    icon: '〰️',
    category: 'canvas',
    compatibleModes: ['draw'],
    scopes: ['mid-game', 'round'],
    bonusPoints: 1,
    isHandicap: true,
  },

  getCanvasConstraints(_ctx: TurnContext): Partial<CanvasConstraints> {
    return {
      singleStroke: true,
      disableEraser: true,
      disableUndo: true,
    };
  },
};

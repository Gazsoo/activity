import type { CanvasConstraints } from '@activity/shared';
import type { IRulePlugin, TurnContext } from '../strategies.js';

export const singleStrokeRule: IRulePlugin = {
  meta: {
    id: 'single-stroke',
    nameHu: 'Egy vonal',
    shortDescHu:
      'Nem emelheted fel az ujjad vagy a filcet — egyetlen folyamatos vonallal kell rajzolnod! (+1 bónusz)',
    icon: 'scribble-loop',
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

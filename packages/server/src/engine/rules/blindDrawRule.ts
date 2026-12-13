import type { CanvasConstraints } from '@activity/shared';
import type { IRulePlugin, TurnContext } from '../strategies.js';

export const blindDrawRule: IRulePlugin = {
  meta: {
    id: 'blind-draw',
    nameHu: 'Vakrajz',
    shortDescHu: 'A telefonod elrejti a vonalaidat — csak a TV-n látszik, mit rajzolsz! (+1 bónusz)',
    icon: 'eye-slash',
    category: 'canvas',
    compatibleModes: ['draw'],
    scopes: ['mid-game', 'round'],
    bonusPoints: 1,
    isHandicap: true,
    requiresDigitalCanvas: true,
  },

  getCanvasConstraints(_ctx: TurnContext): Partial<CanvasConstraints> {
    return {
      blindOnPhone: true,
      disableUndo: true,
    };
  },
};

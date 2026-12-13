import type { CanvasConstraints } from '@activity/shared';
import type { IRulePlugin, TurnContext } from '../strategies.js';

export const fadingInkRule: IRulePlugin = {
  meta: {
    id: 'fading-ink',
    nameHu: 'Törlődő tinta',
    shortDescHu: 'Minden húzott vonal 3 másodperc múlva eltűnik a vászonról! (+1 bónusz)',
    icon: 'wind',
    category: 'canvas',
    compatibleModes: ['draw'],
    scopes: ['game', 'mid-game', 'round'],
    bonusPoints: 1,
    isHandicap: true,
    requiresDigitalCanvas: true,
  },

  getCanvasConstraints(_ctx: TurnContext): Partial<CanvasConstraints> {
    return {
      fadeAfterMs: 3000,
    };
  },
};

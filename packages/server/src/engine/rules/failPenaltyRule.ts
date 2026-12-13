import type { IRulePlugin, TurnContext } from '../strategies.js';

export const failPenaltyRule: IRulePlugin = {
  meta: {
    id: 'fail-penalty',
    nameHu: 'Büntetőpont (-2)',
    shortDescHu: 'Sikertelen kör esetén a csapat 2 mezőt visszalép a pályán!',
    icon: 'shield-warning',
    category: 'scoring',
    compatibleModes: ['draw', 'explain', 'mime'],
    scopes: ['game', 'mid-game'],
    bonusPoints: 0,
    isHandicap: false,
  },

  modifyScoreDelta(_ctx: TurnContext, result: 'success' | 'fail', currentDelta: number): number {
    if (result === 'fail') {
      return currentDelta - 2;
    }
    return currentDelta;
  },
};

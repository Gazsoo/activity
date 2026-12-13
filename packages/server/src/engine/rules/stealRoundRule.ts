import type { IRulePlugin, TurnContext } from '../strategies.js';

export const stealRoundRule: IRulePlugin = {
  meta: {
    id: 'steal-round',
    nameHu: 'Rablás (Steal)',
    shortDescHu: 'Ha a csapat elbukja a kört, a többi csapat 1 gyors tippel elrabolhatja a pont felét!',
    icon: 'sword',
    category: 'phase',
    compatibleModes: ['draw', 'explain', 'mime'],
    scopes: ['game', 'mid-game'],
    bonusPoints: 0,
    isHandicap: false,
  },

  shouldEnterStealPhase(ctx: TurnContext): boolean {
    return ctx.teams.length > 1;
  },
};

import type { IRulePlugin } from '../strategies.js';

export const fiveWordLimitRule: IRulePlugin = {
  meta: {
    id: 'five-word-limit',
    nameHu: '5-szó limit',
    shortDescHu: 'Összesen legfeljebb 5 szót mondhatsz ki az egész körben, utána csend! (+1 bónusz)',
    icon: 'chats',
    category: 'constraint',
    compatibleModes: ['explain'],
    scopes: ['mid-game', 'round'],
    bonusPoints: 1,
    isHandicap: true,
  },
};

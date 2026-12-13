import type { IRulePlugin } from '../strategies.js';

export const threeStatuesRule: IRulePlugin = {
  meta: {
    id: 'three-statues',
    nameHu: '3 szobor',
    shortDescHu: 'Nincs folyamatos mozgás — csak 3 kimerevített pózt vehetsz fel! (+1 bónusz)',
    icon: 'statue',
    category: 'constraint',
    compatibleModes: ['mime'],
    scopes: ['mid-game', 'round'],
    bonusPoints: 1,
    isHandicap: true,
  },
};

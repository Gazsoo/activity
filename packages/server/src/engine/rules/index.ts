import type { IRulePlugin } from '../strategies.js';
import { blindDrawRule } from './blindDrawRule.js';
import { fadingInkRule } from './fadingInkRule.js';
import { singleStrokeRule } from './singleStrokeRule.js';
import { fiveWordLimitRule } from './fiveWordLimitRule.js';
import { threeStatuesRule } from './threeStatuesRule.js';
import { failPenaltyRule } from './failPenaltyRule.js';
import { stealRoundRule } from './stealRoundRule.js';

/**
 * Add any new IRulePlugin here (or register dynamically via RuleRegistry)
 * and the Lobby, Mid-Game Host drawer, Randomizer, TV badges, and Canvas
 * will pick it up automatically.
 */
export const STARTER_RULE_PLUGINS: IRulePlugin[] = [
  blindDrawRule,
  fadingInkRule,
  singleStrokeRule,
  fiveWordLimitRule,
  threeStatuesRule,
  failPenaltyRule,
  stealRoundRule,
];

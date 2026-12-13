import type { ActivityMode, RegistryCatalog } from '@activity/shared';
import type {
  IBoardStrategy,
  IRulePlugin,
  IScoringStrategy,
  IWordProviderStrategy,
} from './strategies.js';
import { ClassicScoringStrategy } from './scoring/classicScoring.js';
import { TimeAuctionScoringStrategy } from './scoring/timeAuctionScoring.js';
import { ClassicOvalBoardStrategy } from './boards/classicOvalBoard.js';
import { STARTER_RULE_PLUGINS } from './rules/index.js';
import { AbsurdComboWordProvider } from './words/absurdComboProvider.js';
import { loadJsonWordPacksFromDirs } from './words/jsonPackProvider.js';

export class RuleRegistry {
  private readonly scoringStrategies = new Map<string, IScoringStrategy>();
  private readonly boardStrategies = new Map<string, IBoardStrategy>();
  private readonly rulePlugins = new Map<string, IRulePlugin>();
  private readonly wordProviders = new Map<string, IWordProviderStrategy>();

  registerScoringStrategy(strategy: IScoringStrategy): this {
    this.scoringStrategies.set(strategy.meta.id, strategy);
    return this;
  }

  registerBoardStrategy(strategy: IBoardStrategy): this {
    this.boardStrategies.set(strategy.meta.id, strategy);
    return this;
  }

  registerRulePlugin(plugin: IRulePlugin): this {
    this.rulePlugins.set(plugin.meta.id, plugin);
    return this;
  }

  registerWordProvider(provider: IWordProviderStrategy): this {
    this.wordProviders.set(provider.meta.id, provider);
    return this;
  }

  getScoringStrategy(id: string): IScoringStrategy {
    const found = this.scoringStrategies.get(id);
    if (!found) {
      throw new Error(`Ismeretlen pontozási stratégia: ${id}`);
    }
    return found;
  }

  getBoardStrategy(id: string): IBoardStrategy {
    const found = this.boardStrategies.get(id);
    if (!found) {
      throw new Error(`Ismeretlen pálya stratégia: ${id}`);
    }
    return found;
  }

  getRulePlugin(id: string): IRulePlugin | undefined {
    return this.rulePlugins.get(id);
  }

  getWordProvider(id: string): IWordProviderStrategy | undefined {
    return this.wordProviders.get(id);
  }

  getAllWordProviders(): IWordProviderStrategy[] {
    return Array.from(this.wordProviders.values());
  }

  /**
   * Picks a random compatible round-scoped handicap plugin for the given Activity mode.
   */
  pickRandomRule(
    mode: ActivityMode,
    excludeIds: Set<string>,
    rng: () => number,
    options?: { allowDigitalCanvasRules?: boolean },
  ): IRulePlugin | null {
    const allowDigital = options?.allowDigitalCanvasRules ?? true;
    const candidates = Array.from(this.rulePlugins.values()).filter(
      (plugin) =>
        plugin.meta.scopes.includes('round') &&
        plugin.meta.compatibleModes.includes(mode) &&
        (allowDigital || !plugin.meta.requiresDigitalCanvas) &&
        !excludeIds.has(plugin.meta.id),
    );
    if (candidates.length === 0) return null;
    return candidates[Math.floor(rng() * candidates.length)];
  }

  getCatalog(): RegistryCatalog {
    return {
      scoringStrategies: Array.from(this.scoringStrategies.values()).map((s) => s.meta),
      boardStrategies: Array.from(this.boardStrategies.values()).map((b) => b.meta),
      rulePlugins: Array.from(this.rulePlugins.values()).map((r) => r.meta),
      wordPacks: Array.from(this.wordProviders.values()).map((w) => w.meta),
    };
  }
}

export function createDefaultRegistry(packDirs: string[]): RuleRegistry {
  const registry = new RuleRegistry();

  registry
    .registerScoringStrategy(new ClassicScoringStrategy())
    .registerScoringStrategy(new TimeAuctionScoringStrategy())
    .registerBoardStrategy(new ClassicOvalBoardStrategy());

  for (const plugin of STARTER_RULE_PLUGINS) {
    registry.registerRulePlugin(plugin);
  }

  const jsonPacks = loadJsonWordPacksFromDirs(packDirs);
  for (const pack of jsonPacks) {
    registry.registerWordProvider(pack);
  }
  registry.registerWordProvider(new AbsurdComboWordProvider());

  return registry;
}

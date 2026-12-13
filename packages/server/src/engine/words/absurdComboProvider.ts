import type { ActivityMode, Difficulty, WordCard, WordPackMetadata } from '@activity/shared';
import type { IWordProviderStrategy } from '../strategies.js';

const ADJECTIVES_EASY = [
  'másnapos',
  'álmos',
  'dühös',
  'fázós',
  'siető',
  'éhes',
  'kíváncsi',
  'bizonytalan',
  'titokzatos',
  'túlórázó',
  'suttogó',
  'táncoló',
  'pánikoló',
  'lusta',
  'izgatott',
  'szégyenlős',
];

const ADJECTIVES_HARD = [
  'passzív-agresszív',
  'tériszonyos',
  'klausztrófóbiás',
  'halogató',
  'önironikus',
  'kárörvendő',
  'nosztalgikus',
  'szkeptikus',
  'hiperaktív',
  'paranoiás',
  'minimalista',
  'perfekcionista',
  'túlképzett',
  'alvajáró',
  'bűntudatos',
  'hipochonder',
  'szarkasztikus',
  'időutazó',
  'influenszer',
  'multitaskingoló',
];

const NOUNS = [
  'űrhajós',
  'postás',
  'operaénekes',
  'tűzoltó',
  'fogorvos',
  'karmester',
  'kalóz',
  'bűvész',
  'séf',
  'nyomozó',
  'könyvtáros',
  'idegenvezető',
  'buszsofőr',
  'szobrász',
  'vámpír',
  'programozó',
  'balett-táncos',
  'pincér',
  'hegymászó',
  'jós',
  'szabó',
  'méhész',
  'búvár',
  'ellenőr',
  'dj',
  'régész',
  'állatorvos',
  'asztalos',
  'bíró',
  'meteorológus',
];

const EXTRA_TWISTS = [
  'egy liftben',
  'a Marson',
  'a NAV-nál',
  'egy esküvőn',
  'sötétben',
  'az IKEA-ban',
  'egy állásinterjún',
  'a Balatonon',
  'egy vizsgán',
  'a dugóban',
  'egy konditeremben',
  'a fogorvosnál',
];

/**
 * Dynamic Hungarian word generator combining unexpected adjectives, roles, and twists.
 * Produces thousands of hilarious, genuinely difficult combinations with zero static JSON needed.
 */
export class AbsurdComboWordProvider implements IWordProviderStrategy {
  readonly meta: WordPackMetadata = {
    id: 'absurd-combo',
    nameHu: 'Abszurd Kombó Generátor',
    descriptionHu:
      'Véletlenszerűen összepárosított vicces és kemény magyar szókapcsolatok (pl. „passzív-agresszív postás”).',
    wordCount: ADJECTIVES_HARD.length * NOUNS.length * EXTRA_TWISTS.length,
    isDynamic: true,
  };

  drawCard(
    difficulty: Difficulty,
    _mode: ActivityMode,
    usedIds: Set<string>,
    rng: () => number,
  ): WordCard {
    const adjList = difficulty === 3 ? ADJECTIVES_EASY : ADJECTIVES_HARD;

    for (let attempt = 0; attempt < 25; attempt++) {
      const adj = adjList[Math.floor(rng() * adjList.length)];
      const noun = NOUNS[Math.floor(rng() * NOUNS.length)];
      const twist =
        difficulty === 5 ? ` ${EXTRA_TWISTS[Math.floor(rng() * EXTRA_TWISTS.length)]}` : '';

      const phrase = `${adj} ${noun}${twist}`;
      const id = `absurd-combo:${phrase}`;
      if (!usedIds.has(id) || attempt === 24) {
        return {
          id,
          word: phrase,
          difficulty,
          category: 'Abszurd Kombó',
          packId: this.meta.id,
        };
      }
    }

    return {
      id: `absurd-combo:fallback-${Date.now()}`,
      word: 'másnapos űrhajós',
      difficulty,
      category: 'Abszurd Kombó',
      packId: this.meta.id,
    };
  }
}

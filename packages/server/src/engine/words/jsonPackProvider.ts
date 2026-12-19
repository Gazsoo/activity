import fs from 'node:fs';
import path from 'node:path';
import {
  WordPackFileSchema,
  type ActivityMode,
  type Difficulty,
  type ModeDifficultyMap,
  type WordCard,
  type WordPackFile,
  type WordPackMetadata,
} from '@activity/shared';
import type { IWordProviderStrategy } from '../strategies.js';

interface IndexedWordEntry {
  id: string;
  word: string;
  difficulty?: Difficulty;
  difficultyByMode?: ModeDifficultyMap;
  category: string;
  modes?: ActivityMode[];
  forbiddenWords?: string[];
  openRound?: boolean;
  specialChallenge?: boolean;
}

function getDifficultyForMode(entry: IndexedWordEntry, mode: ActivityMode): Difficulty {
  return (
    entry.difficultyByMode?.[mode] ??
    entry.difficulty ??
    entry.difficultyByMode?.draw ??
    entry.difficultyByMode?.explain ??
    entry.difficultyByMode?.mime ??
    4
  );
}

export class JsonWordPackProvider implements IWordProviderStrategy {
  readonly meta: WordPackMetadata;
  private readonly entries: IndexedWordEntry[];

  constructor(pack: WordPackFile) {
    this.meta = {
      id: pack.id,
      nameHu: pack.nameHu,
      descriptionHu: pack.descriptionHu,
      wordCount: pack.entries.length,
    };
    this.entries = pack.entries.map((entry, idx) => ({
      id: `${pack.id}:${idx}`,
      word: entry.word,
      difficulty: entry.difficulty,
      difficultyByMode: entry.difficultyByMode,
      category: entry.category,
      modes: entry.modes,
      forbiddenWords: entry.forbiddenWords,
      openRound: entry.openRound,
      specialChallenge: entry.specialChallenge,
    }));
  }

  drawCard(
    difficulty: Difficulty,
    mode: ActivityMode,
    usedIds: Set<string>,
    rng: () => number,
    options?: { specialOnly?: boolean },
  ): WordCard | null {
    const modeMatches = (e: IndexedWordEntry) => !e.modes || e.modes.includes(mode);

    let pool: IndexedWordEntry[] = [];

    if (options?.specialOnly) {
      // 1. Dedicated S-labeled harder challenges (unused, mode-matched)
      pool = this.entries.filter(
        (e) => e.specialChallenge && modeMatches(e) && !usedIds.has(e.id),
      );
      // 2. Fallback to hardest difficulty-5 unused cards for this mode
      if (pool.length === 0) {
        pool = this.entries.filter(
          (e) =>
            getDifficultyForMode(e, mode) === 5 &&
            modeMatches(e) &&
            !usedIds.has(e.id),
        );
      }
      // 3. Exhausted -> allow reusing S-labeled challenges
      if (pool.length === 0) {
        pool = this.entries.filter((e) => e.specialChallenge && modeMatches(e));
      }
    }

    // Standard selection: 1. Exact difficulty for this mode + mode + unused
    if (pool.length === 0) {
      pool = this.entries.filter(
        (e) =>
          getDifficultyForMode(e, mode) === difficulty &&
          modeMatches(e) &&
          !usedIds.has(e.id),
      );
    }

    // 2. Any difficulty + mode + unused
    if (pool.length === 0) {
      pool = this.entries.filter((e) => modeMatches(e) && !usedIds.has(e.id));
    }

    // 3. Any unused in pack
    if (pool.length === 0) {
      pool = this.entries.filter((e) => !usedIds.has(e.id));
    }

    // 4. Exhausted pack -> allow reuse with matching difficulty for this mode
    if (pool.length === 0) {
      pool = this.entries.filter(
        (e) => getDifficultyForMode(e, mode) === difficulty && modeMatches(e),
      );
    }
    if (pool.length === 0) {
      pool = this.entries;
    }
    if (pool.length === 0) {
      return null;
    }

    const picked = pool[Math.floor(rng() * pool.length)];
    return {
      id: picked.id,
      word: picked.word,
      difficulty: getDifficultyForMode(picked, mode),
      category: picked.category,
      packId: this.meta.id,
      forbiddenWords: picked.forbiddenWords,
      isOpenRound: picked.openRound,
      isSpecialChallenge: Boolean(picked.specialChallenge || options?.specialOnly),
    };
  }
}

export function loadJsonWordPacksFromDirs(dirs: string[]): JsonWordPackProvider[] {
  const providersById = new Map<string, JsonWordPackProvider>();

  for (const dir of dirs) {
    if (!dir || !fs.existsSync(dir)) continue;

    const files = fs
      .readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .sort();

    for (const file of files) {
      const fullPath = path.join(dir, file);
      try {
        const raw = fs.readFileSync(fullPath, 'utf-8');
        const parsed = WordPackFileSchema.parse(JSON.parse(raw));
        providersById.set(parsed.id, new JsonWordPackProvider(parsed));
      } catch (err) {
        console.warn(`[WordPacks] Skipping invalid pack ${fullPath}:`, err);
      }
    }
  }

  return Array.from(providersById.values());
}

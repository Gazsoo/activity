import fs from 'node:fs';
import path from 'node:path';
import {
  WordPackFileSchema,
  type ActivityMode,
  type Difficulty,
  type WordCard,
  type WordPackFile,
  type WordPackMetadata,
} from '@activity/shared';
import type { IWordProviderStrategy } from '../strategies.js';

interface IndexedWordEntry {
  id: string;
  word: string;
  difficulty: Difficulty;
  category: string;
  modes?: ActivityMode[];
  forbiddenWords?: string[];
  openRound?: boolean;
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
      category: entry.category,
      modes: entry.modes,
      forbiddenWords: entry.forbiddenWords,
      openRound: entry.openRound,
    }));
  }

  drawCard(
    difficulty: Difficulty,
    mode: ActivityMode,
    usedIds: Set<string>,
    rng: () => number,
  ): WordCard | null {
    const modeMatches = (e: IndexedWordEntry) => !e.modes || e.modes.includes(mode);

    // 1. Exact difficulty + mode + unused
    let pool = this.entries.filter(
      (e) => e.difficulty === difficulty && modeMatches(e) && !usedIds.has(e.id),
    );

    // 2. Any difficulty + mode + unused
    if (pool.length === 0) {
      pool = this.entries.filter((e) => modeMatches(e) && !usedIds.has(e.id));
    }

    // 3. Any unused in pack
    if (pool.length === 0) {
      pool = this.entries.filter((e) => !usedIds.has(e.id));
    }

    // 4. Exhausted pack -> allow reuse with matching difficulty/mode
    if (pool.length === 0) {
      pool = this.entries.filter((e) => e.difficulty === difficulty && modeMatches(e));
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
      difficulty: picked.difficulty,
      category: picked.category,
      packId: this.meta.id,
      forbiddenWords: picked.forbiddenWords,
      isOpenRound: picked.openRound,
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

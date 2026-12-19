import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { WordPackEntrySchema, WordPackFileSchema } from '@activity/shared';
import { JsonWordPackProvider, loadJsonWordPacksFromDirs } from '../words/jsonPackProvider.js';
import { AbsurdComboWordProvider } from '../words/absurdComboProvider.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PACKS_DIR = path.resolve(__dirname, '../../../../../data/packs');

describe('Hungarian Word Packs & Providers', () => {
  it('loads and validates all JSON packs in data/packs against Zod schema', () => {
    const packs = loadJsonWordPacksFromDirs([PACKS_DIR]);
    const ids = packs.map((p) => p.meta.id);

    expect(ids).toContain('hard-classic');
    expect(ids).toContain('hungarian-idioms');

    for (const pack of packs) {
      expect(pack.meta.wordCount).toBeGreaterThanOrEqual(40);
      const used = new Set<string>();
      for (const diff of [3, 4, 5] as const) {
        const card = pack.drawCard(diff, 'draw', used, Math.random);
        expect(card).not.toBeNull();
        expect(card!.word.trim().length).toBeGreaterThan(1);
        used.add(card!.id);
      }
    }
  });

  it('draws unique cards until pack exhaustion and then cleanly allows reshuffle', () => {
    const packs = loadJsonWordPacksFromDirs([PACKS_DIR]);
    const idioms = packs.find((p) => p.meta.id === 'hungarian-idioms')!;
    const used = new Set<string>();

    for (let i = 0; i < idioms.meta.wordCount; i++) {
      const card = idioms.drawCard(4, 'explain', used, () => 0);
      expect(card).not.toBeNull();
      expect(used.has(card!.id)).toBe(false);
      used.add(card!.id);
    }

    // One more draw after exhaustion still succeeds cleanly
    const reused = idioms.drawCard(4, 'explain', used, () => 0);
    expect(reused).not.toBeNull();
  });

  it('AbsurdComboWordProvider generates non-empty Hungarian combos across all tiers', () => {
    const provider = new AbsurdComboWordProvider();
    const used = new Set<string>();

    const easy = provider.drawCard(3, 'draw', used, () => 0.1);
    const medium = provider.drawCard(4, 'mime', used, () => 0.2);
    const hard = provider.drawCard(5, 'explain', used, () => 0.3);

    expect(easy.word.split(' ').length).toBeGreaterThanOrEqual(2);
    expect(medium.word.split(' ').length).toBeGreaterThanOrEqual(2);
    expect(hard.word.split(' ').length).toBeGreaterThanOrEqual(4); // includes location twist
  });

  it('selects and reports cards based on per-mode difficultyByMode ratings', () => {
    const pack = WordPackFileSchema.parse({
      id: 'per-mode-test',
      nameHu: 'Teszt',
      descriptionHu: 'Módonkénti nehézség teszt',
      entries: [
        {
          word: 'infláció',
          difficultyByMode: { draw: 3, explain: 4, mime: 5 },
          category: 'Társadalom',
        },
        {
          word: 'csuklás',
          difficultyByMode: { draw: 5, explain: 4, mime: 3 },
          category: 'Hétköznapi',
        },
      ],
    });
    const provider = new JsonWordPackProvider(pack);

    const easyDraw = provider.drawCard(3, 'draw', new Set(), () => 0);
    expect(easyDraw?.word).toBe('infláció');
    expect(easyDraw?.difficulty).toBe(3);

    const hardDraw = provider.drawCard(5, 'draw', new Set(), () => 0);
    expect(hardDraw?.word).toBe('csuklás');
    expect(hardDraw?.difficulty).toBe(5);

    const easyMime = provider.drawCard(3, 'mime', new Set(), () => 0);
    expect(easyMime?.word).toBe('csuklás');
    expect(easyMime?.difficulty).toBe(3);

    const hardMime = provider.drawCard(5, 'mime', new Set(), () => 0);
    expect(hardMime?.word).toBe('infláció');
    expect(hardMime?.difficulty).toBe(5);

    // specialOnly fallback uses difficulty-5 cards for the requested mode
    const specialForMime = provider.drawCard(5, 'mime', new Set(), () => 0, {
      specialOnly: true,
    });
    expect(specialForMime?.word).toBe('infláció');
    expect(specialForMime?.difficulty).toBe(5);
  });

  it('supports legacy difficulty field, partial overrides, and validates complete coverage', () => {
    // Legacy single difficulty still valid
    const legacy = WordPackFileSchema.parse({
      id: 'legacy-test',
      nameHu: 'Régi',
      descriptionHu: 'Visszafelé kompatibilitás',
      entries: [
        {
          word: 'teszt',
          difficulty: 4,
          difficultyByMode: { mime: 5 },
          category: 'Teszt',
        },
      ],
    });
    const provider = new JsonWordPackProvider(legacy);
    expect(provider.drawCard(4, 'draw', new Set(), () => 0)?.difficulty).toBe(4);
    expect(provider.drawCard(5, 'mime', new Set(), () => 0)?.difficulty).toBe(5);

    // Missing mode rating without fallback difficulty is rejected
    const missingMode = WordPackEntrySchema.safeParse({
      word: 'hiányos',
      difficultyByMode: { draw: 3, explain: 4 },
      category: 'Teszt',
    });
    expect(missingMode.success).toBe(false);

    // Mode-restricted entry only requires ratings for its allowed modes
    const restricted = WordPackEntrySchema.safeParse({
      word: 'csak-rajz',
      modes: ['draw'],
      difficultyByMode: { draw: 3 },
      category: 'Teszt',
    });
    expect(restricted.success).toBe(true);
  });
});

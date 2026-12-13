import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadJsonWordPacksFromDirs } from '../words/jsonPackProvider.js';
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
});

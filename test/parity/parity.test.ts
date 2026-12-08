import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'bun:test';
import { behaviours } from './behaviours.ts';
import { cases } from './cases.ts';
import { evaluate, jarvisCopy, runCase, type Target } from './harness.ts';

const target: Target = process.env.PARITY_TARGET === 'rig' ? 'rig' : 'jarvis';

describe(`parity (${target})`, () => {
    for (const c of cases) {
        const side =
            target === 'jarvis'
                ? c.kind === 'hook'
                    ? true
                    : c.jarvis
                : c.kind === 'hook'
                  ? true
                  : c.rig;
        const name = `${c.id} [${c.covers.join(',') || 'rig only'}] ${c.title}`;
        if (side !== true && !Array.isArray(side)) {
            test.skip(`${name} (skipped: ${side.skip})`, () => {});
            continue;
        }
        test(name, () => {
            const failures = evaluate(c, target, runCase(c, target));
            if (failures.length > 0)
                throw new Error(`${c.id} failed:\n${failures.join('\n')}`);
        });
    }
});

describe('parity table', () => {
    test("every behaviour that isn't manual has a case", () => {
        const covered = new Set(cases.flatMap((c) => c.covers));
        const missing = behaviours
            .filter((b) => !b.manual && !covered.has(b.id))
            .map((b) => b.id);
        expect(missing).toEqual([]);
    });

    test('every case covers known behaviours, and ids are unique', () => {
        const known = new Set(behaviours.map((b) => b.id));
        const unknown = cases
            .flatMap((c) => c.covers)
            .filter((id) => !known.has(id));
        expect(unknown).toEqual([]);
        expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    });

    test('test/parity/jarvis.zsh is the stored copy (dotfiles ff4c45e)', () => {
        const sha = createHash('sha256')
            .update(readFileSync(jarvisCopy))
            .digest('hex');
        expect(sha).toBe(
            '4f943ffadce57c9b06bb01480f40cddc656f1e00f8b4eae9ecb9161fa31dc1ee',
        );
    });
});

import { describe, expect, test } from 'bun:test';
import { cases } from './parity/cases.ts';
import { evaluate, runCase } from './parity/harness.ts';

const hookCases = cases.flatMap((c) => (c.kind === 'hook' ? [c] : []));

describe('shell-init parity (rig)', () => {
    test('selects exactly 3 cases', () => {
        expect(hookCases).toHaveLength(3);
    });
    for (const c of hookCases) {
        test(`${c.id} [${c.covers.join(',') || 'rig only'}] ${c.title}`, () => {
            const failures = evaluate(c, 'rig', runCase(c, 'rig'));
            if (failures.length > 0) {
                throw new Error(`${c.id} failed:\n${failures.join('\n')}`);
            }
        });
    }
});

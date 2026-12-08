import { describe, expect, test } from 'bun:test';
import { cases } from './parity/cases.ts';
import { evaluate, runCase } from './parity/harness.ts';

const connectCases = cases.flatMap((c) =>
    c.kind === 'hook' || !Array.isArray(c.rig) || c.rig[0] !== 'connect'
        ? []
        : [c],
);

describe('connect parity (rig)', () => {
    test('selects exactly 34 cases', () => {
        expect(connectCases).toHaveLength(34);
    });
    for (const c of connectCases) {
        test(`${c.id} [${c.covers.join(',') || 'rig only'}] ${c.title}`, () => {
            const failures = evaluate(c, 'rig', runCase(c, 'rig'));
            if (failures.length > 0) {
                throw new Error(`${c.id} failed:\n${failures.join('\n')}`);
            }
        });
    }
});

import { describe, test } from 'bun:test';
import { cloneCases } from './cases.ts';
import { evaluate, runCase } from './harness.ts';

describe('rig clone', () => {
    for (const c of cloneCases) {
        test(c.title, () => {
            const failures = evaluate(c, runCase(c));
            if (failures.length > 0) {
                throw new Error(failures.join('\n'));
            }
        });
    }
});

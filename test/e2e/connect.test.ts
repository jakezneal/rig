import { describe, test } from 'bun:test';
import { connectCases } from './cases.ts';
import { evaluate, runCase } from './harness.ts';

describe('rig connect', () => {
    for (const c of connectCases) {
        test(c.title, () => {
            const failures = evaluate(c, runCase(c));
            if (failures.length > 0) {
                throw new Error(failures.join('\n'));
            }
        });
    }
});

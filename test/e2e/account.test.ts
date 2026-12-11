import { describe, test } from 'bun:test';
import { accountCases } from './cases.ts';
import { evaluate, runCase } from './harness.ts';

describe('rig account', () => {
    for (const c of accountCases) {
        test(c.title, () => {
            const failures = evaluate(c, runCase(c));
            if (failures.length > 0) {
                throw new Error(failures.join('\n'));
            }
        });
    }
});

import { describe, test } from 'bun:test';
import { codeCases } from './cases.ts';
import { evaluate, runCase } from './harness.ts';

describe('rig code', () => {
    for (const c of codeCases) {
        test(c.title, () => {
            const failures = evaluate(c, runCase(c));
            if (failures.length > 0) {
                throw new Error(failures.join('\n'));
            }
        });
    }
});

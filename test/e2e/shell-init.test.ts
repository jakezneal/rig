import { describe, test } from 'bun:test';
import { hookCases } from './cases.ts';
import { evaluate, runCase } from './harness.ts';

describe('rig shell-init zsh', () => {
    for (const c of hookCases) {
        test(c.title, () => {
            const failures = evaluate(c, runCase(c));
            if (failures.length > 0) {
                throw new Error(failures.join('\n'));
            }
        });
    }
});

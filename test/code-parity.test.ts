import { describe, expect, test } from 'bun:test';
import { cases } from './parity/cases.ts';
import { evaluate, runCase, type ConnectCase } from './parity/harness.ts';

const codeCases = cases.flatMap((c) =>
    c.kind === 'hook' || !Array.isArray(c.rig) || c.rig[0] !== 'code'
        ? []
        : [c],
);

const check = (c: ConnectCase) => {
    const failures = evaluate(c, 'rig', runCase(c, 'rig'));
    if (failures.length > 0) {
        throw new Error(`${c.id} failed:\n${failures.join('\n')}`);
    }
};

describe('code parity (rig)', () => {
    test('selects exactly 7 cases', () => {
        expect(codeCases.map((c) => c.id).sort()).toEqual([
            'P02',
            'P09',
            'P10',
            'P18',
            'P19',
            'P20',
            'P42',
        ]);
    });
    for (const c of codeCases) {
        test(`${c.id} [${c.covers.join(',') || 'rig only'}] ${c.title}`, () => {
            check(c);
        });
    }
});

describe('code (rig only)', () => {
    test('a missing folder on the host fails after the ssh lookup, with no code call', () => {
        check({
            kind: 'run',
            id: 'C1',
            covers: [],
            title: 'rig only: missing folder on the host',
            jarvis: { skip: 'rig only: jarvis never checks the folder' },
            rig: ['code', 'jarvis', 'personal', 'nope'],
            setup: {
                remoteDirs: ['Code/personal/dotfiles'],
                accounts: ['personal'],
            },
            expect: {
                exitCode: 1,
                outputIncludes: [
                    'not found',
                    '<REMOTE_HOME>/Code/personal/nope',
                ],
                calls: [{ program: 'ssh', argsPrefix: [] }],
            },
        });
    });
});

import { describe, expect, test } from 'bun:test';
import { evaluate, runConnectCase, type RunCase } from './harness.ts';

describe('e2e harness', () => {
    test("a case's env can't override the sandbox's variables", () => {
        const result = runConnectCase({
            title: 'env override',
            args: [
                'clone',
                'jarvis',
                'personal',
                'git@github.com:me/dotfiles.git',
            ],
            setup: {
                remoteDirs: ['Code/personal'],
                env: { FAKE_LOG: '/nonexistent/calls.log' },
            },
            expect: { exitCode: 0 },
        });
        expect(result.exitCode).toBe(0);
        expect(result.calls.map((c) => c.program)).toEqual(['ssh', 'git']);
    });

    test('expect.paths reports a path that is missing or one that is still there', () => {
        const c: RunCase = {
            title: 'paths',
            args: ['account', 'list'],
            setup: { localDirs: ['kept'] },
            expect: {
                exitCode: 0,
                paths: {
                    exists: ['<LOCAL_HOME>/kept', '<LOCAL_HOME>/never'],
                    missing: ['<LOCAL_HOME>/kept', '<REMOTE_HOME>/never'],
                },
            },
        };
        const result = runConnectCase(c);
        const local = result.homes.local;
        expect(evaluate(c, result).slice(0, 2)).toEqual([
            `path should exist: ${local}/never`,
            `path should be missing: ${local}/kept`,
        ]);
    });
});

import { describe, expect, test } from 'bun:test';
import { runConnectCase } from './harness.ts';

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
});

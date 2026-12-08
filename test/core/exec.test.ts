import { describe, expect, test } from 'bun:test';
import { findProgram, runInherit } from '../../src/core/exec.ts';

describe('exec', () => {
    test('findProgram finds sh and not a made-up program', () => {
        expect(findProgram('sh')).toBeTruthy();
        expect(findProgram('rig-no-such-program-xyz')).toBeNull();
    });
    test('runInherit returns the exit code', async () => {
        expect(await runInherit(['sh', '-c', 'exit 3'])).toBe(3);
    });
    test('runInherit returns 128 plus the signal number', async () => {
        expect(await runInherit(['sh', '-c', 'kill -TERM $$'])).toBe(143);
    });
    test('SIGINT handlers are removed afterwards', async () => {
        const before = process.listenerCount('SIGINT');
        await runInherit(['sh', '-c', 'exit 0']);
        expect(process.listenerCount('SIGINT')).toBe(before);
        expect(process.listenerCount('SIGQUIT')).toBe(0);
    });
});

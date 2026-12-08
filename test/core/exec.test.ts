import { describe, expect, test } from 'bun:test';
import { findProgram, runCapture, runInherit } from '../../src/core/exec.ts';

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
    test('runCapture returns the exit code and stdout', async () => {
        expect(
            await runCapture(['sh', '-c', 'printf "a\\nb\\n"; exit 3']),
        ).toEqual({ exitCode: 3, stdout: 'a\nb\n' });
    });
    test('runCapture returns 128 plus the signal number', async () => {
        expect(await runCapture(['sh', '-c', 'kill -TERM $$'])).toEqual({
            exitCode: 143,
            stdout: '',
        });
    });
    test('runCapture kills a child that outlives timeoutMs', async () => {
        const started = Date.now();
        const result = await runCapture(['sh', '-c', 'exec sleep 5'], {
            timeoutMs: 200,
        });
        expect(Date.now() - started).toBeLessThan(3000);
        expect(result.exitCode).not.toBe(0);
        expect(result.stdout).toBe('');
    });
    test('runCapture leaves a child that finishes in time alone', async () => {
        expect(
            await runCapture(['sh', '-c', 'echo ok'], { timeoutMs: 5000 }),
        ).toEqual({ exitCode: 0, stdout: 'ok\n' });
    });
    test('runCapture with quiet discards the child stderr', async () => {
        const script = `
            const { runCapture } = await import(${JSON.stringify(
                new URL('../../src/core/exec.ts', import.meta.url).pathname,
            )});
            const r = await runCapture(['sh', '-c', 'echo out; echo noisy >&2'], { quiet: true });
            process.stdout.write(JSON.stringify(r));
        `;
        const proc = Bun.spawnSync({
            cmd: [process.execPath, '-e', script],
            stdout: 'pipe',
            stderr: 'pipe',
        });
        expect(proc.stderr.toString()).toBe('');
        expect(JSON.parse(proc.stdout.toString())).toEqual({
            exitCode: 0,
            stdout: 'out\n',
        });
    });
    test('runCapture installs no signal handlers', async () => {
        const before = process.listenerCount('SIGINT');
        const pending = runCapture(['sh', '-c', 'exit 0']);
        expect(process.listenerCount('SIGINT')).toBe(before);
        await pending;
    });
});

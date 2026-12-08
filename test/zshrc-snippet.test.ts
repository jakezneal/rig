import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    utimesSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, test } from 'bun:test';

const root = resolve(import.meta.dir, '..');

// The README's single zsh block is the contract: this test runs it as written.
const readme = readFileSync(join(root, 'README.md'), 'utf8');
const blocks = [...readme.matchAll(/^```zsh\n([\s\S]*?)^```$/gm)];
const snippet = blocks[0]?.[1] ?? '';

const roots: string[] = [];
afterEach(() => {
    for (const r of roots.splice(0)) {
        rmSync(r, { recursive: true, force: true });
    }
});

type FakeMode = 'ok' | 'fail' | 'empty' | 'real';

const sandbox = (opts: { rig?: boolean; mode?: FakeMode } = {}) => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'rig-snippet-')));
    roots.push(dir);
    const home = join(dir, 'home');
    const bin = join(dir, 'bin');
    mkdirSync(join(home, 'work/sub'), { recursive: true });
    mkdirSync(bin);
    const log = join(dir, 'rig.log');
    const rig = join(bin, 'rig');
    if (opts.rig !== false) {
        writeFileSync(
            rig,
            [
                '#!/bin/sh',
                'if [ "$FAKE_MODE" = real ]; then',
                `    exec "${process.execPath}" "${join(root, 'index.ts')}" "$@"`,
                'fi',
                'echo "$*" >> "$RIG_LOG"',
                'case "$FAKE_MODE" in fail) exit 1;; empty) exit 0;; esac',
                `echo "_rig_loaded=\\$((\\\${_rig_loaded:-0} + 1))"`,
                '',
            ].join('\n'),
        );
        chmodSync(rig, 0o755);
    }
    const file = join(dir, 'snippet.zsh');
    writeFileSync(file, snippet);
    const cache = join(home, '.cache/rig-init.zsh');
    return { dir, home, bin, log, rig, file, cache, mode: opts.mode ?? 'ok' };
};

const loadedCount = 'print "loaded=$' + '{_rig_loaded:-0}"';

const run = (
    sb: ReturnType<typeof sandbox>,
    opts: {
        path?: string;
        script?: string;
        env?: Record<string, string>;
        mode?: FakeMode;
    } = {},
) => {
    const proc = Bun.spawnSync({
        cmd: [
            '/bin/zsh',
            '-f',
            '-i',
            '-c',
            `source "$SNIPPET"; ${opts.script ?? loadedCount}`,
        ],
        env: {
            HOME: sb.home,
            PATH: opts.path ?? `${sb.bin}:/usr/bin:/bin`,
            SNIPPET: sb.file,
            RIG_LOG: sb.log,
            FAKE_MODE: opts.mode ?? sb.mode,
            ...opts.env,
        },
        cwd: join(sb.home, 'work'),
        stdout: 'pipe',
        stderr: 'pipe',
    });
    return {
        exitCode: proc.exitCode,
        stdout: proc.stdout.toString(),
        stderr: proc.stderr.toString(),
    };
};

const calls = (sb: ReturnType<typeof sandbox>) =>
    existsSync(sb.log)
        ? readFileSync(sb.log, 'utf8').trimEnd().split('\n')
        : [];

const longAgo = (path: string) => utimesSync(path, 1_000_000, 1_000_000);

describe('README snippet', () => {
    test('the README has exactly one zsh block', () => {
        expect(blocks).toHaveLength(1);
        expect(snippet).toContain('rig shell-init zsh');
    });

    test('S1: with no rig on PATH nothing happens', () => {
        const sb = sandbox({ rig: false });
        const r = run(sb);
        expect(r.exitCode).toBe(0);
        expect(r.stderr).toBe('');
        expect(r.stdout).toBe('loaded=0\n');
        expect(existsSync(sb.cache)).toBe(false);
        expect(existsSync(join(sb.home, '.cache'))).toBe(false);
    });

    test('S2: the first start generates the cache once and sources it', () => {
        const sb = sandbox();
        const r = run(sb);
        expect(r.stderr).toBe('');
        expect(r.stdout).toBe('loaded=1\n');
        expect(calls(sb)).toEqual(['shell-init zsh']);
        expect(readFileSync(sb.cache, 'utf8')).toContain('_rig_loaded=');
        expect(readdirSync(join(sb.home, '.cache'))).toEqual(['rig-init.zsh']);
    });

    test('S3: the second start does not call rig and still sources the cache', () => {
        const sb = sandbox();
        run(sb);
        const r = run(sb);
        expect(r.stdout).toBe('loaded=1\n');
        expect(calls(sb)).toHaveLength(1);
    });

    test('S4: a rig newer than the cache regenerates it', () => {
        const sb = sandbox();
        run(sb);
        longAgo(sb.cache);
        const r = run(sb);
        expect(r.stderr).toBe('');
        expect(calls(sb)).toHaveLength(2);
        expect(r.stdout).toBe('loaded=1\n');
    });

    for (const mode of ['fail', 'empty'] as const) {
        test(`S5: rig that ${mode === 'fail' ? 'exits 1' : 'prints nothing'} leaves no cache and no tmp file`, () => {
            const sb = sandbox({ mode });
            const r = run(sb);
            expect(r.exitCode).toBe(0);
            expect(r.stdout).toBe('loaded=0\n');
            expect(existsSync(sb.cache)).toBe(false);
            expect(existsSync(`${sb.cache}.tmp`)).toBe(false);
        });
    }

    test('S6: a failing rig keeps and sources an older good cache', () => {
        const sb = sandbox();
        run(sb);
        const before = readFileSync(sb.cache, 'utf8');
        longAgo(sb.cache);
        const r = run(sb, { mode: 'fail' });
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toBe('loaded=1\n');
        expect(readFileSync(sb.cache, 'utf8')).toBe(before);
        expect(existsSync(`${sb.cache}.tmp`)).toBe(false);
    });

    test('S7: XDG_CACHE_HOME is respected', () => {
        const sb = sandbox();
        const xdg = join(sb.dir, 'xdg');
        const r = run(sb, { env: { XDG_CACHE_HOME: xdg } });
        expect(r.stdout).toBe('loaded=1\n');
        expect(existsSync(join(xdg, 'rig-init.zsh'))).toBe(true);
        expect(existsSync(sb.cache)).toBe(false);
    });

    test('S8: a warm start launches no program', () => {
        const sb = sandbox();
        run(sb);
        rmSync(sb.log);
        // Only the fake rig's folder on PATH: no mkdir, mv or rm to run
        const r = run(sb, { path: sb.bin });
        expect(r.stderr).toBe('');
        expect(r.stdout).toBe('loaded=1\n');
        expect(existsSync(sb.log)).toBe(false);
    });

    test('S9: end to end with the real rig, cd in a session writes the state file', () => {
        const sb = sandbox({ mode: 'real' });
        const r = run(sb, {
            script: 'cd sub; exec /usr/bin/true',
            env: { RIG_SESSION: 'personal/dotfiles' },
        });
        expect(r.stderr).toBe('');
        const state = join(sb.home, '.local/state/rig/personal:dotfiles');
        expect(readFileSync(state, 'utf8')).toBe(`${sb.home}/work/sub\n`);
        expect(readFileSync(sb.cache, 'utf8')).toContain('_rig_save_dir');
    });
});

import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'bun:test';
import {
    ATTACH_SCRIPT,
    MOSH_SERVER_OPTION,
    moshArgs,
    SESSION_VAR,
    STATE_FOLDER,
} from '../../src/core/remote-script.ts';
import { resolveTarget, type Target } from '../../src/core/target.ts';

const shells = ['/bin/sh', '/bin/dash'].filter((s) => existsSync(s));
const roots: string[] = [];
afterEach(() => {
    for (const r of roots.splice(0)) {
        rmSync(r, { recursive: true, force: true });
    }
});

const sandbox = (opts: { tmux?: boolean } = {}) => {
    const root = mkdtempSync(join(tmpdir(), 'rig-script-'));
    roots.push(root);
    const home = join(root, 'home');
    const bin = join(root, 'bin');
    mkdirSync(home);
    mkdirSync(bin);
    const log = join(root, 'tmux.log');
    if (opts.tmux !== false) {
        const tmux = join(bin, 'tmux');
        writeFileSync(
            tmux,
            `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > "${log}"\n`,
        );
        chmodSync(tmux, 0o755);
    }
    return { root, home, bin, log };
};

const run = (
    shell: string,
    sb: ReturnType<typeof sandbox>,
    args: string[],
    env: Record<string, string> = {},
) => {
    const proc = Bun.spawnSync({
        cmd: [shell, '-c', ATTACH_SCRIPT, ...args],
        env: { HOME: sb.home, PATH: `${sb.bin}:/usr/bin:/bin`, ...env },
        stdin: Buffer.from('\n'),
        stdout: 'pipe',
        stderr: 'pipe',
    });
    return {
        exitCode: proc.exitCode,
        stderr: proc.stderr.toString(),
        tmux: existsSync(sb.log)
            ? readFileSync(sb.log, 'utf8').trimEnd().split('\n')
            : null,
    };
};

const args = () => ['myhost', 'Code/c/r', 'c', 'c/r', 'c:r'];

const ready = (sb: ReturnType<typeof sandbox>) => {
    mkdirSync(join(sb.home, 'Code/c/r/sub'), { recursive: true });
    mkdirSync(join(sb.home, '.claude/accounts/c'), { recursive: true });
};

describe('ATTACH_SCRIPT', () => {
    test('has no single quote or double backslash', () => {
        expect(ATTACH_SCRIPT).not.toContain("'");
        expect(ATTACH_SCRIPT).not.toContain('\\\\');
    });
    test('constants', () => {
        expect(SESSION_VAR).toBe('RIG_SESSION');
        expect(STATE_FOLDER).toBe('rig');
    });

    for (const shell of shells) {
        describe(shell, () => {
            test('missing folder fails first, naming the path and host', () => {
                const sb = sandbox();
                const r = run(shell, sb, args());
                expect(r.exitCode).toBe(1);
                expect(r.stderr).toContain(`${sb.home}/Code/c/r`);
                expect(r.stderr).toContain('myhost');
                expect(r.stderr).toContain('Press Enter to close...');
                expect(r.tmux).toBeNull();
            });
            test('missing account fails second', () => {
                const sb = sandbox();
                mkdirSync(join(sb.home, 'Code/c/r'), { recursive: true });
                const r = run(shell, sb, args());
                expect(r.exitCode).toBe(1);
                expect(r.stderr).toContain(`${sb.home}/.claude/accounts/c`);
                expect(r.stderr).toContain('myhost');
                expect(r.stderr).toContain('Press Enter to close...');
            });
            test('missing tmux fails third', () => {
                const sb = sandbox({ tmux: false });
                ready(sb);
                const r = run(shell, sb, args(), { PATH: '/usr/bin:/bin' });
                expect(r.exitCode).toBe(1);
                expect(r.stderr).toContain('tmux');
                expect(r.stderr).toContain('myhost');
                expect(r.stderr).toContain('Press Enter to close...');
            });
            test('attaches with the exact tmux call', () => {
                const sb = sandbox();
                ready(sb);
                const r = run(shell, sb, args());
                expect(r.exitCode).toBe(0);
                expect(r.tmux).toEqual([
                    'new-session',
                    '-A',
                    '-s',
                    'c/r',
                    '-c',
                    `${sb.home}/Code/c/r`,
                    '-e',
                    `CLAUDE_CONFIG_DIR=${sb.home}/.claude/accounts/c`,
                    '-e',
                    'RIG_SESSION=c/r',
                ]);
            });
            test('uses the state file when it names an existing folder', () => {
                const sb = sandbox();
                ready(sb);
                mkdirSync(join(sb.home, '.local/state/rig'), {
                    recursive: true,
                });
                writeFileSync(
                    join(sb.home, '.local/state/rig/c:r'),
                    `${sb.home}/Code/c/r/sub\n`,
                );
                expect(run(shell, sb, args()).tmux?.[5]).toBe(
                    `${sb.home}/Code/c/r/sub`,
                );
            });
            test('falls back when the saved folder is missing', () => {
                const sb = sandbox();
                ready(sb);
                mkdirSync(join(sb.home, '.local/state/rig'), {
                    recursive: true,
                });
                writeFileSync(
                    join(sb.home, '.local/state/rig/c:r'),
                    `${sb.home}/gone\n`,
                );
                expect(run(shell, sb, args()).tmux?.[5]).toBe(
                    `${sb.home}/Code/c/r`,
                );
            });
            test('respects XDG_STATE_HOME', () => {
                const sb = sandbox();
                ready(sb);
                const xdg = join(sb.root, 'xdg');
                mkdirSync(join(xdg, 'rig'), { recursive: true });
                writeFileSync(
                    join(xdg, 'rig/c:r'),
                    `${sb.home}/Code/c/r/sub\n`,
                );
                const r = run(shell, sb, args(), { XDG_STATE_HOME: xdg });
                expect(r.tmux?.[5]).toBe(`${sb.home}/Code/c/r/sub`);
            });
            test('an argument is never evaluated', () => {
                const sb = sandbox();
                const marker = join(sb.root, 'pwned');
                const inj = `$(touch ${marker})`;
                for (let i = 0; i < 5; i++) {
                    const a = args();
                    a[i] = inj;
                    run(shell, sb, a);
                }
                // with everything present, so the script reaches tmux
                ready(sb);
                run(shell, sb, ['myhost', 'Code/c/r', 'c', inj, inj]);
                expect(existsSync(marker)).toBe(false);
            });
        });
    }
});

describe('moshArgs', () => {
    test('bare host', () => {
        expect(moshArgs('h')).toEqual([MOSH_SERVER_OPTION, 'h']);
        expect(MOSH_SERVER_OPTION).toBe(
            '--server=env PATH=/usr/local/bin:/opt/homebrew/bin:$PATH mosh-server',
        );
    });
    test('with a target', () => {
        const t = resolveTarget({ client: 'c', repo: 'my.repo' }) as Target;
        expect(moshArgs('h', t)).toEqual([
            MOSH_SERVER_OPTION,
            'h',
            '--',
            'sh',
            '-c',
            ATTACH_SCRIPT,
            'h',
            'Code/c/my.repo',
            'c',
            'c/my_repo',
            'c:my_repo',
        ]);
    });
});

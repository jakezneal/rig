import {
    chmodSync,
    existsSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    statSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'bun:test';
import {
    ACCOUNT_ADD_SCRIPT,
    ACCOUNT_DELETE_SCRIPT,
    ACCOUNT_LIST_SCRIPT,
    ACCOUNT_LOGIN_SCRIPT,
    ATTACH_SCRIPT,
    CLAUDE_SCRIPT,
    CLONE_SCRIPT,
    FOLDER_SCRIPT,
    localAccountArgs,
    MOSH_SERVER_OPTION,
    moshArgs,
    SESSION_VAR,
    shQuote,
    sshAccountArgs,
    sshCloneArgs,
    sshFolderArgs,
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

describe('ATTACH_SCRIPT is unchanged', () => {
    test('nine lines, ending with the tmux attach', () => {
        const lines = ATTACH_SCRIPT.split('\n');
        expect(lines).toHaveLength(9);
        expect(lines.at(-1)).toBe(
            'exec tmux new-session -A -s "$session" -c "$dir" -e "CLAUDE_CONFIG_DIR=$account" -e "RIG_SESSION=$session"',
        );
    });
    test('moshArgs with no script still sends ATTACH_SCRIPT', () => {
        const t = resolveTarget({ client: 'c' }) as Target;
        expect(moshArgs('h', t)[5]).toBe(ATTACH_SCRIPT);
    });
});

describe('FOLDER_SCRIPT', () => {
    test('is one line with no single quote or double backslash', () => {
        expect(FOLDER_SCRIPT).not.toContain("'");
        expect(FOLDER_SCRIPT).not.toContain('\\\\');
        expect(FOLDER_SCRIPT).not.toContain('\n');
    });

    const runFolder = (cmd: string[], home: string) => {
        const proc = Bun.spawnSync({
            cmd,
            env: { HOME: home, PATH: '/usr/bin:/bin' },
            stdin: 'ignore',
            stdout: 'pipe',
            stderr: 'pipe',
        });
        return {
            exitCode: proc.exitCode,
            stdout: proc.stdout.toString(),
            stderr: proc.stderr.toString(),
        };
    };

    for (const shell of shells) {
        describe(shell, () => {
            test('prints $HOME/<dir> when the folder exists', () => {
                const sb = sandbox();
                mkdirSync(join(sb.home, 'Code/c/r'), { recursive: true });
                const r = runFolder(
                    [shell, '-c', FOLDER_SCRIPT, 'myhost', 'Code/c/r'],
                    sb.home,
                );
                expect(r).toEqual({
                    exitCode: 0,
                    stdout: `${sb.home}/Code/c/r\n`,
                    stderr: '',
                });
            });
            test('fails with the path and host when the folder is missing', () => {
                const sb = sandbox();
                const r = runFolder(
                    [shell, '-c', FOLDER_SCRIPT, 'myhost', 'Code/c/nope'],
                    sb.home,
                );
                expect(r.exitCode).toBe(1);
                expect(r.stdout).toBe('');
                expect(r.stderr).toBe(
                    `⚠️ Folder ${sb.home}/Code/c/nope not found on myhost\n`,
                );
            });
            test('an argument is never evaluated', () => {
                const sb = sandbox();
                const marker = join(sb.root, 'pwned');
                const inj = `$(touch ${marker})`;
                runFolder([shell, '-c', FOLDER_SCRIPT, inj, 'x'], sb.home);
                runFolder([shell, '-c', FOLDER_SCRIPT, 'h', inj], sb.home);
                expect(existsSync(marker)).toBe(false);
            });
        });
    }

    // ssh joins its arguments with spaces and the host's login shell parses the result
    const loginShells = ['/bin/sh', '/bin/bash', '/bin/zsh'].filter((s) =>
        existsSync(s),
    );
    for (const shell of loginShells) {
        describe(`sshFolderArgs under ${shell}`, () => {
            const remote = (host: string, dir: string) => {
                const a = sshFolderArgs(host, dir);
                expect(a.slice(0, 2)).toEqual(['-T', host]);
                expect(a).toHaveLength(3);
                return a[2] as string;
            };
            test('prints the path when the folder exists', () => {
                const sb = sandbox();
                mkdirSync(join(sb.home, 'Code/c/r.v2'), { recursive: true });
                const r = runFolder(
                    [shell, '-c', remote('myhost', 'Code/c/r.v2')],
                    sb.home,
                );
                expect(r).toEqual({
                    exitCode: 0,
                    stdout: `${sb.home}/Code/c/r.v2\n`,
                    stderr: '',
                });
            });
            test('fails when the folder is missing', () => {
                const sb = sandbox();
                const r = runFolder(
                    [shell, '-c', remote('user@myhost', 'Code/c/nope')],
                    sb.home,
                );
                expect(r.exitCode).toBe(1);
                expect(r.stdout).toBe('');
                expect(r.stderr).toBe(
                    `⚠️ Folder ${sb.home}/Code/c/nope not found on user@myhost\n`,
                );
            });
            test('an argument is never evaluated', () => {
                const sb = sandbox();
                const marker = join(sb.root, 'pwned');
                const inj = `$(touch ${marker})`;
                runFolder([shell, '-c', remote('h', inj)], sb.home);
                runFolder([shell, '-c', remote(inj, 'x')], sb.home);
                expect(existsSync(marker)).toBe(false);
            });
        });
    }
});

describe('shQuote', () => {
    test('wraps in single quotes', () => {
        expect(shQuote('a b')).toBe("'a b'");
        expect(shQuote('')).toBe("''");
    });
    test('survives a single quote', () => {
        const value = 'it\'s $(x) `y` \\ "z"';
        expect(shQuote("a'b")).toBe("'a'\\''b'");
        const proc = Bun.spawnSync({
            cmd: ['/bin/sh', '-c', `printf %s ${shQuote(value)}`],
            stdout: 'pipe',
        });
        expect(proc.stdout.toString()).toBe(value);
    });
});

describe('CLAUDE_SCRIPT', () => {
    test('has no single quote or double backslash', () => {
        expect(CLAUDE_SCRIPT).not.toContain("'");
        expect(CLAUDE_SCRIPT).not.toContain('\\\\');
    });
    test('shares ATTACH_SCRIPT up to and including the state-file line', () => {
        const attach = ATTACH_SCRIPT.split('\n');
        const claude = CLAUDE_SCRIPT.split('\n');
        expect(attach[7]).toStartWith('if [ -r "$state" ]');
        expect(claude.slice(0, 8)).toEqual(attach.slice(0, 8));
    });

    /** A sandbox whose tmux fake appends one line per call and fakes has-session. */
    const claudeSandbox = (
        opts: { tmux?: boolean; claude?: 'bin' | 'local' | false } = {},
    ) => {
        const sb = sandbox({ tmux: false });
        if (opts.tmux !== false) {
            const tmux = join(sb.bin, 'tmux');
            writeFileSync(
                tmux,
                `#!/bin/sh\n{ for a in "$@"; do printf '%s\\037' "$a"; done; printf '\\n'; } >> "${sb.log}"\n[ "$1" = has-session ] && exit "\${FAKE_HAS_SESSION:-1}"\nexit 0\n`,
            );
            chmodSync(tmux, 0o755);
        }
        const where = opts.claude ?? 'bin';
        let claude: string | null = null;
        if (where !== false) {
            const dir = where === 'bin' ? sb.bin : join(sb.home, '.local/bin');
            mkdirSync(dir, { recursive: true });
            claude = join(dir, 'claude');
            writeFileSync(claude, '#!/bin/sh\nexit 0\n');
            chmodSync(claude, 0o755);
        }
        return { ...sb, claude };
    };

    const runClaude = (
        shell: string,
        sb: ReturnType<typeof claudeSandbox>,
        a: string[],
        env: Record<string, string> = {},
    ) => {
        const proc = Bun.spawnSync({
            cmd: [shell, '-c', CLAUDE_SCRIPT, ...a],
            env: { HOME: sb.home, PATH: `${sb.bin}:/usr/bin:/bin`, ...env },
            stdin: Buffer.from('\n'),
            stdout: 'pipe',
            stderr: 'pipe',
        });
        return {
            exitCode: proc.exitCode,
            stderr: proc.stderr.toString(),
            calls: existsSync(sb.log)
                ? readFileSync(sb.log, 'utf8')
                      .split('\n')
                      .filter((l) => l.length > 0)
                      .map((l) => l.split('\x1f').slice(0, -1))
                : null,
        };
    };

    const newWindow = (sb: ReturnType<typeof claudeSandbox>) => [
        'new-window',
        '-t',
        '=c/r:',
        '-n',
        'claude',
        '-c',
        `${sb.home}/Code/c/r`,
        '-e',
        `CLAUDE_CONFIG_DIR=${sb.home}/.claude/accounts/c`,
        '-e',
        'RIG_SESSION=c/r',
        sb.claude as string,
    ];

    for (const shell of shells) {
        describe(shell, () => {
            test('missing folder fails first', () => {
                const sb = claudeSandbox();
                const r = runClaude(shell, sb, args());
                expect(r.exitCode).toBe(1);
                expect(r.stderr).toContain(
                    `Folder ${sb.home}/Code/c/r not found on myhost`,
                );
                expect(r.stderr).toContain('Press Enter to close...');
                expect(r.calls).toBeNull();
            });
            test('missing account fails second', () => {
                const sb = claudeSandbox();
                mkdirSync(join(sb.home, 'Code/c/r'), { recursive: true });
                const r = runClaude(shell, sb, args());
                expect(r.exitCode).toBe(1);
                expect(r.stderr).toContain(
                    `Claude account ${sb.home}/.claude/accounts/c not found on myhost`,
                );
                expect(r.stderr).toContain('Press Enter to close...');
                expect(r.calls).toBeNull();
            });
            test('missing tmux fails third, before claude is looked for', () => {
                const sb = claudeSandbox({ tmux: false, claude: 'local' });
                ready(sb);
                const r = runClaude(shell, sb, args(), {
                    PATH: '/usr/bin:/bin',
                });
                expect(r.exitCode).toBe(1);
                expect(r.stderr).toContain('tmux not found on myhost');
                expect(r.stderr).toContain('Press Enter to close...');
            });
            test('missing claude fails fourth, with no tmux call', () => {
                const sb = claudeSandbox({ claude: false });
                ready(sb);
                const r = runClaude(shell, sb, args());
                expect(r.exitCode).toBe(1);
                expect(r.stderr).toContain('⚠️ claude not found on myhost');
                expect(r.stderr).toContain('Press Enter to close...');
                expect(r.calls).toBeNull();
            });
            test('creates the session, opens a claude window, then attaches', () => {
                const sb = claudeSandbox();
                ready(sb);
                const r = runClaude(shell, sb, args());
                expect(r.exitCode).toBe(0);
                expect(r.calls).toEqual([
                    ['has-session', '-t', '=c/r'],
                    [
                        'new-session',
                        '-d',
                        '-s',
                        'c/r',
                        '-c',
                        `${sb.home}/Code/c/r`,
                        '-e',
                        `CLAUDE_CONFIG_DIR=${sb.home}/.claude/accounts/c`,
                        '-e',
                        'RIG_SESSION=c/r',
                    ],
                    newWindow(sb),
                    ['attach-session', '-t', '=c/r'],
                ]);
            });
            test('a new session starts in the remembered folder; the window in the project', () => {
                const sb = claudeSandbox();
                ready(sb);
                mkdirSync(join(sb.home, '.local/state/rig'), {
                    recursive: true,
                });
                writeFileSync(
                    join(sb.home, '.local/state/rig/c:r'),
                    `${sb.home}/Code/c/r/sub\n`,
                );
                const r = runClaude(shell, sb, args());
                expect(r.calls?.[1]?.[5]).toBe(`${sb.home}/Code/c/r/sub`);
                expect(r.calls?.[2]).toEqual(newWindow(sb));
            });
            test('an existing session gets a new window, and twice gives two', () => {
                const sb = claudeSandbox();
                ready(sb);
                const env = { FAKE_HAS_SESSION: '0' };
                expect(runClaude(shell, sb, args(), env).exitCode).toBe(0);
                const r = runClaude(shell, sb, args(), env);
                expect(r.exitCode).toBe(0);
                const once = [
                    ['has-session', '-t', '=c/r'],
                    newWindow(sb),
                    ['attach-session', '-t', '=c/r'],
                ];
                expect(r.calls).toEqual([...once, ...once]);
            });
            test('finds claude in $HOME/.local/bin', () => {
                const sb = claudeSandbox({ claude: 'local' });
                ready(sb);
                const r = runClaude(shell, sb, args());
                expect(r.exitCode).toBe(0);
                expect(r.calls?.[2]?.at(-1)).toBe(
                    `${sb.home}/.local/bin/claude`,
                );
            });
            test('an argument is never evaluated', () => {
                const sb = claudeSandbox();
                const marker = join(sb.root, 'pwned');
                const inj = `$(touch ${marker})`;
                for (let i = 0; i < 5; i++) {
                    const a = args();
                    a[i] = inj;
                    runClaude(shell, sb, a);
                }
                ready(sb);
                runClaude(shell, sb, ['myhost', 'Code/c/r', 'c', inj, inj]);
                runClaude(shell, sb, ['myhost', 'Code/c/r', 'c', inj, inj], {
                    FAKE_HAS_SESSION: '0',
                });
                expect(existsSync(marker)).toBe(false);
            });
        });
    }
});

describe('moshArgs with a script', () => {
    test('puts the script where ATTACH_SCRIPT goes', () => {
        const t = resolveTarget({ client: 'c', repo: 'my.repo' }) as Target;
        expect(moshArgs('h', t, CLAUDE_SCRIPT)).toEqual([
            MOSH_SERVER_OPTION,
            'h',
            '--',
            'sh',
            '-c',
            CLAUDE_SCRIPT,
            'h',
            'Code/c/my.repo',
            'c',
            'c/my_repo',
            'c:my_repo',
        ]);
    });
});

describe('CLONE_SCRIPT', () => {
    test('is one line with no single quote or double backslash', () => {
        expect(CLONE_SCRIPT).not.toContain("'");
        expect(CLONE_SCRIPT).not.toContain('\\\\');
        expect(CLONE_SCRIPT).not.toContain('\n');
    });

    /** A sandbox with a git fake that writes one argument per line, and exits with $FAKE_GIT_EXIT. */
    const cloneSandbox = () => {
        const sb = sandbox({ tmux: false });
        const git = join(sb.bin, 'git');
        writeFileSync(
            git,
            `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > "${sb.log}"\nexit "\${FAKE_GIT_EXIT:-0}"\n`,
        );
        chmodSync(git, 0o755);
        return sb;
    };

    const runClone = (
        cmd: string[],
        sb: ReturnType<typeof cloneSandbox>,
        env: Record<string, string> = {},
    ) => {
        const proc = Bun.spawnSync({
            cmd,
            env: { HOME: sb.home, PATH: `${sb.bin}:/usr/bin:/bin`, ...env },
            stdin: 'ignore',
            stdout: 'pipe',
            stderr: 'pipe',
        });
        return {
            exitCode: proc.exitCode,
            stdout: proc.stdout.toString(),
            stderr: proc.stderr.toString(),
            git: existsSync(sb.log)
                ? readFileSync(sb.log, 'utf8').trimEnd().split('\n')
                : null,
        };
    };

    const url = 'git@github.com:me/dotfiles.git';
    const cloneArgs = () => ['myhost', 'Code/c', 'Code/c/r', url];

    const behaves = (
        name: string,
        command: (shell: string, a: string[]) => string[],
        shell: string,
    ) => {
        describe(name, () => {
            test('a missing client folder fails first, naming the path and host', () => {
                const sb = cloneSandbox();
                const r = runClone(command(shell, cloneArgs()), sb);
                expect(r.exitCode).toBe(1);
                expect(r.stdout).toBe('');
                expect(r.stderr).toBe(
                    `⚠️ Folder ${sb.home}/Code/c not found on myhost\n`,
                );
                expect(r.git).toBeNull();
            });
            test('an existing .git prints the notice and exits 0 with no git call', () => {
                const sb = cloneSandbox();
                mkdirSync(join(sb.home, 'Code/c/r/.git'), { recursive: true });
                const r = runClone(command(shell, cloneArgs()), sb);
                expect(r.exitCode).toBe(0);
                expect(r.stdout).toBe(
                    `📁 Already cloned: ${sb.home}/Code/c/r on myhost\n`,
                );
                expect(r.stderr).toBe('');
                expect(r.git).toBeNull();
            });
            test('calls git clone with the URL and the folder', () => {
                const sb = cloneSandbox();
                mkdirSync(join(sb.home, 'Code/c'), { recursive: true });
                const r = runClone(command(shell, cloneArgs()), sb);
                expect(r.exitCode).toBe(0);
                expect(r.git).toEqual([
                    'clone',
                    '--',
                    url,
                    `${sb.home}/Code/c/r`,
                ]);
            });
            test("passes git's exit code through", () => {
                const sb = cloneSandbox();
                mkdirSync(join(sb.home, 'Code/c'), { recursive: true });
                const r = runClone(command(shell, cloneArgs()), sb, {
                    FAKE_GIT_EXIT: '128',
                });
                expect(r.exitCode).toBe(128);
            });
            test('an argument is never evaluated', () => {
                const sb = cloneSandbox();
                const marker = join(sb.root, 'pwned');
                const inj = `$(touch ${marker})`;
                for (let i = 0; i < 4; i++) {
                    const a = cloneArgs();
                    a[i] = inj;
                    runClone(command(shell, a), sb);
                }
                mkdirSync(join(sb.home, 'Code/c'), { recursive: true });
                const r = runClone(
                    command(shell, [inj, 'Code/c', 'Code/c/r', inj]),
                    sb,
                );
                expect(r.git).toEqual([
                    'clone',
                    '--',
                    inj,
                    `${sb.home}/Code/c/r`,
                ]);
                expect(existsSync(marker)).toBe(false);
            });
        });
    };

    for (const shell of shells) {
        behaves(shell, (sh, a) => [sh, '-c', CLONE_SCRIPT, ...a], shell);
    }

    // ssh joins its arguments with spaces and the host's login shell parses the result
    const loginShells = ['/bin/sh', '/bin/bash', '/bin/zsh'].filter((s) =>
        existsSync(s),
    );
    for (const shell of loginShells) {
        behaves(
            `sshCloneArgs under ${shell}`,
            (sh, a) => {
                const [host, clientDir, dir, repo] = a as [
                    string,
                    string,
                    string,
                    string,
                ];
                const ssh = sshCloneArgs(host, clientDir, dir, repo, false);
                expect(ssh).toHaveLength(5);
                return [sh, '-c', ssh[4] as string];
            },
            shell,
        );
    }
});

describe('sshCloneArgs', () => {
    test('-t with a terminal, -T without, and every value quoted', () => {
        const remote = `sh -c ${shQuote(CLONE_SCRIPT)} 'h' 'Code/c' 'Code/c/r' 'u'`;
        expect(sshCloneArgs('h', 'Code/c', 'Code/c/r', 'u', true)).toEqual([
            '-t',
            '-o',
            'LogLevel=ERROR',
            'h',
            remote,
        ]);
        expect(sshCloneArgs('h', 'Code/c', 'Code/c/r', 'u', false)).toEqual([
            '-T',
            '-o',
            'LogLevel=ERROR',
            'h',
            remote,
        ]);
    });
});

const ACCOUNT_SCRIPTS = {
    ACCOUNT_LIST_SCRIPT,
    ACCOUNT_ADD_SCRIPT,
    ACCOUNT_DELETE_SCRIPT,
    ACCOUNT_LOGIN_SCRIPT,
};

describe('account scripts', () => {
    for (const [name, script] of Object.entries(ACCOUNT_SCRIPTS)) {
        test(`${name} is one line with no single quote, double backslash or !`, () => {
            expect(script).not.toContain("'");
            expect(script).not.toContain('\\\\');
            expect(script).not.toContain('!');
            expect(script).not.toContain('\n');
        });
    }

    test('sshAccountArgs: -T for list, add and delete; -t or -T and LogLevel=ERROR for login', () => {
        expect(sshAccountArgs('h', ACCOUNT_LIST_SCRIPT, [])).toEqual([
            '-T',
            'h',
            `sh -c ${shQuote(ACCOUNT_LIST_SCRIPT)} 'h'`,
        ]);
        expect(
            sshAccountArgs('u@h', ACCOUNT_DELETE_SCRIPT, ['google']),
        ).toEqual([
            '-T',
            'u@h',
            `sh -c ${shQuote(ACCOUNT_DELETE_SCRIPT)} 'u@h' 'google'`,
        ]);
        const login = `sh -c ${shQuote(ACCOUNT_LOGIN_SCRIPT)} 'h' 'google'`;
        expect(
            sshAccountArgs('h', ACCOUNT_LOGIN_SCRIPT, ['google'], true),
        ).toEqual(['-t', '-o', 'LogLevel=ERROR', 'h', login]);
        expect(
            sshAccountArgs('h', ACCOUNT_LOGIN_SCRIPT, ['google'], false),
        ).toEqual(['-T', '-o', 'LogLevel=ERROR', 'h', login]);
    });

    test('localAccountArgs runs the script with /bin/sh and "this machine" as $0', () => {
        expect(localAccountArgs(ACCOUNT_ADD_SCRIPT, ['google'])).toEqual([
            '/bin/sh',
            '-c',
            ACCOUNT_ADD_SCRIPT,
            'this machine',
            'google',
        ]);
        expect(localAccountArgs(ACCOUNT_LIST_SCRIPT, [])).toEqual([
            '/bin/sh',
            '-c',
            ACCOUNT_LIST_SCRIPT,
            'this machine',
        ]);
    });

    /** A realpath'd sandbox: a home, a bin folder for fakes and a claude call log. */
    const accountSandbox = () => {
        const root = realpathSync(mkdtempSync(join(tmpdir(), 'rig-account-')));
        roots.push(root);
        const home = join(root, 'home');
        const bin = join(root, 'bin');
        mkdirSync(home);
        mkdirSync(bin);
        const accounts = join(home, '.claude/accounts');
        return { root, home, bin, accounts, log: join(root, 'claude.log') };
    };
    type AccountSandbox = ReturnType<typeof accountSandbox>;

    /** A fake claude that records its path, CLAUDE_CONFIG_DIR and its arguments. */
    const fakeClaude = (dir: string, log: string) => {
        mkdirSync(dir, { recursive: true });
        const file = join(dir, 'claude');
        writeFileSync(
            file,
            `#!/bin/sh\n{ printf '%s\\n' "$0" "CLAUDE_CONFIG_DIR=$CLAUDE_CONFIG_DIR"; for a in "$@"; do printf '%s\\n' "$a"; done; } > "${log}"\nexit "\${FAKE_CLAUDE_EXIT:-0}"\n`,
        );
        chmodSync(file, 0o755);
    };

    const runAccount = (
        cmd: string[],
        sb: AccountSandbox,
        env: Record<string, string> = {},
    ) => {
        const proc = Bun.spawnSync({
            cmd,
            cwd: sb.root,
            env: { HOME: sb.home, PATH: `${sb.bin}:/usr/bin:/bin`, ...env },
            stdin: 'ignore',
            stdout: 'pipe',
            stderr: 'pipe',
        });
        return {
            exitCode: proc.exitCode,
            stdout: proc.stdout.toString(),
            stderr: proc.stderr.toString(),
            claude: existsSync(sb.log)
                ? readFileSync(sb.log, 'utf8').trimEnd().split('\n')
                : null,
        };
    };

    /** Every path under the sandbox root with its type and mode, to prove nothing changed. */
    const snapshot = (sb: AccountSandbox): string[] =>
        readdirSync(sb.root, { recursive: true })
            .map(String)
            .sort()
            .map((p) => {
                const st = lstatSync(join(sb.root, p));
                return `${p} ${st.mode.toString(8)}`;
            });

    const mode = (path: string): number => statSync(path).mode & 0o777;

    const behaves = (
        name: string,
        command: (script: string, place: string, values: string[]) => string[],
    ) => {
        describe(name, () => {
            test('list: no accounts folder prints only the marker', () => {
                const sb = accountSandbox();
                const r = runAccount(
                    command(ACCOUNT_LIST_SCRIPT, 'myhost', []),
                    sb,
                );
                expect(r).toMatchObject({
                    exitCode: 0,
                    stdout: 'rig/accounts\n',
                    stderr: '',
                });
            });
            test('list: an empty accounts folder prints only the marker', () => {
                const sb = accountSandbox();
                mkdirSync(sb.accounts, { recursive: true });
                const r = runAccount(
                    command(ACCOUNT_LIST_SCRIPT, 'myhost', []),
                    sb,
                );
                expect(r.exitCode).toBe(0);
                expect(r.stdout).toBe('rig/accounts\n');
            });
            test('list: folders and links to folders, after the marker; files, dot folders and broken links left out', () => {
                const sb = accountSandbox();
                mkdirSync(join(sb.accounts, 'alpha'), { recursive: true });
                mkdirSync(join(sb.accounts, 'zeta'));
                mkdirSync(join(sb.accounts, '.hidden'));
                writeFileSync(join(sb.accounts, 'notes.txt'), 'x');
                mkdirSync(join(sb.root, 'elsewhere'));
                symlinkSync(
                    join(sb.root, 'elsewhere'),
                    join(sb.accounts, 'linked'),
                );
                symlinkSync(join(sb.root, 'gone'), join(sb.accounts, 'broken'));
                const r = runAccount(
                    command(ACCOUNT_LIST_SCRIPT, 'myhost', []),
                    sb,
                );
                expect(r).toMatchObject({
                    exitCode: 0,
                    stdout: 'rig/accounts\nalpha\nlinked\nzeta\n',
                    stderr: '',
                });
            });
            test('list: a folder named like the old marker is listed, since no folder name can contain the marker', () => {
                const sb = accountSandbox();
                for (const name of ['alpha', 'rig-accounts:', 'zeta']) {
                    mkdirSync(join(sb.accounts, name), { recursive: true });
                }
                const r = runAccount(
                    command(ACCOUNT_LIST_SCRIPT, 'myhost', []),
                    sb,
                );
                expect(r).toMatchObject({
                    exitCode: 0,
                    stdout: 'rig/accounts\nalpha\nrig-accounts:\nzeta\n',
                    stderr: '',
                });
            });
            test('list: an empty HOME fails', () => {
                const sb = accountSandbox();
                const r = runAccount(
                    command(ACCOUNT_LIST_SCRIPT, 'myhost', []),
                    sb,
                    { HOME: '' },
                );
                expect(r.exitCode).toBe(1);
                expect(r.stdout).toBe('');
                expect(r.stderr).toBe('⚠️ HOME is not set on myhost\n');
            });

            test('add: creates the account and its missing parents with mode 700', () => {
                const sb = accountSandbox();
                const r = runAccount(
                    command(ACCOUNT_ADD_SCRIPT, 'myhost', ['google']),
                    sb,
                );
                expect(r).toMatchObject({
                    exitCode: 0,
                    stdout: '',
                    stderr: '',
                });
                expect(mode(join(sb.accounts, 'google'))).toBe(0o700);
                expect(mode(sb.accounts)).toBe(0o700);
                expect(mode(join(sb.home, '.claude'))).toBe(0o700);
                expect(readdirSync(join(sb.accounts, 'google'))).toEqual([]);
            });
            test('add: leaves an existing accounts folder as it is', () => {
                const sb = accountSandbox();
                mkdirSync(sb.accounts, { recursive: true });
                chmodSync(sb.accounts, 0o755);
                mkdirSync(join(sb.accounts, 'personal'));
                const r = runAccount(
                    command(ACCOUNT_ADD_SCRIPT, 'myhost', ['google']),
                    sb,
                );
                expect(r.exitCode).toBe(0);
                expect(mode(sb.accounts)).toBe(0o755);
                expect(mode(join(sb.accounts, 'google'))).toBe(0o700);
                expect(readdirSync(sb.accounts).sort()).toEqual([
                    'google',
                    'personal',
                ]);
            });
            for (const [what, make] of [
                [
                    'a folder',
                    (sb: AccountSandbox) =>
                        mkdirSync(join(sb.accounts, 'google'), {
                            recursive: true,
                        }),
                ],
                [
                    'a file',
                    (sb: AccountSandbox) => {
                        mkdirSync(sb.accounts, { recursive: true });
                        writeFileSync(join(sb.accounts, 'google'), 'x');
                    },
                ],
                [
                    'a broken link',
                    (sb: AccountSandbox) => {
                        mkdirSync(sb.accounts, { recursive: true });
                        symlinkSync(
                            join(sb.root, 'gone'),
                            join(sb.accounts, 'google'),
                        );
                    },
                ],
            ] as const) {
                test(`add: ${what} at the account path fails and changes nothing`, () => {
                    const sb = accountSandbox();
                    make(sb);
                    const before = snapshot(sb);
                    const r = runAccount(
                        command(ACCOUNT_ADD_SCRIPT, 'myhost', ['google']),
                        sb,
                    );
                    expect(r.exitCode).toBe(1);
                    expect(r.stdout).toBe('');
                    expect(r.stderr).toBe(
                        '⚠️ Claude account google already exists on myhost\n',
                    );
                    expect(snapshot(sb)).toEqual(before);
                });
            }

            test('delete: removes the account and everything in it', () => {
                const sb = accountSandbox();
                const account = join(sb.accounts, 'google');
                mkdirSync(join(account, 'projects/a'), { recursive: true });
                writeFileSync(join(account, '.credentials.json'), 'x');
                writeFileSync(join(account, 'projects/a/log'), 'x');
                mkdirSync(join(sb.accounts, 'personal'));
                const r = runAccount(
                    command(ACCOUNT_DELETE_SCRIPT, 'myhost', ['google']),
                    sb,
                );
                expect(r).toMatchObject({
                    exitCode: 0,
                    stdout: '',
                    stderr: '',
                });
                expect(existsSync(account)).toBe(false);
                expect(readdirSync(sb.accounts)).toEqual(['personal']);
            });
            test('delete: a link is removed and its target is kept', () => {
                const sb = accountSandbox();
                const target = join(sb.root, 'elsewhere');
                mkdirSync(join(target, 'sub'), { recursive: true });
                writeFileSync(join(target, 'sub/file'), 'keep');
                mkdirSync(sb.accounts, { recursive: true });
                symlinkSync(target, join(sb.accounts, 'google'));
                const r = runAccount(
                    command(ACCOUNT_DELETE_SCRIPT, 'myhost', ['google']),
                    sb,
                );
                expect(r.exitCode).toBe(0);
                expect(readdirSync(sb.accounts)).toEqual([]);
                expect(readFileSync(join(target, 'sub/file'), 'utf8')).toBe(
                    'keep',
                );
            });
            test('delete: a broken link, which add calls existing, is removed', () => {
                const sb = accountSandbox();
                mkdirSync(sb.accounts, { recursive: true });
                symlinkSync(join(sb.root, 'gone'), join(sb.accounts, 'google'));
                const r = runAccount(
                    command(ACCOUNT_DELETE_SCRIPT, 'myhost', ['google']),
                    sb,
                );
                expect(r).toMatchObject({
                    exitCode: 0,
                    stdout: '',
                    stderr: '',
                });
                expect(readdirSync(sb.accounts)).toEqual([]);
            });
            test('delete: a missing account fails, naming the path and host', () => {
                const sb = accountSandbox();
                mkdirSync(sb.accounts, { recursive: true });
                const r = runAccount(
                    command(ACCOUNT_DELETE_SCRIPT, 'myhost', ['google']),
                    sb,
                );
                expect(r.exitCode).toBe(1);
                expect(r.stdout).toBe('');
                expect(r.stderr).toBe(
                    `⚠️ Claude account ${sb.accounts}/google not found on myhost\n`,
                );
            });
            test("delete: a partial failure exits non-zero with rm's own error", () => {
                const sb = accountSandbox();
                const locked = join(sb.accounts, 'google/locked');
                mkdirSync(locked, { recursive: true });
                writeFileSync(join(locked, 'file'), 'x');
                chmodSync(locked, 0o500);
                try {
                    const r = runAccount(
                        command(ACCOUNT_DELETE_SCRIPT, 'myhost', ['google']),
                        sb,
                    );
                    expect(r.exitCode).not.toBe(0);
                    expect(r.stderr).toContain('rm');
                    expect(existsSync(join(locked, 'file'))).toBe(true);
                } finally {
                    chmodSync(locked, 0o700);
                }
            });

            test('login: a missing account fails before claude is looked for', () => {
                const sb = accountSandbox();
                fakeClaude(sb.bin, sb.log);
                const r = runAccount(
                    command(ACCOUNT_LOGIN_SCRIPT, 'myhost', ['google']),
                    sb,
                );
                expect(r.exitCode).toBe(1);
                expect(r.stdout).toBe('');
                expect(r.stderr).toBe(
                    `⚠️ Claude account ${sb.accounts}/google not found on myhost\n`,
                );
                expect(r.claude).toBeNull();
            });
            test('login: prints the banner, then runs claude auth login with CLAUDE_CONFIG_DIR set to the account', () => {
                const sb = accountSandbox();
                fakeClaude(sb.bin, sb.log);
                mkdirSync(join(sb.accounts, 'google'), { recursive: true });
                const r = runAccount(
                    command(ACCOUNT_LOGIN_SCRIPT, 'myhost', ['google']),
                    sb,
                );
                expect(r).toMatchObject({
                    exitCode: 0,
                    stdout: '🔑 Logging in to Claude account google on myhost...\n',
                    stderr: '',
                });
                expect(r.claude).toEqual([
                    join(sb.bin, 'claude'),
                    `CLAUDE_CONFIG_DIR=${sb.accounts}/google`,
                    'auth',
                    'login',
                ]);
            });
            test("login: claude's exit code passes through", () => {
                const sb = accountSandbox();
                fakeClaude(sb.bin, sb.log);
                mkdirSync(join(sb.accounts, 'google'), { recursive: true });
                const r = runAccount(
                    command(ACCOUNT_LOGIN_SCRIPT, 'myhost', ['google']),
                    sb,
                    { FAKE_CLAUDE_EXIT: '3' },
                );
                expect(r.exitCode).toBe(3);
            });
            test('login: finds claude in $HOME/.local/bin, after the PATH it was given', () => {
                const sb = accountSandbox();
                mkdirSync(join(sb.accounts, 'google'), { recursive: true });
                fakeClaude(join(sb.home, '.local/bin'), sb.log);
                const local = runAccount(
                    command(ACCOUNT_LOGIN_SCRIPT, 'myhost', ['google']),
                    sb,
                );
                expect(local.claude?.[0]).toBe(
                    join(sb.home, '.local/bin/claude'),
                );
                fakeClaude(sb.bin, sb.log);
                const first = runAccount(
                    command(ACCOUNT_LOGIN_SCRIPT, 'myhost', ['google']),
                    sb,
                );
                expect(first.claude?.[0]).toBe(join(sb.bin, 'claude'));
            });

            test('an argument is never evaluated', () => {
                const sb = accountSandbox();
                fakeClaude(sb.bin, sb.log);
                const marker = join(sb.root, 'pwned');
                // No slash, so the name passes the scripts' own guard; cwd is the sandbox root
                const inj = '$(touch pwned)';
                for (const script of Object.values(ACCOUNT_SCRIPTS)) {
                    runAccount(command(script, inj, ['google']), sb);
                    runAccount(command(script, 'myhost', [inj]), sb);
                }
                expect(existsSync(marker)).toBe(false);
            });
        });
    };

    for (const shell of shells) {
        behaves(shell, (script, place, values) => [
            shell,
            '-c',
            script,
            place,
            ...values,
        ]);
    }

    // ssh joins its arguments with spaces and the host's login shell parses the result
    const accountLoginShells = [
        '/bin/sh',
        '/bin/bash',
        '/bin/zsh',
        '/bin/tcsh',
    ].filter((s) => existsSync(s));
    for (const shell of accountLoginShells) {
        behaves(`sshAccountArgs under ${shell}`, (script, place, values) => [
            shell,
            '-c',
            sshAccountArgs(
                place,
                script,
                values,
                script === ACCOUNT_LOGIN_SCRIPT ? false : undefined,
            ).at(-1) as string,
        ]);
    }

    test('the local form names this machine', () => {
        const sb = accountSandbox();
        mkdirSync(join(sb.accounts, 'google'), { recursive: true });
        const r = runAccount(
            localAccountArgs(ACCOUNT_ADD_SCRIPT, ['google']),
            sb,
        );
        expect(r.exitCode).toBe(1);
        expect(r.stderr).toBe(
            '⚠️ Claude account google already exists on this machine\n',
        );
    });

    for (const shell of shells) {
        test(`login under ${shell}: no claude fails with the host named`, () => {
            // The real claude is in /usr/local/bin on this Mac, so the script is run without
            // the folders it appends; /usr/bin and /bin must not have one either
            for (const dir of ['/usr/bin', '/bin']) {
                expect(existsSync(join(dir, 'claude'))).toBe(false);
            }
            const script = ACCOUNT_LOGIN_SCRIPT.replace(
                ':/usr/local/bin:/opt/homebrew/bin',
                '',
            );
            expect(script).not.toBe(ACCOUNT_LOGIN_SCRIPT);
            expect(script).not.toContain('/usr/local/bin');
            expect(script).not.toContain('/opt/homebrew/bin');
            const sb = accountSandbox();
            mkdirSync(join(sb.accounts, 'google'), { recursive: true });
            const r = runAccount([shell, '-c', script, 'myhost', 'google'], sb);
            expect(r.exitCode).toBe(1);
            expect(r.stdout).toBe('');
            expect(r.stderr).toBe('⚠️ claude not found on myhost\n');
            expect(r.claude).toBeNull();
        });
    }

    for (const shell of shells) {
        test(`under ${shell}, every script refuses a dangerous name and changes nothing`, () => {
            const sb = accountSandbox();
            fakeClaude(sb.bin, sb.log);
            mkdirSync(join(sb.accounts, 'google'), { recursive: true });
            writeFileSync(join(sb.accounts, 'google/settings.json'), 'x');
            mkdirSync(join(sb.accounts, '.hidden'));
            writeFileSync(join(sb.accounts, '.hidden/settings.json'), 'x');
            writeFileSync(join(sb.home, '.claude/keep'), 'x');
            writeFileSync(join(sb.home, 'keep'), 'x');
            const before = snapshot(sb);
            for (const script of [
                ACCOUNT_ADD_SCRIPT,
                ACCOUNT_DELETE_SCRIPT,
                ACCOUNT_LOGIN_SCRIPT,
            ]) {
                for (const name of [
                    '',
                    '.',
                    '..',
                    '-rf',
                    'a/b',
                    '../..',
                    '.hidden',
                    '.new',
                ]) {
                    const r = runAccount(
                        [shell, '-c', script, 'myhost', name],
                        sb,
                    );
                    expect(r.exitCode).toBe(1);
                    expect(r.stdout).toBe('');
                    expect(r.stderr).toBe(
                        `⚠️ Invalid account name ${name} on myhost\n`,
                    );
                }
            }
            expect(snapshot(sb)).toEqual(before);
            expect(existsSync(sb.log)).toBe(false);
        });
    }
});

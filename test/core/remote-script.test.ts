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
    CLAUDE_SCRIPT,
    CLONE_SCRIPT,
    FOLDER_SCRIPT,
    MOSH_SERVER_OPTION,
    moshArgs,
    SESSION_VAR,
    shQuote,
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

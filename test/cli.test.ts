import { mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { main } from '../src/cli.ts';
import { buildZshInit } from '../src/core/shell-init.ts';

const root = resolve(import.meta.dir, '..');
const index = resolve(root, 'index.ts');

// citty colours its help text and upper-cases positional names; compare plain text
const plain = (text: Buffer) =>
    // oxlint-disable-next-line no-control-regex
    text.toString().replace(/\u001B\[[0-9;]*m/g, '');

const rig = (...args: string[]) => {
    const proc = Bun.spawnSync({
        cmd: [process.execPath, index, ...args],
        cwd: root,
        stdout: 'pipe',
        stderr: 'pipe',
    });
    return {
        exitCode: proc.exitCode,
        stdout: plain(proc.stdout),
        stderr: plain(proc.stderr),
    };
};

describe('help', () => {
    test('rig --help lists connect, code and claude with descriptions', () => {
        const { exitCode, stdout } = rig('--help');
        expect(exitCode).toBe(0);
        expect(stdout).toContain('connect');
        expect(stdout).toContain("Attach to a project's tmux session");
        expect(stdout).toContain('code');
        expect(stdout).toContain('Open a project on a host in VS Code');
        expect(stdout).toContain('claude');
        expect(stdout).toContain('Start Claude Code in a project on a host');
    });

    test('rig --help lists shell-init with its description', () => {
        const { stdout } = rig('--help');
        expect(stdout).toContain('shell-init');
        expect(stdout).toContain('Print shell integration');
    });

    test('shell-init --help shows <SHELL>', () => {
        const { exitCode, stdout } = rig('shell-init', '--help');
        expect(exitCode).toBe(0);
        expect(stdout).toContain('<SHELL>');
    });

    test('rig --help lists host and account', () => {
        const { stdout } = rig('--help');
        expect(stdout).toMatch(/^\s+host\b/m);
        expect(stdout).toMatch(/^\s+account\b/m);
        expect(stdout).toContain(
            'Manage the Claude accounts in ~/.claude/accounts on a host or this machine',
        );
    });

    test('rig account --help lists list, add, login and delete', () => {
        const { exitCode, stdout } = rig('account', '--help');
        expect(exitCode).toBe(0);
        for (const name of ['list', 'add', 'login', 'delete']) {
            expect(stdout).toMatch(new RegExp(`^\\s+${name}\\b`, 'm'));
        }
    });

    for (const name of ['list', 'add', 'login', 'delete']) {
        test(`rig account ${name} --help describes the optional host`, () => {
            const { exitCode, stdout } = rig('account', name, '--help');
            expect(exitCode).toBe(0);
            expect(stdout).toContain('[HOST]');
            expect(stdout).toContain('leave out for this machine');
            if (name === 'list') {
                expect(stdout).not.toContain('[NAME]');
            } else {
                expect(stdout).toContain('[HOST] [NAME]');
            }
            if (name === 'delete') {
                expect(stdout).toContain('--yes');
            } else {
                expect(stdout).not.toContain('--yes');
            }
        });
    }

    test('connect --help shows <host> [client] [repo] and --session', () => {
        const { exitCode, stdout } = rig('connect', '--help');
        expect(exitCode).toBe(0);
        expect(stdout).toMatch(/<HOST> \[CLIENT\] \[REPO\]/);
        expect(stdout).toContain('--session');
        expect(stdout).not.toContain('--profile');
    });

    test('code --help shows <host> <client> [repo] and --profile', () => {
        const { exitCode, stdout } = rig('code', '--help');
        expect(exitCode).toBe(0);
        expect(stdout).toMatch(/<HOST> <CLIENT> \[REPO\]/);
        expect(stdout).toContain('--profile');
    });

    test('claude --help shows <host> <client> [repo]', () => {
        const { exitCode, stdout } = rig('claude', '--help');
        expect(exitCode).toBe(0);
        expect(stdout).toMatch(/<HOST> <CLIENT> \[REPO\]/);
    });

    test('rig --help lists clone; clone --help shows its arguments and flags', () => {
        const top = rig('--help');
        expect(top.stdout).toMatch(/^\s+clone\b/m);
        expect(top.stdout).toContain(
            'Clone a repo into a client folder on a host, then optionally open it',
        );
        const { exitCode, stdout } = rig('clone', '--help');
        expect(exitCode).toBe(0);
        expect(stdout).toContain('<HOST> <CLIENT> <URL> [NAME]');
        expect(stdout).toContain('--code');
        expect(stdout).toContain('--claude');
        expect(stdout).toContain('--profile');
    });
});

// PATH is an empty folder, so a bug that gets past the argument checks can't reach a real
// ssh, mosh or code: each of these must fail before starting any program.
const rigNoPath = (...args: string[]) => {
    const empty = mkdtempSync(join(tmpdir(), 'rig-empty-path-'));
    try {
        const proc = Bun.spawnSync({
            cmd: [process.execPath, index, ...args],
            cwd: root,
            env: { HOME: empty, PATH: empty },
            stdin: 'ignore',
            stdout: 'pipe',
            stderr: 'pipe',
        });
        return {
            exitCode: proc.exitCode,
            stdout: proc.stdout.toString(),
            stderr: proc.stderr.toString(),
        };
    } finally {
        rmSync(empty, { recursive: true, force: true });
    }
};

describe('code and claude argument errors (empty PATH)', () => {
    const CODE_USAGE =
        'Usage: rig code <host> <client> [repo[/subfolder...]] [--profile <name>]\n';
    const CLAUDE_USAGE =
        'Usage: rig claude <host> <client> [repo[/subfolder...]]\n';
    const bad: [string[], string][] = [
        [
            ['code', 'jarvis', 'personal', '--profile='],
            '⚠️ --profile needs a VS Code profile name\n',
        ],
        [
            ['code', 'jarvis', 'personal', 'dotfiles', '--session', 'x'],
            `⚠️ Unknown option '--session'\n${CODE_USAGE}`,
        ],
        [
            ['claude', 'jarvis', 'personal', 'dotfiles', '--session', 'x'],
            `⚠️ Unknown option '--session'\n${CLAUDE_USAGE}`,
        ],
        [
            ['claude', 'jarvis', 'bad$x'],
            "⚠️ Invalid name 'bad$x' (use letters, numbers, ., - and _, not starting with -)\n",
        ],
        [
            ['claude', 'jarvis', 'personal', 'a', 'b'],
            `⚠️ Expected 2 or 3 arguments: <host> <client> [repo]\n${CLAUDE_USAGE}`,
        ],
    ];
    for (const [args, stderr] of bad) {
        test(`rig ${args.join(' ')} exits 1 with its message`, () => {
            const r = rigNoPath(...args);
            expect(r.exitCode).toBe(1);
            expect(r.stdout).toBe('');
            expect(r.stderr).toBe(stderr);
        });
    }

    test('rig code jarvis exits 1 (citty shows its usage)', () => {
        expect(rigNoPath('code', 'jarvis').exitCode).toBe(1);
    });

    test('rig code with no code CLI says how to install it', () => {
        const r = rigNoPath('code', 'jarvis', 'personal', 'dotfiles');
        expect(r.exitCode).toBe(1);
        expect(r.stdout).toBe('');
        expect(r.stderr).toBe(
            "⚠️ The VS Code CLI (code) is not installed (Command Palette: Shell Command: Install 'code' command in PATH)\n",
        );
    });

    test('rig claude with no mosh says how to install it', () => {
        const r = rigNoPath('claude', 'jarvis', 'personal', 'dotfiles');
        expect(r.exitCode).toBe(1);
        expect(r.stdout).toBe('');
        expect(r.stderr).toBe('⚠️ mosh is not installed (brew install mosh)\n');
    });

    for (const name of ['code', 'claude', 'clone']) {
        test(`commands/${name}.ts imports only citty at the top`, async () => {
            const source = await Bun.file(
                resolve(root, `src/commands/${name}.ts`),
            ).text();
            const statics = source.match(/^import .*$/gm) ?? [];
            expect(statics).toEqual(["import { defineCommand } from 'citty';"]);
            expect(source).toContain(`await import('../core/${name}.ts')`);
            expect(source).toContain("await import('../core/exec.ts')");
            expect(source).not.toContain('not implemented yet');
        });
    }
});

describe('account argument errors (empty PATH)', () => {
    const bad: [string[], string][] = [
        [
            ['account', 'delete', 'jarvis', 'google'],
            "⚠️ rig account delete needs --yes when stdin isn't a terminal\n",
        ],
        [
            ['account', 'delete', 'google'],
            "⚠️ rig account delete needs --yes when stdin isn't a terminal\n",
        ],
        [['account', 'list', 'jarvis'], '⚠️ ssh is not installed\n'],
        [['account', 'add', 'jarvis', 'google'], '⚠️ ssh is not installed\n'],
        [['account', 'login', 'jarvis', 'google'], '⚠️ ssh is not installed\n'],
        [
            ['account', 'delete', 'jarvis', 'google', '--yes'],
            '⚠️ ssh is not installed\n',
        ],
        [
            ['account', 'add', 'jarvis', 'a/b'],
            "⚠️ Invalid name 'a/b' (use letters, numbers, ., - and _, not starting with -)\n",
        ],
        [
            ['account', 'delete', '..', '--yes'],
            "⚠️ Invalid name '..' (use letters, numbers, ., - and _, not starting with -)\n",
        ],
        [['account', 'list', 'bad$h'], "⚠️ Invalid host 'bad$h'\n"],
        [
            ['account', 'add'],
            '⚠️ Expected 1 or 2 arguments: [host] <name>\nUsage: rig account add [host] <name>\n',
        ],
        [
            ['account', 'list', 'jarvis', 'google'],
            '⚠️ Expected 0 or 1 arguments: [host]\nUsage: rig account list [host]\n',
        ],
        [
            ['account', 'login', 'jarvis', 'google', '--yes'],
            "⚠️ Unknown option '--yes'\nUsage: rig account login [host] <name>\n",
        ],
    ];
    for (const [args, stderr] of bad) {
        test(`rig ${args.join(' ')} exits 1 with its message`, () => {
            const r = rigNoPath(...args);
            expect(r.exitCode).toBe(1);
            expect(r.stdout).toBe('');
            expect(r.stderr).toBe(stderr);
        });
    }

    test('rig account with no subcommand exits 1', () => {
        expect(rigNoPath('account').exitCode).toBe(1);
    });

    test('every file in src/commands/account/ imports only citty at the top', async () => {
        const dir = resolve(root, 'src/commands/account');
        const files = readdirSync(dir).sort();
        expect(files).toEqual([
            'add.ts',
            'delete.ts',
            'index.ts',
            'list.ts',
            'login.ts',
        ]);
        for (const file of files) {
            const source = await Bun.file(join(dir, file)).text();
            const statics = source.match(/^import .*$/gm) ?? [];
            expect(statics).toEqual(["import { defineCommand } from 'citty';"]);
            if (file !== 'index.ts') {
                expect(source).toContain(
                    "await import('../../core/account.ts')",
                );
                expect(source).toMatch(
                    new RegExp(
                        `runAccount\\(\\s*'${file.replace('.ts', '')}',\\s*rawArgs,`,
                    ),
                );
            }
        }
    });
});

describe('clone argument errors (empty PATH)', () => {
    const URL = 'git@github.com:me/dotfiles.git';
    const USAGE =
        'Usage: rig clone <host> <client> <url> [name] [--code] [--claude] [--profile <name>]\n';
    const GIVE_ONE = 'give one: rig clone <host> <client> <url> <name>';
    const bad: [string[], string][] = [
        [
            ['clone', 'jarvis', 'personal', URL, 'dots', 'x'],
            `⚠️ Expected 3 or 4 arguments: <host> <client> <url> [name]\n${USAGE}`,
        ],
        [
            ['clone', 'jarvis', 'personal', URL, '--open'],
            `⚠️ Unknown option '--open'\n${USAGE}`,
        ],
        [
            ['clone', 'jarvis', 'personal', URL, '--code=x'],
            `⚠️ --code takes no value\n${USAGE}`,
        ],
        [
            ['clone', 'jarvis', 'personal', URL, '--claude=x'],
            `⚠️ --claude takes no value\n${USAGE}`,
        ],
        [
            ['clone', 'jarvis', 'personal', URL, '--profile', 'P'],
            '⚠️ --profile needs --code\n',
        ],
        [
            ['clone', 'jarvis', 'personal', URL, '--code', '--profile='],
            '⚠️ --profile needs a VS Code profile name\n',
        ],
        [['clone', 'bad$h', 'personal', URL], "⚠️ Invalid host 'bad$h'\n"],
        [
            ['clone', 'jarvis', 'bad$c', URL],
            "⚠️ Invalid name 'bad$c' (use letters, numbers, ., - and _, not starting with -)\n",
        ],
        [
            ['clone', 'jarvis', 'personal', URL, 'a/b'],
            "⚠️ Invalid name 'a/b' (use letters, numbers, ., - and _, not starting with -)\n",
        ],
        [
            ['clone', 'jarvis', 'personal', 'a b'],
            "⚠️ Invalid repository URL 'a b' (no spaces, quotes, backslashes or !)\n",
        ],
        [
            ['clone', 'jarvis', 'personal', "it's"],
            "⚠️ Invalid repository URL 'it's' (no spaces, quotes, backslashes or !)\n",
        ],
        [
            ['clone', 'jarvis', 'personal', 'https://x/y!z'],
            "⚠️ Invalid repository URL 'https://x/y!z' (no spaces, quotes, backslashes or !)\n",
        ],
        [
            ['clone', 'jarvis', 'personal', 'https://github.com/'],
            `⚠️ Can't work out a folder name from 'https://github.com/'; ${GIVE_ONE}\n`,
        ],
        [
            ['clone', 'jarvis', 'personal', 'https://example.com/a%20b'],
            `⚠️ Can't use 'a%20b' from the URL as a folder name; ${GIVE_ONE}\n`,
        ],
        [['clone', 'jarvis', 'personal', URL], '⚠️ ssh is not installed\n'],
        [
            ['clone', 'jarvis', 'personal', URL, '--claude'],
            '⚠️ mosh is not installed (brew install mosh)\n',
        ],
        [
            ['clone', 'jarvis', 'personal', URL, '--claude', '--code'],
            "⚠️ The VS Code CLI (code) is not installed (Command Palette: Shell Command: Install 'code' command in PATH)\n",
        ],
    ];
    for (const [args, stderr] of bad) {
        test(`rig ${args.join(' ')} exits 1 with its message`, () => {
            const r = rigNoPath(...args);
            expect(r.exitCode).toBe(1);
            expect(r.stdout).toBe('');
            expect(r.stderr).toBe(stderr);
        });
    }

    test('rig clone jarvis personal exits 1 (citty shows its usage)', () => {
        expect(rigNoPath('clone', 'jarvis', 'personal').exitCode).toBe(1);
    });
});

describe('shell-init', () => {
    test('prints exactly the script and one newline, with no stderr', async () => {
        const r = rig('shell-init', 'zsh');
        expect(r.exitCode).toBe(0);
        expect(r.stderr).toBe('');
        expect(r.stdout).toBe(`${await buildZshInit(main)}\n`);
    });

    test('the output is identical under different environments', async () => {
        const run = (env: Record<string, string>, cwd: string) =>
            Bun.spawnSync({
                cmd: [process.execPath, index, 'shell-init', 'zsh'],
                cwd,
                env,
                stdout: 'pipe',
                stderr: 'pipe',
            }).stdout.toString();
        const a = run(
            { HOME: '/nonexistent-a', PATH: process.env.PATH ?? '' },
            root,
        );
        const b = run(
            {
                HOME: '/nonexistent-b',
                XDG_STATE_HOME: '/nonexistent-c',
                RIG_SESSION: 'x/y',
                PATH: process.env.PATH ?? '',
            },
            '/',
        );
        expect(a).toBe(`${await buildZshInit(main)}\n`);
        expect(b).toBe(a);
    });

    const bad: [string[], string][] = [
        [['bash'], "Unsupported shell 'bash' (rig supports zsh)"],
        [['zsh', 'extra'], 'Expected 1 argument: <shell>'],
        [['zsh', '--x'], "Unknown option '--x'"],
        [['--x', 'zsh'], "Unknown option '--x'"],
    ];
    for (const [args, reason] of bad) {
        test(`rig shell-init ${args.join(' ')} fails with a usage line`, () => {
            const r = rig('shell-init', ...args);
            expect(r.exitCode).toBe(1);
            expect(r.stdout).toBe('');
            expect(r.stderr).toBe(`⚠️ ${reason}\nUsage: rig shell-init zsh\n`);
        });
    }

    test('rig shell-init with no shell exits 1 (citty shows its usage)', () => {
        const r = rig('shell-init');
        expect(r.exitCode).toBe(1);
        expect(r.stdout).not.toContain('Generated by');
    });

    test('commands/shell-init.ts imports only citty at the top', async () => {
        const source = await Bun.file(
            resolve(root, 'src/commands/shell-init.ts'),
        ).text();
        const statics = source.match(/^import .*$/gm) ?? [];
        expect(statics).toEqual(["import { defineCommand } from 'citty';"]);
        expect(source).toContain("await import('../core/shell-init.ts')");
    });
});

describe('version', () => {
    const expected = async () => {
        const pkg = await Bun.file(resolve(root, 'package.json')).json();
        return `${pkg.version}\n`;
    };

    test('package.json has a semver version and stays private', async () => {
        const pkg = await Bun.file(resolve(root, 'package.json')).json();
        expect(pkg.version).toMatch(/^\d+\.\d+\.\d+$/);
        expect(pkg.private).toBe(true);
        expect(pkg.license).toBe('MIT');
        expect(pkg.repository).toEqual({
            type: 'git',
            url: 'git+https://github.com/jakezneal/rig.git',
        });
    });

    for (const flag of ['--version', '-v']) {
        test(`rig ${flag} prints the package.json version`, async () => {
            const r = rig(flag);
            expect(r.exitCode).toBe(0);
            expect(r.stderr).toBe('');
            expect(r.stdout).toBe(await expected());
        });
    }

    test('./index.ts --version prints the package.json version', async () => {
        const direct = Bun.spawnSync({
            cmd: [index, '--version'],
            cwd: root,
            stdout: 'pipe',
            stderr: 'pipe',
        });
        expect(direct.exitCode).toBe(0);
        expect(direct.stdout.toString()).toBe(await expected());
    });
});

describe('self-update', () => {
    test('rig --help lists self-update with its description', () => {
        const { stdout } = rig('--help');
        expect(stdout).toContain('self-update');
        expect(stdout).toContain('Update rig to the latest GitHub release');
    });

    test('self-update --help works', () => {
        const r = rigNoPath('self-update', '--help');
        expect(r.exitCode).toBe(0);
        expect(plain(Buffer.from(r.stdout))).toContain(
            'Update rig to the latest GitHub release',
        );
    });

    const bad: [string[], string][] = [
        [['extra'], 'Expected no arguments'],
        [['--x'], "Unknown option '--x'"],
        [['--force'], "Unknown option '--force'"],
    ];
    for (const [args, reason] of bad) {
        test(`rig self-update ${args.join(' ')} fails with a usage line`, () => {
            const r = rigNoPath('self-update', ...args);
            expect(r.exitCode).toBe(1);
            expect(r.stdout).toBe('');
            expect(r.stderr).toBe(`⚠️ ${reason}\nUsage: rig self-update\n`);
        });
    }

    test('from source it refuses before any network access', () => {
        const r = rigNoPath('self-update');
        expect(r.exitCode).toBe(1);
        expect(r.stdout).toBe('');
        expect(r.stderr).toBe(
            `⚠️ rig is running from source (${root}); update it with git pull in that checkout\n`,
        );
    });

    test('commands/self-update.ts imports only citty at the top', async () => {
        const source = await Bun.file(
            resolve(root, 'src/commands/self-update.ts'),
        ).text();
        const statics = source.match(/^import .*$/gm) ?? [];
        expect(statics).toEqual(["import { defineCommand } from 'citty';"]);
        expect(source).toContain("await import('../core/self-update.ts')");
        expect(source).toContain("await import('../core/updater.ts')");
    });
});

describe('structure', () => {
    test('every entry in main.subCommands is a function, so commands load only when used', async () => {
        const entries = Object.entries(main.subCommands ?? {});
        expect(entries.map(([name]) => name).sort()).toEqual([
            'account',
            'claude',
            'clone',
            'code',
            'connect',
            'host',
            'self-update',
            'shell-init',
        ]);
        for (const [, loader] of entries) {
            expect(typeof loader).toBe('function');
        }
    });

    test('index.ts has no static import from src/commands/', async () => {
        const source = await Bun.file(index).text();
        expect(source).not.toMatch(/^\s*import[^\n]*src\/commands\//m);
        expect(source).not.toMatch(/\bfrom\s+["'][^"']*commands\//);
    });

    test('package.json declares the rig bin', async () => {
        const pkg = await Bun.file(resolve(root, 'package.json')).json();
        expect(pkg.bin).toEqual({ rig: './index.ts' });
    });

    test('index.ts starts with a bun shebang and is executable', async () => {
        const source = await Bun.file(index).text();
        expect(source.startsWith('#!/usr/bin/env bun\n')).toBe(true);
        expect(statSync(index).mode & 0o111).not.toBe(0);
    });

    test('./index.ts --help gives the same output as bun index.ts --help', () => {
        const direct = Bun.spawnSync({
            cmd: [index, '--help'],
            cwd: root,
            stdout: 'pipe',
            stderr: 'pipe',
        });
        expect(direct.exitCode).toBe(0);
        expect(plain(direct.stdout)).toBe(rig('--help').stdout);
    });
});

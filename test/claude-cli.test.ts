import {
    chmodSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, test } from 'bun:test';
import {
    CLAUDE_SCRIPT,
    MOSH_SERVER_OPTION,
} from '../src/core/remote-script.ts';
import {
    evaluate,
    fakesSource,
    runConnectCase,
    type ConnectCase,
} from './parity/harness.ts';

const root = resolve(import.meta.dir, '..');
const index = resolve(root, 'index.ts');

const roots: string[] = [];
afterEach(() => {
    for (const r of roots.splice(0)) {
        rmSync(r, { recursive: true, force: true });
    }
});

/**
 * A sandbox whose PATH holds only its fakes plus /usr/bin:/bin: the parity mosh fake, which
 * runs the remote command with the remote home, and its own tmux and claude fakes.
 */
const sandbox = () => {
    // realpath: macOS temp folders sit behind a symlink
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'rig-claude-')));
    roots.push(dir);
    const local = join(dir, 'local');
    const remote = join(dir, 'remote');
    const fakes = join(dir, 'fakes');
    const log = join(dir, 'calls.log');
    for (const d of [local, remote, fakes]) {
        mkdirSync(d);
    }
    writeFileSync(log, '');
    symlinkSync(join(fakesSource, 'rec'), join(fakes, 'rec'));
    symlinkSync(join(fakesSource, 'mosh'), join(fakes, 'mosh'));
    const tmux = join(fakes, 'tmux');
    writeFileSync(
        tmux,
        `#!/bin/sh\n. "$(dirname "$0")/rec"\nrec tmux "$@"\n[ "$1" = has-session ] && exit "\${FAKE_HAS_SESSION:-1}"\nexit 0\n`,
    );
    const claude = join(fakes, 'claude');
    writeFileSync(claude, '#!/bin/sh\nexit 0\n');
    chmodSync(tmux, 0o755);
    chmodSync(claude, 0o755);
    mkdirSync(join(remote, 'Code/personal/dotfiles'), { recursive: true });
    mkdirSync(join(remote, '.claude/accounts/personal'), { recursive: true });
    return { local, remote, fakes, log, claude };
};

const run = (sb: ReturnType<typeof sandbox>, env: Record<string, string>) => {
    const proc = Bun.spawnSync({
        cmd: [
            process.execPath,
            index,
            'claude',
            'jarvis',
            'personal',
            'dotfiles',
        ],
        cwd: sb.local,
        env: {
            HOME: sb.local,
            PATH: `${sb.fakes}:/usr/bin:/bin`,
            PARITY_LOG: sb.log,
            PARITY_REMOTE_HOME: sb.remote,
            ...env,
        },
        stdin: Buffer.from('\n'),
        stdout: 'pipe',
        stderr: 'pipe',
        timeout: 30_000,
    });
    return {
        exitCode: proc.exitCode,
        stdout: proc.stdout.toString(),
        stderr: proc.stderr.toString(),
        calls: readFileSync(sb.log, 'utf8')
            .split('\x1e')
            .filter((r) => r.length > 0)
            .map((r) => r.split('\x1f')),
    };
};

const moshCall = [
    'mosh',
    MOSH_SERVER_OPTION,
    'jarvis',
    '--',
    'sh',
    '-c',
    CLAUDE_SCRIPT,
    'jarvis',
    'Code/personal/dotfiles',
    'personal',
    'personal/dotfiles',
    'personal:dotfiles',
];

const env = (sb: ReturnType<typeof sandbox>) => [
    '-e',
    `CLAUDE_CONFIG_DIR=${sb.remote}/.claude/accounts/personal`,
    '-e',
    'RIG_SESSION=personal/dotfiles',
];

describe('rig claude (sandboxed)', () => {
    test('creates the session, opens a claude window and attaches', () => {
        const sb = sandbox();
        const r = run(sb, {});
        expect(r.stderr).toBe('');
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toBe(
            '🚀 Launching Claude on jarvis [personal/dotfiles] via Mosh...\n',
        );
        expect(r.calls).toEqual([
            moshCall,
            ['tmux', 'has-session', '-t', '=personal/dotfiles'],
            [
                'tmux',
                'new-session',
                '-d',
                '-s',
                'personal/dotfiles',
                '-c',
                `${sb.remote}/Code/personal/dotfiles`,
                ...env(sb),
            ],
            [
                'tmux',
                'new-window',
                '-t',
                '=personal/dotfiles:',
                '-n',
                'claude',
                '-c',
                `${sb.remote}/Code/personal/dotfiles`,
                ...env(sb),
                sb.claude,
            ],
            ['tmux', 'attach-session', '-t', '=personal/dotfiles'],
        ]);
    });

    test('an existing session gets a new claude window', () => {
        const sb = sandbox();
        const r = run(sb, { FAKE_HAS_SESSION: '0' });
        expect(r.exitCode).toBe(0);
        expect(r.calls).toEqual([
            moshCall,
            ['tmux', 'has-session', '-t', '=personal/dotfiles'],
            [
                'tmux',
                'new-window',
                '-t',
                '=personal/dotfiles:',
                '-n',
                'claude',
                '-c',
                `${sb.remote}/Code/personal/dotfiles`,
                ...env(sb),
                sb.claude,
            ],
            ['tmux', 'attach-session', '-t', '=personal/dotfiles'],
        ]);
    });
});

describe('rig claude through the parity harness', () => {
    const base = {
        kind: 'run' as const,
        covers: [],
        jarvis: { skip: 'rig only' },
        rig: ['claude', 'jarvis', 'personal', 'dotfiles'],
    };
    const personal = {
        remoteDirs: ['Code/personal/dotfiles'],
        accounts: ['personal'],
    };
    const check = (c: ConnectCase) => {
        const failures = evaluate(c, 'rig', runConnectCase(c, 'rig'));
        if (failures.length > 0) {
            throw new Error(`${c.id} failed:\n${failures.join('\n')}`);
        }
    };

    test('claude missing on the host: the Enter pause, exit 1', () => {
        check({
            ...base,
            id: 'CL1',
            title: 'rig only: claude not found on the host',
            setup: personal,
            expect: {
                exitCode: 1,
                outputIncludes: [
                    'claude not found on jarvis',
                    'Press Enter to close...',
                ],
                calls: [
                    {
                        program: 'mosh',
                        argsPrefix: [MOSH_SERVER_OPTION, 'jarvis', '--'],
                    },
                ],
            },
        });
    });

    test('mosh missing: exit 1, no calls', () => {
        check({
            ...base,
            id: 'CL2',
            title: 'rig only: mosh missing',
            setup: { ...personal, missing: ['mosh'] },
            expect: {
                exitCode: 1,
                outputIncludes: [
                    '⚠️ mosh is not installed (brew install mosh)',
                ],
                calls: [],
            },
        });
    });
});

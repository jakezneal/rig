import {
    appendFileSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

const root = resolve(import.meta.dir, '..');
const index = resolve(root, 'index.ts');

const MISSING = `⚠️ ssh won't see rig's hosts until ~/.ssh/config includes them. Add this line above the first Host or Match line in ~/.ssh/config:\n    Include config.d/rig.conf\n`;
const EMPTY =
    'No hosts yet. Add one with: rig host add <name> --hostname <address>\n';
const HEADER = [
    '# Hosts managed by rig (rig host add, update, delete, list).',
    "# Lines rig doesn't manage are kept as they are.",
    '# ssh reads this file only if ~/.ssh/config has this line above its first Host or Match:',
    '#   Include config.d/rig.conf',
].join('\n');

// citty colours its help text and upper-cases positional names; compare plain text
const plain = (text: Buffer): string =>
    text.toString().replace(/\p{Cc}\[[0-9;]*m/gu, '');

/** A fresh sandbox: a home folder and an empty PATH folder, never the real home. */
const sandbox = (): { home: string; path: string } => {
    const home = realpathSync(mkdtempSync(join(tmpdir(), 'rig-host-cli-')));
    if (
        home === userInfo().homedir ||
        home === realpathSync(userInfo().homedir)
    ) {
        throw new Error('the sandbox home must not be the real home');
    }
    const path = join(home, 'empty-path');
    mkdirSync(path);
    return { home, path };
};

let box = { home: '', path: '' };
beforeEach(() => {
    box = sandbox();
});
afterEach(() => {
    rmSync(box.home, { recursive: true, force: true });
});

const rig = (...args: string[]) => {
    const proc = Bun.spawnSync({
        cmd: [process.execPath, index, ...args],
        cwd: root,
        env: { HOME: box.home, PATH: box.path },
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
    });
    return {
        exitCode: proc.exitCode,
        stdout: plain(proc.stdout),
        stderr: plain(proc.stderr),
    };
};

const confFile = (): string => join(box.home, '.ssh/config.d/rig.conf');
const sha = (path: string): string =>
    new Bun.CryptoHasher('sha256').update(readFileSync(path)).digest('hex');

describe('rig host (sandbox HOME, empty PATH)', () => {
    test('add, list, update, hand edit, update, delete, list', () => {
        let r = rig('host', 'list');
        expect(r).toEqual({ exitCode: 0, stdout: EMPTY, stderr: MISSING });
        expect(existsSync(join(box.home, '.ssh'))).toBe(false);

        r = rig(
            'host',
            'add',
            'rig-demo',
            '--hostname',
            '127.0.0.1',
            '--user',
            'demo',
            '--port',
            '2222',
            '--identity-file',
            '~/.ssh/id_demo',
        );
        expect(r).toEqual({
            exitCode: 0,
            stdout: 'Added host rig-demo to ~/.ssh/config.d/rig.conf\n',
            stderr: MISSING,
        });
        expect(readFileSync(confFile(), 'utf8')).toBe(
            `${HEADER}\n\nHost rig-demo\n    HostName 127.0.0.1\n    User demo\n    Port 2222\n    IdentityFile ~/.ssh/id_demo\n`,
        );
        expect(statSync(join(box.home, '.ssh')).mode & 0o777).toBe(0o700);
        expect(statSync(join(box.home, '.ssh/config.d')).mode & 0o777).toBe(
            0o700,
        );
        expect(statSync(confFile()).mode & 0o777).toBe(0o600);

        r = rig('host', 'list');
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toBe(
            'HOST      HOSTNAME   USER  PORT  IDENTITYFILE\nrig-demo  127.0.0.1  demo  2222  ~/.ssh/id_demo\n',
        );

        r = rig('host', 'update', 'rig-demo', '--port=2200');
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toBe(
            'Updated host rig-demo in ~/.ssh/config.d/rig.conf\n',
        );

        appendFileSync(
            confFile(),
            '    ForwardAgent yes # mine\n    # my note\n',
        );
        r = rig('host', 'update', 'rig-demo', '--user', 'other');
        expect(r.exitCode).toBe(0);
        expect(readFileSync(confFile(), 'utf8')).toBe(
            `${HEADER}\n\nHost rig-demo\n    HostName 127.0.0.1\n    User other\n    Port 2200\n    IdentityFile ~/.ssh/id_demo\n    ForwardAgent yes # mine\n    # my note\n`,
        );

        r = rig('host', 'delete', 'rig-demo');
        expect(r).toEqual({
            exitCode: 0,
            stdout: 'Deleted host rig-demo from ~/.ssh/config.d/rig.conf\n',
            stderr: MISSING,
        });
        expect(readFileSync(confFile(), 'utf8')).toBe(`${HEADER}\n`);

        r = rig('host', 'list');
        expect(r).toEqual({ exitCode: 0, stdout: EMPTY, stderr: MISSING });
    });

    test('no Include warning when ~/.ssh/config includes rig.conf at the top', () => {
        mkdirSync(join(box.home, '.ssh'), { mode: 0o700 });
        writeFileSync(
            join(box.home, '.ssh/config'),
            'Include config.d/rig.conf\n\nHost x\n',
        );
        const r = rig('host', 'add', 'rig-demo', '--user', 'demo');
        expect(r.exitCode).toBe(0);
        expect(r.stderr).toBe('');
    });

    test('an injection attempt exits 1 and leaves the file unchanged', () => {
        expect(rig('host', 'add', 'rig-demo', '--user', 'demo').exitCode).toBe(
            0,
        );
        const before = sha(confFile());
        const pwned = join(box.home, 'pwned');
        for (const args of [
            ['add', 'other', '--hostname', `x\nProxyCommand touch ${pwned}`],
            [
                'update',
                'rig-demo',
                '--hostname',
                `x\nProxyCommand touch ${pwned}`,
            ],
            ['update', 'rig-demo', '--user', 'a #'],
            ['update', 'rig-demo', '--identity-file', '~/k\nMatch exec x'],
            ['add', 'a\nProxyCommand x', '--user', 'demo'],
        ]) {
            const r = rig('host', ...args);
            expect(r.exitCode).toBe(1);
            expect(r.stdout).toBe('');
            expect(r.stderr).toStartWith('⚠️ Invalid ');
        }
        expect(sha(confFile())).toBe(before);
        expect(existsSync(pwned)).toBe(false);
        expect(
            readdirSync(join(box.home, '.ssh/config.d')).filter((f) =>
                f.startsWith('.rig.conf.'),
            ),
        ).toEqual([]);
    });

    test('list refuses a line rig cannot read safely', () => {
        expect(
            rig('host', 'add', 'rig-nas', '--hostname', '10.0.0.5').exitCode,
        ).toBe(0);
        appendFileSync(confFile(), '=Host other\n    User o\n');
        const before = sha(confFile());
        expect(rig('host', 'list')).toEqual({
            exitCode: 1,
            stdout: '',
            stderr: "⚠️ Line 8 of ~/.ssh/config.d/rig.conf uses = or quotes in a way rig can't edit safely; fix it by hand\n",
        });
        expect(sha(confFile())).toBe(before);
    });

    test.skipIf(!existsSync('/usr/bin/ssh'))(
        'ssh -G reads the file rig wrote',
        () => {
            expect(
                rig(
                    'host',
                    'add',
                    'rig-demo',
                    '--hostname',
                    '127.0.0.1',
                    '--user',
                    'demo',
                    '--port',
                    '2222',
                    '--identity-file',
                    '~/.ssh/id_demo',
                ).exitCode,
            ).toBe(0);
            // -G prints the resolved config and exits without connecting; -F skips ~/.ssh/config
            const proc = Bun.spawnSync({
                cmd: ['/usr/bin/ssh', '-G', '-F', confFile(), 'rig-demo'],
                env: { HOME: box.home, PATH: '/usr/bin:/bin' },
                stdin: 'ignore',
                stdout: 'pipe',
                stderr: 'pipe',
            });
            expect(proc.exitCode).toBe(0);
            const lines = proc.stdout.toString().split('\n');
            expect(lines).toContain('hostname 127.0.0.1');
            expect(lines).toContain('user demo');
            expect(lines).toContain('port 2222');
            const identity = lines.filter((l) => l.startsWith('identityfile '));
            expect(identity.some((l) => l.endsWith('/.ssh/id_demo'))).toBe(
                true,
            );
        },
    );

    test.skipIf(!existsSync('/usr/bin/ssh'))(
        'ssh -G reads the file after hand edits, update and delete',
        () => {
            const sshG = (alias: string): string[] => {
                const proc = Bun.spawnSync({
                    cmd: ['/usr/bin/ssh', '-G', '-F', confFile(), alias],
                    env: { HOME: box.home, PATH: '/usr/bin:/bin' },
                    stdin: 'ignore',
                    stdout: 'pipe',
                    stderr: 'pipe',
                });
                // ssh names the file in every config error it prints
                expect(proc.stderr.toString()).not.toContain('rig.conf');
                expect(proc.exitCode).toBe(0);
                return proc.stdout.toString().split('\n');
            };
            expect(
                rig('host', 'add', 'rig-demo', '--hostname', '127.0.0.1')
                    .exitCode,
            ).toBe(0);
            appendFileSync(
                confFile(),
                '    User old # my account\n    # note\n\n# the other one\nHost rig-other\n    HostName 127.0.0.2\n',
            );
            expect(
                rig(
                    'host',
                    'update',
                    'rig-demo',
                    '--user',
                    'demo',
                    '--port',
                    '2222',
                ).exitCode,
            ).toBe(0);
            expect(readFileSync(confFile(), 'utf8')).toBe(
                `${HEADER}\n\nHost rig-demo\n    HostName 127.0.0.1\n    User demo # my account\n    # note\n    Port 2222\n\n# the other one\nHost rig-other\n    HostName 127.0.0.2\n`,
            );
            let lines = sshG('rig-demo');
            expect(lines).toContain('hostname 127.0.0.1');
            expect(lines).toContain('user demo');
            expect(lines).toContain('port 2222');
            expect(sshG('rig-other')).toContain('hostname 127.0.0.2');

            expect(rig('host', 'delete', 'rig-demo').exitCode).toBe(0);
            expect(readFileSync(confFile(), 'utf8')).toBe(
                `${HEADER}\n\n# the other one\nHost rig-other\n    HostName 127.0.0.2\n`,
            );
            lines = sshG('rig-demo');
            expect(lines).toContain('hostname rig-demo');
            expect(lines).toContain('port 22');
            expect(sshG('rig-other')).toContain('hostname 127.0.0.2');
        },
    );

    test('argument errors print the reason and the usage line', () => {
        const cases: [string[], string][] = [
            [
                ['add', 'rig-demo'],
                '⚠️ rig host add needs at least one of --hostname, --user, --port, --identity-file\nUsage: rig host add <name> [--hostname <address>] [--user <user>] [--port <port>] [--identity-file <path>]\n',
            ],
            [
                ['update', 'rig-demo', '--proxy', 'x'],
                "⚠️ Unknown option '--proxy'\nUsage: rig host update <name> [--hostname <address>] [--user <user>] [--port <port>] [--identity-file <path>]\n",
            ],
            [
                ['delete', 'a', 'b'],
                '⚠️ Expected 1 argument: <name>\nUsage: rig host delete <name>\n',
            ],
            [['list', 'x'], '⚠️ Expected no arguments\nUsage: rig host list\n'],
        ];
        for (const [args, stderr] of cases) {
            const r = rig('host', ...args);
            expect(r).toEqual({ exitCode: 1, stdout: '', stderr });
        }
        expect(existsSync(join(box.home, '.ssh'))).toBe(false);
    });

    test('a missing name exits 1 (citty shows its usage)', () => {
        for (const kind of ['add', 'update', 'delete']) {
            expect(rig('host', kind).exitCode).toBe(1);
        }
        expect(existsSync(join(box.home, '.ssh'))).toBe(false);
    });
});

describe('rig host shape', () => {
    test('rig --help lists host', () => {
        const r = rig('--help');
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toMatch(/^\s+host\b/m);
        expect(r.stdout).toContain('Manage the ssh hosts rig keeps');
    });

    test('rig host --help lists its four commands', () => {
        const r = rig('host', '--help');
        expect(r.exitCode).toBe(0);
        for (const name of ['add', 'update', 'delete', 'list']) {
            expect(r.stdout).toMatch(new RegExp(`^\\s+${name}\\b`, 'm'));
        }
    });

    test('rig host add --help shows <NAME> and the four options', () => {
        const r = rig('host', 'add', '--help');
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toContain('<NAME>');
        for (const flag of [
            '--hostname',
            '--user',
            '--port',
            '--identity-file',
        ]) {
            expect(r.stdout).toContain(flag);
        }
    });

    test('rig host with no subcommand exits 1', () => {
        expect(rig('host').exitCode).toBe(1);
    });

    test('every file in src/commands/host/ imports only citty at the top', async () => {
        const dir = resolve(root, 'src/commands/host');
        const files = readdirSync(dir).sort();
        expect(files).toEqual([
            'add.ts',
            'delete.ts',
            'index.ts',
            'list.ts',
            'update.ts',
        ]);
        for (const file of files) {
            const source = await Bun.file(join(dir, file)).text();
            const statics = source.match(/^import .*$/gm) ?? [];
            expect(statics).toEqual(["import { defineCommand } from 'citty';"]);
        }
    });

    test('the host core modules never look up the home folder themselves', async () => {
        for (const file of ['host.ts', 'host-file.ts', 'ssh-config.ts']) {
            const source = await Bun.file(
                resolve(root, 'src/core', file),
            ).text();
            expect(source).not.toContain('homedir');
            expect(source).not.toContain('userInfo');
        }
    });
});

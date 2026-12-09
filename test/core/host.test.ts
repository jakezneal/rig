import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
    HOST_USAGE,
    planHostArgs,
    runHost,
    type HostCommandType,
} from '../../src/core/host.ts';

const ADD_USAGE =
    'Usage: rig host add <name> [--hostname <address>] [--user <user>] [--port <port>] [--identity-file <path>]';
const UPDATE_USAGE =
    'Usage: rig host update <name> [--hostname <address>] [--user <user>] [--port <port>] [--identity-file <path>]';
const MISSING = `⚠️ ssh won't see rig's hosts until ~/.ssh/config includes them. Add this line above the first Host or Match line in ~/.ssh/config:\n    Include config.d/rig.conf\n`;
const MISPLACED =
    "⚠️ The Include for rig's hosts in ~/.ssh/config comes after a Host or Match line, so ssh applies it only to that block. Move it above the first Host or Match line.\n";
const HEADER = [
    '# Hosts managed by rig (rig host add, update, delete, list).',
    "# Lines rig doesn't manage are kept as they are.",
    '# ssh reads this file only if ~/.ssh/config has this line above its first Host or Match:',
    '#   Include config.d/rig.conf',
].join('\n');

describe('HOST_USAGE', () => {
    test('has a usage line for each command', () => {
        expect(HOST_USAGE).toEqual({
            add: ADD_USAGE,
            update: UPDATE_USAGE,
            delete: 'Usage: rig host delete <name>',
            list: 'Usage: rig host list',
        });
    });
});

describe('planHostArgs', () => {
    test('add with every option', () => {
        expect(
            planHostArgs('add', [
                'rig-demo',
                '--hostname',
                '100.64.0.7',
                '--user=user_1',
                '--port',
                '65535',
                '--identity-file',
                '~/.ssh/id_ed25519',
            ]),
        ).toEqual({
            ok: true,
            name: 'rig-demo',
            values: {
                hostname: '100.64.0.7',
                user: 'user_1',
                port: '65535',
                identityFile: '~/.ssh/id_ed25519',
            },
        });
    });

    test.each([
        ['--hostname', 'box.tail1234.ts.net'],
        ['--hostname', 'fe80::1'],
        ['--identity-file', '/Users/x/.ssh/key+1'],
        ['--port', '1'],
    ])('accepts %s %s', (flag, value) => {
        expect(planHostArgs('update', ['rig-demo', flag, value]).ok).toBe(true);
    });

    test('delete and list', () => {
        expect(planHostArgs('delete', ['rig-demo'])).toEqual({
            ok: true,
            name: 'rig-demo',
            values: {},
        });
        expect(planHostArgs('list', [])).toEqual({
            ok: true,
            name: '',
            values: {},
        });
    });

    const usageErrors: [HostCommandType, string[], string][] = [
        ['add', ['a', '--x', 'y'], "Unknown option '--x'"],
        ['add', ['a', '-h1'], "Unknown option '-h1'"],
        ['add', ['a', '--port'], '--port needs a value'],
        ['add', ['a', 'b', '--user', 'u'], 'Expected 1 argument: <name>'],
        ['add', ['--user', 'u'], 'Expected 1 argument: <name>'],
        [
            'add',
            ['a'],
            'rig host add needs at least one of --hostname, --user, --port, --identity-file',
        ],
        [
            'update',
            ['a'],
            'rig host update needs at least one of --hostname, --user, --port, --identity-file',
        ],
        ['delete', ['a', '--user', 'u'], "Unknown option '--user'"],
        ['delete', [], 'Expected 1 argument: <name>'],
        ['delete', ['a', 'b'], 'Expected 1 argument: <name>'],
        ['list', ['a'], 'Expected no arguments'],
        ['list', ['--all'], "Unknown option '--all'"],
    ];
    for (const [kind, args, message] of usageErrors) {
        test(`${kind} ${args.join(' ')}: ${message}`, () => {
            expect(planHostArgs(kind, args)).toEqual({
                ok: false,
                message,
                usage: true,
            });
        });
    }

    const BAD = [
        '\n',
        '\r',
        '\t',
        ' ',
        '#',
        '"',
        "'",
        '\\',
        '=',
        '%',
        '$',
        '*',
        '?',
        '!',
        'é',
        '\u0000',
        '\u001B',
    ];
    const fields: [string, (bad: string) => string, string][] = [
        [
            '--hostname',
            (c) => `h${c}x`,
            '(use a host name or IP address: letters, numbers, ., -, _ and :)',
        ],
        [
            '--user',
            (c) => `u${c}x`,
            '(use letters, numbers, ., - and _, not starting with -)',
        ],
        ['--port', (c) => `2${c}2`, '(use a number from 1 to 65535)'],
        [
            '--identity-file',
            (c) => `~/.ssh/k${c}x`,
            '(use ~/… or an absolute path with letters, numbers, ., -, _, + and /)',
        ],
    ];
    const show = (value: string): string => value.replace(/\p{Cc}/gu, '?');
    for (const [flag, make, hint] of fields) {
        for (const c of BAD) {
            const value = make(c);
            test(`rejects ${flag} ${JSON.stringify(value)}`, () => {
                expect(planHostArgs('add', ['a', flag, value])).toEqual({
                    ok: false,
                    message: `Invalid ${flag} '${show(value)}' ${hint}`,
                    usage: false,
                });
            });
        }
        test(`rejects ${flag} with a leading - and an empty value`, () => {
            for (const value of ['-x', '']) {
                const plan = planHostArgs('update', ['a', flag, value]);
                expect(plan.ok).toBe(false);
            }
            expect(planHostArgs('add', ['a', `${flag}=`])).toEqual({
                ok: false,
                message: `Invalid ${flag} '' ${hint}`,
                usage: false,
            });
        });
    }

    test.each(BAD.map((c) => `n${c}x`))('rejects the name %j', (name) => {
        expect(planHostArgs('add', [name, '--user', 'u'])).toEqual({
            ok: false,
            message: `Invalid host name '${show(name)}' (use letters, numbers, ., - and _, not starting with - or .)`,
            usage: false,
        });
    });

    test.each(['.x', 'user@host', 'a:b', '..'])(
        'rejects the name %j',
        (name) => {
            expect(planHostArgs('delete', [name]).ok).toBe(false);
        },
    );

    test('a name with a leading - is an unknown option', () => {
        expect(planHostArgs('delete', ['-x']).ok).toBe(false);
    });

    test.each([
        ['--hostname', 'user@host'],
        ['--hostname', '::1'],
        ['--hostname', 'a'.repeat(256)],
        ['--user', '.'],
        ['--port', '0'],
        ['--port', '65536'],
        ['--port', '022'],
        ['--port', '123456'],
        ['--identity-file', 'id_rsa'],
        ['--identity-file', '~user/k'],
        ['--identity-file', '~/'],
        ['--identity-file', '%d/k'],
    ])('rejects %s %j', (flag, value) => {
        expect(planHostArgs('add', ['a', flag, value]).ok).toBe(false);
    });
});

describe('runHost', () => {
    let home = '';
    let out = '';
    let err = '';
    const run = (kind: HostCommandType, ...args: string[]): Promise<number> =>
        runHost(kind, args, {
            home,
            out: (text) => {
                out += text;
            },
            err: (text) => {
                err += text;
            },
        });
    const conf = (): string => join(home, '.ssh/config.d/rig.conf');

    beforeEach(() => {
        home = realpathSync(mkdtempSync(join(tmpdir(), 'rig-host-run-')));
        if (home === userInfo().homedir) {
            throw new Error('the test home must not be the real home');
        }
        out = '';
        err = '';
    });
    afterEach(() => {
        rmSync(home, { recursive: true, force: true });
    });

    test('list with no file says how to add a host and creates nothing', async () => {
        expect(await run('list')).toBe(0);
        expect(out).toBe(
            'No hosts yet. Add one with: rig host add <name> --hostname <address>\n',
        );
        expect(err).toBe(MISSING);
        expect(existsSync(join(home, '.ssh'))).toBe(false);
    });

    test('add, list, update, delete', async () => {
        expect(
            await run(
                'add',
                'rig-demo',
                '--hostname',
                '127.0.0.1',
                '--user',
                'demo',
            ),
        ).toBe(0);
        expect(out).toBe('Added host rig-demo to ~/.ssh/config.d/rig.conf\n');
        expect(err).toBe(MISSING);
        expect(readFileSync(conf(), 'utf8')).toBe(
            `${HEADER}\n\nHost rig-demo\n    HostName 127.0.0.1\n    User demo\n`,
        );

        out = '';
        err = '';
        expect(await run('list')).toBe(0);
        expect(out).toBe(
            'HOST      HOSTNAME   USER  PORT  IDENTITYFILE\nrig-demo  127.0.0.1  demo  -     -\n',
        );

        out = '';
        expect(await run('update', 'rig-demo', '--port', '2200')).toBe(0);
        expect(out).toBe('Updated host rig-demo in ~/.ssh/config.d/rig.conf\n');
        expect(readFileSync(conf(), 'utf8')).toBe(
            `${HEADER}\n\nHost rig-demo\n    HostName 127.0.0.1\n    User demo\n    Port 2200\n`,
        );

        out = '';
        expect(await run('delete', 'rig-demo')).toBe(0);
        expect(out).toBe(
            'Deleted host rig-demo from ~/.ssh/config.d/rig.conf\n',
        );
        expect(readFileSync(conf(), 'utf8')).toBe(`${HEADER}\n`);

        out = '';
        expect(await run('list')).toBe(0);
        expect(out).toBe(
            'No hosts yet. Add one with: rig host add <name> --hostname <address>\n',
        );
    });

    test('a duplicate add exits 1 and changes nothing', async () => {
        await run('add', 'rig-demo', '--user', 'a');
        const before = readFileSync(conf(), 'utf8');
        out = '';
        err = '';
        expect(await run('add', 'RIG-demo', '--user', 'b')).toBe(1);
        expect(out).toBe('');
        expect(err).toBe(
            "⚠️ Host 'RIG-demo' is already in ~/.ssh/config.d/rig.conf (use rig host update)\n",
        );
        expect(readFileSync(conf(), 'utf8')).toBe(before);
    });

    test('update and delete print the alias as the file spells it', async () => {
        await run('add', 'rig-demo', '--user', 'a');
        out = '';
        expect(await run('update', 'RIG-DEMO', '--user', 'b')).toBe(0);
        expect(out).toBe('Updated host rig-demo in ~/.ssh/config.d/rig.conf\n');
        out = '';
        expect(await run('delete', 'Rig-Demo')).toBe(0);
        expect(out).toBe(
            'Deleted host rig-demo from ~/.ssh/config.d/rig.conf\n',
        );
    });

    test('a line rig cannot edit safely stops update, delete and list', async () => {
        await run('add', 'rig-demo', '--user', 'a');
        writeFileSync(
            conf(),
            `${readFileSync(conf(), 'utf8')}=Host other\n    User o\n`,
        );
        const before = readFileSync(conf(), 'utf8');
        for (const [kind, ...rest] of [
            ['update', 'rig-demo', '--user', 'b'],
            ['delete', 'rig-demo'],
            ['list'],
        ] as const) {
            out = '';
            err = '';
            expect(await run(kind, ...rest)).toBe(1);
            expect(out).toBe('');
            expect(err).toBe(
                "⚠️ Line 8 of ~/.ssh/config.d/rig.conf uses = or quotes in a way rig can't edit safely; fix it by hand\n",
            );
        }
        expect(readFileSync(conf(), 'utf8')).toBe(before);
    });

    test.each(['update', 'delete'] as const)(
        '%s of a missing host with no file creates nothing',
        async (kind) => {
            const args =
                kind === 'update' ? ['rig-demo', '--user', 'x'] : ['rig-demo'];
            expect(await run(kind, ...args)).toBe(1);
            expect(out).toBe('');
            expect(err).toBe(
                "⚠️ Host 'rig-demo' is not in ~/.ssh/config.d/rig.conf\n",
            );
            expect(existsSync(join(home, '.ssh'))).toBe(false);
        },
    );

    test('usage errors print the reason and the usage line', async () => {
        expect(await run('add', 'rig-demo')).toBe(1);
        expect(err).toBe(
            `⚠️ rig host add needs at least one of --hostname, --user, --port, --identity-file\n${ADD_USAGE}\n`,
        );
        expect(existsSync(join(home, '.ssh'))).toBe(false);
    });

    test('invalid values print no usage line and touch nothing', async () => {
        expect(
            await run('add', 'rig-demo', '--hostname', 'x\nProxyCommand y'),
        ).toBe(1);
        expect(err).toBe(
            "⚠️ Invalid --hostname 'x?ProxyCommand y' (use a host name or IP address: letters, numbers, ., -, _ and :)\n",
        );
        expect(existsSync(join(home, '.ssh'))).toBe(false);
    });

    test('Include warnings', async () => {
        mkdirSync(join(home, '.ssh'), { mode: 0o700 });
        const main = join(home, '.ssh/config');
        writeFileSync(main, 'Include config.d/rig.conf\nHost x\n');
        expect(await run('list')).toBe(0);
        expect(err).toBe('');

        writeFileSync(main, 'Host x\nInclude config.d/rig.conf\n');
        expect(await run('list')).toBe(0);
        expect(err).toBe(MISPLACED);

        err = '';
        writeFileSync(main, 'Host x\n');
        expect(await run('add', 'rig-demo', '--user', 'a')).toBe(0);
        expect(err).toBe(MISSING);
    });

    test('a symlinked rig.conf is refused', async () => {
        const dir = join(home, '.ssh/config.d');
        mkdirSync(dir, { recursive: true });
        const target = join(home, 'elsewhere');
        writeFileSync(target, 'Host a\n');
        symlinkSync(target, join(dir, 'rig.conf'));
        for (const [kind, args] of [
            ['list', []],
            ['add', ['b', '--user', 'u']],
            ['delete', ['a']],
        ] as const) {
            err = '';
            expect(await run(kind, ...args)).toBe(1);
            expect(err).toBe(
                '⚠️ ~/.ssh/config.d/rig.conf is a symlink; rig only reads and writes a regular file there\n',
            );
        }
        expect(readFileSync(target, 'utf8')).toBe('Host a\n');
    });

    test('a write failure says nothing changed', async () => {
        await run('add', 'rig-demo', '--user', 'a');
        const dir = join(home, '.ssh/config.d');
        const before = readFileSync(conf(), 'utf8');
        chmodSync(dir, 0o500);
        try {
            err = '';
            expect(await run('update', 'rig-demo', '--user', 'b')).toBe(1);
            expect(err).toBe(
                "⚠️ Couldn't write ~/.ssh/config.d/rig.conf (EACCES); nothing changed\n",
            );
            expect(readFileSync(conf(), 'utf8')).toBe(before);
        } finally {
            chmodSync(dir, 0o700);
        }
    });
});

import { resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';
import {
    ACCOUNT_USAGE,
    parseAccountList,
    planAccountArgs,
    runAccount,
    type AccountCommandType,
    type AccountDeps,
    type AccountPlan,
} from '../../src/core/account.ts';
import { invalidNameMessage } from '../../src/core/names.ts';
import {
    ACCOUNT_ADD_SCRIPT,
    ACCOUNT_DELETE_SCRIPT,
    ACCOUNT_LIST_SCRIPT,
    ACCOUNT_LOGIN_SCRIPT,
    localAccountArgs,
    sshAccountArgs,
} from '../../src/core/remote-script.ts';

const SSH = '/fake/bin/ssh';
const PROMPT = (where: string) =>
    `Type google to delete the Claude account google on ${where}. This removes its login and settings and can't be undone: `;

type FakeOptions = {
    tty?: boolean;
    answer?: string | null;
    ssh?: string | null;
    capture?: { exitCode: number; stdout: string };
    inherit?: number;
};

/** Deps that record every call and never start a program. */
const fake = (opts: FakeOptions = {}) => {
    const log = {
        out: '',
        err: '',
        asked: [] as string[],
        found: [] as string[],
        captured: [] as string[][],
        inherited: [] as string[][],
    };
    const deps: AccountDeps = {
        out: (text) => {
            log.out += text;
        },
        err: (text) => {
            log.err += text;
        },
        stdinIsTTY: opts.tty ?? false,
        ask: (question) => {
            log.asked.push(question);
            return opts.answer === undefined ? null : opts.answer;
        },
        findProgram: (name) => {
            log.found.push(name);
            return opts.ssh === undefined ? SSH : opts.ssh;
        },
        runCapture: async (cmd) => {
            log.captured.push(cmd);
            return opts.capture ?? { exitCode: 0, stdout: 'rig/accounts\n' };
        },
        runInherit: async (cmd) => {
            log.inherited.push(cmd);
            return opts.inherit ?? 0;
        },
    };
    return { deps, log };
};

const NAME_ARITY = 'Expected 1 or 2 arguments: [host] <name>';

describe('ACCOUNT_USAGE', () => {
    test('one usage line per command, with the host optional and first', () => {
        expect(ACCOUNT_USAGE).toEqual({
            list: 'Usage: rig account list [host]',
            add: 'Usage: rig account add [host] <name>',
            login: 'Usage: rig account login [host] <name>',
            delete: 'Usage: rig account delete [host] <name> [--yes]',
        });
    });
});

describe('planAccountArgs', () => {
    const ok: [
        AccountCommandType,
        string[],
        Omit<Extract<AccountPlan, { ok: true }>, 'ok'>,
    ][] = [
        ['list', [], { where: 'this machine', yes: false }],
        ['list', ['jarvis'], { host: 'jarvis', where: 'jarvis', yes: false }],
        [
            'add',
            ['google'],
            { name: 'google', where: 'this machine', yes: false },
        ],
        [
            'add',
            ['jarvis', 'google'],
            { host: 'jarvis', name: 'google', where: 'jarvis', yes: false },
        ],
        [
            'login',
            ['u@jarvis', 'google'],
            { host: 'u@jarvis', name: 'google', where: 'u@jarvis', yes: false },
        ],
        [
            'delete',
            ['google'],
            { name: 'google', where: 'this machine', yes: false },
        ],
        [
            'delete',
            ['jarvis', '--yes', 'google'],
            { host: 'jarvis', name: 'google', where: 'jarvis', yes: true },
        ],
        [
            'delete',
            ['--yes', 'google', '--yes'],
            { name: 'google', where: 'this machine', yes: true },
        ],
    ];
    for (const [kind, args, want] of ok) {
        test(`${kind} ${args.join(' ')}`, () => {
            const plan = planAccountArgs(kind, args);
            expect(plan).toEqual({ ok: true, ...want });
        });
    }

    test('the local form has no host and the remote form has one', () => {
        const local = planAccountArgs('add', ['google']);
        expect(local.ok && local.host).toBeUndefined();
        const list = planAccountArgs('list', []);
        expect(list.ok && list.name).toBeUndefined();
    });
});

describe('bad input is refused before any program is looked for or started (AC9)', () => {
    const bad: [AccountCommandType, string[], string, boolean][] = [
        ['list', ['a', 'b'], 'Expected 0 or 1 arguments: [host]', true],
        ['list', ['--yes'], "Unknown option '--yes'", true],
        ['list', ['bad$h'], "Invalid host 'bad$h'", false],
        ['list', ['-x'], "Unknown option '-x'", true],
        ['add', [], NAME_ARITY, true],
        ['add', ['a', 'b', 'c'], NAME_ARITY, true],
        ['add', ['jarvis', 'google', '--yes'], "Unknown option '--yes'", true],
        ['add', ['-x'], "Unknown option '-x'", true],
        ['add', ['bad$h', 'google'], "Invalid host 'bad$h'", false],
        ['login', [], NAME_ARITY, true],
        ['login', ['google', '--yes'], "Unknown option '--yes'", true],
        [
            'login',
            ['google', '--profile', 'x'],
            "Unknown option '--profile'",
            true,
        ],
        ['delete', [], NAME_ARITY, true],
        ['delete', ['--yes'], NAME_ARITY, true],
        ['delete', ['a', 'b', 'c', '--yes'], NAME_ARITY, true],
        ['delete', ['google', '--yes=1'], '--yes takes no value', true],
        ['delete', ['google', '--force'], "Unknown option '--force'", true],
        ['delete', ['-jarvis', 'google'], "Unknown option '-jarvis'", true],
        [
            'delete',
            ['bad host', 'google', '--yes'],
            "Invalid host 'bad host'",
            false,
        ],
    ];
    for (const kind of ['add', 'login', 'delete'] as const) {
        for (const name of ['', '.', '..', 'a/b', 'a b', 'x!']) {
            bad.push([kind, [name], invalidNameMessage(name), false]);
            bad.push([kind, ['jarvis', name], invalidNameMessage(name), false]);
        }
        // list leaves dot folders out, so an account named like one could never be listed
        for (const name of ['.foo', '.hidden', '.-x']) {
            const message = `Invalid account name '${name}' (can't start with .)`;
            bad.push([kind, [name], message, false]);
            bad.push([kind, ['jarvis', name], message, false]);
        }
    }
    for (const [kind, args, message, usage] of bad) {
        test(`${kind} ${JSON.stringify(args)}`, async () => {
            expect(planAccountArgs(kind, args)).toEqual({
                ok: false,
                message,
                usage,
            });
            const { deps, log } = fake({ tty: true, answer: 'google' });
            expect(await runAccount(kind, args, deps)).toBe(1);
            expect(log.out).toBe('');
            expect(log.err).toBe(
                usage
                    ? `⚠️ ${message}\n${ACCOUNT_USAGE[kind]}\n`
                    : `⚠️ ${message}\n`,
            );
            expect(log.found).toEqual([]);
            expect(log.asked).toEqual([]);
            expect(log.captured).toEqual([]);
            expect(log.inherited).toEqual([]);
        });
    }
});

describe('parseAccountList', () => {
    test('ignores login noise before the marker and sorts the names', () => {
        expect(
            parseAccountList(
                'Welcome!\nmotd\nrig/accounts\nzeta\nalpha\n',
                'h',
            ),
        ).toEqual({ ok: true, names: ['alpha', 'zeta'] });
    });
    test('reads after the last marker', () => {
        expect(
            parseAccountList('rig/accounts\nnoise\nrig/accounts\na\n', 'h'),
        ).toEqual({ ok: true, names: ['a'] });
    });
    test('leaves out names rig would refuse and blank lines', () => {
        expect(
            parseAccountList(
                'rig/accounts\nok\nbad name\n-x\n..\n.hidden\n\nx$y\nok.2_b-c\n',
                'h',
            ),
        ).toEqual({ ok: true, names: ['ok', 'ok.2_b-c'] });
    });
    test('a folder named like the old marker is a line to filter, not a marker', () => {
        expect(
            parseAccountList(
                'motd\nrig/accounts\nalpha\nrig-accounts:\nzeta\n',
                'h',
            ),
        ).toEqual({ ok: true, names: ['alpha', 'zeta'] });
    });
    test('no accounts', () => {
        expect(parseAccountList('rig/accounts\n', 'h')).toEqual({
            ok: true,
            names: [],
        });
    });
    test('no marker is an unexpected reply', () => {
        expect(parseAccountList('alpha\n', 'jarvis')).toEqual({
            ok: false,
            message: 'Unexpected reply from jarvis',
        });
        expect(parseAccountList('', 'this machine')).toEqual({
            ok: false,
            message: 'Unexpected reply from this machine',
        });
    });
});

describe('runAccount list', () => {
    test('remote: one ssh call, the names one per line', async () => {
        const { deps, log } = fake({
            capture: { exitCode: 0, stdout: 'motd\nrig/accounts\nb\na\n' },
        });
        expect(await runAccount('list', ['jarvis'], deps)).toBe(0);
        expect(log.found).toEqual(['ssh']);
        expect(log.captured).toEqual([
            [SSH, ...sshAccountArgs('jarvis', ACCOUNT_LIST_SCRIPT, [])],
        ]);
        expect(log.inherited).toEqual([]);
        expect(log.out).toBe('a\nb\n');
        expect(log.err).toBe('');
    });
    test('local: /bin/sh, no ssh lookup', async () => {
        const { deps, log } = fake({
            ssh: null,
            capture: { exitCode: 0, stdout: 'rig/accounts\npersonal\n' },
        });
        expect(await runAccount('list', [], deps)).toBe(0);
        expect(log.found).toEqual([]);
        expect(log.captured).toEqual([
            localAccountArgs(ACCOUNT_LIST_SCRIPT, []),
        ]);
        expect(log.out).toBe('personal\n');
    });
    test('remote with no accounts says how to add one', async () => {
        const { deps, log } = fake();
        expect(await runAccount('list', ['jarvis'], deps)).toBe(0);
        expect(log.out).toBe(
            'No Claude accounts on jarvis. Add one with: rig account add jarvis <name>\n',
        );
    });
    test('local with no accounts says how to add one', async () => {
        const { deps, log } = fake();
        expect(await runAccount('list', [], deps)).toBe(0);
        expect(log.out).toBe(
            'No Claude accounts on this machine. Add one with: rig account add <name>\n',
        );
    });
    test('an unexpected reply fails', async () => {
        const { deps, log } = fake({ capture: { exitCode: 0, stdout: 'x\n' } });
        expect(await runAccount('list', ['jarvis'], deps)).toBe(1);
        expect(log.out).toBe('');
        expect(log.err).toBe('⚠️ Unexpected reply from jarvis\n');
    });
    test("ssh's exit code passes through and rig adds nothing", async () => {
        const { deps, log } = fake({ capture: { exitCode: 255, stdout: '' } });
        expect(await runAccount('list', ['jarvis'], deps)).toBe(255);
        expect(log.out).toBe('');
        expect(log.err).toBe('');
    });
});

describe('runAccount add', () => {
    test('remote: success names the host and the login command', async () => {
        const { deps, log } = fake({ capture: { exitCode: 0, stdout: '' } });
        expect(await runAccount('add', ['jarvis', 'google'], deps)).toBe(0);
        expect(log.captured).toEqual([
            [SSH, ...sshAccountArgs('jarvis', ACCOUNT_ADD_SCRIPT, ['google'])],
        ]);
        expect(log.out).toBe(
            'Added Claude account google on jarvis. Log in with: rig account login jarvis google\n',
        );
    });
    test('local: success names this machine', async () => {
        const { deps, log } = fake({ capture: { exitCode: 0, stdout: '' } });
        expect(await runAccount('add', ['google'], deps)).toBe(0);
        expect(log.found).toEqual([]);
        expect(log.captured).toEqual([
            localAccountArgs(ACCOUNT_ADD_SCRIPT, ['google']),
        ]);
        expect(log.out).toBe(
            'Added Claude account google on this machine. Log in with: rig account login google\n',
        );
    });
    test("a failure passes the script's exit code through with no success line", async () => {
        const { deps, log } = fake({ capture: { exitCode: 1, stdout: '' } });
        expect(await runAccount('add', ['jarvis', 'google'], deps)).toBe(1);
        expect(log.out).toBe('');
        expect(log.err).toBe('');
    });
});

describe('runAccount login', () => {
    for (const tty of [true, false]) {
        test(`remote with stdin ${tty ? '' : 'not '}a terminal`, async () => {
            const { deps, log } = fake({ tty, inherit: 0 });
            expect(await runAccount('login', ['jarvis', 'google'], deps)).toBe(
                0,
            );
            expect(log.captured).toEqual([]);
            expect(log.inherited).toEqual([
                [
                    SSH,
                    ...sshAccountArgs(
                        'jarvis',
                        ACCOUNT_LOGIN_SCRIPT,
                        ['google'],
                        tty,
                    ),
                ],
            ]);
            // The script prints the banner once its checks pass, so rig prints nothing
            expect(log.out).toBe('');
        });
    }
    test('local: /bin/sh with the terminal, exit code passed through', async () => {
        const { deps, log } = fake({ ssh: null, tty: true, inherit: 7 });
        expect(await runAccount('login', ['google'], deps)).toBe(7);
        expect(log.found).toEqual([]);
        expect(log.inherited).toEqual([
            localAccountArgs(ACCOUNT_LOGIN_SCRIPT, ['google']),
        ]);
        expect(log.out).toBe('');
        expect(log.err).toBe('');
    });
});

describe('runAccount delete', () => {
    test('without a terminal and without --yes, nothing is looked for, asked or run (AC7)', async () => {
        const { deps, log } = fake({ tty: false, answer: 'google' });
        expect(await runAccount('delete', ['jarvis', 'google'], deps)).toBe(1);
        expect(log.err).toBe(
            "⚠️ rig account delete needs --yes when stdin isn't a terminal\n",
        );
        expect(log.out).toBe('');
        expect(log.found).toEqual([]);
        expect(log.asked).toEqual([]);
        expect(log.captured).toEqual([]);
    });
    for (const answer of [null, '', 'Google', 'google ', 'y', 'jarvis']) {
        test(`answer ${JSON.stringify(answer)} cancels with no run (AC6)`, async () => {
            const { deps, log } = fake({ tty: true, answer });
            expect(await runAccount('delete', ['jarvis', 'google'], deps)).toBe(
                1,
            );
            expect(log.asked).toEqual([PROMPT('jarvis')]);
            expect(log.err).toBe('Cancelled. Nothing was deleted.\n');
            // At end of input the prompt line was never ended
            expect(log.out).toBe(answer === null ? '\n' : '');
            expect(log.captured).toEqual([]);
            expect(log.inherited).toEqual([]);
        });
    }
    test('the exact name runs the delete once (AC8)', async () => {
        const { deps, log } = fake({
            tty: true,
            answer: 'google',
            capture: { exitCode: 0, stdout: '' },
        });
        expect(await runAccount('delete', ['jarvis', 'google'], deps)).toBe(0);
        expect(log.asked).toEqual([PROMPT('jarvis')]);
        expect(log.captured).toEqual([
            [
                SSH,
                ...sshAccountArgs('jarvis', ACCOUNT_DELETE_SCRIPT, ['google']),
            ],
        ]);
        expect(log.out).toBe('Deleted Claude account google on jarvis\n');
        expect(log.err).toBe('');
    });
    test('the local prompt names this machine', async () => {
        const { deps, log } = fake({
            tty: true,
            answer: 'google',
            capture: { exitCode: 0, stdout: '' },
        });
        expect(await runAccount('delete', ['google'], deps)).toBe(0);
        expect(log.asked).toEqual([PROMPT('this machine')]);
        expect(log.found).toEqual([]);
        expect(log.captured).toEqual([
            localAccountArgs(ACCOUNT_DELETE_SCRIPT, ['google']),
        ]);
        expect(log.out).toBe('Deleted Claude account google on this machine\n');
    });
    for (const tty of [true, false]) {
        test(`--yes never asks (stdin ${tty ? '' : 'not '}a terminal)`, async () => {
            const { deps, log } = fake({
                tty,
                capture: { exitCode: 0, stdout: '' },
            });
            expect(
                await runAccount('delete', ['jarvis', 'google', '--yes'], deps),
            ).toBe(0);
            expect(log.asked).toEqual([]);
            expect(log.captured).toHaveLength(1);
            expect(log.out).toBe('Deleted Claude account google on jarvis\n');
        });
    }
    test('a failure passes the exit code through with no success line', async () => {
        const { deps, log } = fake({ capture: { exitCode: 1, stdout: '' } });
        expect(
            await runAccount('delete', ['jarvis', 'google', '--yes'], deps),
        ).toBe(1);
        expect(log.out).toBe('');
    });
});

describe('ssh missing (AC10)', () => {
    const cases: [AccountCommandType, string[]][] = [
        ['list', ['jarvis']],
        ['add', ['jarvis', 'google']],
        ['login', ['jarvis', 'google']],
        ['delete', ['jarvis', 'google', '--yes']],
        ['delete', ['jarvis', 'google']],
    ];
    for (const [kind, args] of cases) {
        test(`${kind} ${args.join(' ')} fails before asking or running`, async () => {
            const { deps, log } = fake({
                ssh: null,
                tty: true,
                answer: 'google',
            });
            expect(await runAccount(kind, args, deps)).toBe(1);
            expect(log.err).toBe('⚠️ ssh is not installed\n');
            expect(log.out).toBe('');
            expect(log.asked).toEqual([]);
            expect(log.captured).toEqual([]);
            expect(log.inherited).toEqual([]);
        });
    }
    test("login: ssh's exit code passes through", async () => {
        const { deps } = fake({ inherit: 255 });
        expect(await runAccount('login', ['jarvis', 'google'], deps)).toBe(255);
    });
});

describe('the account core (AC12)', () => {
    test('never reads config.toml', async () => {
        const source = await Bun.file(
            resolve(import.meta.dir, '../../src/core/account.ts'),
        ).text();
        const imports = source.match(/^import [\s\S]*? from .*$/gm) ?? [];
        expect(imports.length).toBeGreaterThan(0);
        expect(imports.join('\n')).not.toContain('config');
        expect(source).not.toContain('loadConfig');
    });
});

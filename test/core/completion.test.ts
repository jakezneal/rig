import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'bun:test';
import { defineCommand, type ArgsDef } from 'citty';
import { main } from '../../src/cli.ts';
import {
    describeCommands,
    VALUE_KINDS,
    valueAction,
    ValueKind,
    zshCompletion,
    type CompletionNode,
} from '../../src/core/completion.ts';
import { SUPPORTED_SHELLS } from '../../src/core/shell-init.ts';

const dirs: string[] = [];
afterEach(() => {
    for (const d of dirs.splice(0)) {
        rmSync(d, { recursive: true, force: true });
    }
});

const zshSyntax = (script: string) => {
    const dir = mkdtempSync(join(tmpdir(), 'rig-completion-'));
    dirs.push(dir);
    const file = join(dir, 'init.zsh');
    writeFileSync(file, script);
    const proc = Bun.spawnSync({
        cmd: ['/bin/zsh', '-n', file],
        stdout: 'pipe',
        stderr: 'pipe',
    });
    return { exitCode: proc.exitCode, stderr: proc.stderr.toString() };
};

const fakeTree = defineCommand({
    meta: () => ({ name: 'fake', description: 'The fake root' }),
    subCommands: () =>
        Promise.resolve({
            grp: () =>
                Promise.resolve(
                    defineCommand({
                        meta: Promise.resolve({ description: 'A group' }),
                        subCommands: {
                            leaf: () =>
                                defineCommand({
                                    meta: { description: 'A leaf' },
                                    args: (): ArgsDef => ({
                                        target: {
                                            type: 'positional',
                                            required: true,
                                        },
                                        extra: {
                                            type: 'positional',
                                            required: false,
                                        },
                                        label: {
                                            type: 'string',
                                            description: 'A label',
                                        },
                                        loud: {
                                            type: 'boolean',
                                            description: 'Be loud',
                                        },
                                        level: {
                                            type: 'enum',
                                            options: ['low', 'high'],
                                            description: 'A level',
                                        },
                                    }),
                                }),
                        },
                    }),
                ),
            secret: defineCommand({ meta: { hidden: true } }),
            plain: Promise.resolve(
                defineCommand({ meta: { description: 'Plain' } }),
            ),
        }),
});

const node = (
    name: string,
    description: string,
    parts: Partial<CompletionNode> = {},
): CompletionNode => ({
    name,
    description,
    positionals: [],
    options: [],
    subcommands: [],
    ...parts,
});

describe('describeCommands', () => {
    test('resolves lazy groups, meta and args, and skips hidden commands', async () => {
        expect(await describeCommands(fakeTree)).toEqual(
            node('fake', 'The fake root', {
                subcommands: [
                    node('grp', 'A group', {
                        subcommands: [
                            node('leaf', 'A leaf', {
                                positionals: [
                                    {
                                        name: 'target',
                                        required: true,
                                        kind: ValueKind.none,
                                    },
                                    {
                                        name: 'extra',
                                        required: false,
                                        kind: ValueKind.none,
                                    },
                                ],
                                options: [
                                    {
                                        name: 'label',
                                        description: 'A label',
                                        takesValue: true,
                                        kind: ValueKind.none,
                                    },
                                    {
                                        name: 'loud',
                                        description: 'Be loud',
                                        takesValue: false,
                                        kind: ValueKind.none,
                                    },
                                    {
                                        name: 'level',
                                        description: 'A level',
                                        takesValue: true,
                                        kind: ValueKind.none,
                                        choices: ['low', 'high'],
                                    },
                                ],
                            }),
                        ],
                    }),
                    node('plain', 'Plain'),
                ],
            }),
        );
    });

    test('the top level is the set of commands citty resolves from main', async () => {
        const sub =
            typeof main.subCommands === 'function'
                ? await main.subCommands()
                : await main.subCommands;
        const tree = await describeCommands(main);
        expect(new Set(tree.subcommands.map((s) => s.name))).toEqual(
            new Set(Object.keys(sub ?? {})),
        );
    });

    test('host has add, update, delete and list, and connect.host completes hosts', async () => {
        const tree = await describeCommands(main);
        const host = tree.subcommands.find((s) => s.name === 'host');
        expect(host?.subcommands.map((s) => s.name)).toEqual([
            'add',
            'update',
            'delete',
            'list',
        ]);
        const connect = tree.subcommands.find((s) => s.name === 'connect');
        expect(connect?.positionals[0]).toEqual({
            name: 'host',
            required: true,
            kind: ValueKind.host,
        });
    });
});

describe('VALUE_KINDS', () => {
    test('every key names an argument in the real command tree', async () => {
        const tree = await describeCommands(main);
        for (const key of Object.keys(VALUE_KINDS)) {
            const words = key.split(' ');
            const arg = words.pop();
            let current: CompletionNode | undefined = tree;
            for (const word of words) {
                current = current?.subcommands.find((s) => s.name === word);
            }
            const names = [
                ...(current?.positionals ?? []),
                ...(current?.options ?? []),
            ].map((a) => a.name);
            expect(names).toContain(arg as string);
        }
    });

    test('every kind maps to a zsh action', () => {
        for (const kind of Object.values(VALUE_KINDS)) {
            expect(typeof valueAction(kind, SUPPORTED_SHELLS)).toBe('string');
        }
        expect(valueAction(ValueKind.shell, ['zsh'])).toBe('(zsh)');
        expect(valueAction(ValueKind.host, ['zsh'])).toBe('_rig_hosts');
        expect(valueAction(ValueKind.file, ['zsh'])).toBe('_files');
        expect(valueAction(ValueKind.none, ['zsh'])).toBe('_rig_none');
    });
});

describe('zshCompletion', () => {
    test('the real tree is valid zsh with no command substitution, no compinit and the rig.conf path', async () => {
        const script = zshCompletion(
            await describeCommands(main),
            SUPPORTED_SHELLS,
        );
        expect(script).not.toContain('$(');
        expect(script).not.toContain('`');
        expect(script).not.toContain('compinit');
        expect(script).toContain('.ssh/config.d/rig.conf');
        expect(zshSyntax(script)).toEqual({ exitCode: 0, stderr: '' });
    });

    test('descriptions with quotes, brackets, colons, backslashes, $, backticks and ! stay valid zsh', () => {
        const weird = "it's [x] a:b \\ $HOME `id` !x";
        const leaf = node('weird', weird, {
            options: [
                {
                    name: 'flag',
                    description: weird,
                    takesValue: false,
                    kind: ValueKind.none,
                },
                {
                    name: 'val',
                    description: weird,
                    takesValue: true,
                    kind: ValueKind.none,
                },
            ],
        });
        const script = zshCompletion(
            node('rig', 'root', { subcommands: [leaf] }),
            SUPPORTED_SHELLS,
        );
        expect(zshSyntax(script)).toEqual({ exitCode: 0, stderr: '' });
    });
});

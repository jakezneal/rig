import {
    mkdirSync,
    mkdtempSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import {
    configPath,
    EMPTY_CONFIG,
    loadConfig,
    loadConfigOrReport,
    parseConfig,
} from '../../src/core/config.ts';
import { invalidNameMessage } from '../../src/core/names.ts';

describe('configPath', () => {
    test('an absolute XDG_CONFIG_HOME is used', () => {
        expect(configPath({ home: '/h', xdgConfigHome: '/x/conf' })).toBe(
            '/x/conf/rig/config.toml',
        );
    });
    test('a relative XDG_CONFIG_HOME is ignored', () => {
        expect(configPath({ home: '/h', xdgConfigHome: 'conf' })).toBe(
            '/h/.config/rig/config.toml',
        );
    });
    test('an empty XDG_CONFIG_HOME is ignored', () => {
        expect(configPath({ home: '/h', xdgConfigHome: '' })).toBe(
            '/h/.config/rig/config.toml',
        );
    });
    test('no XDG_CONFIG_HOME falls back to ~/.config', () => {
        expect(configPath({ home: '/h' })).toBe('/h/.config/rig/config.toml');
    });
});

const clientsOf = (text: string): [string, unknown][] => {
    const config = parseConfig(text);
    if ('error' in config) {
        throw new Error(config.error);
    }
    return [...config.clients];
};

describe('parseConfig accepts', () => {
    test('an empty file', () => {
        expect(clientsOf('')).toEqual([]);
    });
    test('an account override', () => {
        expect(
            clientsOf('[clients.sqdstudio]\naccount = "personal"\n'),
        ).toEqual([['sqdstudio', { account: 'personal' }]]);
    });
    test('a quoted client key with a dot', () => {
        expect(clientsOf('[clients."sqd.studio"]\naccount = "p"\n')).toEqual([
            ['sqd.studio', { account: 'p' }],
        ]);
    });
    test('an empty client table', () => {
        expect(clientsOf('[clients.x]\n')).toEqual([['x', {}]]);
    });
});

describe('parseConfig rejects', () => {
    const rejects = (text: string, error: string) => {
        expect(parseConfig(text)).toEqual({ error });
    };
    test('a syntax error, with Bun’s message', () => {
        const r = parseConfig('a = ');
        expect(r).toEqual({ error: expect.stringContaining('TOML Parse') });
    });
    test('an unknown top-level key', () => {
        rejects('foo = 1\n', "unknown key 'foo'");
    });
    test('an unknown client key', () => {
        rejects(
            '[clients.x]\nacount = "p"\n',
            "unknown key 'clients.x.acount'",
        );
    });
    test('clients that is not a table', () => {
        rejects('clients = 1\n', "'clients' must be a table");
    });
    test('an array of client tables', () => {
        rejects('[[clients]]\n', "'clients' must be a table");
    });
    test('a client that is not a table', () => {
        rejects('[clients]\nx = "y"\n', "'clients.x' must be a table");
    });
    test('a numeric account', () => {
        rejects(
            '[clients.x]\naccount = 1\n',
            "'clients.x.account' must be a string",
        );
    });
    test('a date account', () => {
        rejects(
            '[clients.x]\naccount = 2026-12-11\n',
            "'clients.x.account' must be a string",
        );
    });
    test.each(['..', 'a/b', '-x', ''])('the account %j', (account) => {
        rejects(
            `[clients.x]\naccount = ${JSON.stringify(account)}\n`,
            `'clients.x.account': ${invalidNameMessage(account)}`,
        );
    });
    test('an invalid client key', () => {
        rejects(
            '[clients."a/b"]\naccount = "p"\n',
            `'clients.a/b': ${invalidNameMessage('a/b')}`,
        );
    });
});

describe('parseConfig keys', () => {
    test('__proto__ and constructor are plain clients, with nothing inherited', () => {
        const config = parseConfig(
            '[clients.__proto__]\naccount = "a"\n[clients.constructor]\n',
        );
        if ('error' in config) {
            throw new Error(config.error);
        }
        expect(config.clients.get('__proto__')).toEqual({ account: 'a' });
        expect(config.clients.get('constructor')).toEqual({});
        expect(config.clients.get('toString')).toBeUndefined();
        expect(EMPTY_CONFIG.clients.get('constructor')).toBeUndefined();
    });
});

describe('loadConfig', () => {
    const homes: string[] = [];
    afterEach(() => {
        for (const h of homes.splice(0)) {
            rmSync(h, { recursive: true, force: true });
        }
    });
    const home = (): string => {
        const h = realpathSync(mkdtempSync(join(tmpdir(), 'rig-config-')));
        homes.push(h);
        return h;
    };
    const write = (h: string, text: string): string => {
        const file = join(h, '.config/rig/config.toml');
        mkdirSync(join(h, '.config/rig'), { recursive: true });
        writeFileSync(file, text);
        return file;
    };

    test('a missing file gives the empty config', async () => {
        expect(await loadConfig({ home: home() })).toBe(EMPTY_CONFIG);
    });
    test('a valid file gives the override', async () => {
        const h = home();
        write(h, '[clients.sqdstudio]\naccount = "personal"\n');
        const config = await loadConfig({ home: h });
        if ('error' in config) {
            throw new Error(config.error);
        }
        expect(config.clients.get('sqdstudio')).toEqual({
            account: 'personal',
        });
    });
    test('XDG_CONFIG_HOME is followed', async () => {
        const h = home();
        const xdg = join(h, 'xdg');
        mkdirSync(join(xdg, 'rig'), { recursive: true });
        writeFileSync(
            join(xdg, 'rig/config.toml'),
            '[clients.a]\naccount = "b"\n',
        );
        const config = await loadConfig({ home: h, xdgConfigHome: xdg });
        if ('error' in config) {
            throw new Error(config.error);
        }
        expect(config.clients.get('a')).toEqual({ account: 'b' });
    });
    test('a folder at the config path can’t be read', async () => {
        const h = home();
        const path = join(h, '.config/rig/config.toml');
        mkdirSync(path, { recursive: true });
        expect(await loadConfig({ home: h })).toEqual({
            error: `Can't read config ${path}: EISDIR`,
        });
    });
    test('an invalid file names the absolute path', async () => {
        const h = home();
        const path = write(h, 'foo = 1\n');
        expect(await loadConfig({ home: h })).toEqual({
            error: `Invalid config ${path}: unknown key 'foo'`,
        });
    });
});

describe('loadConfigOrReport', () => {
    const homes: string[] = [];
    const exitCode = process.exitCode;
    afterEach(() => {
        process.exitCode = exitCode ?? 0;
        for (const h of homes.splice(0)) {
            rmSync(h, { recursive: true, force: true });
        }
    });
    const home = (): string => {
        const h = realpathSync(mkdtempSync(join(tmpdir(), 'rig-config-')));
        homes.push(h);
        return h;
    };
    const run = async (
        h: string,
    ): Promise<{ config: unknown; stderr: string; exitCode: unknown }> => {
        process.exitCode = 0;
        let stderr = '';
        const spy = spyOn(process.stderr, 'write').mockImplementation(
            (chunk: unknown): boolean => {
                stderr += String(chunk);
                return true;
            },
        );
        try {
            const config = await loadConfigOrReport({ home: h });
            return { config, stderr, exitCode: process.exitCode };
        } finally {
            spy.mockRestore();
        }
    };

    test('a missing file gives the empty config and reports nothing', async () => {
        expect(await run(home())).toEqual({
            config: EMPTY_CONFIG,
            stderr: '',
            exitCode: 0,
        });
    });
    test('an invalid file is reported and sets exit code 1', async () => {
        const h = home();
        const path = join(h, '.config/rig/config.toml');
        mkdirSync(join(h, '.config/rig'), { recursive: true });
        writeFileSync(path, 'foo = 1\n');
        expect(await run(h)).toEqual({
            config: null,
            stderr: `⚠️ Invalid config ${path}: unknown key 'foo'\n`,
            exitCode: 1,
        });
    });
});

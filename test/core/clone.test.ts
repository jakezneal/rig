import { describe, expect, test } from 'bun:test';
import {
    CLONE_USAGE,
    isValidRepoUrl,
    planClone,
    repoNameFromUrl,
} from '../../src/core/clone.ts';
import { sqdstudio } from './fixtures.ts';

const URL = 'git@github.com:me/dotfiles.git';

describe('repoNameFromUrl', () => {
    test.each([
        ['git@github.com:me/dotfiles.git', 'dotfiles'],
        ['https://github.com/me/dotfiles', 'dotfiles'],
        ['https://github.com/me/dotfiles/', 'dotfiles'],
        ['https://github.com/me/dotfiles.git/', 'dotfiles'],
        ['ssh://git@example.com:2222/me/site.v2.git', 'site.v2'],
        ['git@github.com:dotfiles.git', 'dotfiles'],
        ['/srv/git/proj/.git', 'proj'],
        ['file:///srv/git/proj.git', 'proj'],
        ['https://example.com/a%20b', 'a%20b'],
    ])('%s gives %s', (url, name) => {
        expect(repoNameFromUrl(url)).toBe(name);
    });
    test.each(['https://github.com/', 'https://github.com', 'host:', '.git'])(
        '%s gives no name',
        (url) => {
            expect(repoNameFromUrl(url)).toBeNull();
        },
    );
});

describe('isValidRepoUrl', () => {
    test.each([
        URL,
        'https://github.com/me/site.git',
        'ssh://git@example.com:2222/me/site.v2.git',
        '/srv/git/proj/.git',
        '$(id)',
    ])('accepts %s', (url) => {
        expect(isValidRepoUrl(url)).toBe(true);
    });
    test.each([
        '',
        'a b',
        'a\tb',
        'a\nb',
        'a\u0001b',
        'a\u007fb',
        "it's",
        'a\\b',
        'https://x/y!z',
        'a!#b',
    ])('rejects %j', (url) => {
        expect(isValidRepoUrl(url)).toBe(false);
    });
});

describe('planClone', () => {
    test('clone only', () => {
        const p = planClone(['jarvis', 'personal', URL]);
        expect(p).toMatchObject({
            ok: true,
            host: 'jarvis',
            url: URL,
            clientDir: 'Code/personal',
            profile: undefined,
            code: false,
            claude: false,
            banner: `📦 Cloning ${URL} into jarvis [personal/dotfiles]...`,
        });
        if (p.ok) {
            expect(p.target.dir).toBe('Code/personal/dotfiles');
            expect(p.target.label).toBe('personal/dotfiles');
        }
    });
    test('an explicit name', () => {
        const p = planClone(['jarvis', 'personal', URL, 'dots']);
        expect(p).toMatchObject({
            ok: true,
            banner: `📦 Cloning ${URL} into jarvis [personal/dots]...`,
        });
        if (p.ok) {
            expect(p.target.dir).toBe('Code/personal/dots');
        }
    });
    test('site.v2: folder, client folder and tmux session', () => {
        const p = planClone([
            'jarvis',
            'personal',
            'ssh://git@example.com:2222/me/site.v2.git',
        ]);
        expect(p.ok).toBe(true);
        if (p.ok) {
            expect(p.target.dir).toBe('Code/personal/site.v2');
            expect(p.clientDir).toBe('Code/personal');
            expect(p.target.tmuxSession).toBe('personal/site_v2');
        }
    });
    test('flags before the positionals', () => {
        expect(
            planClone(['--code', 'jarvis', '--claude', 'personal', URL]),
        ).toMatchObject({ ok: true, code: true, claude: true });
    });
    test('both flags, and a profile with --code', () => {
        expect(
            planClone([
                'jarvis',
                'personal',
                URL,
                '--code',
                '--profile',
                'My P',
                '--claude',
            ]),
        ).toMatchObject({
            ok: true,
            code: true,
            claude: true,
            profile: 'My P',
        });
    });

    const fail = (raw: string[], usage: boolean, message: string) => {
        expect(planClone(raw)).toEqual({ ok: false, message, usage });
    };
    const count = 'Expected 3 or 4 arguments: <host> <client> <url> [name]';
    test('argument count', () => {
        fail([], true, count);
        fail(['h', 'c'], true, count);
        fail(['h', 'c', URL, 'n', 'x'], true, count);
    });
    test('option errors', () => {
        fail(['h', 'c', URL, '--open'], true, "Unknown option '--open'");
        fail(
            ['h', 'c', URL, '--session', 'x'],
            true,
            "Unknown option '--session'",
        );
        fail(['h', 'c', URL, '--code=x'], true, '--code takes no value');
        fail(['h', 'c', URL, '--claude=x'], true, '--claude takes no value');
        fail(['h', 'c', URL, '--profile'], true, '--profile needs a value');
    });
    test('host, client and URL', () => {
        fail(['bad$h', 'c', URL], false, "Invalid host 'bad$h'");
        fail(
            ['h', 'bad$c', URL],
            false,
            "Invalid name 'bad$c' (use letters, numbers, ., - and _, not starting with -)",
        );
        fail(
            ['h', 'c', 'a b'],
            false,
            "Invalid repository URL 'a b' (no spaces, quotes, backslashes or !)",
        );
    });
    test('the folder name', () => {
        fail(
            ['h', 'c', 'https://github.com/'],
            false,
            "Can't work out a folder name from 'https://github.com/'; give one: rig clone <host> <client> <url> <name>",
        );
        fail(
            ['h', 'c', 'https://example.com/a%20b'],
            false,
            "Can't use 'a%20b' from the URL as a folder name; give one: rig clone <host> <client> <url> <name>",
        );
        fail(
            ['h', 'c', URL, 'a/b'],
            false,
            "Invalid name 'a/b' (use letters, numbers, ., - and _, not starting with -)",
        );
        fail(
            ['h', 'c', URL, '..'],
            false,
            "Invalid name '..' (use letters, numbers, ., - and _, not starting with -)",
        );
    });
    test('an explicit name works when the URL gives none', () => {
        expect(
            planClone(['h', 'c', 'https://github.com/', 'site']),
        ).toMatchObject({ ok: true });
    });
    test('--profile', () => {
        fail(
            ['h', 'c', URL, '--code', '--profile='],
            false,
            '--profile needs a VS Code profile name',
        );
        fail(['h', 'c', URL, '--profile=P'], false, '--profile needs --code');
        fail(
            ['h', 'c', URL, '--profile='],
            false,
            '--profile needs a VS Code profile name',
        );
    });
    test('checks run in order', () => {
        fail(
            ['bad$h', 'bad$c', 'a b', '--profile=P'],
            false,
            "Invalid host 'bad$h'",
        );
        fail(
            ['h', 'bad$c', 'a b', '--profile=P'],
            false,
            "Invalid name 'bad$c' (use letters, numbers, ., - and _, not starting with -)",
        );
        fail(
            ['h', 'c', 'a b', '--profile=P'],
            false,
            "Invalid repository URL 'a b' (no spaces, quotes, backslashes or !)",
        );
        fail(
            ['h', 'c', 'host:', '--profile=P'],
            false,
            "Can't work out a folder name from 'host:'; give one: rig clone <host> <client> <url> <name>",
        );
    });
    test('usage text', () => {
        expect(CLONE_USAGE).toBe(
            'Usage: rig clone <host> <client> <url> [name] [--code] [--claude] [--profile <name>]',
        );
    });
});

describe('planClone with an account override', () => {
    test('the target uses the override; folders and the banner keep the client', () => {
        const p = planClone(
            ['jarvis', 'sqdstudio', URL, '--claude'],
            sqdstudio(),
        );
        expect(p).toMatchObject({
            ok: true,
            clientDir: 'Code/sqdstudio',
            claude: true,
            banner: `📦 Cloning ${URL} into jarvis [sqdstudio/dotfiles]...`,
            target: {
                client: 'sqdstudio',
                dir: 'Code/sqdstudio/dotfiles',
                tmuxSession: 'sqdstudio/dotfiles',
                account: 'personal',
            },
        });
    });
});

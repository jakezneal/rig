import { describe, expect, test } from 'bun:test';
import {
    CLAUDE_USAGE,
    claudeBanner,
    planClaude,
} from '../../src/core/claude.ts';
import {
    CLAUDE_SCRIPT,
    MOSH_SERVER_OPTION,
} from '../../src/core/remote-script.ts';
import { resolveTarget } from '../../src/core/target.ts';
import { sqdstudio } from './fixtures.ts';

describe('planClaude', () => {
    test('client and repo', () => {
        expect(planClaude(['jarvis', 'personal', 'dotfiles'])).toEqual({
            ok: true,
            banner: '🚀 Launching Claude on jarvis [personal/dotfiles] via Mosh...',
            args: [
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
            ],
        });
    });
    test('dots in the repo name', () => {
        expect(planClaude(['jarvis', 'google', 'site.v2'])).toEqual({
            ok: true,
            banner: '🚀 Launching Claude on jarvis [google/site.v2] via Mosh...',
            args: [
                MOSH_SERVER_OPTION,
                'jarvis',
                '--',
                'sh',
                '-c',
                CLAUDE_SCRIPT,
                'jarvis',
                'Code/google/site.v2',
                'google',
                'google/site_v2',
                'google:site_v2',
            ],
        });
    });
    test('client only', () => {
        expect(planClaude(['jarvis', 'personal'])).toMatchObject({
            ok: true,
            banner: '🚀 Launching Claude on jarvis [personal] via Mosh...',
        });
    });

    const fail = (raw: string[], usage: boolean, text: string) => {
        const p = planClaude(raw);
        expect(p.ok).toBe(false);
        if (!p.ok) {
            expect(p.usage).toBe(usage);
            expect(p.message).toContain(text);
        }
    };
    test('errors', () => {
        fail([], true, 'arguments');
        fail(['h'], true, 'arguments');
        fail(['h', 'c', 'a', 'b'], true, 'arguments');
        fail(['h', 'c', '--session', 'x'], true, "Unknown option '--session'");
        fail(['h', 'c', '--profile', 'x'], true, "Unknown option '--profile'");
        fail(['h', 'c', 'r', '--help'], true, "Unknown option '--help'");
        fail(['-x', 'h', 'c'], true, "Unknown option '-x'");
        fail(['bad$host', 'c'], false, "Invalid host 'bad$host'");
        fail(['h', 'bad$x'], false, "Invalid name 'bad$x'");
        fail(['h', 'c', 'r/..'], false, "Invalid name '..'");
    });
    test('usage text', () => {
        expect(CLAUDE_USAGE).toBe(
            'Usage: rig claude <host> <client> [repo[/subfolder...]]',
        );
    });
});

describe('claudeBanner', () => {
    test('the text rig claude prints', () => {
        const t = resolveTarget({ client: 'personal', repo: 'dotfiles' });
        if ('error' in t) {
            throw new Error(t.error);
        }
        expect(claudeBanner('jarvis', t)).toBe(
            '🚀 Launching Claude on jarvis [personal/dotfiles] via Mosh...',
        );
    });
});

describe('planClaude with an account override', () => {
    test('the account argument and the banner use the override', () => {
        expect(
            planClaude(['jarvis', 'sqdstudio', 'site'], sqdstudio()),
        ).toEqual({
            ok: true,
            banner: '🚀 Launching Claude on jarvis [sqdstudio/site] (Claude account: personal) via Mosh...',
            args: [
                MOSH_SERVER_OPTION,
                'jarvis',
                '--',
                'sh',
                '-c',
                CLAUDE_SCRIPT,
                'jarvis',
                'Code/sqdstudio/site',
                'personal',
                'sqdstudio/site',
                'sqdstudio:site',
            ],
        });
    });
    test('a client with no override keeps the plain banner', () => {
        expect(planClaude(['jarvis', 'personal'], sqdstudio())).toMatchObject({
            ok: true,
            banner: '🚀 Launching Claude on jarvis [personal] via Mosh...',
        });
    });
});

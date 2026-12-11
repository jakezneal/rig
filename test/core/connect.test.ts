import { describe, expect, test } from 'bun:test';
import { CONNECT_USAGE, planConnect } from '../../src/core/connect.ts';
import {
    ATTACH_SCRIPT,
    MOSH_SERVER_OPTION,
} from '../../src/core/remote-script.ts';
import { sqdstudio } from './fixtures.ts';

describe('planConnect', () => {
    test('bare host', () => {
        expect(planConnect(['jarvis'])).toEqual({
            ok: true,
            banner: '🔌 Connecting to jarvis via Mosh...',
            args: [MOSH_SERVER_OPTION, 'jarvis'],
        });
    });
    test('client, repo and session', () => {
        expect(
            planConnect(['jarvis', 'personal', 'dotfiles', '--session', 'x']),
        ).toEqual({
            ok: true,
            banner: '🔌 Connecting to jarvis [personal/dotfiles as x] via Mosh...',
            args: [
                MOSH_SERVER_OPTION,
                'jarvis',
                '--',
                'sh',
                '-c',
                ATTACH_SCRIPT,
                'jarvis',
                'Code/personal/dotfiles',
                'personal',
                'personal/dotfiles-x',
                'personal:dotfiles-x',
            ],
        });
    });
    test('client only', () => {
        const p = planConnect(['jarvis', 'personal']);
        expect(p).toMatchObject({
            ok: true,
            banner: '🔌 Connecting to jarvis [personal] via Mosh...',
        });
    });
    test('options anywhere', () => {
        expect(planConnect(['--session=x', 'h', 'c'])).toMatchObject({
            ok: true,
            banner: '🔌 Connecting to h [c as x] via Mosh...',
        });
    });

    const fail = (raw: string[], usage: boolean, text: string) => {
        const p = planConnect(raw);
        expect(p.ok).toBe(false);
        if (!p.ok) {
            expect(p.usage).toBe(usage);
            expect(p.message).toContain(text);
        }
    };
    test('errors', () => {
        fail(['h', 'c', '--unknown'], true, "Unknown option '--unknown'");
        fail(['h', 'c', '--session'], true, '--session needs a value');
        fail([], true, 'host');
        fail(['h', 'a', 'b', 'c'], true, 'arguments');
        fail(['-x'], true, "Unknown option '-x'");
        fail(['bad$host', 'c'], false, "Invalid host 'bad$host'");
        fail(['h', '--session', 'x'], true, '--session needs a client');
        fail(['h', 'c', '--session='], false, '--session needs a session name');
        fail(['h', 'bad$c'], false, "Invalid name 'bad$c'");
    });
    test('usage text', () => {
        expect(CONNECT_USAGE).toBe(
            'Usage: rig connect <host> [client] [repo[/subfolder...]] [--session <name>]',
        );
    });
});

describe('planConnect with an account override', () => {
    test('the account argument and the banner use the override', () => {
        expect(
            planConnect(
                ['jarvis', 'sqdstudio', 'site', '--session', 'two'],
                sqdstudio(),
            ),
        ).toEqual({
            ok: true,
            banner: '🔌 Connecting to jarvis [sqdstudio/site as two] (Claude account: personal) via Mosh...',
            args: [
                MOSH_SERVER_OPTION,
                'jarvis',
                '--',
                'sh',
                '-c',
                ATTACH_SCRIPT,
                'jarvis',
                'Code/sqdstudio/site',
                'personal',
                'sqdstudio/site-two',
                'sqdstudio:site-two',
            ],
        });
    });
    test('a client with no override and a bare host keep the plain banner', () => {
        expect(planConnect(['jarvis', 'personal'], sqdstudio())).toMatchObject({
            ok: true,
            banner: '🔌 Connecting to jarvis [personal] via Mosh...',
        });
        expect(planConnect(['jarvis'], sqdstudio())).toMatchObject({
            ok: true,
            banner: '🔌 Connecting to jarvis via Mosh...',
        });
    });
});

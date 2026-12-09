import { describe, expect, test } from 'bun:test';
import {
    CODE_USAGE,
    codeArgs,
    codeBanner,
    parseFolderReply,
    planCode,
} from '../../src/core/code.ts';

describe('planCode', () => {
    test('client and repo', () => {
        const p = planCode(['jarvis', 'personal', 'dotfiles']);
        expect(p).not.toHaveProperty('sshArgs');
        expect(p).toMatchObject({
            ok: true,
            host: 'jarvis',
            profile: undefined,
            banner: '🧑‍💻 Opening jarvis [personal/dotfiles] in VS Code...',
        });
        if (p.ok) {
            expect(p.target.dir).toBe('Code/personal/dotfiles');
        }
    });
    test('client only', () => {
        expect(planCode(['jarvis', 'personal'])).toMatchObject({
            ok: true,
            banner: '🧑‍💻 Opening jarvis [personal] in VS Code...',
        });
    });
    test('a profile, before the positionals', () => {
        expect(
            planCode(['--profile=Terraform', 'jarvis', 'google', 'site/web']),
        ).toMatchObject({
            ok: true,
            profile: 'Terraform',
            banner: '🧑‍💻 Opening jarvis [google/site/web] in VS Code (profile: Terraform)...',
        });
    });
    test('the last --profile wins, and spaces are kept', () => {
        expect(
            planCode(['h', 'c', '--profile', 'a', '--profile', 'My Profile']),
        ).toMatchObject({ ok: true, profile: 'My Profile' });
    });

    const fail = (raw: string[], usage: boolean, text: string) => {
        const p = planCode(raw);
        expect(p.ok).toBe(false);
        if (!p.ok) {
            expect(p.usage).toBe(usage);
            expect(p.message).toContain(text);
        }
    };
    test('errors', () => {
        fail([], true, 'arguments');
        fail(['h'], true, 'arguments');
        fail(['h', 'c', 'r', 'x'], true, 'arguments');
        fail(['h', 'c', '--session', 'x'], true, "Unknown option '--session'");
        fail(['h', 'c', '--unknown'], true, "Unknown option '--unknown'");
        fail(['-x', 'h', 'c'], true, "Unknown option '-x'");
        fail(['h', 'c', '--profile'], true, '--profile needs a value');
        fail(['bad$host', 'c'], false, "Invalid host 'bad$host'");
        fail(
            ['h', 'c', '--profile='],
            false,
            '--profile needs a VS Code profile name',
        );
        fail(['h', 'bad$c'], false, "Invalid name 'bad$c'");
        fail(['h', 'c', 'r/../x'], false, "Invalid name '..'");
    });
    test('an empty profile is checked after the host', () => {
        fail(['bad$host', 'c', '--profile='], false, 'Invalid host');
    });
    test('usage text', () => {
        expect(CODE_USAGE).toBe(
            'Usage: rig code <host> <client> [repo[/subfolder...]] [--profile <name>]',
        );
    });
});

describe('codeBanner', () => {
    test('without a profile', () => {
        expect(codeBanner('jarvis', 'personal/dotfiles')).toBe(
            '🧑‍💻 Opening jarvis [personal/dotfiles] in VS Code...',
        );
    });
    test('with a profile', () => {
        expect(codeBanner('jarvis', 'c', 'P')).toBe(
            '🧑‍💻 Opening jarvis [c] in VS Code (profile: P)...',
        );
    });
});

describe('codeArgs', () => {
    test('without a profile', () => {
        expect(codeArgs('jarvis', '/home/u/Code/c')).toEqual([
            '--remote',
            'ssh-remote+jarvis',
            '/home/u/Code/c',
        ]);
    });
    test('with a profile', () => {
        expect(codeArgs('jarvis', '/home/u/Code/c', 'My P')).toEqual([
            '--remote',
            'ssh-remote+jarvis',
            '--profile',
            'My P',
            '/home/u/Code/c',
        ]);
    });
});

describe('parseFolderReply', () => {
    test('a path and a newline', () => {
        expect(parseFolderReply('/home/u/Code/c\n')).toBe('/home/u/Code/c');
    });
    test('login noise before the path', () => {
        expect(parseFolderReply('Welcome!\n\n/home/u/Code/c\n\n')).toBe(
            '/home/u/Code/c',
        );
    });
    test('no trailing newline', () => {
        expect(parseFolderReply('/x')).toBe('/x');
    });
    test('empty output', () => {
        expect(parseFolderReply('')).toBeNull();
        expect(parseFolderReply('\n\n')).toBeNull();
    });
    test('a relative path', () => {
        expect(parseFolderReply('Code/c\n')).toBeNull();
    });
    test('noise after the path', () => {
        expect(parseFolderReply('/x\nbye\n')).toBeNull();
    });
});

import { describe, expect, test } from 'bun:test';
import { accountNote, resolveTarget } from '../../src/core/target.ts';
import { sqdstudio } from './fixtures.ts';

describe('resolveTarget', () => {
    test('client only', () => {
        expect(resolveTarget({ client: 'personal' })).toEqual({
            client: 'personal',
            label: 'personal',
            key: 'personal',
            tmuxSession: 'personal',
            stateName: 'personal',
            dir: 'Code/personal',
            account: 'personal',
        });
    });
    test('repo', () => {
        expect(resolveTarget({ client: 'personal', repo: 'dotfiles' })).toEqual(
            {
                client: 'personal',
                label: 'personal/dotfiles',
                key: 'personal/dotfiles',
                tmuxSession: 'personal/dotfiles',
                stateName: 'personal:dotfiles',
                dir: 'Code/personal/dotfiles',
                account: 'personal',
            },
        );
    });
    test('repo with a subfolder', () => {
        const t = resolveTarget({ client: 'c', repo: 'r/sub/deep' });
        expect(t).toMatchObject({
            dir: 'Code/c/r/sub/deep',
            key: 'c/r/sub/deep',
        });
    });
    test('session', () => {
        expect(
            resolveTarget({ client: 'c', repo: 'r', session: 'x' }),
        ).toMatchObject({
            label: 'c/r as x',
            key: 'c/r-x',
            stateName: 'c:r-x',
        });
        expect(resolveTarget({ client: 'c', session: 'x' })).toMatchObject({
            label: 'c as x',
            key: 'c-x',
            dir: 'Code/c',
        });
    });
    test('dots become underscores in the tmux session and state name', () => {
        expect(
            resolveTarget({ client: 'personal', repo: 'my.repo' }),
        ).toMatchObject({
            key: 'personal/my.repo',
            tmuxSession: 'personal/my_repo',
            stateName: 'personal:my_repo',
            dir: 'Code/personal/my.repo',
        });
    });
    test('one trailing slash is stripped', () => {
        expect(resolveTarget({ client: 'c', repo: 'dotfiles/' })).toMatchObject(
            {
                dir: 'Code/c/dotfiles',
            },
        );
    });
    test('rejects an empty repo, a double trailing slash and an absolute path', () => {
        expect(resolveTarget({ client: 'c', repo: '' })).toEqual({
            error: expect.stringContaining("Invalid name ''"),
        });
        expect(resolveTarget({ client: 'c', repo: 'dotfiles//' })).toEqual({
            error: expect.stringContaining("Invalid name ''"),
        });
        expect(resolveTarget({ client: 'c', repo: '/abs' })).toEqual({
            error: expect.stringContaining("Invalid name ''"),
        });
        expect(resolveTarget({ client: 'c', repo: 'a/../b' })).toEqual({
            error: expect.stringContaining("Invalid name '..'"),
        });
    });
    test('error order: empty session, client, repo parts, session', () => {
        expect(
            resolveTarget({ client: 'b$d', repo: 'x$', session: '' }),
        ).toEqual({
            error: '--session needs a session name',
        });
        expect(
            resolveTarget({ client: 'b$d', repo: 'x$', session: 's$' }),
        ).toEqual({
            error: expect.stringContaining("'b$d'"),
        });
        expect(
            resolveTarget({ client: 'c', repo: 'x$', session: 's$' }),
        ).toEqual({
            error: expect.stringContaining("'x$'"),
        });
        expect(
            resolveTarget({ client: 'c', repo: 'x', session: 's$' }),
        ).toEqual({
            error: expect.stringContaining("'s$'"),
        });
    });
});

describe('resolveTarget with a config', () => {
    test('an account override changes only the account', () => {
        const input = { client: 'sqdstudio', repo: 'site.v2', session: 'x' };
        const t = resolveTarget(input, sqdstudio());
        expect(t).toEqual({
            ...resolveTarget(input),
            account: 'personal',
        });
        expect(t).toMatchObject({
            client: 'sqdstudio',
            dir: 'Code/sqdstudio/site.v2',
            key: 'sqdstudio/site.v2-x',
            tmuxSession: 'sqdstudio/site_v2-x',
            stateName: 'sqdstudio:site_v2-x',
        });
    });
    test('other clients keep their own account', () => {
        expect(resolveTarget({ client: 'google' }, sqdstudio())).toMatchObject({
            client: 'google',
            account: 'google',
        });
    });
    test('a client named like an object member gets its own name', () => {
        expect(
            resolveTarget({ client: 'constructor' }, sqdstudio()),
        ).toMatchObject({ account: 'constructor' });
    });
});

describe('accountNote', () => {
    test('empty when the account is the client', () => {
        const t = resolveTarget({ client: 'personal' });
        if ('error' in t) {
            throw new Error(t.error);
        }
        expect(accountNote(t)).toBe('');
    });
    test('names an overridden account', () => {
        const t = resolveTarget({ client: 'sqdstudio' }, sqdstudio());
        if ('error' in t) {
            throw new Error(t.error);
        }
        expect(accountNote(t)).toBe(' (Claude account: personal)');
    });
});

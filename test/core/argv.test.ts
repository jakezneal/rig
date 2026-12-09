import { describe, expect, test } from 'bun:test';
import { parseArgv } from '../../src/core/argv.ts';

const opts = ['session'];

describe('parseArgv', () => {
    test('positionals only', () => {
        expect(parseArgv(['a', 'b'], opts)).toEqual({
            positionals: ['a', 'b'],
            options: {},
            flags: [],
        });
    });
    test('--opt value and --opt=value, anywhere', () => {
        expect(parseArgv(['--session', 'x', 'a'], opts)).toEqual({
            positionals: ['a'],
            options: { session: 'x' },
            flags: [],
        });
        expect(parseArgv(['a', '--session=x'], opts)).toEqual({
            positionals: ['a'],
            options: { session: 'x' },
            flags: [],
        });
    });
    test('the last one wins', () => {
        expect(parseArgv(['--session=a', '--session', 'b'], opts)).toEqual({
            positionals: [],
            options: { session: 'b' },
            flags: [],
        });
    });
    test('the token after the option is its value, even starting with -', () => {
        expect(parseArgv(['--session', '--code'], opts)).toEqual({
            positionals: [],
            options: { session: '--code' },
            flags: [],
        });
    });
    test('an empty value is kept', () => {
        expect(parseArgv(['--session='], opts)).toEqual({
            positionals: [],
            options: { session: '' },
            flags: [],
        });
    });
    test('option as the last token is an error', () => {
        expect(parseArgv(['a', '--session'], opts)).toEqual({
            error: '--session needs a value',
        });
    });
    test.each([
        '--sessionroles',
        '--profile',
        '--profile=P',
        '--unknown',
        '--',
        '-',
        '-x',
    ])('unknown option %s', (tok) => {
        const r = parseArgv(['a', tok], opts);
        expect(r).toEqual({ error: `Unknown option '${tok.split('=')[0]}'` });
    });
});

describe('parseArgv with flags', () => {
    const values = ['profile'];
    const flags = ['code', 'claude'];
    test('a flag anywhere', () => {
        expect(parseArgv(['--code', 'a', 'b'], values, flags)).toEqual({
            positionals: ['a', 'b'],
            options: {},
            flags: ['code'],
        });
        expect(parseArgv(['a', '--claude', 'b'], values, flags)).toEqual({
            positionals: ['a', 'b'],
            options: {},
            flags: ['claude'],
        });
    });
    test('a flag given twice is listed once', () => {
        expect(
            parseArgv(['--code', 'a', '--claude', '--code'], values, flags),
        ).toEqual({
            positionals: ['a'],
            options: {},
            flags: ['code', 'claude'],
        });
    });
    test('--flag=value is an error', () => {
        expect(parseArgv(['a', '--code=x'], values, flags)).toEqual({
            error: '--code takes no value',
        });
        expect(parseArgv(['a', '--claude='], values, flags)).toEqual({
            error: '--claude takes no value',
        });
    });
    test("a flag doesn't take the next token", () => {
        expect(parseArgv(['--code', 'a'], values, flags)).toEqual({
            positionals: ['a'],
            options: {},
            flags: ['code'],
        });
    });
    test('the token after a value option is still its value', () => {
        expect(parseArgv(['--profile', '--code', 'a'], values, flags)).toEqual({
            positionals: ['a'],
            options: { profile: '--code' },
            flags: [],
        });
    });
    test('an unknown flag is an error', () => {
        expect(parseArgv(['a', '--open'], values, flags)).toEqual({
            error: "Unknown option '--open'",
        });
    });
    test('flags and value options together', () => {
        expect(
            parseArgv(
                ['--code', 'a', '--profile=P', '--claude'],
                values,
                flags,
            ),
        ).toEqual({
            positionals: ['a'],
            options: { profile: 'P' },
            flags: ['code', 'claude'],
        });
    });
});

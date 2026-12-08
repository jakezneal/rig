import { describe, expect, test } from 'bun:test';
import { parseArgv } from '../../src/core/argv.ts';

const opts = ['session'];

describe('parseArgv', () => {
    test('positionals only', () => {
        expect(parseArgv(['a', 'b'], opts)).toEqual({
            positionals: ['a', 'b'],
            options: {},
        });
    });
    test('--opt value and --opt=value, anywhere', () => {
        expect(parseArgv(['--session', 'x', 'a'], opts)).toEqual({
            positionals: ['a'],
            options: { session: 'x' },
        });
        expect(parseArgv(['a', '--session=x'], opts)).toEqual({
            positionals: ['a'],
            options: { session: 'x' },
        });
    });
    test('the last one wins', () => {
        expect(parseArgv(['--session=a', '--session', 'b'], opts)).toEqual({
            positionals: [],
            options: { session: 'b' },
        });
    });
    test('the token after the option is its value, even starting with -', () => {
        expect(parseArgv(['--session', '--code'], opts)).toEqual({
            positionals: [],
            options: { session: '--code' },
        });
    });
    test('an empty value is kept', () => {
        expect(parseArgv(['--session='], opts)).toEqual({
            positionals: [],
            options: { session: '' },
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

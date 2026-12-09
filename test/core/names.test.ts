import { describe, expect, test } from 'bun:test';
import {
    invalidNameMessage,
    isValidHost,
    isValidHostAlias,
    isValidHostName,
    isValidName,
} from '../../src/core/names.ts';

describe('isValidName', () => {
    test.each(['personal', 'my.repo', 'a-b_c', 'A1', 'x'])(
        'accepts %s',
        (n) => {
            expect(isValidName(n)).toBe(true);
        },
    );
    test.each([
        '',
        '.',
        '..',
        '-x',
        '--code',
        'a/b',
        'bad$name',
        'a b',
        'a\nb',
        '$(x)',
    ])('rejects %j', (n) => {
        expect(isValidName(n)).toBe(false);
    });
});

describe('invalidNameMessage', () => {
    test('names the part', () => {
        expect(invalidNameMessage('a$b')).toBe(
            "Invalid name 'a$b' (use letters, numbers, ., - and _, not starting with -)",
        );
    });
});

describe('isValidHost', () => {
    test.each([
        'jarvis',
        'user@host',
        'host.example.com',
        'fe80::1',
        '_x',
        '10.0.0.1',
    ])('accepts %s', (h) => {
        expect(isValidHost(h)).toBe(true);
    });
    test.each([
        '',
        '-oProxy',
        '-',
        '::1',
        'a b',
        'a;b',
        'a$b',
        "a'b",
        '.x',
        '@x',
    ])('rejects %j', (h) => {
        expect(isValidHost(h)).toBe(false);
    });
});

describe('isValidHostAlias', () => {
    test.each(['rig-demo', 'box_1', 'a.b', 'A1', '_x'])('accepts %s', (n) => {
        expect(isValidHostAlias(n)).toBe(true);
    });
    test.each([
        '',
        '.x',
        '-x',
        '..',
        'user@host',
        'fe80::1',
        'a b',
        'a*',
        'a?',
        '!a',
        'a,b',
        '"a"',
        'café',
    ])('rejects %j', (n) => {
        expect(isValidHostAlias(n)).toBe(false);
    });
});

describe('isValidHostName', () => {
    test.each([
        '100.64.0.7',
        'box.tail1234.ts.net',
        'fe80::1',
        'host_1',
        'a'.repeat(255),
    ])('accepts %s', (v) => {
        expect(isValidHostName(v)).toBe(true);
    });
    test.each(['', 'user@host', '-x', '::1', 'a b', 'a%b', 'a'.repeat(256)])(
        'rejects %j',
        (v) => {
            expect(isValidHostName(v)).toBe(false);
        },
    );
});

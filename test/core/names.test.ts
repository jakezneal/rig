import { describe, expect, test } from 'bun:test';
import {
    invalidNameMessage,
    isValidHost,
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

import { describe, expect, test } from 'bun:test';
import {
    addHost,
    deleteHost,
    findInclude,
    formatHostTable,
    listHosts,
    RIG_CONF_HEADER,
    sanitize,
    updateHost,
} from '../../src/core/ssh-config.ts';

const HEADER = [
    '# Hosts managed by rig (rig host add, update, delete, list).',
    "# Lines rig doesn't manage are kept as they are.",
    '# ssh reads this file only if ~/.ssh/config has this line above its first Host or Match:',
    '#   Include config.d/rig.conf',
].join('\n');

const ok = (result: { ok: true; text: string } | { ok: false }): string => {
    if (!result.ok) {
        throw new Error(`expected ok, got ${JSON.stringify(result)}`);
    }
    return result.text;
};

describe('RIG_CONF_HEADER', () => {
    test('is the four header lines', () => {
        expect(RIG_CONF_HEADER).toBe(HEADER);
    });
});

describe('addHost', () => {
    test('a new file is the header, a blank line, then the block', () => {
        expect(
            ok(
                addHost(null, 'rig-demo', {
                    hostname: '127.0.0.1',
                    user: 'demo',
                    port: '2222',
                    identityFile: '~/.ssh/id_demo',
                }),
            ),
        ).toBe(
            `${HEADER}\n\nHost rig-demo\n    HostName 127.0.0.1\n    User demo\n    Port 2222\n    IdentityFile ~/.ssh/id_demo\n`,
        );
    });

    test('writes only the options given, in canonical order', () => {
        expect(
            ok(addHost(null, 'rig-demo', { port: '22', user: 'demo' })),
        ).toBe(`${HEADER}\n\nHost rig-demo\n    User demo\n    Port 22\n`);
    });

    test('an empty file gets just the block', () => {
        expect(ok(addHost('', 'rig-demo', { hostname: 'h' }))).toBe(
            'Host rig-demo\n    HostName h\n',
        );
    });

    test('text with no final newline gets one, then a blank line', () => {
        expect(ok(addHost('Host a\n    User x', 'b', { user: 'y' }))).toBe(
            'Host a\n    User x\n\nHost b\n    User y\n',
        );
    });

    test('text ending in a blank line gets no second blank line', () => {
        expect(ok(addHost('Host a\n    User x\n\n', 'b', { user: 'y' }))).toBe(
            'Host a\n    User x\n\nHost b\n    User y\n',
        );
    });

    test('text ending with a newline gets one blank line', () => {
        expect(ok(addHost('# hand\n', 'b', { user: 'y' }))).toBe(
            '# hand\n\nHost b\n    User y\n',
        );
    });

    const duplicate =
        "Host 'rig-demo' is already in ~/.ssh/config.d/rig.conf (use rig host update)";
    test.each([
        ['the same name', 'Host rig-demo\n    User x\n'],
        ['a different case', 'Host RIG-Demo\n    User x\n'],
        ['a pattern on a multi-pattern Host line', 'Host a rig-demo\n'],
        ['a quoted pattern', 'Host "rig-demo" b\n'],
        ['Host= syntax', 'host=rig-demo\n'],
    ])('refuses a duplicate: %s', (_, text) => {
        expect(addHost(text, 'rig-demo', { user: 'x' })).toEqual({
            ok: false,
            message: duplicate,
        });
    });

    test('a wildcard or negated pattern is not a duplicate', () => {
        expect(
            ok(
                addHost('Host rig-*\nHost !rig-demo x\n', 'rig-demo', {
                    user: 'x',
                }),
            ),
        ).toBe('Host rig-*\nHost !rig-demo x\n\nHost rig-demo\n    User x\n');
    });

    test('a Match line naming the host is not a duplicate', () => {
        expect(
            ok(addHost('Match host rig-demo\n', 'rig-demo', { user: 'x' })),
        ).toBe('Match host rig-demo\n\nHost rig-demo\n    User x\n');
    });

    // ssh reads all of these as a Host line matching rig-demo
    test.each([
        ['single quotes', "Host 'rig-demo'\n"],
        ['quotes inside the word', 'Host rig"-"demo\n'],
        ['a leading =', '=Host rig-demo\n'],
        ['a leading = with spaces', ' = host  other RIG-demo\n'],
        ['a quoted keyword', '"Host" rig-demo\n'],
    ])('refuses a duplicate ssh would match: %s', (_, text) => {
        expect(addHost(text, 'rig-demo', { user: 'x' })).toEqual({
            ok: false,
            message: duplicate,
        });
    });
});

// A file with everything rig must leave alone around two managed blocks
const FIXTURE = [
    '# my notes',
    'ServerAliveInterval 30',
    '',
    'Match host *.internal',
    '    User ops',
    '',
    'Host a b',
    '    User shared',
    '',
    'Host *',
    '    AddKeysToAgent yes',
    '',
    'Host rig-demo',
    '    ForwardAgent yes',
    'User=old',
    '  port = 22',
    '\tIdentityFile ~/.ssh/one',
    '    # keep this comment',
    '    IdentityFile ~/.ssh/two',
    '    Compression yes\r',
    '',
    'Host other',
    '    HostName 10.0.0.9 # trailing comment',
    '',
].join('\n');

// Comments above each host, as people usually annotate an ssh config
const ANNOTATED = [
    '# header',
    '',
    '# Work laptop',
    'Host work',
    '    HostName 10.0.0.1',
    '',
    '# Home NAS - do not touch',
    'Host nas',
    '    HostName 10.0.0.5',
    '',
].join('\n');

describe('updateHost', () => {
    test('changes only the managed lines of that block', () => {
        const text = ok(
            updateHost(FIXTURE, 'rig-demo', {
                user: 'new',
                port: '2200',
                identityFile: '/k/id',
            }),
        );
        expect(text).toBe(
            FIXTURE.replace(
                'User=old\n  port = 22\n\tIdentityFile ~/.ssh/one\n    # keep this comment\n    IdentityFile ~/.ssh/two\n',
                'User new\n  Port 2200\n\tIdentityFile /k/id\n    # keep this comment\n',
            ),
        );
    });

    test('inserts missing keywords in canonical order after the last non-blank line', () => {
        const text = ok(
            updateHost(FIXTURE, 'RIG-DEMO', { hostname: 'h.example' }),
        );
        expect(text).toBe(
            FIXTURE.replace(
                '    Compression yes\r\n',
                '    Compression yes\r\n    HostName h.example\n',
            ),
        );
    });

    test('inserts several missing keywords in canonical order', () => {
        const text = ok(
            updateHost('Host x\n    # only a comment\n\nHost y\n', 'x', {
                identityFile: '~/k',
                hostname: 'h',
                user: 'u',
            }),
        );
        expect(text).toBe(
            'Host x\n    # only a comment\n    HostName h\n    User u\n    IdentityFile ~/k\n\nHost y\n',
        );
    });

    test('updates the last block of a file with no final newline', () => {
        expect(ok(updateHost('Host x\n    Port 1', 'x', { port: '2' }))).toBe(
            'Host x\n    Port 2',
        );
        expect(ok(updateHost('Host x', 'x', { port: '2' }))).toBe(
            'Host x\n    Port 2',
        );
    });

    test('leaves a multi-pattern Host line alone', () => {
        expect(updateHost(FIXTURE, 'a', { user: 'x' })).toEqual({
            ok: false,
            message: "Host 'a' is not in ~/.ssh/config.d/rig.conf",
        });
    });

    test('refuses duplicate managed blocks', () => {
        const text = 'Host x\n    User a\n\nHost X\n    User b\n';
        const message =
            "Host 'x' appears in more than one Host block in ~/.ssh/config.d/rig.conf; fix it by hand";
        expect(updateHost(text, 'x', { user: 'c' })).toEqual({
            ok: false,
            message,
        });
        expect(deleteHost(text, 'x')).toEqual({ ok: false, message });
    });

    test('inserts above a comment that belongs to the next host', () => {
        expect(ok(updateHost(ANNOTATED, 'work', { user: 'x' }))).toBe(
            ANNOTATED.replace(
                '    HostName 10.0.0.1\n',
                '    HostName 10.0.0.1\n    User x\n',
            ),
        );
    });

    test('inserts above a comment at the start of a line, even with no blank line', () => {
        expect(
            ok(
                updateHost('Host a\n    User x\n# about b\nHost b\n', 'a', {
                    port: '2',
                }),
            ),
        ).toBe('Host a\n    User x\n    Port 2\n# about b\nHost b\n');
    });

    test('inserts below an indented comment directly under the options', () => {
        expect(
            ok(
                updateHost('Host a\n    User x\n    # note\n\nHost b\n', 'a', {
                    port: '2',
                }),
            ),
        ).toBe('Host a\n    User x\n    # note\n    Port 2\n\nHost b\n');
    });

    test('keeps the trailing comment of a line it rewrites', () => {
        expect(
            ok(
                updateHost(
                    'Host a\n    User old # my work account\n    Port 1\t# p\n',
                    'a',
                    { user: 'new', port: '2' },
                ),
            ),
        ).toBe('Host a\n    User new # my work account\n    Port 2\t# p\n');
    });

    test('keeps CRLF line endings on rewritten and inserted lines', () => {
        expect(
            ok(
                updateHost('Host a\r\n    User old # c\r\n', 'a', {
                    user: 'new',
                    port: '2',
                }),
            ),
        ).toBe('Host a\r\n    User new # c\r\n    Port 2\r\n');
        expect(
            ok(updateHost('Host a\r\n    User old\r\n', 'a', { user: 'new' })),
        ).toBe('Host a\r\n    User new\r\n');
    });

    test('a quoted option value is fine to edit', () => {
        expect(
            ok(
                updateHost('Host a\n    IdentityFile "~/my key"\n', 'a', {
                    identityFile: '~/k',
                }),
            ),
        ).toBe('Host a\n    IdentityFile ~/k\n');
    });

    test('returns the name as the file spells it', () => {
        expect(
            updateHost('Host Rig-Demo\n', 'rig-demo', { user: 'x' }),
        ).toEqual({
            ok: true,
            text: 'Host Rig-Demo\n    User x\n',
            name: 'Rig-Demo',
        });
        expect(deleteHost('Host Rig-Demo\n', 'RIG-DEMO')).toEqual({
            ok: true,
            text: '',
            name: 'Rig-Demo',
        });
    });
});

describe('lines rig refuses to edit around', () => {
    // ssh reads each of these differently from rig's parser
    test.each([
        ['a leading =', '=Host other\n    User o\n', 5],
        ['a leading = with spaces', ' = Host other\n', 5],
        ['a quoted keyword', '"Host" other\n', 5],
        ['quotes inside the keyword', 'Ho"st" other\n', 5],
        ['a single-quoted pattern', "Host 'rig-demo'\n", 5],
        ['a double-quoted pattern', 'Host "rig-demo"\n', 5],
        ['quotes inside a pattern', 'Host x rig"-"demo\n', 5],
        ['a quoted keyword above the block', '"User" x\n\n', 1],
        ['a form feed and an unclosed quote in a Match', ' Match\fall"\n', 5],
    ])('update, delete and list refuse: %s', (_, odd, line) => {
        const text =
            line === 1
                ? `${odd}Host rig-demo\n    User a\n`
                : `Host rig-demo\n    User a\n\n# next\n${odd}`;
        const message = `Line ${line} of ~/.ssh/config.d/rig.conf uses = or quotes in a way rig can't edit safely; fix it by hand`;
        expect(updateHost(text, 'rig-demo', { user: 'b' })).toEqual({
            ok: false,
            message,
        });
        expect(deleteHost(text, 'rig-demo')).toEqual({ ok: false, message });
        expect(listHosts(text)).toEqual({ ok: false, message });
    });

    test('a form feed is part of the keyword, as in ssh', () => {
        // ssh ignores this Match line, so Port 2222 would apply to rig-b
        const text =
            'Host rig-a\nUser a\n Match\fall"\nPort 2222\n\nHost rig-b\n    User b\n';
        const message = `Line 3 of ~/.ssh/config.d/rig.conf uses = or quotes in a way rig can't edit safely; fix it by hand`;
        expect(deleteHost(text, 'rig-a')).toEqual({ ok: false, message });
        expect(updateHost(text, 'rig-a', { user: 'x' })).toEqual({
            ok: false,
            message,
        });
        expect(listHosts(text)).toEqual({ ok: false, message });
        expect(listHosts('Host\frig-x\n    User a\n')).toEqual({
            ok: true,
            rows: [],
        });
    });

    test("list refuses rather than show the next block's options", () => {
        const text = `${HEADER}\n\nHost rig-nas\n    HostName 10.0.0.5\n=Host other\n    User o\n`;
        expect(listHosts(text)).toEqual({
            ok: false,
            message: `Line 8 of ~/.ssh/config.d/rig.conf uses = or quotes in a way rig can't edit safely; fix it by hand`,
        });
    });

    test("quotes in a Host line's comment are fine", () => {
        const text = 'Host rig-q # the "main" one\n    User a\n';
        expect(listHosts(text)).toEqual({
            ok: true,
            rows: [{ name: 'rig-q', user: 'a', identityFiles: [] }],
        });
        expect(ok(updateHost(text, 'rig-q', { user: 'b' }))).toBe(
            'Host rig-q # the "main" one\n    User b\n',
        );
        expect(ok(deleteHost(text, 'rig-q'))).toBe('');
        expect(addHost(text, 'rig-q', { user: 'b' })).toEqual({
            ok: false,
            message:
                "Host 'rig-q' is already in ~/.ssh/config.d/rig.conf (use rig host update)",
        });
    });

    test('Key=value and Key = value are fine', () => {
        expect(
            ok(
                updateHost('Host=rig-demo\n  User = a\n', 'rig-demo', {
                    user: 'b',
                }),
            ),
        ).toBe('Host=rig-demo\n  User b\n');
    });
});

describe('deleteHost', () => {
    const file = `${HEADER}\n\nHost a\n    User x\n\nHost b\n    User y\n\nHost c\n    User z\n`;

    test('deletes the first block and the blank line after it', () => {
        expect(ok(deleteHost(file, 'a'))).toBe(
            `${HEADER}\n\nHost b\n    User y\n\nHost c\n    User z\n`,
        );
    });

    test('deletes a middle block and the blank line after it', () => {
        expect(ok(deleteHost(file, 'B'))).toBe(
            `${HEADER}\n\nHost a\n    User x\n\nHost c\n    User z\n`,
        );
    });

    test('deletes the last block and the blank line before it', () => {
        expect(ok(deleteHost(file, 'c'))).toBe(
            `${HEADER}\n\nHost a\n    User x\n\nHost b\n    User y\n`,
        );
    });

    test('deleting the only block leaves the header', () => {
        expect(ok(deleteHost(`${HEADER}\n\nHost a\n    User x\n`, 'a'))).toBe(
            `${HEADER}\n`,
        );
    });

    test('keeps every other line of the fixture', () => {
        expect(ok(deleteHost(FIXTURE, 'rig-demo'))).toBe(
            FIXTURE.replace(
                'Host rig-demo\n    ForwardAgent yes\nUser=old\n  port = 22\n\tIdentityFile ~/.ssh/one\n    # keep this comment\n    IdentityFile ~/.ssh/two\n    Compression yes\r\n\n',
                '',
            ),
        );
    });

    test('a last block with no final newline', () => {
        expect(ok(deleteHost('Host a\n    User x\n\nHost b', 'b'))).toBe(
            'Host a\n    User x',
        );
    });

    test('keeps the comment above the next host and the one above the deleted host', () => {
        expect(ok(deleteHost(ANNOTATED, 'work'))).toBe(
            [
                '# header',
                '',
                '# Work laptop',
                '',
                '# Home NAS - do not touch',
                'Host nas',
                '    HostName 10.0.0.5',
                '',
            ].join('\n'),
        );
    });

    test('keeps the comment above the deleted last host', () => {
        expect(ok(deleteHost(ANNOTATED, 'nas'))).toBe(
            [
                '# header',
                '',
                '# Work laptop',
                'Host work',
                '    HostName 10.0.0.1',
                '',
                '# Home NAS - do not touch',
                '',
            ].join('\n'),
        );
    });

    test('an indented comment directly under the options goes with the block', () => {
        expect(
            ok(deleteHost('Host a\n    User x\n    # note\n\nHost b\n', 'a')),
        ).toBe('Host b\n');
    });

    test('keeps a comment at the start of a line, even with no blank line', () => {
        expect(
            ok(deleteHost('Host a\n    User x\n# about b\nHost b\n', 'a')),
        ).toBe('# about b\nHost b\n');
    });

    test('keeps an indented comment after a blank line', () => {
        expect(
            ok(
                deleteHost(
                    'Host a\n    User x\n\n    # about b\nHost b\n',
                    'a',
                ),
            ),
        ).toBe('    # about b\nHost b\n');
    });

    test('deletes a comment between two of its options', () => {
        expect(
            ok(
                deleteHost(
                    'Host a\n    User x\n# mid\n    Port 2\n\nHost b\n',
                    'a',
                ),
            ),
        ).toBe('Host b\n');
    });

    test('not found', () => {
        expect(deleteHost(file, 'd')).toEqual({
            ok: false,
            message: "Host 'd' is not in ~/.ssh/config.d/rig.conf",
        });
    });
});

describe('listHosts', () => {
    test('lists managed blocks in file order with their first values', () => {
        expect(listHosts(FIXTURE)).toEqual({
            ok: true,
            rows: [
                {
                    name: 'rig-demo',
                    user: 'old',
                    port: '22',
                    identityFiles: ['~/.ssh/one', '~/.ssh/two'],
                },
                { name: 'other', hostname: '10.0.0.9', identityFiles: [] },
            ],
        });
    });

    test('removes surrounding double quotes', () => {
        expect(
            listHosts(
                'Host q\n    HostName "h.x"\n    IdentityFile "~/my key"\n',
            ),
        ).toEqual({
            ok: true,
            rows: [{ name: 'q', hostname: 'h.x', identityFiles: ['~/my key'] }],
        });
    });

    test('nothing to list', () => {
        expect(listHosts('')).toEqual({ ok: true, rows: [] });
        expect(listHosts(`${HEADER}\n`)).toEqual({ ok: true, rows: [] });
    });
});

describe('formatHostTable', () => {
    test('pads each column to its widest cell plus two spaces', () => {
        expect(
            formatHostTable([
                {
                    name: 'rig-demo',
                    hostname: '127.0.0.1',
                    user: 'demo',
                    port: '2222',
                    identityFiles: ['~/.ssh/id_demo'],
                },
                { name: 'b', identityFiles: ['~/a', '/b'] },
            ]),
        ).toBe(
            [
                'HOST      HOSTNAME   USER  PORT  IDENTITYFILE',
                'rig-demo  127.0.0.1  demo  2222  ~/.ssh/id_demo',
                'b         -          -     -     ~/a,/b',
                '',
            ].join('\n'),
        );
    });

    test('replaces control characters', () => {
        expect(
            formatHostTable([
                { name: 'x', hostname: 'a\u001B[31mb', identityFiles: [] },
            ]),
        ).toBe(
            'HOST  HOSTNAME  USER  PORT  IDENTITYFILE\nx     a?[31mb   -     -     -\n',
        );
    });
});

describe('sanitize', () => {
    test('replaces control characters with ?', () => {
        expect(sanitize('a\nb\tc\u007Fd\u0000')).toBe('a?b?c?d?');
        expect(sanitize('café')).toBe('café');
    });
});

describe('findInclude', () => {
    const home = '/Users/x';
    const conf = '/Users/x/.ssh/config.d/rig.conf';
    test.each([
        'Include config.d/rig.conf',
        'Include ~/.ssh/config.d/rig.conf',
        'Include config.d/*',
        'Include ~/.ssh/config.d/*.conf',
        'Include /Users/x/.ssh/config.d/rig.conf',
        'include=config.d/rig.conf',
        'INCLUDE = config.d/rig.conf',
        '  Include other.conf config.d/rig.conf',
        'Include "config.d/rig.conf"',
    ])('ok: %s', (line) => {
        expect(findInclude(`${line}\nHost a\n`, home, conf)).toBe('ok');
    });

    test.each([
        '',
        '# Include config.d/rig.conf\n',
        'Include config.d/other.conf\n',
        'Include config.d/*/rig.conf\n',
        'Include config.d/rig.conf.bak\n',
        'IncludeX config.d/rig.conf\n',
    ])('missing: %j', (text) => {
        expect(findInclude(`${text}Host a\n`, home, conf)).toBe('missing');
    });

    test('misplaced after a Host or Match line', () => {
        expect(
            findInclude('Host a\n    Include config.d/rig.conf\n', home, conf),
        ).toBe('misplaced');
        expect(
            findInclude('Match all\nInclude config.d/rig.conf\n', home, conf),
        ).toBe('misplaced');
    });

    test('a home folder with a trailing slash', () => {
        expect(
            findInclude('Include config.d/rig.conf\n', '/Users/x/', conf),
        ).toBe('ok');
    });

    test.each(['/Users/a[1]', '/Users/a{b,c}', '/Users/a*', '/Users/a?b'])(
        'glob characters in the home folder are literal: %s',
        (dir) => {
            const rigConf = `${dir}/.ssh/config.d/rig.conf`;
            for (const line of [
                'Include config.d/rig.conf',
                'Include ~/.ssh/config.d/*.conf',
            ]) {
                expect(findInclude(`${line}\n`, dir, rigConf)).toBe('ok');
            }
        },
    );

    test('ssh does not expand braces, so {rig,x}.conf is missing', () => {
        expect(findInclude('Include config.d/{rig,x}.conf\n', home, conf)).toBe(
            'missing',
        );
    });

    test('a top-level Include wins over a later one', () => {
        expect(
            findInclude(
                'Include config.d/rig.conf\nHost a\nInclude config.d/rig.conf\n',
                home,
                conf,
            ),
        ).toBe('ok');
    });
});

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { changelogEntry } from '../scripts/release-notes.ts';

const script = resolve(import.meta.dir, '..', 'scripts', 'release-notes.ts');

const CHANGELOG = [
    '# @jakezneal/rig',
    '',
    '## 1.2.0',
    '',
    '### Minor Changes',
    '',
    '- abc1234: Added rig host.',
    '',
    '## 1.1.0',
    '',
    '### Minor Changes',
    '',
    '- def5678: Added rig clone.',
    '  It clones a repo on a host.',
    '',
    '### Patch Changes',
    '',
    '- 0123abc: Fixed a typo.',
    '',
    '## 1.0.0',
    '',
    '### Major Changes',
    '',
    '- 9876fed: First release.',
    '',
].join('\n');

describe('changelogEntry', () => {
    test('returns the first section', () => {
        expect(changelogEntry(CHANGELOG, '1.2.0')).toBe(
            '### Minor Changes\n\n- abc1234: Added rig host.',
        );
    });

    test('returns a middle section up to the next version heading', () => {
        expect(changelogEntry(CHANGELOG, '1.1.0')).toBe(
            [
                '### Minor Changes',
                '',
                '- def5678: Added rig clone.',
                '  It clones a repo on a host.',
                '',
                '### Patch Changes',
                '',
                '- 0123abc: Fixed a typo.',
            ].join('\n'),
        );
    });

    test('returns the last section', () => {
        expect(changelogEntry(CHANGELOG, '1.0.0')).toBe(
            '### Major Changes\n\n- 9876fed: First release.',
        );
    });

    test('returns null for a missing version', () => {
        expect(changelogEntry(CHANGELOG, '9.9.9')).toBeNull();
    });

    test('matches the version exactly, not as a prefix', () => {
        expect(changelogEntry(CHANGELOG, '1.0')).toBeNull();
        expect(changelogEntry('## 1.0.0-beta\n\nx\n', '1.0.0')).toBeNull();
    });

    test('treats dots in the version literally', () => {
        expect(changelogEntry(CHANGELOG, '1x2x0')).toBeNull();
    });

    test('handles CRLF line endings', () => {
        expect(
            changelogEntry(CHANGELOG.replaceAll('\n', '\r\n'), '1.0.0'),
        ).toBe('### Major Changes\n\n- 9876fed: First release.');
    });
});

describe('release-notes CLI', () => {
    const run = (cwd: string, ...args: string[]) => {
        const proc = Bun.spawnSync({
            cmd: [process.execPath, script, ...args],
            cwd,
            stdout: 'pipe',
            stderr: 'pipe',
        });
        return {
            exitCode: proc.exitCode,
            stdout: proc.stdout.toString(),
            stderr: proc.stderr.toString(),
        };
    };

    const withChangelog = (
        text: string | null,
        fn: (dir: string) => void,
    ): void => {
        const dir = mkdtempSync(join(tmpdir(), 'rig-release-notes-'));
        try {
            if (text !== null) {
                writeFileSync(join(dir, 'CHANGELOG.md'), text);
            }
            fn(dir);
        } finally {
            rmSync(dir, { recursive: true, force: true });
        }
    };

    test('prints the entry and exits 0', () => {
        withChangelog(CHANGELOG, (dir) => {
            const r = run(dir, '1.1.0');
            expect(r.exitCode).toBe(0);
            expect(r.stderr).toBe('');
            expect(r.stdout).toBe(
                `${changelogEntry(CHANGELOG, '1.1.0') as string}\n`,
            );
        });
    });

    test('exits 1 with a warning for a missing version', () => {
        withChangelog(CHANGELOG, (dir) => {
            const r = run(dir, '9.9.9');
            expect(r.exitCode).toBe(1);
            expect(r.stdout).toBe('');
            expect(r.stderr).toBe('⚠️ No CHANGELOG entry for 9.9.9\n');
        });
    });

    test('exits 1 with a warning when there is no CHANGELOG.md', () => {
        withChangelog(null, (dir) => {
            const r = run(dir, '1.0.0');
            expect(r.exitCode).toBe(1);
            expect(r.stdout).toBe('');
            expect(r.stderr).toBe('⚠️ No CHANGELOG entry for 1.0.0\n');
        });
    });

    test('exits 1 with usage when the version is missing', () => {
        withChangelog(CHANGELOG, (dir) => {
            const r = run(dir);
            expect(r.exitCode).toBe(1);
            expect(r.stdout).toBe('');
            expect(r.stderr).toBe(
                'Usage: bun scripts/release-notes.ts <version>\n',
            );
        });
    });

    test('importing it prints nothing', async () => {
        const write = process.stdout.write;
        let printed = '';
        process.stdout.write = ((chunk: string) => {
            printed += chunk;
            return true;
        }) as typeof process.stdout.write;
        try {
            await import(`../scripts/release-notes.ts?again=${Date.now()}`);
        } finally {
            process.stdout.write = write;
        }
        expect(printed).toBe('');
    });
});

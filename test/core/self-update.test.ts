import { describe, expect, test } from 'bun:test';
import {
    checkDownloadUrl,
    compareVersions,
    LATEST_RELEASE_URL,
    MAX_ASSET_BYTES,
    parseChecksums,
    parseRelease,
    parseVersion,
    planSelfUpdateArgs,
    REPO,
    SELF_UPDATE_USAGE,
    updateAsset,
} from '../../src/core/self-update.ts';

const HASH = 'a'.repeat(64);
const OTHER = '0123456789abcdef'.repeat(4);

describe('constants', () => {
    test('point at the rig repo', () => {
        expect(REPO).toBe('jakezneal/rig');
        expect(LATEST_RELEASE_URL).toBe(
            'https://api.github.com/repos/jakezneal/rig/releases/latest',
        );
        expect(SELF_UPDATE_USAGE).toBe('Usage: rig self-update');
        expect(MAX_ASSET_BYTES).toBe(300_000_000);
    });
});

describe('planSelfUpdateArgs', () => {
    test('accepts no arguments', () => {
        expect(planSelfUpdateArgs([])).toEqual({ ok: true });
    });
    test('rejects positionals', () => {
        expect(planSelfUpdateArgs(['1.2.3'])).toEqual({
            ok: false,
            message: 'Expected no arguments',
        });
    });
    test('rejects any option', () => {
        for (const option of ['--force', '-f', '--check=1', '--']) {
            expect(planSelfUpdateArgs([option])).toEqual({
                ok: false,
                message: `Unknown option '${option.split('=')[0] as string}'`,
            });
        }
    });
});

describe('parseVersion', () => {
    test('parses x.y.z', () => {
        expect(parseVersion('1.2.3')).toEqual([1, 2, 3]);
        expect(parseVersion('0.10.0')).toEqual([0, 10, 0]);
    });
    test('rejects anything else', () => {
        for (const bad of [
            'v1.2.3',
            '1.2',
            '1.2.3-beta',
            ' 1.2.3',
            '1.2.3.4',
            '',
        ]) {
            expect(parseVersion(bad)).toBeNull();
        }
    });
});

describe('compareVersions', () => {
    test('equal', () => {
        expect(compareVersions('1.2.3', '1.2.3')).toBe(0);
    });
    test('newer and older', () => {
        expect(compareVersions('1.2.4', '1.2.3')).toBe(1);
        expect(compareVersions('1.2.3', '1.3.0')).toBe(-1);
        expect(compareVersions('2.0.0', '1.99.99')).toBe(1);
    });
    test('compares numerically, not as text', () => {
        expect(compareVersions('0.10.0', '0.9.9')).toBe(1);
        expect(compareVersions('1.0.9', '1.0.10')).toBe(-1);
    });
    test('an unparseable version counts as oldest', () => {
        expect(compareVersions('1.0.0', 'nonsense')).toBe(1);
        expect(compareVersions('nonsense', '0.0.0')).toBe(-1);
    });
});

describe('updateAsset', () => {
    test('arm64 gets the arm64 build', () => {
        expect(updateAsset('darwin', 'arm64', false)).toEqual({
            ok: true,
            asset: 'rig-darwin-arm64',
            arch: 'arm64',
        });
    });
    test('x64 gets the x64 build', () => {
        expect(updateAsset('darwin', 'x64', false)).toEqual({
            ok: true,
            asset: 'rig-darwin-x64',
            arch: 'x64',
        });
    });
    test('x64 under Rosetta gets the arm64 build', () => {
        expect(updateAsset('darwin', 'x64', true)).toEqual({
            ok: true,
            asset: 'rig-darwin-arm64',
            arch: 'arm64',
        });
    });
    test('anything but macOS is refused', () => {
        expect(updateAsset('linux', 'x64', false)).toEqual({
            ok: false,
            message: 'rig self-update supports macOS only',
        });
    });
    test('an unknown CPU is refused', () => {
        expect(updateAsset('darwin', 'ia32', false)).toEqual({
            ok: false,
            message: 'rig has no release build for this CPU (ia32)',
        });
    });
});

describe('parseChecksums', () => {
    test('reads shasum lines', () => {
        const sums = parseChecksums(
            `${HASH}  rig-darwin-arm64\n${OTHER}  rig-darwin-x64\n`,
        );
        expect(sums.get('rig-darwin-arm64')).toBe(HASH);
        expect(sums.get('rig-darwin-x64')).toBe(OTHER);
        expect(sums.get('SHA256SUMS')).toBeUndefined();
    });
    test('ignores malformed lines', () => {
        const sums = parseChecksums(
            [
                `${HASH} rig-one-space`,
                `${HASH.toUpperCase()}  rig-upper`,
                `${HASH.slice(1)}  rig-short`,
                `${HASH}  *rig-binary-mode extra`,
                `  ${HASH}  rig-indented`,
                '',
                `${OTHER}  rig-darwin-x64\r`,
                '',
            ].join('\n'),
        );
        expect([...sums.keys()]).toEqual(['rig-darwin-x64']);
    });
});

describe('checkDownloadUrl', () => {
    const good =
        'https://github.com/jakezneal/rig/releases/download/v1.2.3/rig-darwin-arm64';
    test('accepts the release download URL for the asset', () => {
        expect(checkDownloadUrl(good, '1.2.3', 'rig-darwin-arm64')).toBe(true);
    });
    test('rejects anything else', () => {
        const bad = [
            good.replace('https:', 'http:'),
            good.replace('jakezneal/rig', 'someone/rig'),
            good.replace('github.com', 'github.com.evil.example'),
            good.replace('v1.2.3', 'v1.2.4'),
            good.replace('rig-darwin-arm64', 'rig-darwin-x64'),
            `${good}/../../../../../../someone/rig/releases/download/v1.2.3/rig-darwin-arm64`,
            good.replace(
                'v1.2.3/',
                'v1.2.3/../../../../../someone/rig/releases/download/v1.2.3/',
            ),
            `${good}?x=1`,
            'not a url',
        ];
        for (const url of bad) {
            expect(checkDownloadUrl(url, '1.2.3', 'rig-darwin-arm64')).toBe(
                false,
            );
        }
    });
});

describe('parseRelease', () => {
    const asset = (name: string, size = 10) => ({
        name,
        size,
        browser_download_url: `https://github.com/jakezneal/rig/releases/download/v1.2.3/${name}`,
    });
    const release = {
        tag_name: 'v1.2.3',
        name: 'v1.2.3',
        assets: [asset('rig-darwin-arm64'), asset('SHA256SUMS', 200)],
    };

    test('reads the version and assets', () => {
        expect(parseRelease(release)).toEqual({
            version: '1.2.3',
            assets: [
                {
                    name: 'rig-darwin-arm64',
                    size: 10,
                    url: 'https://github.com/jakezneal/rig/releases/download/v1.2.3/rig-darwin-arm64',
                },
                {
                    name: 'SHA256SUMS',
                    size: 200,
                    url: 'https://github.com/jakezneal/rig/releases/download/v1.2.3/SHA256SUMS',
                },
            ],
        });
    });

    test('rejects a malformed tag', () => {
        for (const tag of ['1.2.3', 'v1.2', 'v1.2.3-beta', 'rig@1.2.3', 7]) {
            expect(parseRelease({ ...release, tag_name: tag })).toBeNull();
        }
    });

    test('rejects malformed bodies', () => {
        for (const body of [
            null,
            'v1.2.3',
            [],
            { tag_name: 'v1.2.3' },
            { tag_name: 'v1.2.3', assets: {} },
            { tag_name: 'v1.2.3', assets: [null] },
            { tag_name: 'v1.2.3', assets: [{ ...asset('x'), size: '10' }] },
            { tag_name: 'v1.2.3', assets: [{ ...asset('x'), size: -1 }] },
            { tag_name: 'v1.2.3', assets: [{ ...asset('x'), size: 1.5 }] },
            {
                tag_name: 'v1.2.3',
                assets: [{ ...asset('x'), browser_download_url: 3 }],
            },
            { tag_name: 'v1.2.3', assets: [{ ...asset('x'), name: 3 }] },
        ]) {
            expect(parseRelease(body)).toBeNull();
        }
    });
});

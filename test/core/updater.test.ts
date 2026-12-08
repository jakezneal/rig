import * as fs from 'node:fs';
import {
    chmodSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    realpathSync,
    rmSync,
    statSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { LATEST_RELEASE_URL } from '../../src/core/self-update.ts';
import { runSelfUpdate, type UpdaterDeps } from '../../src/core/updater.ts';

const ARM64 = [0xcf, 0xfa, 0xed, 0xfe, 0x0c, 0x00, 0x00, 0x01];
const X64 = [0xcf, 0xfa, 0xed, 0xfe, 0x07, 0x00, 0x00, 0x01];
const binary = (header: number[], text: string): Uint8Array =>
    Uint8Array.from([...header, ...new TextEncoder().encode(text)]);
const sha256 = (bytes: Uint8Array): string =>
    new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
/** A file's bytes, typed like the expected values. */
const contents = (path: string): Uint8Array =>
    new Uint8Array(readFileSync(path));
const downloadUrl = (version: string, name: string): string =>
    `https://github.com/jakezneal/rig/releases/download/v${version}/${name}`;

/** A Response whose `url` is set, as fetch's are. */
const at = (response: Response, url: string): Response => {
    Object.defineProperty(response, 'url', { value: url });
    return response;
};

type Asset = { name: string; size?: number; url?: string };
type Calls = { fetch: { url: string; init?: RequestInit }[]; run: string[][] };

let dir: string;
let target: string;
const OLD = binary(ARM64, 'old rig');

beforeEach(() => {
    dir = realpathSync(mkdtempSync(join(tmpdir(), 'rig-updater-')));
    target = join(dir, 'rig');
    writeFileSync(target, OLD, { mode: 0o755 });
});

afterEach(() => {
    chmodSync(dir, 0o755);
    rmSync(dir, { recursive: true, force: true });
});

const leftovers = (folder = dir): string[] =>
    readdirSync(folder).filter((n) => n.startsWith('.rig-update-'));

/**
 * A fake world: the GitHub API serves a release of `latest` with the given files (or `api`
 * overrides the reply), downloads serve those files, codesign exits `codesign`, and the
 * downloaded rig prints `smoke` for --version.
 */
const world = (
    options: {
        latest?: string;
        arch?: string;
        platform?: string;
        compiled?: boolean;
        translated?: boolean;
        currentVersion?: string;
        files?: Record<string, Uint8Array | string>;
        assets?: Asset[];
        api?: () => Promise<Response>;
        download?: (url: string, body: Uint8Array) => Response;
        codesign?: number;
        smoke?: { exitCode: number; stdout: string };
        execPath?: string;
    } = {},
) => {
    const latest = options.latest ?? '1.1.0';
    const arch = options.arch ?? 'arm64';
    const newBinary =
        arch === 'x64' && !options.translated
            ? binary(X64, 'new rig')
            : binary(ARM64, 'new rig');
    const asset =
        arch === 'x64' && !options.translated
            ? 'rig-darwin-x64'
            : 'rig-darwin-arm64';
    const files: Record<string, Uint8Array | string> = options.files ?? {
        [asset]: newBinary,
        SHA256SUMS: `${sha256(newBinary)}  ${asset}\n`,
    };
    const bytes = (name: string): Uint8Array => {
        const file = files[name] as Uint8Array | string;
        return typeof file === 'string' ? new TextEncoder().encode(file) : file;
    };
    const assets: Asset[] =
        options.assets ?? Object.keys(files).map((name) => ({ name }));
    const calls: Calls = { fetch: [], run: [] };
    const out: string[] = [];
    const err: string[] = [];
    let translatedAsked = 0;

    const deps: UpdaterDeps = {
        currentVersion: options.currentVersion ?? '1.0.0',
        compiled: options.compiled ?? true,
        mainPath:
            options.compiled === false
                ? '/src/rig/index.ts'
                : '/$bunfs/root/rig',
        execPath: options.execPath ?? target,
        platform: options.platform ?? 'darwin',
        arch,
        fetch: async (url, init) => {
            calls.fetch.push({ url, init });
            if (url === LATEST_RELEASE_URL) {
                if (options.api) {
                    return options.api();
                }
                return Response.json({
                    tag_name: `v${latest}`,
                    assets: assets.map((a) => ({
                        name: a.name,
                        size: a.size ?? bytes(a.name).length,
                        browser_download_url:
                            a.url ?? downloadUrl(latest, a.name),
                    })),
                });
            }
            const name = url.split('/').at(-1) as string;
            const body = bytes(name);
            if (options.download) {
                return options.download(url, body);
            }
            return at(
                new Response(body),
                `https://release-assets.githubusercontent.com/${name}`,
            );
        },
        run: async (cmd) => {
            calls.run.push(cmd);
            if (cmd[0] === '/usr/bin/codesign') {
                return { exitCode: options.codesign ?? 0, stdout: '' };
            }
            return options.smoke ?? { exitCode: 0, stdout: `${latest}\n` };
        },
        isTranslated: async () => {
            translatedAsked++;
            return options.translated ?? false;
        },
        out: (text) => out.push(text),
        err: (text) => err.push(text),
        exit: (code) => {
            throw new Error(`exit ${code}`);
        },
    };
    return {
        deps,
        calls,
        newBinary,
        asset,
        out: () => out.join(''),
        err: () => err.join(''),
        translatedAsked: () => translatedAsked,
    };
};

/** Runs the update, expecting failure with `message`, and checks nothing changed. */
const expectFailure = async (
    w: ReturnType<typeof world>,
    message: string,
): Promise<void> => {
    const before = statSync(target);
    expect(await runSelfUpdate(w.deps)).toBe(1);
    expect(w.out()).toBe('');
    expect(w.err()).toEndWith(`⚠️ ${message}\n`);
    expect(contents(target)).toEqual(OLD);
    expect(statSync(target).ino).toBe(before.ino);
    expect(leftovers()).toEqual([]);
};

describe('runSelfUpdate: happy path', () => {
    test('replaces the binary with a new file, mode 0755', async () => {
        const w = world();
        const before = statSync(target);
        expect(await runSelfUpdate(w.deps)).toBe(0);
        expect(contents(target)).toEqual(w.newBinary);
        const after = statSync(target);
        expect(after.ino).not.toBe(before.ino);
        expect(after.mode & 0o777).toBe(0o755);
        expect(w.out()).toBe(`Updated rig 1.0.0 → 1.1.0 (${target})\n`);
        expect(w.err()).toBe(
            'Downloading rig 1.1.0 (rig-darwin-arm64, 0 MB)…\n',
        );
        expect(leftovers()).toEqual([]);
    });

    test('asks GitHub anonymously with the expected headers', async () => {
        const w = world();
        await runSelfUpdate(w.deps);
        const api = w.calls.fetch[0];
        expect(api?.url).toBe(
            'https://api.github.com/repos/jakezneal/rig/releases/latest',
        );
        const headers = new Headers(api?.init?.headers);
        expect(headers.get('accept')).toBe('application/vnd.github+json');
        expect(headers.get('user-agent')).toBe('rig/1.0.0');
        expect(headers.has('authorization')).toBe(false);
        for (const call of w.calls.fetch) {
            expect(new Headers(call.init?.headers).has('authorization')).toBe(
                false,
            );
        }
    });

    test('downloads SHA256SUMS, then the asset, from the release', async () => {
        const w = world();
        await runSelfUpdate(w.deps);
        expect(w.calls.fetch.map((c) => c.url)).toEqual([
            LATEST_RELEASE_URL,
            downloadUrl('1.1.0', 'SHA256SUMS'),
            downloadUrl('1.1.0', 'rig-darwin-arm64'),
        ]);
    });

    test('verifies the signature, then smoke-runs the download with a timeout', async () => {
        const w = world();
        const runs: { cmd: string[]; mode: number; bytes: Uint8Array }[] = [];
        const run = w.deps.run;
        w.deps.run = async (cmd, options) => {
            const file = cmd[0] === '/usr/bin/codesign' ? cmd[2] : cmd[0];
            runs.push({
                cmd,
                mode: statSync(file as string).mode & 0o777,
                bytes: contents(file as string),
            });
            if (cmd[1] === '--version') {
                expect(options?.timeoutMs).toBe(10_000);
            }
            return run(cmd, options);
        };
        expect(await runSelfUpdate(w.deps)).toBe(0);
        expect(runs).toHaveLength(2);
        const [sign, smoke] = runs;
        expect(sign?.cmd.slice(0, 2)).toEqual([
            '/usr/bin/codesign',
            '--verify',
        ]);
        expect(smoke?.cmd[1]).toBe('--version');
        expect(smoke?.cmd).toHaveLength(2);
        const tmp = smoke?.cmd[0] as string;
        expect(sign?.cmd[2]).toBe(tmp);
        expect(tmp.startsWith(join(dir, `.rig-update-${process.pid}-`))).toBe(
            true,
        );
        expect(smoke?.mode).toBe(0o755);
        expect(smoke?.bytes).toEqual(w.newBinary);
    });

    test('x64 gets the x64 build and skips codesign', async () => {
        const w = world({ arch: 'x64' });
        expect(await runSelfUpdate(w.deps)).toBe(0);
        expect(w.calls.fetch.at(-1)?.url).toBe(
            downloadUrl('1.1.0', 'rig-darwin-x64'),
        );
        expect(w.calls.run.map((c) => c[0])).not.toContain('/usr/bin/codesign');
        expect(contents(target)).toEqual(w.newBinary);
        expect(w.translatedAsked()).toBe(1);
    });

    test('x64 under Rosetta gets the arm64 build', async () => {
        const w = world({ arch: 'x64', translated: true });
        expect(await runSelfUpdate(w.deps)).toBe(0);
        expect(w.calls.fetch.at(-1)?.url).toBe(
            downloadUrl('1.1.0', 'rig-darwin-arm64'),
        );
        expect(w.calls.run.map((c) => c[0])).toContain('/usr/bin/codesign');
    });

    test("arm64 doesn't ask about Rosetta", async () => {
        const w = world();
        await runSelfUpdate(w.deps);
        expect(w.translatedAsked()).toBe(0);
    });

    test('through a symlink, keeps the link and replaces the real file', async () => {
        const bin = join(dir, 'bin');
        mkdirSync(bin);
        const link = join(bin, 'rig');
        symlinkSync(target, link);
        const w = world({ execPath: link });
        const smoked: string[] = [];
        const run = w.deps.run;
        w.deps.run = async (cmd, options) => {
            if (cmd[1] === '--version') {
                smoked.push(cmd[0] as string);
            }
            return run(cmd, options);
        };
        expect(await runSelfUpdate(w.deps)).toBe(0);
        // The temp file sits next to the real file, so the rename stays in one folder
        expect(smoked.map((path) => dirname(path))).toEqual([dir]);
        expect(lstatSync(link).isSymbolicLink()).toBe(true);
        expect(realpathSync(link)).toBe(target);
        expect(contents(target)).toEqual(w.newBinary);
        expect(w.out()).toBe(`Updated rig 1.0.0 → 1.1.0 (${target})\n`);
        expect(leftovers(bin)).toEqual([]);
    });

    test('removes its signal handlers afterwards', async () => {
        const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
        const count = () => signals.map((s) => process.listenerCount(s));
        const before = count();
        await runSelfUpdate(world().deps);
        await runSelfUpdate(world({ codesign: 1 }).deps);
        expect(count()).toEqual(before);
    });
});

describe('runSelfUpdate: nothing to do', () => {
    test('up to date: only the API is fetched', async () => {
        const w = world({ latest: '1.0.0' });
        expect(await runSelfUpdate(w.deps)).toBe(0);
        expect(w.out()).toBe('rig 1.0.0 is up to date\n');
        expect(w.err()).toBe('');
        expect(w.calls.fetch).toHaveLength(1);
        expect(w.calls.run).toEqual([]);
    });

    test('newer than the latest release', async () => {
        const w = world({ latest: '0.9.0', currentVersion: '0.10.0' });
        expect(await runSelfUpdate(w.deps)).toBe(0);
        expect(w.out()).toBe(
            'rig 0.10.0 is newer than the latest release (0.9.0); nothing to do\n',
        );
        expect(w.calls.fetch).toHaveLength(1);
    });
});

describe('runSelfUpdate: refusals before any network access', () => {
    test('from source', async () => {
        const w = world({ compiled: false });
        await expectFailure(
            w,
            'rig is running from source (/src/rig); update it with git pull in that checkout',
        );
        expect(w.calls.fetch).toEqual([]);
        expect(w.calls.run).toEqual([]);
    });

    test('on anything but macOS', async () => {
        const w = world({ platform: 'linux', arch: 'x64' });
        await expectFailure(w, 'rig self-update supports macOS only');
        expect(w.calls.fetch).toEqual([]);
        expect(w.translatedAsked()).toBe(0);
    });

    test('on an unknown CPU', async () => {
        const w = world({ arch: 'ia32' });
        await expectFailure(w, 'rig has no release build for this CPU (ia32)');
        expect(w.calls.fetch).toEqual([]);
    });
});

describe('runSelfUpdate: GitHub API errors', () => {
    const cases: [string, () => Promise<Response>, string][] = [
        [
            '404',
            async () => new Response('{}', { status: 404 }),
            'No rig release found on GitHub yet',
        ],
        [
            '403',
            async () => new Response('{}', { status: 403 }),
            'GitHub rate limit reached; try again later',
        ],
        [
            '429',
            async () => new Response('{}', { status: 429 }),
            'GitHub rate limit reached; try again later',
        ],
        [
            '500',
            async () => new Response('{}', { status: 500 }),
            "Couldn't reach GitHub (500)",
        ],
        [
            'a network error',
            async () => {
                throw new Error('getaddrinfo ENOTFOUND api.github.com');
            },
            "Couldn't reach GitHub (getaddrinfo ENOTFOUND api.github.com)",
        ],
        [
            'a body that is not JSON',
            async () => new Response('<html>'),
            'Unexpected reply from GitHub',
        ],
        [
            'a malformed tag',
            async () => Response.json({ tag_name: 'rig@1.1.0', assets: [] }),
            'Unexpected reply from GitHub',
        ],
    ];
    for (const [name, api, message] of cases) {
        test(name, async () => {
            const w = world({ api });
            await expectFailure(w, message);
            expect(w.calls.fetch).toHaveLength(1);
        });
    }
});

describe('runSelfUpdate: release contents', () => {
    test('asset missing', async () => {
        const w = world({
            files: { 'rig-darwin-x64': 'x', SHA256SUMS: '' },
        });
        await expectFailure(w, 'Release v1.1.0 has no rig-darwin-arm64');
        expect(w.calls.fetch).toHaveLength(1);
    });

    test('SHA256SUMS missing', async () => {
        const w = world({ files: { 'rig-darwin-arm64': 'x' } });
        await expectFailure(w, 'Release v1.1.0 has no SHA256SUMS');
        expect(w.calls.fetch).toHaveLength(1);
    });

    test("SHA256SUMS lacks the asset's line", async () => {
        const w = world({
            files: {
                'rig-darwin-arm64': 'x',
                SHA256SUMS: `${'a'.repeat(64)}  rig-darwin-x64\n`,
            },
        });
        await expectFailure(w, 'Release v1.1.0 has no rig-darwin-arm64');
        expect(w.calls.fetch).toHaveLength(2);
    });

    test('an asset URL outside the release', async () => {
        const w = world();
        const { newBinary } = w;
        const evil = world({
            assets: [
                {
                    name: 'rig-darwin-arm64',
                    size: newBinary.length,
                    url: 'https://github.com/someone/rig/releases/download/v1.1.0/rig-darwin-arm64',
                },
                { name: 'SHA256SUMS' },
            ],
        });
        await expectFailure(evil, 'Unexpected download URL');
        expect(evil.calls.fetch.map((c) => c.url)).not.toContain(
            'https://github.com/someone/rig/releases/download/v1.1.0/rig-darwin-arm64',
        );
    });

    test('a SHA256SUMS URL outside the release', async () => {
        const w = world({
            assets: [
                { name: 'rig-darwin-arm64' },
                {
                    name: 'SHA256SUMS',
                    url: 'http://github.com/jakezneal/rig/releases/download/v1.1.0/SHA256SUMS',
                },
            ],
        });
        await expectFailure(w, 'Unexpected download URL');
        expect(w.calls.fetch).toHaveLength(1);
    });

    test('a redirect to plain http', async () => {
        const w = world({
            download: (url, body) =>
                at(new Response(body), url.replace('https:', 'http:')),
        });
        await expectFailure(w, 'Unexpected download URL');
    });

    test('a download that fails', async () => {
        const w = world({
            download: (url) => at(new Response('', { status: 502 }), url),
        });
        await expectFailure(w, "Couldn't reach GitHub (502)");
    });

    test('a connection that drops while reading SHA256SUMS', async () => {
        const w = world({
            download: (url, body) => {
                if (!url.endsWith('/SHA256SUMS')) {
                    return at(new Response(body), url);
                }
                const stream = new ReadableStream<Uint8Array>({
                    pull(controller) {
                        controller.error(new Error('socket closed'));
                    },
                });
                return at(new Response(stream), url);
            },
        });
        await expectFailure(w, "Couldn't reach GitHub (socket closed)");
    });

    test('a connection that drops during the download', async () => {
        const w = world({
            download: (url, body) => {
                if (!url.endsWith('/rig-darwin-arm64')) {
                    return at(new Response(body), url);
                }
                let sent = false;
                const stream = new ReadableStream<Uint8Array>({
                    pull(controller) {
                        if (sent) {
                            controller.error(new Error('socket closed'));
                            return;
                        }
                        sent = true;
                        controller.enqueue(body.slice(0, 4));
                    },
                });
                return at(new Response(stream), url);
            },
        });
        await expectFailure(w, "Couldn't reach GitHub (socket closed)");
    });

    test('an asset over the size cap is never downloaded', async () => {
        const w = world({
            assets: [
                { name: 'rig-darwin-arm64', size: 300_000_001 },
                { name: 'SHA256SUMS' },
            ],
        });
        await expectFailure(w, 'Download incomplete');
        expect(w.calls.fetch.map((c) => c.url)).not.toContain(
            downloadUrl('1.1.0', 'rig-darwin-arm64'),
        );
    });

    test('fewer bytes than the release says', async () => {
        const w = world();
        const size = w.newBinary.length + 1;
        const short = world({
            assets: [
                { name: 'rig-darwin-arm64', size },
                { name: 'SHA256SUMS' },
            ],
        });
        await expectFailure(short, 'Download incomplete');
    });

    test('more bytes than the release says', async () => {
        const w = world();
        const size = w.newBinary.length - 1;
        const long = world({
            assets: [
                { name: 'rig-darwin-arm64', size },
                { name: 'SHA256SUMS' },
            ],
        });
        await expectFailure(long, 'Download incomplete');
    });

    test('a SHA256SUMS over 64 KiB is never downloaded', async () => {
        const w = world({
            assets: [
                { name: 'rig-darwin-arm64' },
                { name: 'SHA256SUMS', size: 64 * 1024 + 1 },
            ],
        });
        await expectFailure(w, 'Download incomplete');
        expect(w.calls.fetch).toHaveLength(1);
    });

    test('a SHA256SUMS longer than the release says stops being read', async () => {
        let pulls = 0;
        const w = world({
            download: (url, body) => {
                if (!url.endsWith('/SHA256SUMS')) {
                    return at(new Response(body), url);
                }
                // Up to 10 MB in 1 KiB chunks, against a declared size of a few bytes
                const stream = new ReadableStream<Uint8Array>({
                    pull(controller) {
                        pulls++;
                        if (pulls > 10_000) {
                            controller.close();
                            return;
                        }
                        controller.enqueue(new Uint8Array(1024));
                    },
                });
                return at(new Response(stream), url);
            },
        });
        await expectFailure(w, 'Download incomplete');
        expect(pulls).toBeLessThan(5);
        expect(w.calls.fetch).toHaveLength(2);
    });
});

describe('runSelfUpdate: verification', () => {
    test('checksum mismatch', async () => {
        const w = world({
            files: {
                'rig-darwin-arm64': binary(ARM64, 'new rig'),
                SHA256SUMS: `${'0'.repeat(64)}  rig-darwin-arm64\n`,
            },
        });
        await expectFailure(
            w,
            'Checksum mismatch for rig-darwin-arm64; nothing was changed',
        );
        expect(w.calls.run).toEqual([]);
    });

    test('wrong CPU in the Mach-O header', async () => {
        const wrong = binary(X64, 'new rig');
        const w = world({
            files: {
                'rig-darwin-arm64': wrong,
                SHA256SUMS: `${sha256(wrong)}  rig-darwin-arm64\n`,
            },
        });
        await expectFailure(w, 'rig-darwin-arm64 is not an arm64 binary');
        expect(w.calls.run).toEqual([]);
    });

    test('not a Mach-O file at all', async () => {
        const script = new TextEncoder().encode('#!/bin/sh\necho 1.1.0\n');
        const w = world({
            arch: 'x64',
            files: {
                'rig-darwin-x64': script,
                SHA256SUMS: `${sha256(script)}  rig-darwin-x64\n`,
            },
        });
        await expectFailure(w, 'rig-darwin-x64 is not an x64 binary');
        expect(w.calls.run).toEqual([]);
    });

    test('invalid signature', async () => {
        const w = world({ codesign: 1 });
        await expectFailure(w, 'rig-darwin-arm64 has an invalid signature');
        expect(w.calls.run).toHaveLength(1);
    });

    test('the download prints the wrong version', async () => {
        const w = world({ smoke: { exitCode: 0, stdout: '1.0.9\n' } });
        await expectFailure(w, 'The downloaded rig did not run');
    });

    test('the download fails to run', async () => {
        const w = world({ smoke: { exitCode: 137, stdout: '' } });
        await expectFailure(w, 'The downloaded rig did not run');
    });
});

describe('runSelfUpdate: install folder', () => {
    test('an unwritable folder fails before downloading the binary', async () => {
        chmodSync(dir, 0o555);
        const w = world();
        await expectFailure(
            w,
            `Can't write to ${dir}; reinstall rig by hand (see the README)`,
        );
        expect(w.calls.fetch.map((c) => c.url)).not.toContain(
            downloadUrl('1.1.0', 'rig-darwin-arm64'),
        );
    });

    test('a target that refuses the rename (immutable) gets the same message', async () => {
        Bun.spawnSync(['/usr/bin/chflags', 'uchg', target]);
        try {
            await expectFailure(
                world(),
                `Can't write to ${dir}; reinstall rig by hand (see the README)`,
            );
        } finally {
            Bun.spawnSync(['/usr/bin/chflags', 'nouchg', target]);
        }
    });

    test('a rename that fails for another reason names the error', async () => {
        const w = world();
        const run = w.deps.run;
        // Swap the target for a folder once the download is verified
        w.deps.run = async (cmd, options) => {
            if (cmd[1] === '--version') {
                rmSync(target);
                mkdirSync(target);
                writeFileSync(join(target, 'keep'), '');
            }
            return run(cmd, options);
        };
        expect(await runSelfUpdate(w.deps)).toBe(1);
        expect(w.out()).toBe('');
        expect(w.err()).toEndWith(`⚠️ Couldn't write to ${dir} (EISDIR)\n`);
        expect(statSync(target).isDirectory()).toBe(true);
        expect(leftovers()).toEqual([]);
    });

    for (const call of ['openSync', 'writeSync'] as const) {
        test(`a local ${call} failure is not blamed on GitHub`, async () => {
            const spy = spyOn(fs, call).mockImplementation(() => {
                throw Object.assign(new Error('ENOSPC: no space left'), {
                    code: 'ENOSPC',
                });
            });
            try {
                await expectFailure(
                    world(),
                    `Couldn't write to ${dir} (ENOSPC)`,
                );
            } finally {
                spy.mockRestore();
            }
        });
    }

    test('an unexpected error still gets a ⚠️ line', async () => {
        const w = world({ execPath: join(dir, 'gone', 'rig') });
        expect(await runSelfUpdate(w.deps)).toBe(1);
        expect(w.out()).toBe('');
        expect(w.err()).toStartWith('⚠️ rig self-update failed (ENOENT');
        expect(w.err()).toEndWith(')\n');
        expect(w.calls.fetch).toEqual([]);
        expect(contents(target)).toEqual(OLD);
    });
});

// Ctrl-C, kill, and closing the terminal
const SIGNALS = [
    ['SIGINT', 130],
    ['SIGTERM', 143],
    ['SIGHUP', 129],
] as const;

describe.each(SIGNALS)('runSelfUpdate: %s', (signal, code) => {
    // Calls the newest listener (the updater's) directly: process.emit would report the fake
    // exit's throw as an uncaught error instead of passing it back here.
    const send = (): void => {
        const listener = process.listeners(signal).at(-1) as () => void;
        listener();
    };
    const recordExits = (w: ReturnType<typeof world>): number[] => {
        const exits: number[] = [];
        // The real exit skips finally blocks, so the temp file must be gone by then
        w.deps.exit = (exitCode) => {
            expect(leftovers()).toEqual([]);
            exits.push(exitCode);
            throw new Error(`exit ${exitCode}`);
        };
        return exits;
    };

    test(`during the download removes the temp file and exits ${code}`, async () => {
        const w = world({
            download: (url, body) => {
                if (!url.endsWith('/rig-darwin-arm64')) {
                    return at(new Response(body), url);
                }
                let sent = false;
                const stream = new ReadableStream<Uint8Array>({
                    pull(controller) {
                        if (!sent) {
                            sent = true;
                            controller.enqueue(body.slice(0, 4));
                            return;
                        }
                        expect(leftovers()).toHaveLength(1);
                        send();
                    },
                });
                return at(new Response(stream), url);
            },
        });
        const exits = recordExits(w);
        const before = statSync(target);
        const listeners = process.listenerCount(signal);
        await runSelfUpdate(w.deps).catch(() => undefined);
        expect(exits).toEqual([code]);
        expect(leftovers()).toEqual([]);
        expect(contents(target)).toEqual(OLD);
        expect(statSync(target).ino).toBe(before.ino);
        expect(process.listenerCount(signal)).toBe(listeners);
    });

    test(`during verification removes the temp file and exits ${code}`, async () => {
        const w = world();
        const exits = recordExits(w);
        let seen = 0;
        w.deps.run = async () => {
            seen = leftovers().length;
            send();
            return { exitCode: 0, stdout: '1.1.0\n' };
        };
        const before = statSync(target);
        await runSelfUpdate(w.deps).catch(() => undefined);
        expect(seen).toBe(1);
        expect(exits).toEqual([code]);
        expect(leftovers()).toEqual([]);
        expect(contents(target)).toEqual(OLD);
        expect(statSync(target).ino).toBe(before.ino);
    });
});

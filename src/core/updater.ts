import { randomBytes } from 'node:crypto';
import {
    accessSync,
    closeSync,
    constants,
    fchmodSync,
    openSync,
    realpathSync,
    renameSync,
    unlinkSync,
    writeSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { version } from '../../package.json';
import { runCapture } from './exec.ts';
import { machOArch } from './macho.ts';
import {
    checkDownloadUrl,
    compareVersions,
    LATEST_RELEASE_URL,
    MAX_ASSET_BYTES,
    parseChecksums,
    parseRelease,
    SUMS_ASSET,
    updateAsset,
    type ReleaseAsset,
} from './self-update.ts';

export type RunCapture = (
    cmd: string[],
    options?: { timeoutMs?: number; quiet?: boolean },
) => Promise<{ exitCode: number; stdout: string }>;

export type UpdaterDeps = {
    currentVersion: string;
    /** Whether this rig is a compiled binary (not `bun index.ts` or a symlink to it). */
    compiled: boolean;
    /** `Bun.main`: the entry script, used to name the checkout of a source install. */
    mainPath: string;
    /** The running binary; its real path is what gets replaced. */
    execPath: string;
    platform: string;
    arch: string;
    fetch: (url: string, init?: RequestInit) => Promise<Response>;
    run: RunCapture;
    /** Whether this process runs under Rosetta. */
    isTranslated: () => Promise<boolean>;
    out: (text: string) => void;
    err: (text: string) => void;
    exit: (code: number) => never;
};

const CODESIGN = '/usr/bin/codesign';
const SYSCTL = '/usr/sbin/sysctl';
const API_TIMEOUT_MS = 30_000;
const SMOKE_TIMEOUT_MS = 10_000;
const MAX_SUMS_BYTES = 64 * 1024;
/** Signals that remove the temp file before exiting, with their usual exit codes (128 + n). */
const SIGNAL_EXITS = [
    ['SIGINT', 130],
    ['SIGTERM', 143],
    ['SIGHUP', 129],
] as const;

/** A failure with a message for the user. */
class UpdateError extends Error {}

const describeError = (error: unknown): string =>
    error instanceof Error ? error.message : String(error);

/** An error's code (`ENOSPC`), or its message when it has none. */
const errorCode = (error: unknown): string => {
    const code = (error as { code?: unknown }).code;
    return typeof code === 'string' ? code : describeError(error);
};

const writeAll = (fd: number, chunk: Uint8Array): void => {
    let offset = 0;
    while (offset < chunk.length) {
        offset += writeSync(fd, chunk, offset);
    }
};

const isUnwritable = (error: unknown): boolean => {
    const code = (error as { code?: unknown }).code;
    return code === 'EACCES' || code === 'EPERM' || code === 'EROFS';
};

const fetchOrFail = async (
    deps: UpdaterDeps,
    url: string,
    init: RequestInit,
): Promise<Response> => {
    try {
        return await deps.fetch(url, init);
    } catch (error) {
        throw new UpdateError(
            `Couldn't reach GitHub (${describeError(error)})`,
        );
    }
};

/** Fetches a release asset, following redirects only to https. */
const download = async (
    deps: UpdaterDeps,
    asset: ReleaseAsset,
): Promise<Response> => {
    const response = await fetchOrFail(deps, asset.url, {
        headers: { 'User-Agent': `rig/${deps.currentVersion}` },
    });
    if (!response.url.startsWith('https:')) {
        throw new UpdateError('Unexpected download URL');
    }
    if (!response.ok) {
        throw new UpdateError(`Couldn't reach GitHub (${response.status})`);
    }
    return response;
};

/**
 * Reads a download's body chunk by chunk, stopping as soon as more than `size` bytes arrive,
 * and fails unless exactly `size` bytes came. Network errors become `Couldn't reach GitHub`;
 * `onChunk` reports its own failures as UpdateErrors, which pass through unchanged.
 */
const receive = async (
    response: Response,
    size: number,
    onChunk: (chunk: Uint8Array) => void,
): Promise<void> => {
    let received = 0;
    if (response.body !== null) {
        try {
            for await (const chunk of response.body) {
                received += chunk.length;
                if (received > size) {
                    throw new UpdateError('Download incomplete');
                }
                onChunk(chunk);
            }
        } catch (error) {
            if (error instanceof UpdateError) {
                throw error;
            }
            throw new UpdateError(
                `Couldn't reach GitHub (${describeError(error)})`,
            );
        }
    }
    if (received !== size) {
        throw new UpdateError('Download incomplete');
    }
};

const update = async (deps: UpdaterDeps): Promise<number> => {
    if (!deps.compiled) {
        throw new UpdateError(
            `rig is running from source (${dirname(deps.mainPath)}); update it with git pull in that checkout`,
        );
    }
    if (deps.platform !== 'darwin') {
        throw new UpdateError('rig self-update supports macOS only');
    }
    const translated = deps.arch === 'x64' ? await deps.isTranslated() : false;
    const choice = updateAsset(deps.platform, deps.arch, translated);
    if (!choice.ok) {
        throw new UpdateError(choice.message);
    }
    const target = realpathSync(deps.execPath);
    const folder = dirname(target);

    const reply = await fetchOrFail(deps, LATEST_RELEASE_URL, {
        headers: {
            Accept: 'application/vnd.github+json',
            'User-Agent': `rig/${deps.currentVersion}`,
        },
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    if (reply.status === 404) {
        throw new UpdateError('No rig release found on GitHub yet');
    }
    if (reply.status === 403 || reply.status === 429) {
        throw new UpdateError('GitHub rate limit reached; try again later');
    }
    if (!reply.ok) {
        throw new UpdateError(`Couldn't reach GitHub (${reply.status})`);
    }
    const release = parseRelease(await reply.json().catch(() => null));
    if (release === null) {
        throw new UpdateError('Unexpected reply from GitHub');
    }
    const latest = release.version;

    const order = compareVersions(latest, deps.currentVersion);
    if (order === 0) {
        deps.out(`rig ${latest} is up to date\n`);
        return 0;
    }
    if (order < 0) {
        deps.out(
            `rig ${deps.currentVersion} is newer than the latest release (${latest}); nothing to do\n`,
        );
        return 0;
    }

    const find = (name: string): ReleaseAsset => {
        const found = release.assets.find((a) => a.name === name);
        if (found === undefined) {
            throw new UpdateError(`Release v${latest} has no ${name}`);
        }
        if (!checkDownloadUrl(found.url, latest, name)) {
            throw new UpdateError('Unexpected download URL');
        }
        return found;
    };
    const asset = find(choice.asset);
    const sumsAsset = find(SUMS_ASSET);
    if (asset.size > MAX_ASSET_BYTES || sumsAsset.size > MAX_SUMS_BYTES) {
        throw new UpdateError('Download incomplete');
    }

    // Read into a buffer of the declared size: receive stops before it could overflow
    const sumsBytes = new Uint8Array(sumsAsset.size);
    let sumsFilled = 0;
    await receive(await download(deps, sumsAsset), sumsAsset.size, (chunk) => {
        sumsBytes.set(chunk, sumsFilled);
        sumsFilled += chunk.length;
    });
    const expected = parseChecksums(new TextDecoder().decode(sumsBytes)).get(
        asset.name,
    );
    if (expected === undefined) {
        throw new UpdateError(`Release v${latest} has no ${asset.name}`);
    }

    const cantWrite = new UpdateError(
        `Can't write to ${folder}; reinstall rig by hand (see the README)`,
    );
    const writeFailed = (error: unknown): UpdateError =>
        isUnwritable(error)
            ? cantWrite
            : new UpdateError(
                  `Couldn't write to ${folder} (${errorCode(error)})`,
              );
    try {
        accessSync(folder, constants.W_OK);
    } catch {
        throw cantWrite;
    }

    deps.err(
        `Downloading rig ${latest} (${asset.name}, ${Math.round(asset.size / 1_000_000)} MB)…\n`,
    );

    // Same folder as the target, so the final rename is atomic. Created exclusively, so it
    // never writes through a file or symlink that is already there.
    const tmp = join(
        folder,
        `.rig-update-${process.pid}-${randomBytes(6).toString('hex')}`,
    );
    let fd: number | null = null;
    let created = false;
    let renamed = false;
    const removeTemp = (): void => {
        if (fd !== null) {
            try {
                closeSync(fd);
            } catch {
                // the file is removed next anyway
            }
            fd = null;
        }
        if (created && !renamed) {
            try {
                unlinkSync(tmp);
            } catch {
                // already gone
            }
            created = false;
        }
    };
    // Ctrl-C, kill and closing the terminal all remove the temp file first
    const handlers = SIGNAL_EXITS.map(
        ([signal, code]) =>
            [
                signal,
                (): void => {
                    removeTemp();
                    deps.exit(code);
                },
            ] as const,
    );
    for (const [signal, handler] of handlers) {
        process.on(signal, handler);
    }
    try {
        let file: number;
        try {
            file = openSync(tmp, 'wx', 0o755);
            fd = file;
            created = true;
            fchmodSync(file, 0o755);
        } catch (error) {
            throw writeFailed(error);
        }

        const response = await download(deps, asset);
        const hasher = new Bun.CryptoHasher('sha256');
        const header = new Uint8Array(8);
        let received = 0;
        await receive(response, asset.size, (chunk) => {
            if (received < header.length) {
                header.set(
                    chunk.subarray(0, header.length - received),
                    received,
                );
            }
            received += chunk.length;
            hasher.update(chunk);
            try {
                writeAll(file, chunk);
            } catch (error) {
                throw writeFailed(error);
            }
        });
        fd = null;
        try {
            closeSync(file);
        } catch (error) {
            throw writeFailed(error);
        }

        if (hasher.digest('hex') !== expected) {
            throw new UpdateError(
                `Checksum mismatch for ${asset.name}; nothing was changed`,
            );
        }
        const found = received >= header.length ? machOArch(header) : null;
        if (found !== choice.arch) {
            throw new UpdateError(
                `${asset.name} is not an ${choice.arch} binary`,
            );
        }
        if (choice.arch === 'arm64') {
            const sign = await deps
                .run([CODESIGN, '--verify', tmp])
                .catch(() => ({ exitCode: 1, stdout: '' }));
            if (sign.exitCode !== 0) {
                throw new UpdateError(`${asset.name} has an invalid signature`);
            }
        }
        const smoke = await deps
            .run([tmp, '--version'], { timeoutMs: SMOKE_TIMEOUT_MS })
            .catch(() => ({ exitCode: 1, stdout: '' }));
        if (smoke.exitCode !== 0 || smoke.stdout.trim() !== latest) {
            throw new UpdateError('The downloaded rig did not run');
        }

        try {
            renameSync(tmp, target);
        } catch (error) {
            throw writeFailed(error);
        }
        renamed = true;
    } finally {
        removeTemp();
        for (const [signal, handler] of handlers) {
            process.off(signal, handler);
        }
    }
    deps.out(`Updated rig ${deps.currentVersion} → ${latest} (${target})\n`);
    return 0;
};

/**
 * `rig self-update`: replaces this compiled rig with the latest GitHub release, after checking
 * its SHA-256, CPU type, signature (arm64) and that it runs. Returns the exit code. Nothing is
 * changed unless every check passes, and the replacement is a single rename.
 */
export const runSelfUpdate = async (deps: UpdaterDeps): Promise<number> => {
    try {
        return await update(deps);
    } catch (error) {
        // Other errors are unexpected, but still get one ⚠️ line rather than a stack trace
        const message =
            error instanceof UpdateError
                ? error.message
                : `rig self-update failed (${describeError(error)})`;
        deps.err(`⚠️ ${message}\n`);
        return 1;
    }
};

const isTranslated = async (): Promise<boolean> => {
    // Intel Macs don't have this key, so sysctl fails there: not translated
    try {
        const result = await runCapture(
            [SYSCTL, '-n', 'sysctl.proc_translated'],
            {
                quiet: true,
            },
        );
        return result.exitCode === 0 && result.stdout.trim() === '1';
    } catch {
        return false;
    }
};

/** The real process, network and programs. */
export const systemDeps = (): UpdaterDeps => ({
    currentVersion: version,
    // In a compiled binary the entry script lives in Bun's embedded file system
    compiled: Bun.main.startsWith('/$bunfs/'),
    mainPath: Bun.main,
    execPath: process.execPath,
    platform: process.platform,
    arch: process.arch,
    fetch: (url, init) => fetch(url, init),
    run: runCapture,
    isTranslated,
    out: (text) => {
        process.stdout.write(text);
    },
    err: (text) => {
        process.stderr.write(text);
    },
    exit: (code) => process.exit(code),
});

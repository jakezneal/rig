import { parseArgv } from './argv.ts';
import type { MachOArch } from './macho.ts';

export const REPO = 'jakezneal/rig';
export const LATEST_RELEASE_URL = `https://api.github.com/repos/${REPO}/releases/latest`;
export const SUMS_ASSET = 'SHA256SUMS';
/** Larger than any rig build (about 100 MB); a bigger asset is refused before downloading. */
export const MAX_ASSET_BYTES = 300_000_000;
export const SELF_UPDATE_USAGE = 'Usage: rig self-update';

export type ArgsPlan = { ok: true } | { ok: false; message: string };

export const planSelfUpdateArgs = (rawArgs: readonly string[]): ArgsPlan => {
    const parsed = parseArgv(rawArgs, []);
    if ('error' in parsed) {
        return { ok: false, message: parsed.error };
    }
    if (parsed.positionals.length > 0) {
        return { ok: false, message: 'Expected no arguments' };
    }
    return { ok: true };
};

export type Version = [number, number, number];

/** `x.y.z` with no prefix or suffix, or null. */
export const parseVersion = (text: string): Version | null => {
    const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(text);
    if (match === null) {
        return null;
    }
    return [Number(match[1]), Number(match[2]), Number(match[3])];
};

/** 1 if a is newer than b, -1 if older, 0 if equal. An unparseable version is the oldest. */
export const compareVersions = (a: string, b: string): number => {
    const left = parseVersion(a) ?? [-1, -1, -1];
    const right = parseVersion(b) ?? [-1, -1, -1];
    for (let i = 0; i < 3; i++) {
        const diff = (left[i] as number) - (right[i] as number);
        if (diff !== 0) {
            return diff > 0 ? 1 : -1;
        }
    }
    return 0;
};

export type AssetChoice =
    | { ok: true; asset: string; arch: MachOArch }
    | { ok: false; message: string };

/**
 * The release asset for this Mac. An x64 rig running under Rosetta (`translated`) gets the
 * arm64 build, which runs natively there.
 */
export const updateAsset = (
    platform: string,
    arch: string,
    translated: boolean,
): AssetChoice => {
    if (platform !== 'darwin') {
        return { ok: false, message: 'rig self-update supports macOS only' };
    }
    if (arch === 'arm64' || (arch === 'x64' && translated)) {
        return { ok: true, asset: 'rig-darwin-arm64', arch: 'arm64' };
    }
    if (arch === 'x64') {
        return { ok: true, asset: 'rig-darwin-x64', arch: 'x64' };
    }
    return {
        ok: false,
        message: `rig has no release build for this CPU (${arch})`,
    };
};

/** File name to SHA-256 (lower-case hex) from `shasum -a 256` output. Other lines are ignored. */
export const parseChecksums = (text: string): Map<string, string> => {
    const sums = new Map<string, string>();
    for (const line of text.split(/\r?\n/)) {
        const match = /^([0-9a-f]{64}) {2}(\S+)$/.exec(line);
        if (match) {
            sums.set(match[2] as string, match[1] as string);
        }
    }
    return sums;
};

/**
 * Whether `url` is exactly this release's download URL for `asset`. An exact match, not a
 * prefix check, because `..` segments in a URL would otherwise lead to another repo.
 */
export const checkDownloadUrl = (
    url: string,
    version: string,
    asset: string,
): boolean =>
    url === `https://github.com/${REPO}/releases/download/v${version}/${asset}`;

export type ReleaseAsset = { name: string; size: number; url: string };
export type Release = { version: string; assets: ReleaseAsset[] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** The version and assets of a GitHub release API reply, or null if it isn't one. */
export const parseRelease = (json: unknown): Release | null => {
    if (!isRecord(json) || typeof json.tag_name !== 'string') {
        return null;
    }
    const match = /^v(\d+\.\d+\.\d+)$/.exec(json.tag_name);
    if (match === null || !Array.isArray(json.assets)) {
        return null;
    }
    const assets: ReleaseAsset[] = [];
    for (const item of json.assets as unknown[]) {
        if (
            !isRecord(item) ||
            typeof item.name !== 'string' ||
            typeof item.browser_download_url !== 'string' ||
            typeof item.size !== 'number' ||
            !Number.isSafeInteger(item.size) ||
            item.size < 0
        ) {
            return null;
        }
        assets.push({
            name: item.name,
            size: item.size,
            url: item.browser_download_url,
        });
    }
    return { version: match[1] as string, assets };
};

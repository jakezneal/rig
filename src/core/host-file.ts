import { randomBytes } from 'node:crypto';
import {
    closeSync,
    fchmodSync,
    fsyncSync,
    lstatSync,
    mkdirSync,
    openSync,
    renameSync,
    unlinkSync,
    writeSync,
    type Stats,
} from 'node:fs';
import { join } from 'node:path';
import { RIG_CONF_DISPLAY } from './ssh-config.ts';

export type HostPaths = {
    sshDir: string;
    confDir: string;
    confFile: string;
    mainConfig: string;
};

/** A failure with a message for the user. Nothing has been written. */
export class HostFileError extends Error {}

export const hostPaths = (home: string): HostPaths => {
    const sshDir = join(home, '.ssh');
    const confDir = join(sshDir, 'config.d');
    return {
        sshDir,
        confDir,
        confFile: join(confDir, 'rig.conf'),
        mainConfig: join(sshDir, 'config'),
    };
};

const errorCode = (error: unknown): string => {
    if (typeof error === 'object' && error !== null && 'code' in error) {
        const { code } = error;
        if (typeof code === 'string') {
            return code;
        }
    }
    return error instanceof Error ? error.message : String(error);
};

const REGULAR_ONLY = 'rig only reads and writes a regular file there';

/** The file's stats, or null if it doesn't exist. Refuses a symlink or anything not a file. */
const checkRegular = (path: string): Stats | null => {
    let stats: Stats;
    try {
        stats = lstatSync(path);
    } catch (error) {
        if (errorCode(error) === 'ENOENT') {
            return null;
        }
        throw new HostFileError(
            `Couldn't read ${RIG_CONF_DISPLAY} (${errorCode(error)})`,
        );
    }
    if (stats.isSymbolicLink()) {
        throw new HostFileError(
            `${RIG_CONF_DISPLAY} is a symlink; ${REGULAR_ONLY}`,
        );
    }
    if (!stats.isFile()) {
        throw new HostFileError(
            `${RIG_CONF_DISPLAY} is not a regular file; ${REGULAR_ONLY}`,
        );
    }
    return stats;
};

/** rig.conf's text, or null if it doesn't exist. Creates nothing. */
export const readRigConf = async (path: string): Promise<string | null> => {
    if (checkRegular(path) === null) {
        return null;
    }
    let bytes: Uint8Array;
    try {
        bytes = await Bun.file(path).bytes();
    } catch (error) {
        throw new HostFileError(
            `Couldn't read ${RIG_CONF_DISPLAY} (${errorCode(error)})`,
        );
    }
    try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        throw new HostFileError(
            `${RIG_CONF_DISPLAY} is not valid UTF-8; fix it by hand`,
        );
    }
};

const writeAll = (fd: number, bytes: Uint8Array): void => {
    let offset = 0;
    while (offset < bytes.length) {
        offset += writeSync(fd, bytes, offset);
    }
};

/**
 * Replaces rig.conf with `text` in one rename, so a crash leaves the old file or the new one.
 * The file is 0600 and created folders are 0700, because ssh rejects a config that others can
 * write. On failure the old file is untouched and the temp file is removed.
 */
export const writeRigConf = (paths: HostPaths, text: string): void => {
    const failed = (error: unknown): HostFileError =>
        new HostFileError(
            `Couldn't write ${RIG_CONF_DISPLAY} (${errorCode(error)}); nothing changed`,
        );
    try {
        mkdirSync(paths.confDir, { recursive: true, mode: 0o700 });
    } catch (error) {
        throw failed(error);
    }
    checkRegular(paths.confFile);
    // Same folder as rig.conf, so the rename is atomic. Created exclusively, so it never
    // writes through a file or symlink that is already there.
    const tmp = join(
        paths.confDir,
        `.rig.conf.${process.pid}.${randomBytes(6).toString('hex')}.tmp`,
    );
    let fd: number | null = null;
    let created = false;
    try {
        fd = openSync(tmp, 'wx', 0o600);
        created = true;
        fchmodSync(fd, 0o600);
        writeAll(fd, new TextEncoder().encode(text));
        fsyncSync(fd);
        closeSync(fd);
        fd = null;
        renameSync(tmp, paths.confFile);
        created = false;
    } catch (error) {
        throw failed(error);
    } finally {
        if (fd !== null) {
            try {
                closeSync(fd);
            } catch {
                // the file is removed next anyway
            }
        }
        if (created) {
            try {
                unlinkSync(tmp);
            } catch {
                // already gone
            }
        }
    }
};

/** `~/.ssh/config`'s text, or null if it doesn't exist. Only ever read. */
export const readMainConfig = async (path: string): Promise<string | null> => {
    try {
        return await Bun.file(path).text();
    } catch (error) {
        if (errorCode(error) === 'ENOENT') {
            return null;
        }
        throw error;
    }
};

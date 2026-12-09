import {
    chmodSync,
    existsSync,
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
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
    HostFileError,
    hostPaths,
    readMainConfig,
    readRigConf,
    writeRigConf,
} from '../../src/core/host-file.ts';
import { runHost } from '../../src/core/host.ts';

let home = '';
const mode = (path: string): number => statSync(path).mode & 0o777;

beforeEach(() => {
    home = realpathSync(mkdtempSync(join(tmpdir(), 'rig-host-file-')));
    if (home === userInfo().homedir) {
        throw new Error('the test home must not be the real home');
    }
});
afterEach(() => {
    rmSync(home, { recursive: true, force: true });
});

describe('hostPaths', () => {
    test('are all under <home>/.ssh', () => {
        expect(hostPaths('/h')).toEqual({
            sshDir: '/h/.ssh',
            confDir: '/h/.ssh/config.d',
            confFile: '/h/.ssh/config.d/rig.conf',
            mainConfig: '/h/.ssh/config',
        });
    });
});

describe('writeRigConf', () => {
    test('creates both folders 0700 and the file 0600', () => {
        const paths = hostPaths(home);
        writeRigConf(paths, 'Host a\n');
        expect(readFileSync(paths.confFile, 'utf8')).toBe('Host a\n');
        expect(mode(paths.sshDir)).toBe(0o700);
        expect(mode(paths.confDir)).toBe(0o700);
        expect(mode(paths.confFile)).toBe(0o600);
        expect(readdirSync(paths.confDir)).toEqual(['rig.conf']);
    });

    test('keeps the mode of existing folders', () => {
        const paths = hostPaths(home);
        mkdirSync(paths.confDir, { recursive: true });
        chmodSync(paths.sshDir, 0o750);
        chmodSync(paths.confDir, 0o755);
        writeRigConf(paths, 'Host a\n');
        expect(mode(paths.sshDir)).toBe(0o750);
        expect(mode(paths.confDir)).toBe(0o755);
    });

    test('an existing 0644 file ends up 0600', () => {
        const paths = hostPaths(home);
        mkdirSync(paths.confDir, { recursive: true });
        writeFileSync(paths.confFile, 'old\n', { mode: 0o644 });
        chmodSync(paths.confFile, 0o644);
        writeRigConf(paths, 'new\n');
        expect(readFileSync(paths.confFile, 'utf8')).toBe('new\n');
        expect(mode(paths.confFile)).toBe(0o600);
    });

    test('a failed write leaves the original and no temp file', () => {
        const paths = hostPaths(home);
        mkdirSync(paths.confDir, { recursive: true });
        writeFileSync(paths.confFile, 'original\n');
        chmodSync(paths.confDir, 0o500);
        try {
            expect(() => writeRigConf(paths, 'changed\n')).toThrow(
                HostFileError,
            );
            expect(() => writeRigConf(paths, 'changed\n')).toThrow(
                "Couldn't write ~/.ssh/config.d/rig.conf (EACCES); nothing changed",
            );
        } finally {
            chmodSync(paths.confDir, 0o700);
        }
        expect(readFileSync(paths.confFile, 'utf8')).toBe('original\n');
        expect(
            readdirSync(paths.confDir).filter((f) =>
                f.startsWith('.rig.conf.'),
            ),
        ).toEqual([]);
    });

    // An immutable rig.conf (macOS user flag) makes only the final rename fail, after the
    // temp file is written, which is the cleanup path a read-only folder never reaches
    test.skipIf(!existsSync('/usr/bin/chflags'))(
        'a failed rename leaves the original and removes the temp file',
        () => {
            const paths = hostPaths(home);
            mkdirSync(paths.confDir, { recursive: true });
            writeFileSync(paths.confFile, 'original\n');
            const chflags = (flag: string): void => {
                const proc = Bun.spawnSync({
                    cmd: ['/usr/bin/chflags', flag, paths.confFile],
                    env: { PATH: '/usr/bin:/bin' },
                });
                expect(proc.exitCode).toBe(0);
            };
            chflags('uchg');
            try {
                expect(() => writeRigConf(paths, 'changed\n')).toThrow(
                    "Couldn't write ~/.ssh/config.d/rig.conf (EPERM); nothing changed",
                );
            } finally {
                chflags('nouchg');
            }
            expect(readFileSync(paths.confFile, 'utf8')).toBe('original\n');
            expect(readdirSync(paths.confDir)).toEqual(['rig.conf']);
        },
    );

    test('refuses to replace a symlink', () => {
        const paths = hostPaths(home);
        mkdirSync(paths.confDir, { recursive: true });
        const target = join(home, 'target');
        writeFileSync(target, 'keep\n');
        symlinkSync(target, paths.confFile);
        expect(() => writeRigConf(paths, 'x\n')).toThrow(
            '~/.ssh/config.d/rig.conf is a symlink; rig only reads and writes a regular file there',
        );
        expect(readFileSync(target, 'utf8')).toBe('keep\n');
    });
});

describe('readRigConf', () => {
    test('a missing file is null and creates nothing', async () => {
        const paths = hostPaths(home);
        expect(await readRigConf(paths.confFile)).toBeNull();
        expect(existsSync(paths.sshDir)).toBe(false);
    });

    test('reads a regular file', async () => {
        const paths = hostPaths(home);
        mkdirSync(paths.confDir, { recursive: true });
        writeFileSync(paths.confFile, 'Host café\n');
        expect(await readRigConf(paths.confFile)).toBe('Host café\n');
    });

    test('refuses a symlink', async () => {
        const paths = hostPaths(home);
        mkdirSync(paths.confDir, { recursive: true });
        writeFileSync(join(home, 'target'), 'Host a\n');
        symlinkSync(join(home, 'target'), paths.confFile);
        await expect(readRigConf(paths.confFile)).rejects.toThrow(
            '~/.ssh/config.d/rig.conf is a symlink; rig only reads and writes a regular file there',
        );
    });

    test('refuses a folder', async () => {
        const paths = hostPaths(home);
        mkdirSync(paths.confFile, { recursive: true });
        await expect(readRigConf(paths.confFile)).rejects.toThrow(
            '~/.ssh/config.d/rig.conf is not a regular file; rig only reads and writes a regular file there',
        );
    });

    test('refuses invalid UTF-8', async () => {
        const paths = hostPaths(home);
        mkdirSync(paths.confDir, { recursive: true });
        writeFileSync(paths.confFile, new Uint8Array([0x48, 0xff, 0x0a]));
        await expect(readRigConf(paths.confFile)).rejects.toThrow(
            '~/.ssh/config.d/rig.conf is not valid UTF-8; fix it by hand',
        );
    });
});

describe('readMainConfig', () => {
    test('null when missing, its text otherwise', async () => {
        const paths = hostPaths(home);
        expect(await readMainConfig(paths.mainConfig)).toBeNull();
        mkdirSync(paths.sshDir);
        writeFileSync(paths.mainConfig, 'Host a\n');
        expect(await readMainConfig(paths.mainConfig)).toBe('Host a\n');
    });
});

describe('~/.ssh/config is never written', () => {
    test('its bytes and mtime are unchanged after every command', async () => {
        const paths = hostPaths(home);
        mkdirSync(paths.sshDir, { mode: 0o700 });
        writeFileSync(paths.mainConfig, 'Host x\n    User y\n');
        const before = statSync(paths.mainConfig);
        const output: string[] = [];
        const quiet = {
            home,
            out: (text: string) => output.push(text),
            err: (text: string) => output.push(text),
        };
        expect(await runHost('add', ['rig-demo', '--user', 'a'], quiet)).toBe(
            0,
        );
        expect(
            await runHost('update', ['rig-demo', '--port', '22'], quiet),
        ).toBe(0);
        expect(await runHost('list', [], quiet)).toBe(0);
        expect(await runHost('delete', ['rig-demo'], quiet)).toBe(0);
        expect(output).toContain(
            'Deleted host rig-demo from ~/.ssh/config.d/rig.conf\n',
        );
        const after = statSync(paths.mainConfig);
        expect(readFileSync(paths.mainConfig, 'utf8')).toBe(
            'Host x\n    User y\n',
        );
        expect(after.mtimeMs).toBe(before.mtimeMs);
        expect(after.ino).toBe(before.ino);
    });
});

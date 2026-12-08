// Builds the standalone rig binary for each target, from any Mac, and checks each output.
// Every file's CPU type is read from its Mach-O header, and the arm64 file's code signature is
// verified, because Apple Silicon will not run an unsigned binary and this Mac can't run it.
// Usage: bun scripts/build.ts [darwin-arm64 | darwin-x64 ...]   (no names builds all)
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { machOArch } from '../src/core/macho.ts';

export const TARGETS = {
    'darwin-arm64': {
        bunTarget: 'bun-darwin-arm64',
        outfile: 'dist/rig-darwin-arm64',
        arch: 'arm64',
    },
    'darwin-x64': {
        bunTarget: 'bun-darwin-x64',
        outfile: 'dist/rig-darwin-x64',
        arch: 'x64',
    },
} as const;

export type TargetName = keyof typeof TARGETS;

// Re-exported so the tests and other scripts keep importing it from here
export { machOArch };

export const nativeTarget = (
    platform: string = process.platform,
    arch: string = process.arch,
): TargetName | undefined => {
    if (platform !== 'darwin') {
        return undefined;
    }
    if (arch === 'arm64') {
        return 'darwin-arm64';
    }
    if (arch === 'x64') {
        return 'darwin-x64';
    }
    return undefined;
};

const CODESIGN = '/usr/bin/codesign';

const build = async (name: TargetName, root: string): Promise<void> => {
    const target = TARGETS[name];
    const compile = Bun.spawnSync({
        cmd: [
            process.execPath,
            'build',
            '--compile',
            '--minify',
            '--bytecode',
            `--target=${target.bunTarget}`,
            './index.ts',
            '--outfile',
            target.outfile,
        ],
        cwd: root,
        stdout: 'inherit',
        stderr: 'inherit',
    });
    if (compile.exitCode !== 0) {
        process.exit(compile.exitCode ?? 1);
    }

    const header = new Uint8Array(
        await Bun.file(resolve(root, target.outfile)).slice(0, 8).arrayBuffer(),
    );
    const found = machOArch(header);
    if (found !== target.arch) {
        process.stderr.write(
            `${target.outfile}: expected a ${target.arch} Mach-O file, found ${found ?? 'something else'}\n`,
        );
        process.exit(1);
    }

    let signature = '';
    if (target.arch === 'arm64') {
        if (existsSync(CODESIGN)) {
            const sign = Bun.spawnSync({
                cmd: [CODESIGN, '--verify', target.outfile],
                cwd: root,
                stdout: 'ignore',
                stderr: 'inherit',
            });
            if (sign.exitCode !== 0) {
                process.stderr.write(
                    `${target.outfile}: signature invalid; Apple Silicon will not run it\n`,
                );
                process.exit(1);
            }
            signature = ', signature valid';
        } else {
            signature = ', signature check skipped (no codesign here)';
        }
    }
    process.stdout.write(`${target.outfile}: ${found}${signature}\n`);
};

if (import.meta.main) {
    const root = resolve(import.meta.dir, '..');
    const names = process.argv.slice(2);
    const valid = Object.keys(TARGETS) as TargetName[];
    const unknown = names.filter((n) => !valid.includes(n as TargetName));
    if (unknown.length > 0) {
        process.stderr.write(
            `Unknown target: ${unknown.join(', ')}. Valid targets: ${valid.join(', ')}\n`,
        );
        process.exit(2);
    }
    for (const name of names.length > 0 ? (names as TargetName[]) : valid) {
        await build(name, root);
    }
}

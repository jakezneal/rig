import {
    existsSync,
    lstatSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export interface Setup {
    /** Folders to create under the remote home. */
    remoteDirs?: string[];
    /** Empty files to create under the remote home, with their folders. */
    remoteFiles?: string[];
    /** Claude accounts to create as remote/.claude/accounts/<name>. */
    accounts?: string[];
    /** State files, keyed by file name, under remote/.local/state/rig/. Values may use placeholders. */
    state?: Record<string, string>;
    /** Folders to create under the local home. */
    localDirs?: string[];
    /** Programs to leave out of the case's fakes folder. */
    missing?: string[];
    /** Opt-in fakes from the fakes folder, added to the usual ones. */
    extraFakes?: string[];
    /** Text for rig's config file at local/.config/rig/config.toml. */
    config?: string;
    /** Extra environment variables for the rig run, such as a fake's failure switch. */
    env?: Record<string, string>;
}

export type CallExpect =
    | { program: string; args: string[] }
    | { program: string; argsPrefix: string[] };

export interface Expect {
    exitCode: number;
    outputIncludes?: string[];
    outputExcludes?: string[];
    /** Regular expressions (case-insensitive) the output must match. */
    outputMatches?: string[];
    /** The exact ordered list of recorded calls. Left out means "not checked". */
    calls?: CallExpect[];
    /** Paths (placeholders allowed) that must exist, or must not, after the run. A link counts as existing. */
    paths?: { exists?: string[]; missing?: string[] };
}

/** A rig command run in a sandbox: connect, code or claude. */
export interface RunCase {
    kind?: 'run';
    title: string;
    args: string[];
    setup: Setup;
    expect: Expect;
}

/** A zsh hook case: runs an interactive zsh that sources the hook, then checks the state file. */
export interface HookCase {
    kind: 'hook';
    title: string;
    /** The RIG_SESSION value. */
    session: string;
    /** zsh commands to run after sourcing the hook. */
    commands: string;
    setup: Setup;
    /** State file name under the state folder. */
    stateFile: string;
    stateIncludes: string;
    stateExcludes?: string;
    /** The state file must equal this exactly (placeholders allowed, a trailing newline is added). */
    stateEquals?: string;
}

export type AnyCase = RunCase | HookCase;

export interface Call {
    program: string;
    args: string[];
}

export interface RunResult {
    exitCode: number;
    output: string;
    calls: Call[];
    /** The sandbox's homes, used to fill the placeholders in expected values. */
    homes: { local: string; remote: string };
    /** Hook cases only: the state file's contents, or null if it doesn't exist. */
    state?: string | null;
    /** Whether each path in the case's expect.paths existed after the run, keyed as written in the case. */
    paths?: Record<string, boolean>;
}

export const repoRoot = resolve(import.meta.dir, '../..');
export const fakesSource = join(import.meta.dir, 'fakes');

const SYSTEM_PATH = ['/usr/bin', '/bin'];
const FAKES = ['mosh', 'ssh', 'tmux', 'code', 'git', 'rec'];
const STATE_DIR = '.local/state/rig';

interface Sandbox {
    root: string;
    local: string;
    remote: string;
    fakes: string;
    log: string;
}

const fill = (text: string, h: RunResult['homes']): string =>
    text
        .replaceAll('<LOCAL_HOME>', h.local)
        .replaceAll('<REMOTE_HOME>', h.remote);

const makeSandbox = (setup: Setup): Sandbox => {
    // Check before creating anything, so a refused case leaves no folder behind
    for (const name of setup.missing ?? []) {
        // A missing program must be missing from the whole PATH, or the real one would run
        for (const dir of SYSTEM_PATH) {
            if (existsSync(join(dir, name))) {
                throw new Error(
                    `Can't make ${name} missing: the real one is at ${join(dir, name)}, on the case's PATH`,
                );
            }
        }
    }
    // realpath: macOS temp folders sit behind a symlink, and zsh reports the resolved path
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rig-e2e-')));
    const sb: Sandbox = {
        root,
        local: join(root, 'local'),
        remote: join(root, 'remote'),
        fakes: join(root, 'fakes'),
        log: join(root, 'calls.log'),
    };
    mkdirSync(sb.local, { recursive: true });
    mkdirSync(sb.remote, { recursive: true });
    mkdirSync(sb.fakes, { recursive: true });
    writeFileSync(sb.log, '');

    for (const name of FAKES) {
        if (setup.missing?.includes(name)) {
            continue;
        }
        symlinkSync(join(fakesSource, name), join(sb.fakes, name));
    }
    for (const name of setup.extraFakes ?? []) {
        symlinkSync(join(fakesSource, name), join(sb.fakes, name));
    }
    for (const dir of setup.remoteDirs ?? []) {
        mkdirSync(join(sb.remote, dir), { recursive: true });
    }
    for (const file of setup.remoteFiles ?? []) {
        mkdirSync(dirname(join(sb.remote, file)), { recursive: true });
        writeFileSync(join(sb.remote, file), '');
    }
    for (const dir of setup.localDirs ?? []) {
        mkdirSync(join(sb.local, dir), { recursive: true });
    }
    for (const name of setup.accounts ?? []) {
        mkdirSync(join(sb.remote, '.claude/accounts', name), {
            recursive: true,
        });
    }
    if (setup.config !== undefined) {
        const file = join(sb.local, '.config/rig/config.toml');
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, setup.config);
    }
    for (const [name, value] of Object.entries(setup.state ?? {})) {
        const file = join(sb.remote, STATE_DIR, name);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, `${fill(value, sb)}\n`);
    }
    return sb;
};

const homes = (sb: Sandbox): RunResult['homes'] => ({
    local: sb.local,
    remote: sb.remote,
});

const isPresent = (path: string): boolean => {
    try {
        lstatSync(path);
        return true;
    } catch {
        return false;
    }
};

const checkPaths = (
    paths: Expect['paths'],
    h: RunResult['homes'],
): Record<string, boolean> =>
    Object.fromEntries(
        [...(paths?.exists ?? []), ...(paths?.missing ?? [])].map((p) => [
            p,
            isPresent(fill(p, h)),
        ]),
    );

const parseCalls = (log: string): Call[] =>
    log
        .split('\x1e')
        .filter((record) => record.length > 0)
        .map((record) => {
            const [program = '', ...args] = record.split('\x1f');
            return { program, args };
        });

const baseEnv = (sb: Sandbox, home: string): Record<string, string> => ({
    HOME: home,
    PATH: `${sb.fakes}:${SYSTEM_PATH.join(':')}`,
    ZDOTDIR: join(home, '.config/zsh'),
    XDG_STATE_HOME: join(home, '.local/state'),
    FAKE_LOG: sb.log,
    FAKE_REMOTE_HOME: sb.remote,
});

// oxlint-disable-next-line no-control-regex -- matches ANSI colour escapes
const stripAnsi = (text: string): string => text.replace(/\x1b\[[0-9;]*m/g, '');

const spawn = (
    cmd: string[],
    env: Record<string, string>,
    cwd: string,
): { exitCode: number; output: string; stdout: string } => {
    const proc = Bun.spawnSync({
        cmd,
        env,
        cwd,
        stdin: Buffer.from('\n'),
        stdout: 'pipe',
        stderr: 'pipe',
        timeout: 30_000,
    });
    // stdout then stderr: the order within each stream is kept, the interleaving isn't
    // Colour codes are stripped so substring and regex checks see plain text
    const output = stripAnsi(proc.stdout.toString() + proc.stderr.toString());
    return {
        exitCode: proc.exitCode ?? -1,
        output,
        stdout: stripAnsi(proc.stdout.toString()),
    };
};

export const runConnectCase = (c: RunCase): RunResult => {
    const sb = makeSandbox(c.setup);
    try {
        const { exitCode, output } = spawn(
            [process.execPath, join(repoRoot, 'index.ts'), ...c.args],
            // The case's env goes first so it can't replace PATH, HOME or the fakes' variables
            { ...c.setup.env, ...baseEnv(sb, sb.local) },
            sb.local,
        );
        return {
            exitCode,
            output,
            calls: parseCalls(readFileSync(sb.log, 'utf8')),
            homes: homes(sb),
            paths: checkPaths(c.expect.paths, homes(sb)),
        };
    } finally {
        rmSync(sb.root, { recursive: true, force: true });
    }
};

export const runHookCase = (c: HookCase): RunResult => {
    const sb = makeSandbox(c.setup);
    try {
        // The hook script is rig's own output
        const hook = join(sb.root, 'rig-hook.zsh');
        const gen = spawn(
            [process.execPath, join(repoRoot, 'index.ts'), 'shell-init', 'zsh'],
            baseEnv(sb, sb.remote),
            sb.remote,
        );
        if (gen.exitCode !== 0) {
            return {
                exitCode: gen.exitCode,
                output: `rig shell-init zsh failed:\n${gen.output}`,
                calls: [],
                homes: homes(sb),
                state: null,
            };
        }
        // Only stdout is the script: a warning on stderr must not be sourced as code
        writeFileSync(hook, gen.stdout);
        const env = {
            ...baseEnv(sb, sb.remote),
            E2E_HOOK: hook,
            RIG_SESSION: c.session,
        };
        const { exitCode, output } = spawn(
            ['/bin/zsh', '-f', '-i', '-c', `source "$E2E_HOOK"; ${c.commands}`],
            env,
            sb.remote,
        );
        const stateFile = join(sb.remote, STATE_DIR, c.stateFile);
        return {
            exitCode,
            output,
            calls: parseCalls(readFileSync(sb.log, 'utf8')),
            homes: homes(sb),
            state: existsSync(stateFile)
                ? readFileSync(stateFile, 'utf8')
                : null,
        };
    } finally {
        rmSync(sb.root, { recursive: true, force: true });
    }
};

const show = (call: Call): string =>
    JSON.stringify([call.program, ...call.args]);

/** Compares a run with the case's expectations and returns one message per failed expectation. */
export const evaluate = (c: AnyCase, result: RunResult): string[] => {
    const h = result.homes;
    const failures: string[] = [];

    if (c.kind === 'hook') {
        if (result.state === null || result.state === undefined) {
            failures.push(
                `state file ${c.stateFile} was not written\n--- output (exit ${result.exitCode}) ---\n${result.output}`,
            );
            return failures;
        }
        const includes = fill(c.stateIncludes, h);
        if (!result.state.includes(includes)) {
            failures.push(
                `state file should include ${includes}, got ${JSON.stringify(result.state)}`,
            );
        }
        if (c.stateEquals !== undefined) {
            const equals = `${fill(c.stateEquals, h)}\n`;
            if (result.state !== equals) {
                failures.push(
                    `state file should be ${JSON.stringify(equals)}, got ${JSON.stringify(result.state)}`,
                );
            }
        }
        if (c.stateExcludes) {
            const excludes = fill(c.stateExcludes, h);
            if (result.state.includes(excludes)) {
                failures.push(
                    `state file should not include ${excludes}, got ${JSON.stringify(result.state)}`,
                );
            }
        }
        return failures;
    }

    const { expect } = c;

    if (result.exitCode !== expect.exitCode) {
        failures.push(
            `exit code: expected ${expect.exitCode}, got ${result.exitCode}`,
        );
    }
    for (const text of expect.outputIncludes ?? []) {
        const want = fill(text, h);
        if (!result.output.includes(want)) {
            failures.push(`output should include ${JSON.stringify(want)}`);
        }
    }
    for (const text of expect.outputExcludes ?? []) {
        const want = fill(text, h);
        if (result.output.includes(want)) {
            failures.push(`output should not include ${JSON.stringify(want)}`);
        }
    }
    for (const pattern of expect.outputMatches ?? []) {
        if (!new RegExp(pattern, 'i').test(result.output)) {
            failures.push(`output should match /${pattern}/i`);
        }
    }
    if (expect.calls) {
        if (result.calls.length !== expect.calls.length) {
            failures.push(
                `calls: expected ${expect.calls.length}, got ${result.calls.length}: ${result.calls.map(show).join(' ; ') || 'none'}`,
            );
        }
        expect.calls.forEach((want, i) => {
            const got = result.calls[i];
            if (!got) {
                return;
            }
            if (got.program !== want.program) {
                failures.push(
                    `call ${i + 1}: expected program ${want.program}, got ${got.program}`,
                );
                return;
            }
            if ('args' in want) {
                const wantArgs = want.args.map((a) => fill(a, h));
                if (JSON.stringify(got.args) !== JSON.stringify(wantArgs)) {
                    failures.push(
                        `call ${i + 1} (${want.program}): expected ${JSON.stringify(wantArgs)}, got ${JSON.stringify(got.args)}`,
                    );
                }
            } else {
                const wantPrefix = want.argsPrefix.map((a) => fill(a, h));
                if (
                    JSON.stringify(got.args.slice(0, wantPrefix.length)) !==
                    JSON.stringify(wantPrefix)
                ) {
                    failures.push(
                        `call ${i + 1} (${want.program}): expected args starting ${JSON.stringify(wantPrefix)}, got ${JSON.stringify(got.args)}`,
                    );
                }
            }
        });
    }
    for (const path of expect.paths?.exists ?? []) {
        if (result.paths?.[path] !== true) {
            failures.push(`path should exist: ${fill(path, h)}`);
        }
    }
    for (const path of expect.paths?.missing ?? []) {
        if (result.paths?.[path] !== false) {
            failures.push(`path should be missing: ${fill(path, h)}`);
        }
    }
    if (failures.length > 0) {
        failures.push(
            `--- output (exit ${result.exitCode}) ---\n${result.output}`,
        );
    }
    return failures;
};

export const runCase = (c: AnyCase): RunResult =>
    c.kind === 'hook' ? runHookCase(c) : runConnectCase(c);

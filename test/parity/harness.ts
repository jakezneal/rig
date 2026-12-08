import {
    existsSync,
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

export type Target = 'jarvis' | 'rig';
export type Skip = { skip: string };

export interface Setup {
    /** Folders to create under the remote home. */
    remoteDirs?: string[];
    /** Claude accounts to create as remote/.claude/accounts/<name>. */
    accounts?: string[];
    /** State files, keyed by file name, under remote/.local/state/<jarvis|rig>/. Values may use placeholders. */
    state?: Record<string, string>;
    /** Folders to create under the local home. */
    localDirs?: string[];
    /** Programs to leave out of the case's fakes folder. */
    missing?: string[];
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
}

export interface ConnectCase {
    kind?: 'run';
    id: string;
    covers: string[];
    title: string;
    jarvis: string[] | Skip;
    rig: string[] | Skip;
    setup: Setup;
    expect: Expect;
    rigSetup?: Partial<Setup>;
    rigExpect?: Partial<Expect>;
    /** Required whenever rigSetup or rigExpect is present. */
    divergence?: string;
}

/** A zsh hook case (J17): runs an interactive zsh that sources the hook, then checks the state file. */
export interface HookCase {
    kind: 'hook';
    id: string;
    covers: string[];
    title: string;
    /** The session value, as in JARVIS_SESSION or RIG_SESSION. */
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
    divergence?: string;
}

export type AnyCase = ConnectCase | HookCase;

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
}

export const repoRoot = resolve(import.meta.dir, '../..');
export const fakesSource = join(import.meta.dir, 'fakes');
export const jarvisCopy = join(import.meta.dir, 'jarvis.zsh');

const SYSTEM_PATH = ['/usr/bin', '/bin'];
const FAKES = ['mosh', 'ssh', 'tmux', 'code', 'rec'];

interface Sandbox {
    root: string;
    local: string;
    remote: string;
    fakes: string;
    log: string;
}

function makeSandbox(setup: Setup, target: Target): Sandbox {
    // Check before creating anything, so a refused case leaves no folder behind
    for (const name of setup.missing ?? []) {
        // A missing program must be missing from the whole PATH, or the real one would run
        for (const dir of SYSTEM_PATH)
            if (existsSync(join(dir, name)))
                throw new Error(
                    `Can't make ${name} missing: the real one is at ${join(dir, name)}, on the case's PATH`,
                );
    }
    // realpath: macOS temp folders sit behind a symlink, and zsh reports the resolved path
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rig-parity-')));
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
        if (setup.missing?.includes(name)) continue;
        symlinkSync(join(fakesSource, name), join(sb.fakes, name));
    }
    for (const dir of setup.remoteDirs ?? [])
        mkdirSync(join(sb.remote, dir), { recursive: true });
    for (const dir of setup.localDirs ?? [])
        mkdirSync(join(sb.local, dir), { recursive: true });
    for (const name of setup.accounts ?? [])
        mkdirSync(join(sb.remote, '.claude/accounts', name), {
            recursive: true,
        });
    for (const [name, value] of Object.entries(setup.state ?? {})) {
        const file = join(sb.remote, '.local/state', target, name);
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, fill(value, sb) + '\n');
    }
    if (target === 'jarvis') {
        // The "remote" side sources $ZDOTDIR/.zsh.d/jarvis.zsh
        const zshd = join(sb.remote, '.config/zsh/.zsh.d');
        mkdirSync(zshd, { recursive: true });
        writeFileSync(join(zshd, 'jarvis.zsh'), readFileSync(jarvisCopy));
    }
    return sb;
}

function fill(text: string, sb: Sandbox): string {
    return text
        .replaceAll('<LOCAL_HOME>', sb.local)
        .replaceAll('<REMOTE_HOME>', sb.remote);
}

function homes(sb: Sandbox) {
    return { local: sb.local, remote: sb.remote };
}

function parseCalls(log: string): Call[] {
    return log
        .split('\x1e')
        .filter((record) => record.length > 0)
        .map((record) => {
            const [program = '', ...args] = record.split('\x1f');
            return { program, args };
        });
}

function baseEnv(sb: Sandbox, home: string): Record<string, string> {
    return {
        HOME: home,
        PATH: `${sb.fakes}:${SYSTEM_PATH.join(':')}`,
        ZDOTDIR: join(home, '.config/zsh'),
        XDG_STATE_HOME: join(home, '.local/state'),
        PARITY_LOG: sb.log,
        PARITY_REMOTE_HOME: sb.remote,
    };
}

// oxlint-disable-next-line no-control-regex
const stripAnsi = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '');

function spawn(cmd: string[], env: Record<string, string>, cwd: string) {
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
}

/** The setup for a target: the case's setup with rigSetup laid over it for rig. */
export function setupFor(c: ConnectCase | HookCase, target: Target): Setup {
    if (target === 'rig' && c.kind !== 'hook' && c.rigSetup)
        return { ...c.setup, ...c.rigSetup };
    return c.setup;
}

export function runConnectCase(c: ConnectCase, target: Target): RunResult {
    const args = target === 'jarvis' ? c.jarvis : c.rig;
    if (!Array.isArray(args))
        throw new Error(`${c.id} has no ${target} arguments`);
    const sb = makeSandbox(setupFor(c, target), target);
    try {
        const cmd =
            target === 'jarvis'
                ? [
                      '/bin/zsh',
                      '-f',
                      '-c',
                      'source "$1"; shift; jarvis "$@"',
                      '_',
                      jarvisCopy,
                      ...args,
                  ]
                : [process.execPath, join(repoRoot, 'index.ts'), ...args];
        const { exitCode, output } = spawn(
            cmd,
            baseEnv(sb, sb.local),
            sb.local,
        );
        return {
            exitCode,
            output,
            calls: parseCalls(readFileSync(sb.log, 'utf8')),
            homes: homes(sb),
        };
    } finally {
        rmSync(sb.root, { recursive: true, force: true });
    }
}

export function runHookCase(c: HookCase, target: Target): RunResult {
    const sb = makeSandbox(c.setup, target);
    try {
        let hook = jarvisCopy;
        if (target === 'rig') {
            // The hook script is rig's own output
            hook = join(sb.root, 'rig-hook.zsh');
            const gen = spawn(
                [
                    process.execPath,
                    join(repoRoot, 'index.ts'),
                    'shell-init',
                    'zsh',
                ],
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
        }
        const env = {
            ...baseEnv(sb, sb.remote),
            PARITY_HOOK: hook,
            [target === 'jarvis' ? 'JARVIS_SESSION' : 'RIG_SESSION']: c.session,
        };
        const { exitCode, output } = spawn(
            [
                '/bin/zsh',
                '-f',
                '-i',
                '-c',
                `source "$PARITY_HOOK"; ${c.commands}`,
            ],
            env,
            sb.remote,
        );
        const stateFile = join(sb.remote, '.local/state', target, c.stateFile);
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
}

function fillWith(text: string, h: RunResult['homes'], target: Target): string {
    return text
        .replaceAll('<LOCAL_HOME>', h.local)
        .replaceAll('<REMOTE_HOME>', h.remote)
        .replaceAll(
            '<SESSION_VAR>',
            target === 'jarvis' ? 'JARVIS_SESSION' : 'RIG_SESSION',
        );
}

const show = (call: Call) => JSON.stringify([call.program, ...call.args]);

/** Compares a run with the case's expectations and returns one message per failed expectation. */
export function evaluate(
    c: AnyCase,
    target: Target,
    result: RunResult,
): string[] {
    const h = result.homes;
    const failures: string[] = [];

    if (c.kind === 'hook') {
        if (result.state === null || result.state === undefined) {
            failures.push(
                `state file ${c.stateFile} was not written\n--- output (exit ${result.exitCode}) ---\n${result.output}`,
            );
            return failures;
        }
        const includes = fillWith(c.stateIncludes, h, target);
        if (!result.state.includes(includes))
            failures.push(
                `state file should include ${includes}, got ${JSON.stringify(result.state)}`,
            );
        if (c.stateEquals !== undefined) {
            const equals = fillWith(c.stateEquals, h, target) + '\n';
            if (result.state !== equals)
                failures.push(
                    `state file should be ${JSON.stringify(equals)}, got ${JSON.stringify(result.state)}`,
                );
        }
        if (c.stateExcludes) {
            const excludes = fillWith(c.stateExcludes, h, target);
            if (result.state.includes(excludes))
                failures.push(
                    `state file should not include ${excludes}, got ${JSON.stringify(result.state)}`,
                );
        }
        return failures;
    }

    const expect: Expect =
        target === 'rig' && c.rigExpect
            ? { ...c.expect, ...c.rigExpect }
            : c.expect;

    if (result.exitCode !== expect.exitCode)
        failures.push(
            `exit code: expected ${expect.exitCode}, got ${result.exitCode}`,
        );
    for (const text of expect.outputIncludes ?? []) {
        const want = fillWith(text, h, target);
        if (!result.output.includes(want))
            failures.push(`output should include ${JSON.stringify(want)}`);
    }
    for (const text of expect.outputExcludes ?? []) {
        const want = fillWith(text, h, target);
        if (result.output.includes(want))
            failures.push(`output should not include ${JSON.stringify(want)}`);
    }
    for (const pattern of expect.outputMatches ?? []) {
        if (!new RegExp(pattern, 'i').test(result.output))
            failures.push(`output should match /${pattern}/i`);
    }
    // A skeleton that exits 1 with no output must not pass a case for the wrong reason
    if (target === 'rig' && result.output.includes('not implemented yet'))
        failures.push(`rig said "not implemented yet"`);
    if (expect.calls) {
        if (result.calls.length !== expect.calls.length) {
            failures.push(
                `calls: expected ${expect.calls.length}, got ${result.calls.length}: ${result.calls.map(show).join(' ; ') || 'none'}`,
            );
        }
        expect.calls.forEach((want, i) => {
            const got = result.calls[i];
            if (!got) return;
            if (got.program !== want.program) {
                failures.push(
                    `call ${i + 1}: expected program ${want.program}, got ${got.program}`,
                );
                return;
            }
            if ('args' in want) {
                const wantArgs = want.args.map((a) => fillWith(a, h, target));
                if (JSON.stringify(got.args) !== JSON.stringify(wantArgs)) {
                    failures.push(
                        `call ${i + 1} (${want.program}): expected ${JSON.stringify(wantArgs)}, got ${JSON.stringify(got.args)}`,
                    );
                }
            } else {
                const wantPrefix = want.argsPrefix.map((a) =>
                    fillWith(a, h, target),
                );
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
    if (failures.length > 0)
        failures.push(
            `--- output (exit ${result.exitCode}) ---\n${result.output}`,
        );
    return failures;
}

export function runCase(c: AnyCase, target: Target): RunResult {
    return c.kind === 'hook'
        ? runHookCase(c, target)
        : runConnectCase(c, target);
}

import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    realpathSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'bun:test';
import { main } from '../../src/cli.ts';
import {
    ATTACH_SCRIPT,
    SESSION_VAR,
    STATE_FOLDER,
} from '../../src/core/remote-script.ts';
import {
    buildZshInit,
    planShellInit,
    SHELL_INIT_USAGE,
    ZSH_FOLDER_HOOK,
    ZSH_HEADER,
    zshInit,
} from '../../src/core/shell-init.ts';
import { resolveTarget } from '../../src/core/target.ts';

const ZSH_INIT = await buildZshInit(main);

const roots: string[] = [];
afterEach(() => {
    for (const r of roots.splice(0)) {
        rmSync(r, { recursive: true, force: true });
    }
});

const sandbox = () => {
    const root = realpathSync(mkdtempSync(join(tmpdir(), 'rig-shell-init-')));
    roots.push(root);
    const home = join(root, 'home');
    const bin = join(root, 'bin');
    const work = join(home, 'work');
    mkdirSync(join(work, 'sub'), { recursive: true });
    mkdirSync(bin);
    const hook = join(root, 'hook.zsh');
    writeFileSync(hook, `${ZSH_INIT}\n`);
    const rigLog = join(root, 'rig.log');
    const fakeRig = join(bin, 'rig');
    writeFileSync(fakeRig, `#!/bin/sh\necho "$@" >> "${rigLog}"\n`);
    chmodSync(fakeRig, 0o755);
    return { root, home, bin, work, hook, rigLog };
};

const zsh = (
    sb: ReturnType<typeof sandbox>,
    script: string,
    opts: { interactive?: boolean; env?: Record<string, string> } = {},
) => {
    const proc = Bun.spawnSync({
        cmd: [
            '/bin/zsh',
            '-f',
            ...(opts.interactive === false ? [] : ['-i']),
            '-c',
            `source "$HOOK"; ${script}`,
        ],
        env: {
            HOME: sb.home,
            PATH: `${sb.bin}:/usr/bin:/bin`,
            HOOK: sb.hook,
            ...opts.env,
        },
        cwd: sb.work,
        stdout: 'pipe',
        stderr: 'pipe',
    });
    return {
        exitCode: proc.exitCode,
        stdout: proc.stdout.toString(),
        stderr: proc.stderr.toString(),
    };
};

const stateFile = (sb: ReturnType<typeof sandbox>, name: string) =>
    join(sb.home, '.local/state', STATE_FOLDER, name);
const read = (path: string) =>
    existsSync(path) ? readFileSync(path, 'utf8') : null;
const hooks = `print -r -- "\${(j:,:)chpwd_functions}|\${(j:,:)preexec_functions}|\${(j:,:)zshexit_functions}|\${+functions[_rig_save_dir]}"`;

describe('zshInit', () => {
    test('is the header, the folder hook, then the completion', () => {
        expect(zshInit('# completion')).toBe(
            [ZSH_HEADER, ZSH_FOLDER_HOOK, '# completion'].join('\n'),
        );
        expect(ZSH_HEADER.split('\n')).toHaveLength(2);
        expect(ZSH_INIT.startsWith(`${ZSH_HEADER}\n${ZSH_FOLDER_HOOK}\n`)).toBe(
            true,
        );
    });
    test('the built output has the completion after the folder hook', () => {
        const hook = ZSH_INIT.indexOf(ZSH_FOLDER_HOOK);
        expect(hook).toBeGreaterThan(-1);
        expect(ZSH_INIT.indexOf('compdef _rig rig')).toBeGreaterThan(hook);
    });
    test('escapes the slash replacement exactly', () => {
        expect(ZSH_INIT).toContain(`\${RIG_SESSION//\\//:}`);
    });
    test('uses the shared constants', () => {
        expect(SESSION_VAR).toBe('RIG_SESSION');
        expect(ZSH_INIT).toContain(`-n "$${SESSION_VAR}"`);
        expect(ZSH_INIT).toContain(`/${STATE_FOLDER}/`);
    });
    test('has no command substitution', () => {
        expect(ZSH_INIT).not.toContain('$(');
        expect(ZSH_INIT).not.toContain('`');
    });
});

describe('planShellInit', () => {
    test('zsh gives the script', () => {
        expect(planShellInit(['zsh'])).toEqual({ ok: true });
    });
    test('usage text', () => {
        expect(SHELL_INIT_USAGE).toBe('Usage: rig shell-init zsh');
    });
    const bad: [string[], string][] = [
        [['bash'], "Unsupported shell 'bash' (rig supports zsh)"],
        [['zsh', 'extra'], 'Expected 1 argument: <shell>'],
        [[], 'Expected 1 argument: <shell>'],
        [['zsh', '--x'], "Unknown option '--x'"],
        [['--x', 'zsh'], "Unknown option '--x'"],
    ];
    for (const [args, message] of bad) {
        test(`${JSON.stringify(args)} fails`, () => {
            expect(planShellInit(args)).toEqual({ ok: false, message });
        });
    }
});

describe('activation', () => {
    test('RIG_SESSION unset: nothing is defined or written', () => {
        const sb = sandbox();
        const r = zsh(sb, `${hooks}; cd sub; exec /usr/bin/true`);
        expect(r.stdout).toBe('|||0\n');
        expect(read(stateFile(sb, 'x'))).toBeNull();
        expect(existsSync(join(sb.home, '.local'))).toBe(false);
    });
    test('RIG_SESSION empty: nothing is defined', () => {
        const sb = sandbox();
        const r = zsh(sb, hooks, { env: { RIG_SESSION: '' } });
        expect(r.stdout).toBe('|||0\n');
    });
    test('non-interactive shell: nothing is defined or written', () => {
        const sb = sandbox();
        const r = zsh(sb, `${hooks}; cd sub`, {
            interactive: false,
            env: { RIG_SESSION: 'a/b' },
        });
        expect(r.stdout).toBe('|||0\n');
        expect(existsSync(join(sb.home, '.local'))).toBe(false);
    });
    test('interactive with RIG_SESSION: one entry per hook, even sourced twice', () => {
        const sb = sandbox();
        const r = zsh(sb, `source "$HOOK"; ${hooks}`, {
            env: { RIG_SESSION: 'a/b' },
        });
        expect(r.stdout).toBe('_rig_save_dir|_rig_save_dir|_rig_save_dir|1\n');
    });
});

describe('behaviour', () => {
    const env = { RIG_SESSION: 'personal/dotfiles' };
    const name = 'personal:dotfiles';
    test('chpwd writes PWD and a newline', () => {
        const sb = sandbox();
        const r = zsh(sb, 'cd sub; exec /usr/bin/true', { env });
        expect(r.exitCode).toBe(0);
        expect(r.stderr).toBe('');
        expect(read(stateFile(sb, name))).toBe(`${sb.work}/sub\n`);
    });
    test('zshexit alone writes the folder', () => {
        const sb = sandbox();
        zsh(sb, ':', { env });
        expect(read(stateFile(sb, name))).toBe(`${sb.work}\n`);
    });
    test('overwrites under noclobber, ksh_arrays and sh_word_split', () => {
        const sb = sandbox();
        zsh(
            sb,
            'setopt noclobber ksh_arrays sh_word_split; cd sub; cd ..; cd sub; exec /usr/bin/true',
            {
                env,
            },
        );
        expect(read(stateFile(sb, name))).toBe(`${sb.work}/sub\n`);
    });
    test('respects XDG_STATE_HOME', () => {
        const sb = sandbox();
        const xdg = join(sb.root, 'xdg');
        zsh(sb, 'cd sub; exec /usr/bin/true', {
            env: { ...env, XDG_STATE_HOME: xdg },
        });
        expect(read(join(xdg, STATE_FOLDER, name))).toBe(`${sb.work}/sub\n`);
        expect(existsSync(join(sb.home, '.local'))).toBe(false);
    });
    test('writes nothing from a subshell', () => {
        const sb = sandbox();
        zsh(sb, '(cd sub); exec /usr/bin/true', { env });
        expect(read(stateFile(sb, name))).toBeNull();
    });
    test('an unwritable state folder is silent and harmless', () => {
        const sb = sandbox();
        const xdg = join(sb.root, 'xdg');
        mkdirSync(xdg);
        writeFileSync(join(xdg, STATE_FOLDER), 'a file');
        const r = zsh(sb, 'cd sub; print ran', {
            env: { ...env, XDG_STATE_HOME: xdg },
        });
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toBe('ran\n');
        expect(r.stderr).toBe('');
    });
    test('an unwritable state file is silent too', () => {
        const sb = sandbox();
        mkdirSync(stateFile(sb, name), { recursive: true });
        const r = zsh(sb, 'cd sub; print ran', { env });
        expect(r.exitCode).toBe(0);
        expect(r.stdout).toBe('ran\n');
        expect(r.stderr).toBe('');
    });
});

describe('never runs rig', () => {
    const env = { RIG_SESSION: 'personal/dotfiles' };
    test('a fake rig on PATH is never called', () => {
        const sb = sandbox();
        zsh(sb, 'cd sub; :; exit 0', { env });
        expect(existsSync(sb.rigLog)).toBe(false);
    });
    test('with the folder present and no PATH, it still writes', () => {
        const sb = sandbox();
        mkdirSync(join(sb.home, '.local/state', STATE_FOLDER), {
            recursive: true,
        });
        zsh(sb, 'cd sub; exec /usr/bin/true', {
            env: { ...env, PATH: '/nonexistent' },
        });
        expect(read(stateFile(sb, 'personal:dotfiles'))).toBe(
            `${sb.work}/sub\n`,
        );
    });
});

describe('round trip with ATTACH_SCRIPT', () => {
    test('the folder the hook saves is the folder connect starts in', () => {
        const sb = sandbox();
        const target = resolveTarget({ client: 'personal', repo: 'my.repo' });
        if ('error' in target) {
            throw new Error(target.error);
        }
        zsh(sb, 'cd sub; exec /usr/bin/true', {
            env: { [SESSION_VAR]: target.tmuxSession },
        });
        // Fake tmux, as in remote-script.test.ts
        const log = join(sb.root, 'tmux.log');
        const tmux = join(sb.bin, 'tmux');
        writeFileSync(
            tmux,
            `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > "${log}"\n`,
        );
        chmodSync(tmux, 0o755);
        mkdirSync(join(sb.home, target.dir), { recursive: true });
        mkdirSync(join(sb.home, '.claude/accounts', target.account), {
            recursive: true,
        });
        // The saved folder must exist and is outside target.dir here; that is allowed
        const proc = Bun.spawnSync({
            cmd: [
                '/bin/sh',
                '-c',
                ATTACH_SCRIPT,
                'myhost',
                target.dir,
                target.account,
                target.tmuxSession,
                target.stateName,
            ],
            env: { HOME: sb.home, PATH: `${sb.bin}:/usr/bin:/bin` },
            stdout: 'pipe',
            stderr: 'pipe',
        });
        expect(proc.exitCode).toBe(0);
        const lines = readFileSync(log, 'utf8').trimEnd().split('\n');
        expect(lines[lines.indexOf('-c') + 1]).toBe(`${sb.work}/sub`);
    });
});

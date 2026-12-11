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
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { main } from '../src/cli.ts';
import {
    ValueKind,
    zshCompletion,
    type CompletionNode,
} from '../src/core/completion.ts';
import { buildZshInit, SUPPORTED_SHELLS } from '../src/core/shell-init.ts';

const roots: string[] = [];
afterAll(() => {
    for (const r of roots.splice(0)) {
        rmSync(r, { recursive: true, force: true });
    }
});

const RIG_CONF = [
    '# rig hosts',
    'Host alpha',
    '    HostName 10.0.0.1',
    'host=beta # c',
    'Host gamma delta',
    'Host *.x !neg "q"',
    'Match all',
    '  Host indented',
    'hostname notahost',
    '',
].join('\n');

type Sandbox = {
    root: string;
    home: string;
    bin: string;
    work: string;
    fakeLog: string;
};

const makeSandbox = (
    rigConf: (home: string) => void = (home) =>
        writeFileSync(join(home, '.ssh/config.d/rig.conf'), RIG_CONF),
): Sandbox => {
    const root = realpathSync(
        mkdtempSync(join(tmpdir(), 'rig-completion-zsh-')),
    );
    roots.push(root);
    const home = join(root, 'home');
    const bin = join(root, 'bin');
    const work = join(home, 'work');
    mkdirSync(join(home, '.ssh/config.d'), { recursive: true });
    mkdirSync(join(work, 'dir-b'), { recursive: true });
    mkdirSync(bin);
    writeFileSync(join(work, 'file-a'), '');
    writeFileSync(
        join(home, '.ssh/config'),
        'Include config.d/*\nHost fromconfig\n',
    );
    writeFileSync(join(home, '.ssh/config.d/other.conf'), 'Host fromother\n');
    rigConf(home);
    const fakeLog = join(root, 'fakes.log');
    for (const name of ['rig', 'ssh', 'mosh', 'cat']) {
        const file = join(bin, name);
        writeFileSync(file, `#!/bin/sh\necho "${name} $@" >> "${fakeLog}"\n`);
        chmodSync(file, 0o755);
    }
    return { root, home, bin, work, fakeLog };
};

const env = (sb: Sandbox): Record<string, string> => ({
    HOME: sb.home,
    PATH: `${sb.bin}:/usr/bin:/bin`,
    TERM: 'xterm',
});

const INNER = `
autoload -Uz compinit && compinit -u -D
source "$INIT"
stty rows 200 columns 300
LISTMAX=100000
zstyle ':completion:*' list-prompt ''
compadd() {
    local -a args=("$@") got
    local i disp
    for (( i = 1; i <= $#args; i++ )); do
        [[ $args[i] == -d ]] && disp=$args[i+1]
    done
    builtin compadd -O got "$@"
    print -rl -- "\${(@)got/#/CAND }" >> "$OUT"
    [[ -n $disp ]] && print -rl -- "\${(@)\${(@P)disp}/#/DISP }" >> "$OUT"
    builtin compadd "$@"
}
_rig_test_tab() { COLUMNS=1000; zle complete-word; print -r -- '<<END>>' }
zle -N _rig_test_tab
bindkey '^I' _rig_test_tab
print R''EADY
`;

const OUTER = `
zmodload zsh/zpty
: > "$OUT"
: > "$TTY_LOG"
zpty z /bin/zsh -f -i
zpty -w z "source $INNER_FILE"
zpty -r z buf '*READY*'
print -r -- "$buf" >> "$TTY_LOG"
while IFS= read -r line; do
    print -r -- "@@CASE $line" >> "$OUT"
    zpty -w -n z "$line"$'\\t'
    zpty -r z buf '*<<END>>*'
    print -r -- "$buf" >> "$TTY_LOG"
    zpty -w -n z $'\\x15'
done < "$CASES"
zpty -d z
`;

type CaseResult = { cands: Set<string>; disp: string };
type Run = { cases: Map<string, CaseResult>; tty: string; fakeCalls: string };

/** Presses TAB after each line in a real interactive zsh on a pty and records what completion adds. */
const complete = (sb: Sandbox, init: string, lines: string[]): Run => {
    const dir = join(
        sb.root,
        `run-${roots.length}-${Math.random().toString(36).slice(2)}`,
    );
    mkdirSync(dir);
    const files = {
        init: join(dir, 'init.zsh'),
        inner: join(dir, 'inner.zsh'),
        outer: join(dir, 'outer.zsh'),
        cases: join(dir, 'cases.txt'),
        out: join(dir, 'out.txt'),
        tty: join(dir, 'tty.txt'),
    };
    writeFileSync(files.init, `${init}\n`);
    writeFileSync(files.inner, INNER);
    writeFileSync(files.outer, OUTER);
    writeFileSync(files.cases, `${lines.join('\n')}\n`);
    const proc = Bun.spawnSync({
        cmd: ['/bin/zsh', '-f', files.outer],
        cwd: sb.work,
        env: {
            ...env(sb),
            INIT: files.init,
            INNER_FILE: files.inner,
            CASES: files.cases,
            OUT: files.out,
            TTY_LOG: files.tty,
        },
        stdout: 'pipe',
        stderr: 'pipe',
        timeout: 90_000,
    });
    expect(proc.stderr.toString()).toBe('');
    expect(proc.exitCode).toBe(0);
    const cases = new Map<string, CaseResult>();
    let current: (CaseResult & { lines: string[] }) | undefined;
    let currentLine = '';
    const finish = () => {
        if (current !== undefined) {
            cases.set(currentLine, {
                cands: current.cands,
                disp: current.lines.join('\n'),
            });
        }
    };
    for (const line of readFileSync(files.out, 'utf8').split('\n')) {
        if (line.startsWith('@@CASE ')) {
            finish();
            currentLine = line.slice('@@CASE '.length);
            current = { cands: new Set(), disp: '', lines: [] };
        } else if (
            current !== undefined &&
            line.startsWith('CAND ') &&
            line.length > 5
        ) {
            current.cands.add(line.slice(5));
        } else if (current !== undefined && line.startsWith('DISP ')) {
            current.lines.push(line.slice(5));
        }
    }
    finish();
    return {
        cases,
        tty: readFileSync(files.tty, 'utf8'),
        fakeCalls: existsSync(sb.fakeLog)
            ? readFileSync(sb.fakeLog, 'utf8')
            : '',
    };
};

const LOUD =
    /permission denied|no such file|not a directory|is a directory|command not found|error|can't|cannot/i;

const get = (run: Run, line: string): CaseResult => {
    const r = run.cases.get(line);
    if (r === undefined) {
        throw new Error(`no result for ${JSON.stringify(line)}`);
    }
    return r;
};

const cands = (run: Run, line: string): string[] =>
    [...get(run, line).cands].toSorted();

const HOSTS = ['alpha', 'beta', 'delta', 'gamma', 'indented'];

const node = (): CompletionNode => ({
    name: 'rig',
    description: 'root',
    positionals: [],
    options: [],
    subcommands: [
        {
            name: 'connect',
            description: 'connect',
            positionals: [
                { name: 'host', required: true, kind: ValueKind.host },
            ],
            options: [],
            subcommands: [],
        },
        {
            name: 'host',
            description: 'host',
            positionals: [],
            options: [],
            subcommands: [
                {
                    name: 'delete',
                    description: 'delete',
                    positionals: [
                        { name: 'name', required: true, kind: ValueKind.host },
                    ],
                    options: [],
                    subcommands: [],
                },
            ],
        },
    ],
});

describe('real TAB completion of the rig commands', () => {
    let sb: Sandbox;
    let run: Run;
    let topLevel: string[];
    let descriptions: Record<string, string>;

    const lines = [
        'rig ',
        'rig -',
        'rig host ',
        'rig connect ',
        'rig code ',
        'rig claude ',
        'rig clone ',
        'rig host update ',
        'rig host delete ',
        'rig host add ',
        'rig connect --session x ',
        'rig connect alpha ',
        'rig connect alpha --',
        'rig connect alpha c r --',
        'rig code h c --',
        'rig clone h c u --',
        'rig host add n --',
        'rig host add n --identity-file ',
        'rig host update n --identity-file ',
        'rig host add n --hostname ',
        'rig host add n --user ',
        'rig host add n --port ',
        'rig host add n --port=',
        'rig connect alpha --session ',
        'rig code alpha c --profile ',
        'rig code alpha ',
        'rig code alpha c ',
        'rig clone alpha ',
        'rig clone alpha c ',
        'rig clone alpha c u ',
        'rig shell-init ',
        'rig host a',
    ];

    beforeAll(async () => {
        sb = makeSandbox();
        const sub =
            typeof main.subCommands === 'function'
                ? await main.subCommands()
                : await main.subCommands;
        topLevel = Object.keys(sub ?? {}).toSorted();
        descriptions = {};
        for (const [name, entry] of Object.entries(sub ?? {})) {
            const def =
                typeof entry === 'function' ? await entry() : await entry;
            const meta =
                typeof def.meta === 'function'
                    ? await def.meta()
                    : await def.meta;
            descriptions[name] = meta?.description ?? '';
        }
        run = complete(sb, await buildZshInit(main), lines);
    }, 120_000);

    test('rig <TAB> offers every command with its description (AC2)', () => {
        expect(cands(run, 'rig ')).toEqual(topLevel);
        const shown = get(run, 'rig ').disp;
        for (const description of Object.values(descriptions)) {
            expect(shown).toContain(`-- ${description}`);
        }
    });

    test('rig -<TAB> offers the help and version flags (AC2)', () => {
        expect(cands(run, 'rig -')).toEqual([
            '--help',
            '--version',
            '-h',
            '-v',
        ]);
    });

    test('rig host <TAB> offers its subcommands (AC3)', () => {
        expect(cands(run, 'rig host ')).toEqual([
            'add',
            'delete',
            'list',
            'update',
        ]);
        expect(get(run, 'rig host ').disp).toContain(
            '-- Add a host to ~/.ssh/config.d/rig.conf',
        );
    });

    test('options come from the args, before, between and after positionals (AC4)', () => {
        expect(cands(run, 'rig connect alpha --')).toEqual([
            '--help',
            '--session',
        ]);
        expect(cands(run, 'rig connect alpha c r --')).toEqual([
            '--help',
            '--session',
        ]);
        expect(cands(run, 'rig code h c --')).toEqual(['--help', '--profile']);
        expect(cands(run, 'rig clone h c u --')).toEqual([
            '--claude',
            '--code',
            '--help',
            '--profile',
        ]);
        expect(cands(run, 'rig host add n --')).toEqual([
            '--help',
            '--hostname',
            '--identity-file',
            '--port',
            '--user',
        ]);
        expect(cands(run, 'rig connect --session x ')).toEqual(HOSTS);
    });

    test('host positions offer the aliases from rig.conf only (AC5)', () => {
        for (const line of [
            'rig connect ',
            'rig code ',
            'rig claude ',
            'rig clone ',
            'rig host update ',
            'rig host delete ',
        ]) {
            expect(cands(run, line)).toEqual(HOSTS);
        }
    });

    test('shell-init offers zsh and --identity-file offers files (AC7)', () => {
        expect(cands(run, 'rig shell-init ')).toEqual(['zsh']);
        const files = cands(run, 'rig host add n --identity-file ');
        expect(files).toContain('file-a');
        expect(files).toContain('dir-b');
        const updateFiles = cands(run, 'rig host update n --identity-file ');
        expect(updateFiles).toContain('file-a');
        expect(updateFiles).toContain('dir-b');
    });

    test('free-text positions and values offer nothing (AC8)', () => {
        for (const line of [
            'rig connect alpha ',
            'rig code alpha ',
            'rig code alpha c ',
            'rig clone alpha ',
            'rig clone alpha c ',
            'rig clone alpha c u ',
            'rig host add ',
            'rig connect alpha --session ',
            'rig code alpha c --profile ',
            'rig host add n --hostname ',
            'rig host add n --user ',
            'rig host add n --port ',
            'rig host add n --port=',
        ]) {
            expect([line, cands(run, line)]).toEqual([line, []]);
        }
    });

    test('free-text positions show their hint and still offer nothing (AC8)', async () => {
        const hinted = complete(
            sb,
            `zstyle ':completion:*:descriptions' format 'DESC<%d>'\n${await buildZshInit(main)}`,
            [
                'rig connect alpha ',
                'rig host add n --port ',
                'rig connect alpha --',
            ],
        );
        expect(hinted.tty).toContain('DESC<client>');
        expect(hinted.tty).toContain('DESC<port>');
        expect(cands(hinted, 'rig connect alpha ')).toEqual([]);
        expect(cands(hinted, 'rig host add n --port ')).toEqual([]);
        expect(cands(hinted, 'rig connect alpha --')).toEqual([
            '--help',
            '--session',
        ]);
    });

    test('a partial word completes (rig host a)', () => {
        expect(cands(run, 'rig host a')).toEqual(['add']);
    });

    test('pressing TAB runs no program and prints no error (AC9)', () => {
        expect(run.fakeCalls).toBe('');
        expect(run.tty).not.toMatch(LOUD);
    });
});

describe('rig.conf that cannot be read (AC6)', () => {
    const variants: [string, (home: string) => void][] = [
        ['missing', () => undefined],
        ['a folder', (home) => mkdirSync(join(home, '.ssh/config.d/rig.conf'))],
        [
            'mode 000',
            (home) => {
                const file = join(home, '.ssh/config.d/rig.conf');
                writeFileSync(file, RIG_CONF);
                chmodSync(file, 0);
            },
        ],
    ];
    for (const [name, setup] of variants) {
        test(`${name} offers no hosts and prints nothing`, () => {
            if (name === 'mode 000' && process.getuid?.() === 0) {
                return;
            }
            const sb = makeSandbox(setup);
            const run = complete(sb, zshCompletion(node(), SUPPORTED_SHELLS), [
                'rig connect ',
                'rig host delete ',
            ]);
            expect(cands(run, 'rig connect ')).toEqual([]);
            expect(cands(run, 'rig host delete ')).toEqual([]);
            expect(run.tty).not.toMatch(LOUD);
            expect(run.fakeCalls).toBe('');
        });
    }
});

describe('descriptions with special characters (AC13)', () => {
    test('show verbatim in the completion listing', () => {
        const weird = "it's [x] a:b \\ $HOME `id` !x";
        const leaf: CompletionNode = {
            name: 'weird',
            description: weird,
            positionals: [],
            options: [
                {
                    name: 'flag',
                    description: weird,
                    takesValue: false,
                    kind: ValueKind.none,
                },
                {
                    name: 'val',
                    description: weird,
                    takesValue: true,
                    kind: ValueKind.none,
                },
            ],
            subcommands: [],
        };
        const root: CompletionNode = {
            name: 'rig',
            description: 'root',
            positionals: [],
            options: [],
            subcommands: [leaf],
        };
        const sb = makeSandbox();
        const run = complete(sb, zshCompletion(root, SUPPORTED_SHELLS), [
            'rig ',
            'rig weird --',
        ]);
        expect(get(run, 'rig ').disp).toContain(`-- ${weird}`);
        expect(get(run, 'rig weird --').disp).toContain(`-- ${weird}`);
        expect(cands(run, 'rig weird --')).toEqual([
            '--flag',
            '--help',
            '--val',
        ]);
        expect(run.fakeCalls).toBe('');
    });
});

describe('registration (AC10, AC11)', () => {
    let init: string;
    let sb: Sandbox;
    beforeAll(async () => {
        sb = makeSandbox();
        init = join(sb.root, 'init.zsh');
        writeFileSync(init, `${await buildZshInit(main)}\n`);
    });

    const zsh = (interactive: boolean, script: string) => {
        const proc = Bun.spawnSync({
            cmd: [
                '/bin/zsh',
                '-f',
                ...(interactive ? ['-i'] : []),
                '-c',
                script,
            ],
            cwd: sb.work,
            env: { ...env(sb), INIT: init },
            stdout: 'pipe',
            stderr: 'pipe',
        });
        return {
            stdout: proc.stdout.toString(),
            stderr: proc.stderr.toString(),
            exitCode: proc.exitCode,
        };
    };

    const state = `print -r -- "\${_comps[rig]}|\${(j:,:)precmd_functions}|\${+functions[_rig]}|\${+functions[_rig_compdef]}"`;
    const compinit = 'autoload -Uz compinit && compinit -u -D';

    test('without compdef, a one-shot precmd hook registers _rig later', () => {
        const r = zsh(
            true,
            `source "$INIT"; ${state}; ${compinit}; _rig_compdef; ${state}`,
        );
        expect(r.stderr).toBe('');
        expect(r.stdout.split('\n').slice(0, 2)).toEqual([
            '|_rig_compdef|1|1',
            '_rig||1|1',
        ]);
    });

    test('if compdef never exists, the hook removes itself and registers nothing', () => {
        const r = zsh(true, `source "$INIT"; _rig_compdef; ${state}`);
        expect(r.stderr).toBe('');
        expect(r.stdout.split('\n')[0]).toBe('||1|1');
    });

    test('with compdef already defined, it registers at once and adds no hook', () => {
        const r = zsh(true, `${compinit}; source "$INIT"; ${state}`);
        expect(r.stderr).toBe('');
        expect(r.stdout.split('\n')[0]).toBe('_rig||1|0');
    });

    test('sourcing twice leaves one registration and at most one precmd entry', () => {
        const r = zsh(
            true,
            `source "$INIT"; source "$INIT"; ${state}; ${compinit}; source "$INIT"; source "$INIT"; ${state}`,
        );
        expect(r.stderr).toBe('');
        expect(r.stdout.split('\n').slice(0, 2)).toEqual([
            '|_rig_compdef|1|1',
            '_rig|_rig_compdef|1|1',
        ]);
    });

    test('a non-interactive shell gets no functions, registration or hooks', () => {
        const r = zsh(
            false,
            `source "$INIT"; print -r -- "\${(k)functions[(I)_rig*]}|\${(k)_comps[rig]}|\${#precmd_functions}|\${+functions[add-zsh-hook]}"`,
        );
        expect(r.stderr).toBe('');
        expect(r.stdout).toBe('||0|0\n');
    });
});

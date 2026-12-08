import type {
    AnyCase,
    CallExpect,
    ConnectCase,
    Expect,
    HookCase,
    Setup,
} from './harness.ts';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SERVER =
    '--server=env PATH=/usr/local/bin:/opt/homebrew/bin:$PATH mosh-server';

/** The mosh call. The remote command differs for rig (Q9), so only the start is compared. */
const moshCall: CallExpect = {
    program: 'mosh',
    argsPrefix: [SERVER, 'jarvis', '--'],
};

/** The tmux call, compared exactly. `<SESSION_VAR>` becomes JARVIS_SESSION or RIG_SESSION. */
const tmuxCall = (
    session: string,
    dir: string,
    account: string,
): CallExpect => ({
    program: 'tmux',
    args: [
        'new-session',
        '-A',
        '-s',
        session,
        '-c',
        dir,
        '-e',
        `CLAUDE_CONFIG_DIR=<REMOTE_HOME>/.claude/accounts/${account}`,
        '-e',
        `<SESSION_VAR>=${session}`,
    ],
});

const attach = (
    session: string,
    dir: string,
    account: string,
): CallExpect[] => [moshCall, tmuxCall(session, dir, account)];

/** Jarvis arguments to rig arguments: put `connect jarvis` in front, or turn `--code` into `code jarvis`. */
function toRig(args: string[]): string[] {
    if (args.includes('--code'))
        return ['code', 'jarvis', ...args.filter((a) => a !== '--code')];
    return args.length === 0 ? ['connect'] : ['connect', 'jarvis', ...args];
}

function run(
    c: Omit<ConnectCase, 'kind' | 'rig'> & { rig?: ConnectCase['rig'] },
): ConnectCase {
    const { rig, ...rest } = c;
    if ((c.rigSetup || c.rigExpect) && !c.divergence)
        throw new Error(
            `${c.id}: divergence is required with rigSetup or rigExpect`,
        );
    return {
        kind: 'run',
        ...rest,
        rig:
            rig ??
            (Array.isArray(c.jarvis)
                ? toRig(c.jarvis)
                : { skip: 'no jarvis form' }),
    };
}

const LAYOUT =
    'New layout (A7): rig uses ~/Code/<client> on the host, where jarvis uses ~/Code/clients/<client> for clients other than personal.';
const USAGE_TEXT =
    "Message text differs: rig's usage text names the command. Only the exit code and the word Usage are compared.";

const personal: Setup = {
    remoteDirs: ['Code/personal/dotfiles'],
    accounts: ['personal'],
};
const usageExpect: Expect = {
    exitCode: 1,
    outputIncludes: ['Usage'],
    calls: [],
};
const usageRig: Partial<Expect> = {
    outputIncludes: [],
    outputMatches: ['usage'],
};
const invalid = (part: string): Expect => ({
    exitCode: 1,
    outputIncludes: [`Invalid name '${part}'`],
    calls: [],
});

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

export const cases: AnyCase[] = [
    // J1: options anywhere, both forms, last wins
    run({
        id: 'P01',
        covers: ['J1', 'J10'],
        title: '--session=x before the positionals',
        jarvis: ['--session=x', 'personal', 'dotfiles'],
        setup: personal,
        expect: {
            exitCode: 0,
            outputIncludes: ['[personal/dotfiles as x]'],
            calls: attach(
                'personal/dotfiles-x',
                '<REMOTE_HOME>/Code/personal/dotfiles',
                'personal',
            ),
        },
    }),
    run({
        id: 'P02',
        covers: ['J1', 'J8'],
        title: '--profile=P form with --code',
        jarvis: ['--code', '--profile=P', 'personal', 'dotfiles'],
        setup: personal,
        expect: {
            exitCode: 0,
            calls: [
                {
                    program: 'code',
                    args: [
                        '--remote',
                        'ssh-remote+jarvis',
                        '--profile',
                        'P',
                        '<LOCAL_HOME>/Code/personal/dotfiles',
                    ],
                },
            ],
        },
        rigExpect: {
            calls: [
                { program: 'ssh', argsPrefix: [] },
                {
                    program: 'code',
                    args: [
                        '--remote',
                        'ssh-remote+jarvis',
                        '--profile',
                        'P',
                        '<REMOTE_HOME>/Code/personal/dotfiles',
                    ],
                },
            ],
        },
        divergence:
            "J21: rig passes the host's real home to code, found with one ssh call.",
    }),
    run({
        id: 'P03',
        covers: ['J1'],
        title: '--session a --session b: the last one wins',
        jarvis: ['personal', 'dotfiles', '--session', 'a', '--session', 'b'],
        setup: personal,
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/dotfiles-b',
                '<REMOTE_HOME>/Code/personal/dotfiles',
                'personal',
            ),
        },
    }),

    // J2: usage
    run({
        id: 'P04',
        covers: ['J2'],
        title: 'no arguments',
        jarvis: [],
        setup: {},
        expect: usageExpect,
        rigExpect: usageRig,
        divergence: USAGE_TEXT,
    }),
    run({
        id: 'P05',
        covers: ['J2'],
        title: 'three positionals',
        jarvis: ['personal', 'dotfiles', 'extra'],
        setup: personal,
        expect: usageExpect,
        rigExpect: usageRig,
        divergence: USAGE_TEXT,
    }),
    run({
        id: 'P06',
        covers: ['J2'],
        title: 'unknown option',
        jarvis: ['personal', '--unknown'],
        setup: personal,
        expect: usageExpect,
        rigExpect: usageRig,
        divergence: USAGE_TEXT,
    }),
    run({
        id: 'P07',
        covers: ['J2'],
        title: '--session with no value at the end',
        jarvis: ['personal', 'dotfiles', '--session'],
        setup: personal,
        expect: usageExpect,
        rigExpect: usageRig,
        divergence: USAGE_TEXT,
    }),

    // J3 to J6: option errors
    run({
        id: 'P08',
        covers: ['J3'],
        title: '--profile without --code',
        jarvis: ['personal', '--profile', 'X'],
        setup: personal,
        expect: {
            exitCode: 1,
            outputIncludes: ['--profile only applies with --code'],
            calls: [],
        },
        rigExpect: { outputIncludes: [], outputMatches: ['--profile'] },
        divergence:
            '--profile belongs only to `rig code`, so `rig connect` rejects it as an unknown option.',
    }),
    run({
        id: 'P09',
        covers: ['J4'],
        title: 'empty --profile',
        jarvis: ['personal', '--code', '--profile='],
        setup: personal,
        expect: {
            exitCode: 1,
            outputIncludes: [],
            outputMatches: ['--profile (needs|requires|is empty)'],
            calls: [],
        },
    }),
    run({
        id: 'P10',
        covers: ['J5'],
        title: '--session with --code',
        jarvis: ['personal', 'dotfiles', '--code', '--session', 'x'],
        setup: personal,
        expect: {
            exitCode: 1,
            outputIncludes: ["--session doesn't apply with --code"],
            calls: [],
        },
        rigExpect: { outputIncludes: [], outputMatches: ['--session'] },
        divergence:
            '--session belongs only to `rig connect`, so `rig code` rejects it as an unknown option.',
    }),
    run({
        id: 'P11',
        covers: ['J6'],
        title: 'empty --session',
        jarvis: ['personal', 'dotfiles', '--session='],
        setup: personal,
        expect: {
            exitCode: 1,
            outputIncludes: [],
            outputMatches: ['--session (needs|requires|is empty)'],
            calls: [],
        },
    }),

    // J7: name validation
    run({
        id: 'P12',
        covers: ['J7', 'J10'],
        title: 'a trailing / is stripped',
        jarvis: ['personal', 'dotfiles/'],
        setup: personal,
        expect: {
            exitCode: 0,
            outputIncludes: ['[personal/dotfiles]'],
            calls: attach(
                'personal/dotfiles',
                '<REMOTE_HOME>/Code/personal/dotfiles',
                'personal',
            ),
        },
    }),
    run({
        id: 'P13',
        covers: ['J7'],
        title: 'a//b is rejected',
        jarvis: ['personal', 'a//b'],
        setup: personal,
        expect: invalid(''),
    }),
    run({
        id: 'P14',
        covers: ['J7'],
        title: 'a leading / is rejected',
        jarvis: ['personal', '/abs'],
        setup: personal,
        expect: invalid(''),
    }),
    run({
        id: 'P15',
        covers: ['J7'],
        title: '.. is rejected',
        jarvis: ['personal', '../x'],
        setup: personal,
        expect: invalid('..'),
    }),
    run({
        id: 'P16',
        covers: ['J7'],
        title: 'bad$name is rejected',
        jarvis: ['personal', 'bad$name'],
        setup: personal,
        expect: invalid('bad$name'),
    }),
    run({
        id: 'P17',
        covers: ['J7'],
        title: 'an invalid client is rejected',
        jarvis: ['bad$client', 'dotfiles'],
        setup: personal,
        expect: invalid('bad$client'),
    }),

    // J8: --code
    run({
        id: 'P18',
        covers: ['J8'],
        title: '--code runs code with the project folder',
        jarvis: ['--code', 'personal', 'dotfiles'],
        setup: personal,
        expect: {
            exitCode: 0,
            outputIncludes: ['VS Code'],
            calls: [
                {
                    program: 'code',
                    args: [
                        '--remote',
                        'ssh-remote+jarvis',
                        '<LOCAL_HOME>/Code/personal/dotfiles',
                    ],
                },
            ],
        },
        rigExpect: {
            calls: [
                { program: 'ssh', argsPrefix: [] },
                {
                    program: 'code',
                    args: [
                        '--remote',
                        'ssh-remote+jarvis',
                        '<REMOTE_HOME>/Code/personal/dotfiles',
                    ],
                },
            ],
        },
        divergence:
            "J21: rig passes the host's real home to code, found with one ssh call.",
    }),
    run({
        id: 'P19',
        covers: ['J8'],
        title: '--code with a non-personal client',
        jarvis: ['--code', 'google', 'site'],
        setup: {
            remoteDirs: ['Code/clients/google/site'],
            accounts: ['google'],
        },
        expect: {
            exitCode: 0,
            calls: [
                {
                    program: 'code',
                    args: [
                        '--remote',
                        'ssh-remote+jarvis',
                        '<LOCAL_HOME>/Code/clients/google/site',
                    ],
                },
            ],
        },
        rigSetup: { remoteDirs: ['Code/google/site'] },
        rigExpect: {
            calls: [
                { program: 'ssh', argsPrefix: [] },
                {
                    program: 'code',
                    args: [
                        '--remote',
                        'ssh-remote+jarvis',
                        '<REMOTE_HOME>/Code/google/site',
                    ],
                },
            ],
        },
        divergence: `${LAYOUT} Also J21.`,
    }),
    run({
        id: 'P20',
        covers: ['J8'],
        title: '--code with the code CLI missing',
        jarvis: ['--code', 'personal', 'dotfiles'],
        setup: { ...personal, missing: ['code'] },
        expect: {
            exitCode: 1,
            outputIncludes: ['code'],
            outputMatches: ['not (found|installed)'],
            calls: [],
        },
    }),

    // J9: mosh missing
    run({
        id: 'P21',
        covers: ['J9'],
        title: 'mosh missing',
        jarvis: ['personal', 'dotfiles'],
        setup: { ...personal, missing: ['mosh'] },
        expect: { exitCode: 1, outputIncludes: ['mosh'], calls: [] },
    }),

    // J10, J11: key, message and mosh call
    run({
        id: 'P22',
        covers: ['J10', 'J11', 'J16'],
        title: 'client, repo and session',
        jarvis: ['personal', 'dotfiles', '--session', 'roles'],
        setup: personal,
        expect: {
            exitCode: 0,
            outputIncludes: ['Connecting to', '[personal/dotfiles as roles]'],
            calls: attach(
                'personal/dotfiles-roles',
                '<REMOTE_HOME>/Code/personal/dotfiles',
                'personal',
            ),
        },
    }),
    run({
        id: 'P23',
        covers: ['J10', 'J11'],
        title: 'client only',
        jarvis: ['personal'],
        setup: { remoteDirs: ['Code/personal'], accounts: ['personal'] },
        expect: {
            exitCode: 0,
            outputIncludes: ['Connecting to', '[personal]'],
            calls: attach(
                'personal',
                '<REMOTE_HOME>/Code/personal',
                'personal',
            ),
        },
    }),
    run({
        id: 'P24',
        covers: ['J10'],
        title: 'client, repo and subfolder',
        jarvis: ['personal', 'dotfiles/sub'],
        setup: {
            remoteDirs: ['Code/personal/dotfiles/sub'],
            accounts: ['personal'],
        },
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/dotfiles/sub',
                '<REMOTE_HOME>/Code/personal/dotfiles/sub',
                'personal',
            ),
        },
    }),
    run({
        id: 'P25',
        covers: ['J10'],
        title: 'client and session, no repo',
        jarvis: ['personal', '--session', 'x'],
        setup: { remoteDirs: ['Code/personal'], accounts: ['personal'] },
        expect: {
            exitCode: 0,
            outputIncludes: ['[personal as x]'],
            calls: attach(
                'personal-x',
                '<REMOTE_HOME>/Code/personal',
                'personal',
            ),
        },
    }),

    // J12, J13: missing folder or account
    run({
        id: 'P26',
        covers: ['J12'],
        title: 'missing folder',
        jarvis: ['personal', 'dotfiles'],
        setup: { accounts: ['personal'] },
        expect: {
            exitCode: 1,
            outputIncludes: [
                'not found',
                '<REMOTE_HOME>/Code/personal/dotfiles',
            ],
            calls: [moshCall],
        },
    }),
    run({
        id: 'P27',
        covers: ['J13'],
        title: 'missing account',
        jarvis: ['personal', 'dotfiles'],
        setup: { remoteDirs: ['Code/personal/dotfiles'] },
        expect: {
            exitCode: 1,
            outputIncludes: [
                'not found',
                '<REMOTE_HOME>/.claude/accounts/personal',
            ],
            calls: [moshCall],
        },
    }),
    run({
        id: 'P28',
        covers: ['J12', 'J13'],
        title: 'folder and account both missing: the folder is reported first',
        jarvis: ['personal', 'dotfiles'],
        setup: {},
        expect: {
            exitCode: 1,
            outputIncludes: ['<REMOTE_HOME>/Code/personal/dotfiles'],
            outputExcludes: ['<REMOTE_HOME>/.claude/accounts/personal'],
            calls: [moshCall],
        },
    }),

    // J14: dots
    run({
        id: 'P29',
        covers: ['J14', 'J16'],
        title: 'site.v2 becomes the session google/site_v2',
        jarvis: ['google', 'site.v2'],
        setup: {
            remoteDirs: ['Code/clients/google/site.v2'],
            accounts: ['google'],
        },
        expect: {
            exitCode: 0,
            calls: attach(
                'google/site_v2',
                '<REMOTE_HOME>/Code/clients/google/site.v2',
                'google',
            ),
        },
        rigSetup: { remoteDirs: ['Code/google/site.v2'] },
        rigExpect: {
            calls: attach(
                'google/site_v2',
                '<REMOTE_HOME>/Code/google/site.v2',
                'google',
            ),
        },
        divergence: LAYOUT,
    }),

    // J15: state file
    run({
        id: 'P30',
        covers: ['J15'],
        title: 'a state file pointing at an existing folder is used as -c',
        jarvis: ['personal', 'dotfiles'],
        setup: {
            ...personal,
            remoteDirs: [
                'Code/personal/dotfiles',
                'Code/personal/dotfiles/sub',
            ],
            state: {
                'personal:dotfiles': '<REMOTE_HOME>/Code/personal/dotfiles/sub',
            },
        },
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/dotfiles',
                '<REMOTE_HOME>/Code/personal/dotfiles/sub',
                'personal',
            ),
        },
        divergence:
            'The state folder is rig/, not jarvis/ (A2). The harness writes the file to the right one for each target.',
    }),
    run({
        id: 'P31',
        covers: ['J15'],
        title: 'a state file pointing at a missing folder falls back to the project folder',
        jarvis: ['personal', 'dotfiles'],
        setup: {
            ...personal,
            state: { 'personal:dotfiles': '<REMOTE_HOME>/Code/personal/gone' },
        },
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/dotfiles',
                '<REMOTE_HOME>/Code/personal/dotfiles',
                'personal',
            ),
        },
    }),
    run({
        id: 'P32',
        covers: ['J14', 'J15'],
        title: 'the state file name has the dots replaced, then / replaced by :',
        jarvis: ['personal', 'my.repo'],
        setup: {
            remoteDirs: ['Code/personal/my.repo', 'Code/personal/my.repo/sub'],
            accounts: ['personal'],
            state: {
                'personal:my_repo': '<REMOTE_HOME>/Code/personal/my.repo/sub',
            },
        },
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/my_repo',
                '<REMOTE_HOME>/Code/personal/my.repo/sub',
                'personal',
            ),
        },
    }),

    // J16: the tmux call
    run({
        id: 'P33',
        covers: ['J16'],
        title: 'the tmux call is exact, with the account and session variable',
        jarvis: ['personal', 'dotfiles'],
        setup: personal,
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/dotfiles',
                '<REMOTE_HOME>/Code/personal/dotfiles',
                'personal',
            ),
        },
        divergence:
            'rig sets RIG_SESSION where jarvis sets JARVIS_SESSION (A2). The harness fills in `<SESSION_VAR>` for each target.',
    }),

    // J17: the folder hook
    {
        kind: 'hook',
        id: 'P34',
        covers: ['J17'],
        title: 'cd in an interactive session writes the state file',
        session: 'personal/dotfiles',
        commands: 'cd sub; exec /usr/bin/true',
        setup: { remoteDirs: ['sub'] },
        stateFile: 'personal:dotfiles',
        stateIncludes: '<REMOTE_HOME>/sub',
        stateEquals: '<REMOTE_HOME>/sub',
        divergence:
            "rig's hook comes from `rig shell-init zsh` (Run 3) and is driven by RIG_SESSION.",
    } satisfies HookCase,
    {
        kind: 'hook',
        id: 'P35',
        covers: ['J17'],
        title: "cd inside a subshell doesn't write the state file",
        session: 'personal/dotfiles',
        commands: 'cd sub; (cd /tmp); exec /usr/bin/true',
        setup: { remoteDirs: ['sub'] },
        stateFile: 'personal:dotfiles',
        stateIncludes: '<REMOTE_HOME>/sub',
        stateEquals: '<REMOTE_HOME>/sub',
        divergence:
            "rig's hook comes from `rig shell-init zsh` (Run 3) and is driven by RIG_SESSION.",
    } satisfies HookCase,

    {
        kind: 'hook',
        id: 'P43',
        covers: ['J17'],
        title: 'zshexit writes the state file when no cd ran',
        session: 'personal/dotfiles',
        commands: ':',
        setup: {},
        stateFile: 'personal:dotfiles',
        stateIncludes: '<REMOTE_HOME>',
        stateEquals: '<REMOTE_HOME>',
        divergence:
            "rig's hook comes from `rig shell-init zsh` (Run 3) and is driven by RIG_SESSION.",
    } satisfies HookCase,

    // J18, J19: lenient parsing in jarvis
    run({
        id: 'P36',
        covers: ['J18'],
        title: '--sessionroles is accepted as --session roles',
        jarvis: ['--sessionroles', 'personal', 'dotfiles'],
        setup: personal,
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/dotfiles-roles',
                '<REMOTE_HOME>/Code/personal/dotfiles',
                'personal',
            ),
        },
        rigExpect: {
            exitCode: 1,
            outputMatches: ['--sessionroles'],
            calls: [],
        },
        divergence: 'A1: rig rejects an option and its value glued together.',
    }),
    run({
        id: 'P37',
        covers: ['J19'],
        title: '--session --code takes --code as the session name',
        jarvis: ['--session', '--code', 'personal', 'dotfiles'],
        setup: personal,
        rig: [
            'connect',
            'jarvis',
            '--session',
            '--code',
            'personal',
            'dotfiles',
        ],
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/dotfiles---code',
                '<REMOTE_HOME>/Code/personal/dotfiles',
                'personal',
            ),
        },
        rigExpect: { exitCode: 1, outputIncludes: ['Invalid name'], calls: [] },
        divergence: 'A1: names may not start with `-`.',
    }),

    // J20: collisions (rig keeps them, per Q8)
    run({
        id: 'P38',
        covers: ['J20'],
        title: 'repo dotfiles-x gives the session personal/dotfiles-x',
        jarvis: ['personal', 'dotfiles-x'],
        setup: {
            remoteDirs: ['Code/personal/dotfiles-x'],
            accounts: ['personal'],
        },
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/dotfiles-x',
                '<REMOTE_HOME>/Code/personal/dotfiles-x',
                'personal',
            ),
        },
    }),
    run({
        id: 'P39',
        covers: ['J20'],
        title: 'repo dotfiles with --session x gives the same session name',
        jarvis: ['personal', 'dotfiles', '--session', 'x'],
        setup: personal,
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/dotfiles-x',
                '<REMOTE_HOME>/Code/personal/dotfiles',
                'personal',
            ),
        },
    }),
    run({
        id: 'P40',
        covers: ['J20', 'J14'],
        title: 'a.b gives the session personal/a_b',
        jarvis: ['personal', 'a.b'],
        setup: { remoteDirs: ['Code/personal/a.b'], accounts: ['personal'] },
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/a_b',
                '<REMOTE_HOME>/Code/personal/a.b',
                'personal',
            ),
        },
    }),
    run({
        id: 'P41',
        covers: ['J20'],
        title: 'a_b gives the same session personal/a_b',
        jarvis: ['personal', 'a_b'],
        setup: { remoteDirs: ['Code/personal/a_b'], accounts: ['personal'] },
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/a_b',
                '<REMOTE_HOME>/Code/personal/a_b',
                'personal',
            ),
        },
    }),

    // J21: local home against remote home
    run({
        id: 'P42',
        covers: ['J21', 'J8'],
        title: "--code builds the path from the local home (jarvis) or the host's home (rig)",
        jarvis: ['--code', 'google', 'site/web'],
        setup: {
            remoteDirs: ['Code/clients/google/site/web'],
            localDirs: ['Code/clients/google/site/web'],
            accounts: ['google'],
        },
        expect: {
            exitCode: 0,
            calls: [
                {
                    program: 'code',
                    args: [
                        '--remote',
                        'ssh-remote+jarvis',
                        '<LOCAL_HOME>/Code/clients/google/site/web',
                    ],
                },
            ],
        },
        rigSetup: { remoteDirs: ['Code/google/site/web'] },
        rigExpect: {
            calls: [
                { program: 'ssh', argsPrefix: [] },
                {
                    program: 'code',
                    args: [
                        '--remote',
                        'ssh-remote+jarvis',
                        '<REMOTE_HOME>/Code/google/site/web',
                    ],
                },
            ],
        },
        divergence: `J21: jarvis expands ~ on your machine; rig must use the host's home. ${LAYOUT}`,
    }),

    // Rig-only
    run({
        id: 'N1',
        covers: [],
        title: 'rig only: connect <host> opens a plain mosh session',
        jarvis: { skip: 'rig only: jarvis has no bare form' },
        rig: ['connect', 'jarvis'],
        setup: {},
        expect: {
            exitCode: 0,
            calls: [{ program: 'mosh', args: [SERVER, 'jarvis'] }],
        },
    }),
];

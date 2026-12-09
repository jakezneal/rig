import type {
    CallExpect,
    Expect,
    HookCase,
    RunCase,
    Setup,
} from './harness.ts';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const SERVER =
    '--server=env PATH=/usr/local/bin:/opt/homebrew/bin:$PATH mosh-server';

/** The mosh call. Only the start is compared: the remote script is covered by test/core/remote-script.test.ts. */
const moshCall: CallExpect = {
    program: 'mosh',
    argsPrefix: [SERVER, 'jarvis', '--'],
};

/** The tmux call, compared exactly. */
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
        `RIG_SESSION=${session}`,
    ],
});

const attach = (
    session: string,
    dir: string,
    account: string,
): CallExpect[] => [moshCall, tmuxCall(session, dir, account)];

const personal: Setup = {
    remoteDirs: ['Code/personal/dotfiles'],
    accounts: ['personal'],
};
const usage: Expect = { exitCode: 1, outputMatches: ['usage'], calls: [] };
const invalid = (part: string): Expect => ({
    exitCode: 1,
    outputIncludes: [`Invalid name '${part}'`],
    calls: [],
});

// ---------------------------------------------------------------------------
// rig connect
// ---------------------------------------------------------------------------

export const connectCases: RunCase[] = [
    {
        title: '--session=x before the positionals',
        args: ['connect', 'jarvis', '--session=x', 'personal', 'dotfiles'],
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
    },
    {
        title: '--session a --session b: the last one wins',
        args: [
            'connect',
            'jarvis',
            'personal',
            'dotfiles',
            '--session',
            'a',
            '--session',
            'b',
        ],
        setup: personal,
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/dotfiles-b',
                '<REMOTE_HOME>/Code/personal/dotfiles',
                'personal',
            ),
        },
    },
    {
        title: 'no arguments',
        args: ['connect'],
        setup: {},
        expect: usage,
    },
    {
        title: 'too many positionals',
        args: ['connect', 'jarvis', 'personal', 'dotfiles', 'extra'],
        setup: personal,
        expect: usage,
    },
    {
        title: 'unknown option',
        args: ['connect', 'jarvis', 'personal', '--unknown'],
        setup: personal,
        expect: usage,
    },
    {
        title: '--session with no value at the end',
        args: ['connect', 'jarvis', 'personal', 'dotfiles', '--session'],
        setup: personal,
        expect: usage,
    },
    {
        title: '--profile is not a connect option',
        args: ['connect', 'jarvis', 'personal', '--profile', 'X'],
        setup: personal,
        expect: { exitCode: 1, outputMatches: ['--profile'], calls: [] },
    },
    {
        title: 'empty --session',
        args: ['connect', 'jarvis', 'personal', 'dotfiles', '--session='],
        setup: personal,
        expect: {
            exitCode: 1,
            outputMatches: ['--session (needs|requires|is empty)'],
            calls: [],
        },
    },
    {
        title: 'a trailing / is stripped',
        args: ['connect', 'jarvis', 'personal', 'dotfiles/'],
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
    },
    {
        title: 'a//b is rejected',
        args: ['connect', 'jarvis', 'personal', 'a//b'],
        setup: personal,
        expect: invalid(''),
    },
    {
        title: 'a leading / is rejected',
        args: ['connect', 'jarvis', 'personal', '/abs'],
        setup: personal,
        expect: invalid(''),
    },
    {
        title: '.. is rejected',
        args: ['connect', 'jarvis', 'personal', '../x'],
        setup: personal,
        expect: invalid('..'),
    },
    {
        title: 'bad$name is rejected',
        args: ['connect', 'jarvis', 'personal', 'bad$name'],
        setup: personal,
        expect: invalid('bad$name'),
    },
    {
        title: 'an invalid client is rejected',
        args: ['connect', 'jarvis', 'bad$client', 'dotfiles'],
        setup: personal,
        expect: invalid('bad$client'),
    },
    {
        title: 'mosh missing',
        args: ['connect', 'jarvis', 'personal', 'dotfiles'],
        setup: { ...personal, missing: ['mosh'] },
        expect: { exitCode: 1, outputIncludes: ['mosh'], calls: [] },
    },
    {
        title: 'client, repo and session',
        args: [
            'connect',
            'jarvis',
            'personal',
            'dotfiles',
            '--session',
            'roles',
        ],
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
    },
    {
        title: 'client only',
        args: ['connect', 'jarvis', 'personal'],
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
    },
    {
        title: 'client, repo and subfolder',
        args: ['connect', 'jarvis', 'personal', 'dotfiles/sub'],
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
    },
    {
        title: 'client and session, no repo',
        args: ['connect', 'jarvis', 'personal', '--session', 'x'],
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
    },
    {
        title: 'missing folder',
        args: ['connect', 'jarvis', 'personal', 'dotfiles'],
        setup: { accounts: ['personal'] },
        expect: {
            exitCode: 1,
            outputIncludes: [
                'not found',
                '<REMOTE_HOME>/Code/personal/dotfiles',
            ],
            calls: [moshCall],
        },
    },
    {
        title: 'missing account',
        args: ['connect', 'jarvis', 'personal', 'dotfiles'],
        setup: { remoteDirs: ['Code/personal/dotfiles'] },
        expect: {
            exitCode: 1,
            outputIncludes: [
                'not found',
                '<REMOTE_HOME>/.claude/accounts/personal',
            ],
            calls: [moshCall],
        },
    },
    {
        title: 'folder and account both missing: the folder is reported first',
        args: ['connect', 'jarvis', 'personal', 'dotfiles'],
        setup: {},
        expect: {
            exitCode: 1,
            outputIncludes: ['<REMOTE_HOME>/Code/personal/dotfiles'],
            outputExcludes: ['<REMOTE_HOME>/.claude/accounts/personal'],
            calls: [moshCall],
        },
    },
    {
        title: 'site.v2 becomes the session google/site_v2',
        args: ['connect', 'jarvis', 'google', 'site.v2'],
        setup: {
            remoteDirs: ['Code/google/site.v2'],
            accounts: ['google'],
        },
        expect: {
            exitCode: 0,
            calls: attach(
                'google/site_v2',
                '<REMOTE_HOME>/Code/google/site.v2',
                'google',
            ),
        },
    },
    {
        title: 'a state file pointing at an existing folder is used as -c',
        args: ['connect', 'jarvis', 'personal', 'dotfiles'],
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
    },
    {
        title: 'a state file pointing at a missing folder falls back to the project folder',
        args: ['connect', 'jarvis', 'personal', 'dotfiles'],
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
    },
    {
        title: 'the state file name has the dots replaced, then / replaced by :',
        args: ['connect', 'jarvis', 'personal', 'my.repo'],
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
    },
    {
        title: 'the tmux call is exact, with the account and session variable',
        args: ['connect', 'jarvis', 'personal', 'dotfiles'],
        setup: personal,
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/dotfiles',
                '<REMOTE_HOME>/Code/personal/dotfiles',
                'personal',
            ),
        },
    },
    {
        title: 'an option glued to its value (--sessionroles) is rejected',
        args: ['connect', 'jarvis', '--sessionroles', 'personal', 'dotfiles'],
        setup: personal,
        expect: { exitCode: 1, outputMatches: ['--sessionroles'], calls: [] },
    },
    {
        title: '--session --code is rejected: names may not start with -',
        args: [
            'connect',
            'jarvis',
            '--session',
            '--code',
            'personal',
            'dotfiles',
        ],
        setup: personal,
        expect: { exitCode: 1, outputIncludes: ['Invalid name'], calls: [] },
    },
    {
        title: 'repo dotfiles-x gives the session personal/dotfiles-x',
        args: ['connect', 'jarvis', 'personal', 'dotfiles-x'],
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
    },
    {
        title: 'repo dotfiles with --session x gives the same session name',
        args: ['connect', 'jarvis', 'personal', 'dotfiles', '--session', 'x'],
        setup: personal,
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/dotfiles-x',
                '<REMOTE_HOME>/Code/personal/dotfiles',
                'personal',
            ),
        },
    },
    {
        title: 'a.b gives the session personal/a_b',
        args: ['connect', 'jarvis', 'personal', 'a.b'],
        setup: { remoteDirs: ['Code/personal/a.b'], accounts: ['personal'] },
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/a_b',
                '<REMOTE_HOME>/Code/personal/a.b',
                'personal',
            ),
        },
    },
    {
        title: 'a_b gives the same session personal/a_b',
        args: ['connect', 'jarvis', 'personal', 'a_b'],
        setup: { remoteDirs: ['Code/personal/a_b'], accounts: ['personal'] },
        expect: {
            exitCode: 0,
            calls: attach(
                'personal/a_b',
                '<REMOTE_HOME>/Code/personal/a_b',
                'personal',
            ),
        },
    },
    {
        title: 'connect <host> with no client opens a plain mosh session',
        args: ['connect', 'jarvis'],
        setup: {},
        expect: {
            exitCode: 0,
            calls: [{ program: 'mosh', args: [SERVER, 'jarvis'] }],
        },
    },
];

// ---------------------------------------------------------------------------
// rig code
// ---------------------------------------------------------------------------

export const codeCases: RunCase[] = [
    {
        title: '--profile=P form',
        args: ['code', 'jarvis', '--profile=P', 'personal', 'dotfiles'],
        setup: personal,
        expect: {
            exitCode: 0,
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
    },
    {
        title: 'empty --profile',
        args: ['code', 'jarvis', 'personal', '--profile='],
        setup: personal,
        expect: {
            exitCode: 1,
            outputMatches: ['--profile (needs|requires|is empty)'],
            calls: [],
        },
    },
    {
        title: '--session is not a code option',
        args: ['code', 'jarvis', 'personal', 'dotfiles', '--session', 'x'],
        setup: personal,
        expect: { exitCode: 1, outputMatches: ['--session'], calls: [] },
    },
    {
        title: 'runs code with the project folder on the host',
        args: ['code', 'jarvis', 'personal', 'dotfiles'],
        setup: personal,
        expect: {
            exitCode: 0,
            outputIncludes: ['VS Code'],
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
    },
    {
        title: 'a non-personal client uses ~/Code/<client>',
        args: ['code', 'jarvis', 'google', 'site'],
        setup: {
            remoteDirs: ['Code/google/site'],
            accounts: ['google'],
        },
        expect: {
            exitCode: 0,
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
    },
    {
        title: 'the code CLI missing',
        args: ['code', 'jarvis', 'personal', 'dotfiles'],
        setup: { ...personal, missing: ['code'] },
        expect: {
            exitCode: 1,
            outputIncludes: ['code'],
            outputMatches: ['not (found|installed)'],
            calls: [],
        },
    },
    {
        title: "uses the host's home even when the folder also exists locally",
        args: ['code', 'jarvis', 'google', 'site/web'],
        setup: {
            remoteDirs: ['Code/google/site/web'],
            localDirs: ['Code/clients/google/site/web'],
            accounts: ['google'],
        },
        expect: {
            exitCode: 0,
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
    },
    {
        title: 'a missing folder on the host fails after the ssh lookup, with no code call',
        args: ['code', 'jarvis', 'personal', 'nope'],
        setup: {
            remoteDirs: ['Code/personal/dotfiles'],
            accounts: ['personal'],
        },
        expect: {
            exitCode: 1,
            outputIncludes: ['not found', '<REMOTE_HOME>/Code/personal/nope'],
            calls: [{ program: 'ssh', argsPrefix: [] }],
        },
    },
];

// ---------------------------------------------------------------------------
// rig shell-init zsh: the folder hook
// ---------------------------------------------------------------------------

export const hookCases: HookCase[] = [
    {
        kind: 'hook',
        title: 'cd in an interactive session writes the state file',
        session: 'personal/dotfiles',
        commands: 'cd sub; exec /usr/bin/true',
        setup: { remoteDirs: ['sub'] },
        stateFile: 'personal:dotfiles',
        stateIncludes: '<REMOTE_HOME>/sub',
        stateEquals: '<REMOTE_HOME>/sub',
    },
    {
        kind: 'hook',
        title: "cd inside a subshell doesn't write the state file",
        session: 'personal/dotfiles',
        commands: 'cd sub; (cd /tmp); exec /usr/bin/true',
        setup: { remoteDirs: ['sub'] },
        stateFile: 'personal:dotfiles',
        stateIncludes: '<REMOTE_HOME>/sub',
        stateEquals: '<REMOTE_HOME>/sub',
    },
    {
        kind: 'hook',
        title: 'zshexit writes the state file when no cd ran',
        session: 'personal/dotfiles',
        commands: ':',
        setup: {},
        stateFile: 'personal:dotfiles',
        stateIncludes: '<REMOTE_HOME>',
        stateEquals: '<REMOTE_HOME>',
    },
];

import {
    ACCOUNT_ADD_SCRIPT,
    ACCOUNT_DELETE_SCRIPT,
    ACCOUNT_LIST_SCRIPT,
    ACCOUNT_LOGIN_SCRIPT,
    shQuote,
} from '../../src/core/remote-script.ts';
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
/** A config that sends the sqdstudio client to the personal Claude account. */
const SQD_CONFIG = '[clients.sqdstudio]\naccount = "personal"\n';
/** Only the personal account exists, so the sqdstudio cases work only through the override. */
const sqdstudio: Setup = {
    remoteDirs: ['Code/sqdstudio/site'],
    accounts: ['personal'],
    config: SQD_CONFIG,
};
const BROKEN_CONFIG = '[clients.sqdstudio]\naccount = "a/b"\n';
const brokenConfig: Expect = {
    exitCode: 1,
    outputIncludes: [
        "⚠️ Invalid config <LOCAL_HOME>/.config/rig/config.toml: 'clients.sqdstudio.account': Invalid name 'a/b'",
    ],
    calls: [],
};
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
    {
        title: 'a config account override sets the Claude account, not the folder or session',
        args: ['connect', 'jarvis', 'sqdstudio', 'site'],
        setup: sqdstudio,
        expect: {
            exitCode: 0,
            outputIncludes: [
                '🔌 Connecting to jarvis [sqdstudio/site] (Claude account: personal) via Mosh...',
            ],
            calls: attach(
                'sqdstudio/site',
                '<REMOTE_HOME>/Code/sqdstudio/site',
                'personal',
            ),
        },
    },
    {
        title: 'a config account override with --session',
        args: ['connect', 'jarvis', 'sqdstudio', 'site', '--session', 'two'],
        setup: sqdstudio,
        expect: {
            exitCode: 0,
            outputIncludes: [
                '[sqdstudio/site as two] (Claude account: personal) via Mosh',
            ],
            calls: attach(
                'sqdstudio/site-two',
                '<REMOTE_HOME>/Code/sqdstudio/site',
                'personal',
            ),
        },
    },
    {
        title: 'a config for other clients leaves the banner unchanged',
        args: ['connect', 'jarvis', 'personal', 'dotfiles'],
        setup: { ...personal, config: SQD_CONFIG },
        expect: {
            exitCode: 0,
            outputIncludes: [
                '🔌 Connecting to jarvis [personal/dotfiles] via Mosh...',
            ],
            outputExcludes: ['Claude account'],
            calls: attach(
                'personal/dotfiles',
                '<REMOTE_HOME>/Code/personal/dotfiles',
                'personal',
            ),
        },
    },
    {
        title: 'an invalid config: exit 1 before anything runs',
        args: ['connect', 'jarvis', 'personal', 'dotfiles'],
        setup: { ...personal, config: BROKEN_CONFIG },
        expect: brokenConfig,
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
        title: "an invalid config doesn't stop rig code",
        args: ['code', 'jarvis', 'personal', 'dotfiles'],
        setup: { ...personal, config: BROKEN_CONFIG },
        expect: {
            exitCode: 0,
            outputExcludes: ['config'],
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
// rig clone
// ---------------------------------------------------------------------------

const REPO = 'git@github.com:me/dotfiles.git';
const clientOnly: Setup = { remoteDirs: ['Code/personal'] };
const withClaude: Setup = {
    ...clientOnly,
    accounts: ['personal'],
    extraFakes: ['claude'],
};
/** The clone's ssh call. Only the start is compared: the script is covered by test/core/remote-script.test.ts. */
const cloneSsh: CallExpect = {
    program: 'ssh',
    argsPrefix: ['-T', '-o', 'LogLevel=ERROR', 'jarvis'],
};
const gitClone = (url: string, name: string): CallExpect => ({
    program: 'git',
    args: ['clone', '--', url, `<REMOTE_HOME>/Code/personal/${name}`],
});
const lookupSsh: CallExpect = { program: 'ssh', argsPrefix: ['-T', 'jarvis'] };
const openCode = (...profile: string[]): CallExpect => ({
    program: 'code',
    args: [
        '--remote',
        'ssh-remote+jarvis',
        ...profile,
        '<REMOTE_HOME>/Code/personal/dotfiles',
    ],
});
const claudeCalls: CallExpect[] = [
    moshCall,
    { program: 'tmux', args: ['has-session', '-t', '=personal/dotfiles'] },
    {
        program: 'tmux',
        argsPrefix: ['new-window', '-t', '=personal/dotfiles:'],
    },
    { program: 'tmux', args: ['attach-session', '-t', '=personal/dotfiles'] },
];
const noCalls = (...outputIncludes: string[]): Expect => ({
    exitCode: 1,
    outputIncludes,
    calls: [],
});

export const cloneCases: RunCase[] = [
    {
        title: 'clones into ~/Code/<client>/<repo> and opens nothing',
        args: ['clone', 'jarvis', 'personal', REPO],
        setup: clientOnly,
        expect: {
            exitCode: 0,
            outputIncludes: [
                `📦 Cloning ${REPO} into jarvis [personal/dotfiles]...`,
            ],
            calls: [cloneSsh, gitClone(REPO, 'dotfiles')],
        },
    },
    {
        title: 'the folder name ignores a trailing .git/',
        args: [
            'clone',
            'jarvis',
            'personal',
            'https://github.com/me/dotfiles.git/',
        ],
        setup: clientOnly,
        expect: {
            exitCode: 0,
            calls: [
                cloneSsh,
                gitClone('https://github.com/me/dotfiles.git/', 'dotfiles'),
            ],
        },
    },
    {
        title: 'an explicit name sets the folder',
        args: ['clone', 'jarvis', 'personal', REPO, 'dots'],
        setup: clientOnly,
        expect: {
            exitCode: 0,
            outputIncludes: ['into jarvis [personal/dots]'],
            calls: [cloneSsh, gitClone(REPO, 'dots')],
        },
    },
    {
        title: '--code opens the clone in VS Code',
        args: ['clone', 'jarvis', 'personal', REPO, '--code'],
        setup: clientOnly,
        expect: {
            exitCode: 0,
            outputIncludes: [
                '🧑‍💻 Opening jarvis [personal/dotfiles] in VS Code...',
            ],
            calls: [
                cloneSsh,
                gitClone(REPO, 'dotfiles'),
                lookupSsh,
                openCode(),
            ],
        },
    },
    {
        title: '--code --profile=P passes the profile to code',
        args: ['clone', 'jarvis', 'personal', REPO, '--code', '--profile=P'],
        setup: clientOnly,
        expect: {
            exitCode: 0,
            outputIncludes: ['in VS Code (profile: P)...'],
            calls: [
                cloneSsh,
                gitClone(REPO, 'dotfiles'),
                lookupSsh,
                openCode('--profile', 'P'),
            ],
        },
    },
    {
        title: '--code before the positionals',
        args: ['clone', 'jarvis', '--code', 'personal', REPO],
        setup: clientOnly,
        expect: {
            exitCode: 0,
            calls: [
                cloneSsh,
                gitClone(REPO, 'dotfiles'),
                lookupSsh,
                openCode(),
            ],
        },
    },
    {
        title: '--claude opens a Claude window in the clone',
        args: ['clone', 'jarvis', 'personal', REPO, '--claude'],
        setup: withClaude,
        expect: {
            exitCode: 0,
            outputIncludes: [
                '🚀 Launching Claude on jarvis [personal/dotfiles] via Mosh...',
            ],
            calls: [cloneSsh, gitClone(REPO, 'dotfiles'), ...claudeCalls],
        },
    },
    {
        title: '--code --claude opens VS Code first, then Claude',
        args: ['clone', 'jarvis', 'personal', REPO, '--code', '--claude'],
        setup: withClaude,
        expect: {
            exitCode: 0,
            outputMatches: [
                'Cloning [\\s\\S]*Opening jarvis \\[personal/dotfiles\\] in VS Code[\\s\\S]*Launching Claude on jarvis \\[personal/dotfiles\\]',
            ],
            calls: [
                cloneSsh,
                gitClone(REPO, 'dotfiles'),
                lookupSsh,
                openCode(),
                ...claudeCalls,
            ],
        },
    },
    {
        title: 'an existing clone is reused: no git call, still opened',
        args: ['clone', 'jarvis', 'personal', REPO, '--code'],
        setup: { remoteDirs: ['Code/personal/dotfiles/.git'] },
        expect: {
            exitCode: 0,
            outputIncludes: [
                '📁 Already cloned: <REMOTE_HOME>/Code/personal/dotfiles on jarvis',
            ],
            calls: [cloneSsh, lookupSsh, openCode()],
        },
    },
    {
        title: "a non-empty folder that isn't a repo: git's error and exit code, nothing opened",
        args: ['clone', 'jarvis', 'personal', REPO, '--code'],
        setup: { remoteDirs: ['Code/personal/dotfiles/src'] },
        expect: {
            exitCode: 128,
            outputIncludes: ['already exists'],
            calls: [cloneSsh, gitClone(REPO, 'dotfiles')],
        },
    },
    {
        title: 'a missing client folder fails on the host with no git call',
        args: ['clone', 'jarvis', 'personal', REPO, '--code'],
        setup: {},
        expect: {
            exitCode: 1,
            outputIncludes: [
                '⚠️ Folder <REMOTE_HOME>/Code/personal not found on jarvis',
            ],
            calls: [cloneSsh],
        },
    },
    {
        title: "a failed clone passes git's exit code through and opens nothing",
        args: ['clone', 'jarvis', 'personal', REPO, '--code', '--claude'],
        setup: { ...withClaude, env: { FAKE_GIT_FAIL: '1' } },
        expect: {
            exitCode: 128,
            outputIncludes: ['repository not found'],
            calls: [cloneSsh, gitClone(REPO, 'dotfiles')],
        },
    },
    {
        title: "a failed VS Code step passes its exit code through and Claude isn't launched",
        args: ['clone', 'jarvis', 'personal', REPO, '--code', '--claude'],
        setup: { ...withClaude, env: { FAKE_CODE_EXIT: '3' } },
        expect: {
            exitCode: 3,
            calls: [
                cloneSsh,
                gitClone(REPO, 'dotfiles'),
                lookupSsh,
                openCode(),
            ],
        },
    },
    {
        title: '--code with no code CLI: nothing is cloned',
        args: ['clone', 'jarvis', 'personal', REPO, '--code'],
        setup: { ...clientOnly, missing: ['code'] },
        expect: noCalls(
            "⚠️ The VS Code CLI (code) is not installed (Command Palette: Shell Command: Install 'code' command in PATH)",
        ),
    },
    {
        title: '--claude with no mosh: nothing is cloned',
        args: ['clone', 'jarvis', 'personal', REPO, '--claude'],
        setup: { ...withClaude, missing: ['mosh'] },
        expect: noCalls('⚠️ mosh is not installed (brew install mosh)'),
    },
    {
        title: 'too many arguments',
        args: ['clone', 'jarvis', 'personal', REPO, 'dots', 'x'],
        setup: clientOnly,
        expect: noCalls('Expected 3 or 4 arguments'),
    },
    {
        title: 'an unknown option',
        args: ['clone', 'jarvis', 'personal', REPO, '--open'],
        setup: clientOnly,
        expect: noCalls("⚠️ Unknown option '--open'"),
    },
    {
        title: '--code=x',
        args: ['clone', 'jarvis', 'personal', REPO, '--code=x'],
        setup: clientOnly,
        expect: noCalls('⚠️ --code takes no value'),
    },
    {
        title: '--profile without --code',
        args: ['clone', 'jarvis', 'personal', REPO, '--profile', 'P'],
        setup: clientOnly,
        expect: noCalls('⚠️ --profile needs --code'),
    },
    {
        title: 'an invalid client',
        args: ['clone', 'jarvis', 'bad$c', REPO],
        setup: clientOnly,
        expect: invalid('bad$c'),
    },
    {
        title: 'a URL with a space',
        args: ['clone', 'jarvis', 'personal', 'a b'],
        setup: clientOnly,
        expect: noCalls("⚠️ Invalid repository URL 'a b'"),
    },
    {
        title: 'a URL with no folder name',
        args: ['clone', 'jarvis', 'personal', 'https://github.com/'],
        setup: clientOnly,
        expect: noCalls(
            "⚠️ Can't work out a folder name from 'https://github.com/'; give one: rig clone <host> <client> <url> <name>",
        ),
    },
    {
        title: '--claude uses the config account override',
        args: ['clone', 'jarvis', 'sqdstudio', REPO, '--claude'],
        setup: {
            remoteDirs: ['Code/sqdstudio'],
            accounts: ['personal'],
            extraFakes: ['claude'],
            config: SQD_CONFIG,
        },
        expect: {
            exitCode: 0,
            outputIncludes: [
                `📦 Cloning ${REPO} into jarvis [sqdstudio/dotfiles]...`,
                '🚀 Launching Claude on jarvis [sqdstudio/dotfiles] (Claude account: personal) via Mosh...',
            ],
            calls: [
                cloneSsh,
                {
                    program: 'git',
                    args: [
                        'clone',
                        '--',
                        REPO,
                        '<REMOTE_HOME>/Code/sqdstudio/dotfiles',
                    ],
                },
                moshCall,
                {
                    program: 'tmux',
                    args: ['has-session', '-t', '=sqdstudio/dotfiles'],
                },
                {
                    program: 'tmux',
                    argsPrefix: [
                        'new-window',
                        '-t',
                        '=sqdstudio/dotfiles:',
                        '-n',
                        'claude',
                        '-c',
                        '<REMOTE_HOME>/Code/sqdstudio/dotfiles',
                        '-e',
                        'CLAUDE_CONFIG_DIR=<REMOTE_HOME>/.claude/accounts/personal',
                    ],
                },
                {
                    program: 'tmux',
                    args: ['attach-session', '-t', '=sqdstudio/dotfiles'],
                },
            ],
        },
    },
    {
        title: 'an invalid config: exit 1, nothing cloned',
        args: ['clone', 'jarvis', 'personal', REPO],
        setup: { ...clientOnly, config: BROKEN_CONFIG },
        expect: brokenConfig,
    },
];

// ---------------------------------------------------------------------------
// rig account
// ---------------------------------------------------------------------------

/** The ssh call for an account script on jarvis, compared exactly. */
const accountSsh = (
    script: string,
    values: string[],
    ...options: string[]
): CallExpect => ({
    program: 'ssh',
    args: [
        ...options,
        'jarvis',
        ['sh', '-c', ...[script, 'jarvis', ...values].map(shQuote)].join(' '),
    ],
});
const ACCOUNTS = '<REMOTE_HOME>/.claude/accounts';
const LOCAL_ACCOUNTS = '<LOCAL_HOME>/.claude/accounts';

export const accountCases: RunCase[] = [
    {
        title: 'list on a host: one ssh call, the accounts sorted, one per line',
        args: ['account', 'list', 'jarvis'],
        setup: {
            accounts: ['personal', 'google'],
            remoteDirs: [
                '.claude/accounts/.hidden',
                '.claude/accounts/bad name',
                '.claude/accounts/rig-accounts:',
            ],
            remoteFiles: ['.claude/accounts/notes.txt'],
        },
        expect: {
            exitCode: 0,
            outputMatches: ['^google\\npersonal\\n$'],
            calls: [accountSsh(ACCOUNT_LIST_SCRIPT, [], '-T')],
        },
    },
    {
        title: 'list on a host with no accounts says how to add one',
        args: ['account', 'list', 'jarvis'],
        setup: {},
        expect: {
            exitCode: 0,
            outputIncludes: [
                'No Claude accounts on jarvis. Add one with: rig account add jarvis <name>',
            ],
            calls: [accountSsh(ACCOUNT_LIST_SCRIPT, [], '-T')],
        },
    },
    {
        title: 'list on a host ignores a broken config.toml',
        args: ['account', 'list', 'jarvis'],
        setup: { accounts: ['personal'], config: BROKEN_CONFIG },
        expect: {
            exitCode: 0,
            outputIncludes: ['personal'],
            outputExcludes: ['config'],
            calls: [accountSsh(ACCOUNT_LIST_SCRIPT, [], '-T')],
        },
    },
    {
        title: 'add on a host creates the account folder',
        args: ['account', 'add', 'jarvis', 'google'],
        setup: { accounts: ['personal'] },
        expect: {
            exitCode: 0,
            outputIncludes: [
                'Added Claude account google on jarvis. Log in with: rig account login jarvis google',
            ],
            calls: [accountSsh(ACCOUNT_ADD_SCRIPT, ['google'], '-T')],
            paths: { exists: [`${ACCOUNTS}/google`, `${ACCOUNTS}/personal`] },
        },
    },
    {
        title: 'add on a host refuses an existing account',
        args: ['account', 'add', 'jarvis', 'personal'],
        setup: { accounts: ['personal'] },
        expect: {
            exitCode: 1,
            outputIncludes: [
                '⚠️ Claude account personal already exists on jarvis',
            ],
            outputExcludes: ['Added'],
            calls: [accountSsh(ACCOUNT_ADD_SCRIPT, ['personal'], '-T')],
        },
    },
    {
        title: 'delete --yes on a host removes the account and keeps the others',
        args: ['account', 'delete', 'jarvis', 'google', '--yes'],
        setup: { accounts: ['personal', 'google'] },
        expect: {
            exitCode: 0,
            outputIncludes: ['Deleted Claude account google on jarvis'],
            calls: [accountSsh(ACCOUNT_DELETE_SCRIPT, ['google'], '-T')],
            paths: {
                exists: [`${ACCOUNTS}/personal`],
                missing: [`${ACCOUNTS}/google`],
            },
        },
    },
    {
        title: 'delete on a host with no account fails with its path',
        args: ['account', 'delete', 'jarvis', 'google', '--yes'],
        setup: { accounts: ['personal'] },
        expect: {
            exitCode: 1,
            outputIncludes: [
                `⚠️ Claude account ${ACCOUNTS}/google not found on jarvis`,
            ],
            outputExcludes: ['Deleted'],
            calls: [accountSsh(ACCOUNT_DELETE_SCRIPT, ['google'], '-T')],
            paths: { exists: [`${ACCOUNTS}/personal`] },
        },
    },
    {
        title: "delete without --yes is refused when stdin isn't a terminal",
        args: ['account', 'delete', 'jarvis', 'google'],
        setup: { accounts: ['google'] },
        expect: {
            exitCode: 1,
            outputIncludes: [
                "⚠️ rig account delete needs --yes when stdin isn't a terminal",
            ],
            calls: [],
            paths: { exists: [`${ACCOUNTS}/google`] },
        },
    },
    {
        title: 'login on a host runs claude auth login with the account',
        args: ['account', 'login', 'jarvis', 'google'],
        setup: {
            accounts: ['google'],
            extraFakes: ['claude'],
            env: { FAKE_CLAUDE_RECORD_ENV: '1' },
        },
        expect: {
            exitCode: 0,
            outputIncludes: [
                '🔑 Logging in to Claude account google on jarvis...',
            ],
            calls: [
                accountSsh(
                    ACCOUNT_LOGIN_SCRIPT,
                    ['google'],
                    '-T',
                    '-o',
                    'LogLevel=ERROR',
                ),
                {
                    program: 'claude',
                    args: [
                        `CLAUDE_CONFIG_DIR=${ACCOUNTS}/google`,
                        'auth',
                        'login',
                    ],
                },
            ],
        },
    },
    {
        title: 'login on a host with no account starts no claude',
        args: ['account', 'login', 'jarvis', 'google'],
        setup: { extraFakes: ['claude'] },
        expect: {
            exitCode: 1,
            outputIncludes: [
                `⚠️ Claude account ${ACCOUNTS}/google not found on jarvis`,
            ],
            outputExcludes: ['Logging in'],
            calls: [
                accountSsh(
                    ACCOUNT_LOGIN_SCRIPT,
                    ['google'],
                    '-T',
                    '-o',
                    'LogLevel=ERROR',
                ),
            ],
        },
    },
    {
        title: 'list on this machine uses no ssh',
        args: ['account', 'list'],
        setup: {
            localDirs: ['.claude/accounts/work', '.claude/accounts/home'],
            accounts: ['remote-only'],
        },
        expect: {
            exitCode: 0,
            outputMatches: ['^home\\nwork\\n$'],
            calls: [],
        },
    },
    {
        title: 'list on this machine with no accounts says how to add one',
        args: ['account', 'list'],
        setup: {},
        expect: {
            exitCode: 0,
            outputIncludes: [
                'No Claude accounts on this machine. Add one with: rig account add <name>',
            ],
            calls: [],
        },
    },
    {
        title: 'add on this machine creates the folder there, not on the host',
        args: ['account', 'add', 'google'],
        setup: {},
        expect: {
            exitCode: 0,
            outputIncludes: [
                'Added Claude account google on this machine. Log in with: rig account login google',
            ],
            calls: [],
            paths: {
                exists: [`${LOCAL_ACCOUNTS}/google`],
                missing: [`${ACCOUNTS}/google`],
            },
        },
    },
    {
        title: 'delete --yes on this machine removes the folder there only',
        args: ['account', 'delete', 'google', '--yes'],
        setup: {
            localDirs: ['.claude/accounts/google/sub'],
            accounts: ['google'],
        },
        expect: {
            exitCode: 0,
            outputIncludes: ['Deleted Claude account google on this machine'],
            calls: [],
            paths: {
                missing: [`${LOCAL_ACCOUNTS}/google`],
                exists: [`${ACCOUNTS}/google`, LOCAL_ACCOUNTS],
            },
        },
    },
    {
        title: 'an invalid name is refused before anything starts',
        args: ['account', 'delete', 'jarvis', '..', '--yes'],
        setup: { accounts: ['google'] },
        expect: {
            ...invalid('..'),
            paths: { exists: [`${ACCOUNTS}/google`] },
        },
    },
    {
        title: 'a name starting with . is refused before anything starts',
        args: ['account', 'add', 'jarvis', '.hidden'],
        setup: { accounts: ['google'] },
        expect: {
            exitCode: 1,
            outputIncludes: [
                "⚠️ Invalid account name '.hidden' (can't start with .)",
            ],
            calls: [],
            paths: { missing: [`${ACCOUNTS}/.hidden`] },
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

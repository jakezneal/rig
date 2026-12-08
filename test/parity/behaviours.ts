export interface Behaviour {
    id: string;
    title: string;
    /** True when no automated case is required (the behaviour can only be checked by hand). */
    manual: boolean;
    /** Steps for the part that can't be automated. */
    manualSteps?: string;
}

const ENTER_PAUSE =
    "Connect with a repo that doesn't exist (for example `jarvis personal nope`). Check the message stays on screen until you press Enter. `read` only shows its prompt in an interactive shell, so the harness can't see it.";

export const behaviours: Behaviour[] = [
    {
        id: 'J1',
        title: 'Options can go anywhere; `--opt value` and `--opt=value` both work; the last one given wins',
        manual: false,
    },
    {
        id: 'J2',
        title: 'Usage and exit 1 for an unknown option, a missing option value at the end, or other than 1 or 2 positionals',
        manual: false,
    },
    {
        id: 'J3',
        title: '`--profile` without `--code` is an error',
        manual: false,
    },
    { id: 'J4', title: 'An empty `--profile` is an error', manual: false },
    { id: 'J5', title: '`--session` with `--code` is an error', manual: false },
    { id: 'J6', title: 'An empty `--session` is an error', manual: false },
    {
        id: 'J7',
        title: 'One trailing `/` is stripped; each part must match `^[A-Za-z0-9_.-]+$` and not be `.` or `..`',
        manual: false,
    },
    {
        id: 'J8',
        title: '`--code` checks the `code` CLI exists, then runs `code --remote ssh-remote+<host> [--profile P] <dir>`',
        manual: false,
    },
    { id: 'J9', title: 'Fails if `mosh` is missing', manual: false },
    {
        id: 'J10',
        title: 'Session key `client[/repo][-name]` and the Connecting message',
        manual: false,
    },
    {
        id: 'J11',
        title: 'The mosh call with the `--server` PATH fix and the remote attach command',
        manual: false,
    },
    {
        id: 'J12',
        title: 'A missing remote folder gives an error, an Enter pause and exit 1',
        manual: false,
        manualSteps: ENTER_PAUSE,
    },
    {
        id: 'J13',
        title: 'A missing Claude account folder is handled the same way (folder is checked first)',
        manual: false,
        manualSteps: ENTER_PAUSE,
    },
    {
        id: 'J14',
        title: '`.` becomes `_` in the tmux session name',
        manual: false,
    },
    {
        id: 'J15',
        title: 'The start folder comes from the state file, if it holds a folder that exists',
        manual: false,
    },
    {
        id: 'J16',
        title: '`exec tmux new-session -A -s ... -c ... -e CLAUDE_CONFIG_DIR=... -e JARVIS_SESSION=...`',
        manual: false,
    },
    {
        id: 'J17',
        title: 'chpwd, preexec and zshexit hooks save `$PWD`, skipping subshells',
        manual: false,
        manualSteps:
            "preexec (the pane you last ran a command in wins) has no automated case: in two panes of one session, run a command in one, then the other, and check the state file holds the second pane's folder.",
    },
    {
        id: 'J18',
        title: 'An option and its value glued together are accepted (`--sessionroles`)',
        manual: false,
    },
    {
        id: 'J19',
        title: '`--session --code` takes `--code` as the session name',
        manual: false,
    },
    {
        id: 'J20',
        title: 'Session names can collide (`-name` against a repo called `repo-name`; `.` against `_`)',
        manual: false,
    },
    {
        id: 'J21',
        title: 'The `--code` path is built from the local home',
        manual: false,
    },
];

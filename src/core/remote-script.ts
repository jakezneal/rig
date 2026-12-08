import type { Target } from './target.ts';

/** The tmux session's environment variable that the shell hook reads. */
export const SESSION_VAR = 'RIG_SESSION';
/** The folder under the state home where the hook saves each session's folder. */
export const STATE_FOLDER = 'rig';

export const MOSH_SERVER_OPTION =
    '--server=env PATH=/usr/local/bin:/opt/homebrew/bin:$PATH mosh-server';

/** The start shared by ATTACH_SCRIPT and CLAUDE_SCRIPT: names, checks and the remembered folder. */
const PROLOGUE = [
    'root="$HOME/$1"; account="$HOME/.claude/accounts/$2"; session=$3',
    `state="\${XDG_STATE_HOME:-$HOME/.local/state}/${STATE_FOLDER}/$4"`,
    'fail() { printf "%s\\n" "⚠️ $1" >&2; printf "Press Enter to close..." >&2; read -r _ || :; exit 1; }',
    '[ -d "$root" ] || fail "Folder $root not found on $0"',
    '[ -d "$account" ] || fail "Claude account $account not found on $0"',
    'command -v tmux >/dev/null 2>&1 || fail "tmux not found on $0"',
    'dir=$root',
    'if [ -r "$state" ]; then saved=$(cat "$state"); if [ -n "$saved" ] && [ -d "$saved" ]; then dir=$saved; fi; fi',
];

/**
 * POSIX sh, run on the host as `sh -c <script> <host> <dir> <account> <session> <stateName>`.
 * A constant: values arrive as positional arguments and are never part of the script text.
 * It must contain no single quote or backslash.
 */
export const ATTACH_SCRIPT = [
    ...PROLOGUE,
    `exec tmux new-session -A -s "$session" -c "$dir" -e "CLAUDE_CONFIG_DIR=$account" -e "${SESSION_VAR}=$session"`,
].join('\n');

/**
 * Like ATTACH_SCRIPT, with the same arguments, but it opens a new `claude` window in the
 * session (creating the session first if needed) and then attaches. `claude` is found on the
 * host's PATH plus `~/.local/bin`, and tmux gets its absolute path. A path with spaces would
 * break, because tmux runs a one-argument window command through the shell. `-t =<name>`
 * matches the session name exactly; without `=` tmux matches by prefix.
 */
export const CLAUDE_SCRIPT = [
    ...PROLOGUE,
    'PATH="$PATH:$HOME/.local/bin"',
    'claude=$(command -v claude) || fail "claude not found on $0"',
    `tmux has-session -t "=$session" 2>/dev/null || tmux new-session -d -s "$session" -c "$dir" -e "CLAUDE_CONFIG_DIR=$account" -e "${SESSION_VAR}=$session" || fail "Could not start tmux session $session on $0"`,
    `tmux new-window -t "=$session:" -n claude -c "$root" -e "CLAUDE_CONFIG_DIR=$account" -e "${SESSION_VAR}=$session" "$claude" || fail "Could not open a Claude window on $0"`,
    'exec tmux attach-session -t "=$session"',
].join('\n');

/**
 * POSIX sh, run on the host by ssh as `sh -c <script> <host> <dir>`. Prints the project
 * folder's absolute path, or fails if it doesn't exist. One line with no single quote or
 * double backslash, so it survives any login shell's parsing once quoted with shQuote.
 */
export const FOLDER_SCRIPT =
    'dir="$HOME/$1"; if [ -d "$dir" ]; then printf "%s\\n" "$dir"; else printf "%s\\n" "⚠️ Folder $dir not found on $0" >&2; exit 1; fi';

/** Single-quotes a value for a POSIX shell, writing any `'` as `'\''`. */
export const shQuote = (s: string): string => `'${s.replaceAll("'", "'\\''")}'`;

/**
 * The ssh argument list (without the program) that prints the folder's absolute path on the
 * host. ssh joins the remote command's words with spaces, so it is sent as one quoted string.
 * A `RemoteCommand` in the user's ssh config for the host makes this fail; rig passes the error
 * and exit code through.
 */
export const sshFolderArgs = (host: string, dir: string): string[] => [
    '-T',
    host,
    `sh -c ${shQuote(FOLDER_SCRIPT)} ${shQuote(host)} ${shQuote(dir)}`,
];

/**
 * The mosh argument list (without the program). A bare host gives a plain mosh session; a
 * target runs `script` (ATTACH_SCRIPT unless given) with the target's values as arguments.
 */
export const moshArgs = (
    host: string,
    target?: Target,
    script: string = ATTACH_SCRIPT,
): string[] =>
    target === undefined
        ? [MOSH_SERVER_OPTION, host]
        : [
              MOSH_SERVER_OPTION,
              host,
              '--',
              'sh',
              '-c',
              script,
              host,
              target.dir,
              target.account,
              target.tmuxSession,
              target.stateName,
          ];

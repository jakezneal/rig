import type { Target } from './target.ts';

/** The tmux session's environment variable that the shell hook reads. */
export const SESSION_VAR = 'RIG_SESSION';
/** The folder under the state home where the hook saves each session's folder. */
export const STATE_FOLDER = 'rig';

export const MOSH_SERVER_OPTION =
    '--server=env PATH=/usr/local/bin:/opt/homebrew/bin:$PATH mosh-server';

/**
 * POSIX sh, run on the host as `sh -c <script> <host> <dir> <account> <session> <stateName>`.
 * A constant: values arrive as positional arguments and are never part of the script text.
 * It must contain no single quote or backslash.
 */
export const ATTACH_SCRIPT = [
    'root="$HOME/$1"; account="$HOME/.claude/accounts/$2"; session=$3',
    `state="\${XDG_STATE_HOME:-$HOME/.local/state}/${STATE_FOLDER}/$4"`,
    'fail() { printf "%s\\n" "⚠️ $1" >&2; printf "Press Enter to close..." >&2; read -r _ || :; exit 1; }',
    '[ -d "$root" ] || fail "Folder $root not found on $0"',
    '[ -d "$account" ] || fail "Claude account $account not found on $0"',
    'command -v tmux >/dev/null 2>&1 || fail "tmux not found on $0"',
    'dir=$root',
    'if [ -r "$state" ]; then saved=$(cat "$state"); if [ -n "$saved" ] && [ -d "$saved" ]; then dir=$saved; fi; fi',
    `exec tmux new-session -A -s "$session" -c "$dir" -e "CLAUDE_CONFIG_DIR=$account" -e "${SESSION_VAR}=$session"`,
].join('\n');

/** The mosh argument list (without the program). A bare host gives a plain mosh session. */
export const moshArgs = (host: string, target?: Target): string[] =>
    target === undefined
        ? [MOSH_SERVER_OPTION, host]
        : [
              MOSH_SERVER_OPTION,
              host,
              '--',
              'sh',
              '-c',
              ATTACH_SCRIPT,
              host,
              target.dir,
              target.account,
              target.tmuxSession,
              target.stateName,
          ];

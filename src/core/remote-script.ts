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

/**
 * POSIX sh, run on the host by ssh as `sh -c <script> <host> <clientDir> <dir> <url>`. Fails if
 * the client folder is missing, skips the clone if `<dir>/.git` exists, and otherwise runs
 * `git clone`, whose exit code passes through. The Homebrew folders are appended to PATH, not
 * prepended, so git-lfs and credential helpers are found without putting them ahead of the
 * host's own PATH. One line with no single quote or double backslash, like FOLDER_SCRIPT.
 */
export const CLONE_SCRIPT =
    'root="$HOME/$1"; dir="$HOME/$2"; PATH="$PATH:/usr/local/bin:/opt/homebrew/bin"; if [ ! -d "$root" ]; then printf "%s\\n" "⚠️ Folder $root not found on $0" >&2; exit 1; fi; if [ -e "$dir/.git" ]; then printf "%s\\n" "📁 Already cloned: $dir on $0"; exit 0; fi; exec git clone -- "$3" "$dir"';

/** What `$0` is when an account script runs on this machine rather than on a host. */
export const THIS_MACHINE = 'this machine';

/** Marks where the list starts in ssh's output; the `/` means no folder name can match it. */
export const ACCOUNT_LIST_MARKER = 'rig/accounts';

const ACCOUNT_PREFIX =
    'fail() { printf "%s\\n" "⚠️ $1" >&2; exit 1; }; [ -n "$HOME" ] || fail "HOME is not set on $0"; dir="$HOME/.claude/accounts"';

/**
 * Checked here as well as by rig, because `delete` removes this path: an empty name, `.` or
 * `..` would point at the accounts folder or above it. Any leading `.` is refused, because list
 * leaves dot folders out.
 */
const ACCOUNT_NAME =
    'account="$dir/$1"; case "$1" in ""|.*|-*|*/*) fail "Invalid account name $1 on $0";; esac';

/**
 * POSIX sh, run as `sh -c <script> <place>`, where `<place>` is the host or THIS_MACHINE. Prints
 * ACCOUNT_LIST_MARKER, then each folder (or link to one) in ~/.claude/accounts. Like the other
 * account scripts, it is one line with no single quote, double backslash or `!` (which csh and
 * tcsh expand even inside single quotes), so it survives any login shell once quoted.
 */
export const ACCOUNT_LIST_SCRIPT = `${ACCOUNT_PREFIX}; printf "%s\\n" "${ACCOUNT_LIST_MARKER}"; [ -d "$dir" ] || exit 0; for p in "$dir"/*; do if [ -d "$p" ]; then printf "%s\\n" "\${p##*/}"; fi; done`;

/**
 * `sh -c <script> <place> <name>`: creates ~/.claude/accounts/<name>, and any missing parent,
 * with mode 700. Fails if anything, even a broken link, is already at that path.
 */
export const ACCOUNT_ADD_SCRIPT = `${ACCOUNT_PREFIX}; ${ACCOUNT_NAME}; if [ -e "$account" ] || [ -L "$account" ]; then fail "Claude account $1 already exists on $0"; fi; umask 077; mkdir -p -- "$dir" && mkdir -- "$account"`;

/**
 * `sh -c <script> <place> <name>`: removes ~/.claude/accounts/<name> and everything in it. A
 * link is removed without following it, so a linked account's target is kept.
 */
export const ACCOUNT_DELETE_SCRIPT = `${ACCOUNT_PREFIX}; ${ACCOUNT_NAME}; if [ -L "$account" ]; then rm -f -- "$account"; elif [ -d "$account" ]; then rm -rf -- "$account"; else fail "Claude account $account not found on $0"; fi`;

/**
 * `sh -c <script> <place> <name>`: runs `claude auth login` with CLAUDE_CONFIG_DIR set to the
 * account, and claude's exit code passes through. The usual install folders are appended to
 * PATH, never prepended, so the host's own PATH wins. The banner is printed here, once the
 * account and claude are found, so a failed check never shows it.
 */
export const ACCOUNT_LOGIN_SCRIPT = `${ACCOUNT_PREFIX}; ${ACCOUNT_NAME}; if [ -d "$account" ]; then :; else fail "Claude account $account not found on $0"; fi; PATH="$PATH:$HOME/.local/bin:/usr/local/bin:/opt/homebrew/bin"; claude=$(command -v claude) || fail "claude not found on $0"; printf "%s\\n" "🔑 Logging in to Claude account $1 on $0..."; CLAUDE_CONFIG_DIR="$account" exec "$claude" auth login`;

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
 * The ssh argument list (without the program) that clones `url` into `dir` on the host. With a
 * terminal (`tty`), ssh gets `-t` so git's progress and any passphrase or host-key prompt work.
 * `LogLevel=ERROR` hides ssh's informational lines, such as "Connection to … closed.", but
 * still shows its errors.
 */
export const sshCloneArgs = (
    host: string,
    clientDir: string,
    dir: string,
    url: string,
    tty: boolean,
): string[] => [
    tty ? '-t' : '-T',
    '-o',
    'LogLevel=ERROR',
    host,
    `sh -c ${shQuote(CLONE_SCRIPT)} ${shQuote(host)} ${shQuote(clientDir)} ${shQuote(dir)} ${shQuote(url)}`,
];

/**
 * The ssh argument list (without the program) that runs an account script on the host. With
 * `tty` given, the script is interactive (login): ssh gets `-t` with a terminal and `-T`
 * without, and `LogLevel=ERROR` hides "Connection to … closed." but still shows errors.
 */
export const sshAccountArgs = (
    host: string,
    script: string,
    values: readonly string[],
    tty?: boolean,
): string[] => [
    ...(tty === undefined
        ? ['-T']
        : [tty ? '-t' : '-T', '-o', 'LogLevel=ERROR']),
    host,
    ['sh', '-c', ...[script, host, ...values].map(shQuote)].join(' '),
];

/** The command that runs an account script on this machine, with THIS_MACHINE as `$0`. */
export const localAccountArgs = (
    script: string,
    values: readonly string[],
): string[] => ['/bin/sh', '-c', script, THIS_MACHINE, ...values];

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

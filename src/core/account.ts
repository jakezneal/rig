import { parseArgv } from './argv.ts';
import { findProgram, runCapture, runInherit } from './exec.ts';
import { invalidNameMessage, isValidHost, isValidName } from './names.ts';
import {
    ACCOUNT_ADD_SCRIPT,
    ACCOUNT_DELETE_SCRIPT,
    ACCOUNT_LIST_MARKER,
    ACCOUNT_LIST_SCRIPT,
    ACCOUNT_LOGIN_SCRIPT,
    localAccountArgs,
    sshAccountArgs,
    THIS_MACHINE,
} from './remote-script.ts';

export const AccountCommand = {
    list: 'list',
    add: 'add',
    login: 'login',
    delete: 'delete',
} as const;
export type AccountCommandType =
    (typeof AccountCommand)[keyof typeof AccountCommand];

export const ACCOUNT_USAGE = {
    list: 'Usage: rig account list [host]',
    add: 'Usage: rig account add [host] <name>',
    login: 'Usage: rig account login [host] <name>',
    delete: 'Usage: rig account delete [host] <name> [--yes]',
} as const satisfies Record<AccountCommandType, string>;

const SCRIPTS = {
    list: ACCOUNT_LIST_SCRIPT,
    add: ACCOUNT_ADD_SCRIPT,
    login: ACCOUNT_LOGIN_SCRIPT,
    delete: ACCOUNT_DELETE_SCRIPT,
} as const satisfies Record<AccountCommandType, string>;

export type AccountPlan =
    | { ok: false; message: string; usage: boolean }
    | {
          ok: true;
          /** Left out for this machine. */
          host?: string;
          /** Left out for list. */
          name?: string;
          yes: boolean;
          /** The host, or "this machine", as every message names it. */
          where: string;
      };

/**
 * Checks the arguments. The host is optional and comes first, so the number of positionals
 * decides between this machine and a host. Pure: reads and starts nothing.
 */
export const planAccountArgs = (
    kind: AccountCommandType,
    rawArgs: readonly string[],
): AccountPlan => {
    const parsed = parseArgv(rawArgs, [], kind === 'delete' ? ['yes'] : []);
    if ('error' in parsed) {
        return { ok: false, message: parsed.error, usage: true };
    }
    const { positionals } = parsed;
    const takesName = kind !== 'list';
    const most = takesName ? 2 : 1;
    if (positionals.length > most || (takesName && positionals.length < 1)) {
        return {
            ok: false,
            message: takesName
                ? 'Expected 1 or 2 arguments: [host] <name>'
                : 'Expected 0 or 1 arguments: [host]',
            usage: true,
        };
    }
    const host = positionals.length === most ? positionals[0] : undefined;
    const name = takesName ? positionals.at(-1) : undefined;
    if (host !== undefined && !isValidHost(host)) {
        return { ok: false, message: `Invalid host '${host}'`, usage: false };
    }
    if (name !== undefined && !isValidName(name)) {
        return { ok: false, message: invalidNameMessage(name), usage: false };
    }
    if (name?.startsWith('.') === true) {
        return {
            ok: false,
            message: `Invalid account name '${name}' (can't start with .)`,
            usage: false,
        };
    }
    return {
        ok: true,
        ...(host === undefined ? {} : { host }),
        ...(name === undefined ? {} : { name }),
        yes: parsed.flags.includes('yes'),
        where: host ?? THIS_MACHINE,
    };
};

export type AccountList =
    { ok: true; names: string[] } | { ok: false; message: string };

/**
 * The account names from the list script's stdout: the lines after the last marker, so login
 * noise before it is ignored, keeping only names rig accepts, sorted.
 */
export const parseAccountList = (
    stdout: string,
    where: string,
): AccountList => {
    const lines = stdout.split('\n');
    const marker = lines.lastIndexOf(ACCOUNT_LIST_MARKER);
    if (marker === -1) {
        return { ok: false, message: `Unexpected reply from ${where}` };
    }
    return {
        ok: true,
        names: lines
            .slice(marker + 1)
            .filter((name) => isValidName(name) && !name.startsWith('.'))
            .sort(),
    };
};

export type AccountDeps = {
    out: (text: string) => void;
    err: (text: string) => void;
    stdinIsTTY: boolean;
    /** Shows the question and reads one line; null at end of input. */
    ask: (question: string) => string | null;
    findProgram: (name: string) => string | null;
    runCapture: (
        cmd: string[],
    ) => Promise<{ exitCode: number; stdout: string }>;
    runInherit: (cmd: string[]) => Promise<number>;
};

/** The deps for a real run: this process's terminal and programs. */
export const processAccountDeps = (): AccountDeps => ({
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
    stdinIsTTY: process.stdin.isTTY === true,
    // Bun's prompt() reads a line from stdin, and adds a space after the message itself
    // oxlint-disable-next-line no-alert -- not a browser dialog in Bun
    ask: (question) => prompt(question.trimEnd()),
    findProgram,
    runCapture,
    runInherit,
});

const deletePrompt = (name: string, where: string): string =>
    `Type ${name} to delete the Claude account ${name} on ${where}. This removes its login and settings and can't be undone: `;

/** The host and a space, or nothing for this machine, as typed in a follow-up command. */
const hostWords = (host?: string): string =>
    host === undefined ? '' : `${host} `;

/**
 * `rig account <kind>`: checks the arguments, then runs the account script on the host over
 * ssh, or on this machine with /bin/sh. login gets the terminal; the others capture stdout, so
 * login noise from the host's shell is hidden. On a non-zero exit rig adds nothing, because the
 * script or ssh has already said why. Returns the exit code.
 */
export const runAccount = async (
    kind: AccountCommandType,
    rawArgs: readonly string[],
    deps: AccountDeps,
): Promise<number> => {
    const plan = planAccountArgs(kind, rawArgs);
    if (!plan.ok) {
        deps.err(`⚠️ ${plan.message}\n`);
        if (plan.usage) {
            deps.err(`${ACCOUNT_USAGE[kind]}\n`);
        }
        return 1;
    }
    const { host, where } = plan;
    const name = plan.name ?? '';
    const confirm = kind === 'delete' && !plan.yes;
    if (confirm && !deps.stdinIsTTY) {
        deps.err(
            "⚠️ rig account delete needs --yes when stdin isn't a terminal\n",
        );
        return 1;
    }
    let remote: { host: string; ssh: string } | null = null;
    if (host !== undefined) {
        const ssh = deps.findProgram('ssh');
        if (ssh === null) {
            deps.err('⚠️ ssh is not installed\n');
            return 1;
        }
        remote = { host, ssh };
    }
    if (confirm) {
        const answer = deps.ask(deletePrompt(name, where));
        if (answer !== name) {
            if (answer === null) {
                // End of input leaves the cursor on the prompt line
                deps.out('\n');
            }
            deps.err('Cancelled. Nothing was deleted.\n');
            return 1;
        }
    }
    const values = plan.name === undefined ? [] : [plan.name];
    const tty = kind === 'login' ? deps.stdinIsTTY : undefined;
    const cmd =
        remote === null
            ? localAccountArgs(SCRIPTS[kind], values)
            : [
                  remote.ssh,
                  ...sshAccountArgs(remote.host, SCRIPTS[kind], values, tty),
              ];

    if (kind === 'login') {
        return deps.runInherit(cmd);
    }
    const { exitCode, stdout } = await deps.runCapture(cmd);
    if (exitCode !== 0) {
        return exitCode;
    }
    if (kind === 'add') {
        deps.out(
            `Added Claude account ${name} on ${where}. Log in with: rig account login ${hostWords(host)}${name}\n`,
        );
    } else if (kind === 'delete') {
        deps.out(`Deleted Claude account ${name} on ${where}\n`);
    } else {
        const list = parseAccountList(stdout, where);
        if (!list.ok) {
            deps.err(`⚠️ ${list.message}\n`);
            return 1;
        }
        deps.out(
            list.names.length === 0
                ? `No Claude accounts on ${where}. Add one with: rig account add ${hostWords(host)}<name>\n`
                : `${list.names.join('\n')}\n`,
        );
    }
    return 0;
};

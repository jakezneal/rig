import { parseArgv } from './argv.ts';
import {
    HostFileError,
    hostPaths,
    readMainConfig,
    readRigConf,
    writeRigConf,
} from './host-file.ts';
import { isValidHostAlias, isValidHostName, isValidName } from './names.ts';
import {
    addHost,
    deleteHost,
    findInclude,
    formatHostTable,
    IncludeStatus,
    listHosts,
    RIG_CONF_DISPLAY,
    sanitize,
    updateHost,
    type EditResult,
    type HostField,
    type HostValues,
} from './ssh-config.ts';

export const HostCommand = {
    add: 'add',
    update: 'update',
    delete: 'delete',
    list: 'list',
} as const;
export type HostCommandType = (typeof HostCommand)[keyof typeof HostCommand];

const OPTIONS_USAGE =
    '[--hostname <address>] [--user <user>] [--port <port>] [--identity-file <path>]';

export const HOST_USAGE = {
    add: `Usage: rig host add <name> ${OPTIONS_USAGE}`,
    update: `Usage: rig host update <name> ${OPTIONS_USAGE}`,
    delete: 'Usage: rig host delete <name>',
    list: 'Usage: rig host list',
} as const satisfies Record<HostCommandType, string>;

const EMPTY_LIST =
    'No hosts yet. Add one with: rig host add <name> --hostname <address>';
const INCLUDE_MISSING = `ssh won't see rig's hosts until ~/.ssh/config includes them. Add this line above the first Host or Match line in ~/.ssh/config:\n    Include config.d/rig.conf`;
const INCLUDE_MISPLACED =
    "The Include for rig's hosts in ~/.ssh/config comes after a Host or Match line, so ssh applies it only to that block. Move it above the first Host or Match line.";

const PORT = /^[1-9][0-9]{0,4}$/;
const IDENTITY_FILE = /^(~\/|\/)[A-Za-z0-9_.+/-]+$/;

type Option = {
    flag: string;
    field: HostField;
    valid: (value: string) => boolean;
    hint: string;
};

/**
 * Every value rig writes passes one of these allowlists, so no value can carry whitespace,
 * quotes, `#`, `=`, `%` or `$` into rig.conf, where ssh would read them as new lines, comments
 * or expansions.
 */
const OPTIONS: readonly Option[] = [
    {
        flag: 'hostname',
        field: 'hostname',
        valid: isValidHostName,
        hint: '(use a host name or IP address: letters, numbers, ., -, _ and :)',
    },
    {
        flag: 'user',
        field: 'user',
        valid: isValidName,
        hint: '(use letters, numbers, ., - and _, not starting with -)',
    },
    {
        flag: 'port',
        field: 'port',
        valid: (value) => PORT.test(value) && Number(value) <= 65_535,
        hint: '(use a number from 1 to 65535)',
    },
    {
        flag: 'identity-file',
        field: 'identityFile',
        valid: (value) => IDENTITY_FILE.test(value),
        hint: '(use ~/… or an absolute path with letters, numbers, ., -, _, + and /)',
    },
];

export type HostPlan =
    | { ok: true; name: string; values: HostValues }
    | { ok: false; message: string; usage: boolean };

/** Checks the arguments and every value. Pure: reads and writes nothing. */
export const planHostArgs = (
    kind: HostCommandType,
    rawArgs: readonly string[],
): HostPlan => {
    const takesOptions = kind === 'add' || kind === 'update';
    const parsed = parseArgv(
        rawArgs,
        takesOptions ? OPTIONS.map((option) => option.flag) : [],
    );
    if ('error' in parsed) {
        return { ok: false, message: parsed.error, usage: true };
    }
    if (kind === 'list') {
        return parsed.positionals.length > 0
            ? { ok: false, message: 'Expected no arguments', usage: true }
            : { ok: true, name: '', values: {} };
    }
    const [name, ...extra] = parsed.positionals;
    if (name === undefined || extra.length > 0) {
        return {
            ok: false,
            message: 'Expected 1 argument: <name>',
            usage: true,
        };
    }
    if (takesOptions && Object.keys(parsed.options).length === 0) {
        return {
            ok: false,
            message: `rig host ${kind} needs at least one of --hostname, --user, --port, --identity-file`,
            usage: true,
        };
    }
    if (!isValidHostAlias(name)) {
        return {
            ok: false,
            message: `Invalid host name '${sanitize(name)}' (use letters, numbers, ., - and _, not starting with - or .)`,
            usage: false,
        };
    }
    const values: HostValues = {};
    for (const option of OPTIONS) {
        const value = parsed.options[option.flag];
        if (value === undefined) {
            continue;
        }
        if (!option.valid(value)) {
            return {
                ok: false,
                message: `Invalid --${option.flag} '${sanitize(value)}' ${option.hint}`,
                usage: false,
            };
        }
        values[option.field] = value;
    }
    return { ok: true, name, values };
};

export type HostDeps = {
    /** The home folder; every path rig reads or writes is under its `.ssh`. */
    home: string;
    out: (text: string) => void;
    err: (text: string) => void;
};

const SUCCESS = {
    add: (name: string) => `Added host ${name} to ${RIG_CONF_DISPLAY}`,
    update: (name: string) => `Updated host ${name} in ${RIG_CONF_DISPLAY}`,
    delete: (name: string) => `Deleted host ${name} from ${RIG_CONF_DISPLAY}`,
} as const;

const edit = (
    kind: 'add' | 'update' | 'delete',
    text: string | null,
    plan: { name: string; values: HostValues },
): EditResult => {
    if (kind === 'add') {
        return addHost(text, plan.name, plan.values);
    }
    // A missing file has no blocks, so both report the host as not found
    return kind === 'update'
        ? updateHost(text ?? '', plan.name, plan.values)
        : deleteHost(text ?? '', plan.name);
};

const warnAboutInclude = async (deps: HostDeps): Promise<void> => {
    const paths = hostPaths(deps.home);
    let text: string | null;
    try {
        text = await readMainConfig(paths.mainConfig);
    } catch {
        // An unreadable ~/.ssh/config is ssh's problem to report; the warning is only advice
        return;
    }
    const status =
        text === null
            ? IncludeStatus.missing
            : findInclude(text, deps.home, paths.confFile);
    if (status === IncludeStatus.missing) {
        deps.err(`⚠️ ${INCLUDE_MISSING}\n`);
    } else if (status === IncludeStatus.misplaced) {
        deps.err(`⚠️ ${INCLUDE_MISPLACED}\n`);
    }
};

/**
 * `rig host <kind>`: checks the arguments, then reads, edits and atomically rewrites
 * `~/.ssh/config.d/rig.conf`. Never writes `~/.ssh/config`. Returns the exit code.
 */
export const runHost = async (
    kind: HostCommandType,
    rawArgs: readonly string[],
    deps: HostDeps,
): Promise<number> => {
    const plan = planHostArgs(kind, rawArgs);
    if (!plan.ok) {
        deps.err(`⚠️ ${plan.message}\n`);
        if (plan.usage) {
            deps.err(`${HOST_USAGE[kind]}\n`);
        }
        return 1;
    }
    const paths = hostPaths(deps.home);
    try {
        const text = await readRigConf(paths.confFile);
        if (kind === 'list') {
            const result = listHosts(text ?? '');
            if (!result.ok) {
                deps.err(`⚠️ ${result.message}\n`);
                return 1;
            }
            deps.out(
                result.rows.length === 0
                    ? `${EMPTY_LIST}\n`
                    : formatHostTable(result.rows),
            );
        } else {
            const result = edit(kind, text, plan);
            if (!result.ok) {
                deps.err(`⚠️ ${result.message}\n`);
                return 1;
            }
            writeRigConf(paths, result.text);
            deps.out(`${SUCCESS[kind](result.name)}\n`);
        }
    } catch (error) {
        if (error instanceof HostFileError) {
            deps.err(`⚠️ ${error.message}\n`);
            return 1;
        }
        throw error;
    }
    await warnAboutInclude(deps);
    return 0;
};

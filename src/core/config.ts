import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { invalidNameMessage, isValidName } from './names.ts';

export interface ClientConfig {
    account?: string;
}

export interface Config {
    clients: ReadonlyMap<string, ClientConfig>;
}

export const EMPTY_CONFIG: Config = { clients: new Map() };

interface ConfigLocation {
    home: string;
    xdgConfigHome?: string;
}

/** `$XDG_CONFIG_HOME/rig/config.toml`, or `~/.config/rig/config.toml` when it isn't an absolute path. */
export const configPath = ({ home, xdgConfigHome }: ConfigLocation): string =>
    join(
        xdgConfigHome !== undefined && isAbsolute(xdgConfigHome)
            ? xdgConfigHome
            : join(home, '.config'),
        'rig/config.toml',
    );

type Table = Record<string, unknown>;

// Bun parses TOML dates as Temporal objects, which must not count as tables
const isTable = (value: unknown): value is Table => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false;
    }
    const proto: unknown = Object.getPrototypeOf(value);
    return proto === Object.prototype || proto === null;
};

const parseClient = (
    name: string,
    value: unknown,
): ClientConfig | { error: string } => {
    const key = `clients.${name}`;
    if (!isValidName(name)) {
        return { error: `'${key}': ${invalidNameMessage(name)}` };
    }
    if (!isTable(value)) {
        return { error: `'${key}' must be a table` };
    }
    const client: ClientConfig = {};
    for (const [field, fieldValue] of Object.entries(value)) {
        if (field !== 'account') {
            return { error: `unknown key '${key}.${field}'` };
        }
        if (typeof fieldValue !== 'string') {
            return { error: `'${key}.account' must be a string` };
        }
        if (!isValidName(fieldValue)) {
            return {
                error: `'${key}.account': ${invalidNameMessage(fieldValue)}`,
            };
        }
        client.account = fieldValue;
    }
    return client;
};

/** Parses and strictly checks config.toml's text. Errors leave out the file's path. */
export const parseConfig = (text: string): Config | { error: string } => {
    let root: unknown;
    try {
        root = Bun.TOML.parse(text);
    } catch (error) {
        return {
            error: error instanceof Error ? error.message : String(error),
        };
    }
    if (!isTable(root)) {
        return { error: 'the file must be a table' };
    }
    const clients = new Map<string, ClientConfig>();
    for (const [key, value] of Object.entries(root)) {
        if (key !== 'clients') {
            return { error: `unknown key '${key}'` };
        }
        if (!isTable(value)) {
            return { error: "'clients' must be a table" };
        }
        for (const [name, entry] of Object.entries(value)) {
            const client = parseClient(name, entry);
            if ('error' in client) {
                return client;
            }
            clients.set(name, client);
        }
    }
    return { clients };
};

const errorCode = (error: unknown): string => {
    if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        typeof error.code === 'string'
    ) {
        return error.code;
    }
    return error instanceof Error ? error.message : String(error);
};

/** Reads rig's config file. A missing file gives `EMPTY_CONFIG`. */
export const loadConfig = async (
    location: ConfigLocation,
): Promise<Config | { error: string }> => {
    const path = configPath(location);
    let text: string;
    try {
        text = await Bun.file(path).text();
    } catch (error) {
        const code = errorCode(error);
        if (code === 'ENOENT') {
            return EMPTY_CONFIG;
        }
        return { error: `Can't read config ${path}: ${code}` };
    }
    const config = parseConfig(text);
    if ('error' in config) {
        return { error: `Invalid config ${path}: ${config.error}` };
    }
    return config;
};

/** Loads rig's config, or reports why it can't be used, sets exit code 1 and gives `null`. */
export const loadConfigOrReport = async (
    location: ConfigLocation = {
        home: homedir(),
        xdgConfigHome: process.env.XDG_CONFIG_HOME,
    },
): Promise<Config | null> => {
    const config = await loadConfig(location);
    if ('error' in config) {
        process.stderr.write(`⚠️ ${config.error}\n`);
        process.exitCode = 1;
        return null;
    }
    return config;
};

import { parseArgv } from './argv.ts';
import { EMPTY_CONFIG, type Config } from './config.ts';
import { projectDir } from './layout.ts';
import { invalidNameMessage, isValidHost, isValidName } from './names.ts';
import { resolveTarget, type Target } from './target.ts';

export const CLONE_USAGE =
    'Usage: rig clone <host> <client> <url> [name] [--code] [--claude] [--profile <name>]';

const GIVE_ONE = 'give one: rig clone <host> <client> <url> <name>';

export type ClonePlan =
    | { ok: false; message: string; usage: boolean }
    | {
          ok: true;
          host: string;
          url: string;
          target: Target;
          /** The client folder on the host, relative to its home. It must already exist. */
          clientDir: string;
          profile?: string;
          code: boolean;
          claude: boolean;
          banner: string;
      };

/**
 * The folder name git would pick for a URL: trailing `/` removed, then a trailing `/.git` or
 * `.git`, then what follows the last `/` or `:`. For a `scheme://` URL the name must come from
 * the path, so a bare host such as `https://github.com/` gives none. Null if there is no name.
 */
export const repoNameFromUrl = (url: string): string | null => {
    const scheme = url.indexOf('://');
    let rest = (scheme === -1 ? url : url.slice(scheme + 3)).replace(
        /\/+$/,
        '',
    );
    if (rest.endsWith('/.git')) {
        rest = rest.slice(0, -'/.git'.length);
    } else if (rest.endsWith('.git')) {
        rest = rest.slice(0, -'.git'.length);
    }
    if (scheme !== -1 && !rest.includes('/')) {
        return null;
    }
    const name = rest.slice(
        Math.max(rest.lastIndexOf('/'), rest.lastIndexOf(':')) + 1,
    );
    return name === '' ? null : name;
};

const isControl = (ch: string): boolean => {
    const code = ch.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
};

/**
 * A URL rig will pass to git: not empty, with no whitespace, control character, `'`, `\` or `!`.
 * No real git URL needs them (`%21` stands in for `!`). `'` and `\` are what some login shells
 * (fish) misread inside single quotes, and csh and tcsh expand `!` history references even there.
 */
export const isValidRepoUrl = (url: string): boolean =>
    url !== '' && !/[\s'\\!]/.test(url) && ![...url].some(isControl);

/** Checks the arguments and works out the clone and what to open. Pure: starts nothing. */
export const planClone = (
    rawArgs: readonly string[],
    config: Config = EMPTY_CONFIG,
): ClonePlan => {
    const parsed = parseArgv(rawArgs, ['profile'], ['code', 'claude']);
    if ('error' in parsed) {
        return { ok: false, message: parsed.error, usage: true };
    }
    const [host, client, url, name, ...extra] = parsed.positionals;
    if (
        host === undefined ||
        client === undefined ||
        url === undefined ||
        extra.length > 0
    ) {
        return {
            ok: false,
            message: 'Expected 3 or 4 arguments: <host> <client> <url> [name]',
            usage: true,
        };
    }
    if (!isValidHost(host)) {
        return { ok: false, message: `Invalid host '${host}'`, usage: false };
    }
    if (!isValidName(client)) {
        return { ok: false, message: invalidNameMessage(client), usage: false };
    }
    if (!isValidRepoUrl(url)) {
        return {
            ok: false,
            message: `Invalid repository URL '${url}' (no spaces, quotes, backslashes or !)`,
            usage: false,
        };
    }
    let repo = name;
    if (repo === undefined) {
        const fromUrl = repoNameFromUrl(url);
        if (fromUrl === null) {
            return {
                ok: false,
                message: `Can't work out a folder name from '${url}'; ${GIVE_ONE}`,
                usage: false,
            };
        }
        if (!isValidName(fromUrl)) {
            return {
                ok: false,
                message: `Can't use '${fromUrl}' from the URL as a folder name; ${GIVE_ONE}`,
                usage: false,
            };
        }
        repo = fromUrl;
    } else if (!isValidName(repo)) {
        return { ok: false, message: invalidNameMessage(repo), usage: false };
    }
    const profile = parsed.options.profile;
    const code = parsed.flags.includes('code');
    if (profile === '') {
        return {
            ok: false,
            message: '--profile needs a VS Code profile name',
            usage: false,
        };
    }
    if (profile !== undefined && !code) {
        return { ok: false, message: '--profile needs --code', usage: false };
    }
    const target = resolveTarget({ client, repo }, config);
    if ('error' in target) {
        return { ok: false, message: target.error, usage: false };
    }
    return {
        ok: true,
        host,
        url,
        target,
        clientDir: projectDir(client),
        profile,
        code,
        claude: parsed.flags.includes('claude'),
        banner: `📦 Cloning ${url} into ${host} [${target.label}]...`,
    };
};

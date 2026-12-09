import { parseArgv } from './argv.ts';
import { isValidHost } from './names.ts';
import { CLAUDE_SCRIPT, moshArgs } from './remote-script.ts';
import { resolveTarget } from './target.ts';

export const CLAUDE_USAGE =
    'Usage: rig claude <host> <client> [repo[/subfolder...]]';

export type ClaudePlan =
    | { ok: false; message: string; usage: boolean }
    | { ok: true; banner: string; args: string[] };

/** What `rig claude` prints before launching. */
export const claudeBanner = (host: string, label: string): string =>
    `🚀 Launching Claude on ${host} [${label}] via Mosh...`;

/** Checks the arguments and works out the mosh call. Pure: starts nothing. */
export const planClaude = (rawArgs: readonly string[]): ClaudePlan => {
    const parsed = parseArgv(rawArgs, []);
    if ('error' in parsed) {
        return { ok: false, message: parsed.error, usage: true };
    }
    const [host, client, repo, ...extra] = parsed.positionals;
    if (host === undefined || client === undefined || extra.length > 0) {
        return {
            ok: false,
            message: 'Expected 2 or 3 arguments: <host> <client> [repo]',
            usage: true,
        };
    }
    if (!isValidHost(host)) {
        return { ok: false, message: `Invalid host '${host}'`, usage: false };
    }
    const target = resolveTarget({ client, repo });
    if ('error' in target) {
        return { ok: false, message: target.error, usage: false };
    }
    return {
        ok: true,
        banner: claudeBanner(host, target.label),
        args: moshArgs(host, target, CLAUDE_SCRIPT),
    };
};

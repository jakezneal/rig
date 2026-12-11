import { parseArgv } from './argv.ts';
import { EMPTY_CONFIG, type Config } from './config.ts';
import { isValidHost } from './names.ts';
import { moshArgs } from './remote-script.ts';
import { accountNote, resolveTarget } from './target.ts';

export const CONNECT_USAGE =
    'Usage: rig connect <host> [client] [repo[/subfolder...]] [--session <name>]';

export type ConnectPlan =
    | { ok: false; message: string; usage: boolean }
    | { ok: true; banner: string; args: string[] };

/** Checks the arguments and works out the mosh call. Pure: starts nothing. */
export const planConnect = (
    rawArgs: readonly string[],
    config: Config = EMPTY_CONFIG,
): ConnectPlan => {
    const parsed = parseArgv(rawArgs, ['session']);
    if ('error' in parsed) {
        return { ok: false, message: parsed.error, usage: true };
    }
    const [host, client, repo, ...extra] = parsed.positionals;
    if (host === undefined || extra.length > 0) {
        return {
            ok: false,
            message: 'Expected 1 to 3 arguments: <host> [client] [repo]',
            usage: true,
        };
    }
    if (!isValidHost(host)) {
        return { ok: false, message: `Invalid host '${host}'`, usage: false };
    }
    const session = parsed.options.session;
    if (client === undefined) {
        if (session !== undefined) {
            return {
                ok: false,
                message: '--session needs a client',
                usage: true,
            };
        }
        return {
            ok: true,
            banner: `🔌 Connecting to ${host} via Mosh...`,
            args: moshArgs(host),
        };
    }
    const target = resolveTarget({ client, repo, session }, config);
    if ('error' in target) {
        return { ok: false, message: target.error, usage: false };
    }
    return {
        ok: true,
        banner: `🔌 Connecting to ${host} [${target.label}]${accountNote(target)} via Mosh...`,
        args: moshArgs(host, target),
    };
};

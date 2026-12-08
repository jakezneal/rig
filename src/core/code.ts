import { parseArgv } from './argv.ts';
import { isValidHost } from './names.ts';
import { sshFolderArgs } from './remote-script.ts';
import { resolveTarget, type Target } from './target.ts';

export const CODE_USAGE =
    'Usage: rig code <host> <client> [repo[/subfolder...]] [--profile <name>]';

export type CodePlan =
    | { ok: false; message: string; usage: boolean }
    | {
          ok: true;
          host: string;
          target: Target;
          profile?: string;
          banner: string;
          /** The ssh call (without the program) that prints the folder's path on the host. */
          sshArgs: string[];
      };

/** Checks the arguments and works out the ssh lookup. Pure: starts nothing. */
export const planCode = (rawArgs: readonly string[]): CodePlan => {
    const parsed = parseArgv(rawArgs, ['profile']);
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
    const profile = parsed.options.profile;
    if (profile === '') {
        return {
            ok: false,
            message: '--profile needs a VS Code profile name',
            usage: false,
        };
    }
    const target = resolveTarget({ client, repo });
    if ('error' in target) {
        return { ok: false, message: target.error, usage: false };
    }
    const where =
        profile === undefined ? 'VS Code' : `VS Code (profile: ${profile})`;
    return {
        ok: true,
        host,
        target,
        profile,
        banner: `🧑‍💻 Opening ${host} [${target.label}] in ${where}...`,
        sshArgs: sshFolderArgs(host, target.dir),
    };
};

/** The `code` argument list (without the program) that opens a host's folder over Remote-SSH. */
export const codeArgs = (
    host: string,
    folder: string,
    profile?: string,
): string[] => [
    '--remote',
    `ssh-remote+${host}`,
    ...(profile ? ['--profile', profile] : []),
    folder,
];

/**
 * The folder path from the ssh lookup's stdout: the last non-empty line, if it is absolute.
 * Login noise before it is ignored. Returns null if there is no such line.
 */
export const parseFolderReply = (stdout: string): string | null => {
    const last = stdout
        .split('\n')
        .filter((line) => line.length > 0)
        .at(-1);
    return last !== undefined && last.startsWith('/') ? last : null;
};

import { codeArgs, parseFolderReply } from './code.ts';
import { runCapture, runInherit } from './exec.ts';
import { sshFolderArgs } from './remote-script.ts';

/**
 * Opens a host's project folder in VS Code: asks the host over ssh for the folder's absolute
 * path, then runs `code` on it. Returns the exit code of whichever step stopped the sequence.
 */
export const openInCode = async (opts: {
    ssh: string;
    code: string;
    host: string;
    dir: string;
    profile?: string;
}): Promise<number> => {
    // The host prints the folder's real path, or its own error on stderr
    const lookup = await runCapture([
        opts.ssh,
        ...sshFolderArgs(opts.host, opts.dir),
    ]);
    if (lookup.exitCode !== 0) {
        return lookup.exitCode;
    }
    const folder = parseFolderReply(lookup.stdout);
    if (folder === null) {
        process.stderr.write(
            `⚠️ Couldn't read the project folder's path from ${opts.host}\n`,
        );
        return 1;
    }
    return runInherit([
        opts.code,
        ...codeArgs(opts.host, folder, opts.profile),
    ]);
};

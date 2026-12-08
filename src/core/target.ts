import { accountName, projectDir } from './layout.ts';
import { invalidNameMessage, isValidName } from './names.ts';

export interface Target {
    /** For messages: `client[/repo][ as session]`. */
    label: string;
    /** `client[/repo][-session]` */
    key: string;
    /** The key with `.` replaced by `_`. */
    tmuxSession: string;
    /** The tmux session with `/` replaced by `:`. */
    stateName: string;
    /** Project folder on the host, relative to its home. */
    dir: string;
    account: string;
}

export const resolveTarget = (input: {
    client: string;
    repo?: string;
    session?: string;
}): Target | { error: string } => {
    const { client, session } = input;
    if (session === '') {
        return { error: '--session needs a session name' };
    }
    const repo =
        input.repo !== undefined && input.repo.endsWith('/')
            ? input.repo.slice(0, -1)
            : input.repo;
    const parts = [client, ...(repo === undefined ? [] : repo.split('/'))];
    if (session !== undefined) {
        parts.push(session);
    }
    for (const part of parts) {
        if (!isValidName(part)) {
            return { error: invalidNameMessage(part) };
        }
    }

    const base = repo === undefined ? client : `${client}/${repo}`;
    const key = session === undefined ? base : `${base}-${session}`;
    const tmuxSession = key.replaceAll('.', '_');
    return {
        label: session === undefined ? base : `${base} as ${session}`,
        key,
        tmuxSession,
        stateName: tmuxSession.replaceAll('/', ':'),
        dir: projectDir(client, repo),
        account: accountName(client),
    };
};

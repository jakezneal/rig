import type { Config } from './config.ts';

/** The project folder on the host, relative to its home. */
export const projectDir = (client: string, repo?: string): string =>
    repo === undefined ? `Code/${client}` : `Code/${client}/${repo}`;

/** The Claude account name for a client: the config's override, or the client name. */
export const accountName = (client: string, config: Config): string =>
    config.clients.get(client)?.account ?? client;

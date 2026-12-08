/** Built-in layout defaults. Config overrides come later. */

/** The project folder on the host, relative to its home. */
export const projectDir = (client: string, repo?: string): string =>
    repo === undefined ? `Code/${client}` : `Code/${client}/${repo}`;

/** The Claude account name for a client. */
export const accountName = (client: string): string => client;

const NAME = /^[A-Za-z0-9_.-]+$/;
const HOST = /^[A-Za-z0-9_][A-Za-z0-9_.@:-]*$/;

/** A client, repo part or session name: safe characters, not `.`, `..` or starting with `-`. */
export const isValidName = (part: string): boolean =>
    NAME.test(part) && part !== '.' && part !== '..' && !part.startsWith('-');

export const invalidNameMessage = (part: string): string =>
    `Invalid name '${part}' (use letters, numbers, ., - and _, not starting with -)`;

/** A host name or `user@host`; it can't start with `-`, so it can't be read as an option. */
export const isValidHost = (host: string): boolean => HOST.test(host);

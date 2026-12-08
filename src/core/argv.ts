export type ParsedArgv =
    | { positionals: string[]; options: Record<string, string> }
    | { error: string };

/**
 * Strict argument parser. Options may come anywhere, as `--name value` or `--name=value`, and
 * the last one wins. The token after `--name` is always its value, even if it starts with `-`.
 * Any other token starting with `-` is an error.
 */
export const parseArgv = (
    raw: readonly string[],
    valueOptions: readonly string[],
): ParsedArgv => {
    const positionals: string[] = [];
    const options: Record<string, string> = {};
    for (let i = 0; i < raw.length; i++) {
        const token = raw[i] as string;
        if (!token.startsWith('-')) {
            positionals.push(token);
            continue;
        }
        const eq = token.indexOf('=');
        const flag = eq === -1 ? token : token.slice(0, eq);
        const name = flag.startsWith('--') ? flag.slice(2) : '';
        if (name === '' || !valueOptions.includes(name)) {
            return { error: `Unknown option '${flag}'` };
        }
        if (eq !== -1) {
            options[name] = token.slice(eq + 1);
        } else if (i + 1 < raw.length) {
            options[name] = raw[++i] as string;
        } else {
            return { error: `--${name} needs a value` };
        }
    }
    return { positionals, options };
};

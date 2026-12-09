import { join } from 'node:path';
import { isValidHostAlias } from './names.ts';

export const RIG_CONF_DISPLAY = '~/.ssh/config.d/rig.conf';

export const RIG_CONF_HEADER = [
    '# Hosts managed by rig (rig host add, update, delete, list).',
    "# Lines rig doesn't manage are kept as they are.",
    '# ssh reads this file only if ~/.ssh/config has this line above its first Host or Match:',
    '#   Include config.d/rig.conf',
].join('\n');

/** The keywords rig manages in a block, in the order it writes them. */
export const HostKeyword = {
    hostname: 'HostName',
    user: 'User',
    port: 'Port',
    identityFile: 'IdentityFile',
} as const;
export type HostKeywordType = (typeof HostKeyword)[keyof typeof HostKeyword];
export type HostField = keyof typeof HostKeyword;
export type HostValues = Partial<Record<HostField, string>>;

const FIELDS = [
    'hostname',
    'user',
    'port',
    'identityFile',
] as const satisfies readonly HostField[];

export const IncludeStatus = {
    ok: 'ok',
    missing: 'missing',
    misplaced: 'misplaced',
} as const;
export type IncludeStatusType =
    (typeof IncludeStatus)[keyof typeof IncludeStatus];

/** `name` is the alias as the file spells it. */
export type EditResult =
    { ok: true; text: string; name: string } | { ok: false; message: string };

export type HostRow = {
    name: string;
    hostname?: string;
    user?: string;
    port?: string;
    identityFiles: string[];
};

export type ListResult =
    { ok: true; rows: HostRow[] } | { ok: false; message: string };

type Line =
    | { kind: 'blank' }
    | { kind: 'comment'; indented: boolean }
    | { kind: 'keyword'; indent: string; keyword: string; value: string };

/** A `Host` or `Match` line through its last option, plus indented comments directly under it. */
type Block = {
    start: number;
    end: number;
    /** The alias when rig manages this block: `Host` with one plain, valid alias. */
    managed: string | null;
};

const isBlank = (line: string): boolean => /^[ \t\r\f]*$/.test(line);

const parseLine = (line: string): Line => {
    if (isBlank(line)) {
        return { kind: 'blank' };
    }
    // ssh splits off the keyword only at a space, tab or CR, so a form feed is part of it
    const [, indent = '', rest = ''] = /^([ \t\r]*)(.*)$/s.exec(line) ?? [];
    if (rest.startsWith('#')) {
        return { kind: 'comment', indented: indent !== '' };
    }
    // ssh separates a keyword from its value with whitespace or one `=`
    const match = /^([^ \t\r=]*)[ \t\r]*(?:=[ \t\r]*)?(.*)$/s.exec(rest);
    return {
        kind: 'keyword',
        indent,
        keyword: match?.[1] ?? '',
        value: match?.[2] ?? '',
    };
};

/**
 * Arguments as ssh splits them: by whitespace, `"…"` as one, stopping at a `#` token.
 * `comment` is where that `#` token starts in `value`.
 */
const splitValue = (
    value: string,
): { tokens: string[]; comment: number | undefined } => {
    const tokens: string[] = [];
    for (const match of value.matchAll(/"([^"]*)"?|([^ \t\r\f]+)/g)) {
        const plain = match[2];
        if (plain === undefined) {
            tokens.push(match[1] ?? '');
            continue;
        }
        if (plain.startsWith('#')) {
            return { tokens, comment: match.index };
        }
        tokens.push(plain);
    }
    return { tokens, comment: undefined };
};

const tokenize = (value: string): string[] => splitValue(value).tokens;

const beforeComment = (value: string): string =>
    value.slice(0, splitValue(value).comment);

const lineEnd = (text: string): string => (text.endsWith('\r') ? '\r' : '');

/** A value's trailing ` # comment`, with the whitespace before it, but not a final `\r`. */
const trailingComment = (value: string): string => {
    const { comment } = splitValue(value);
    if (comment === undefined) {
        return '';
    }
    const gap = /[ \t\f]*$/.exec(value.slice(0, comment))?.[0] ?? '';
    // Without a gap the comment would join the new value, which ssh would read as part of it
    return `${gap === '' ? ' ' : gap}${value.slice(comment).replace(/\r$/, '')}`;
};

const QUOTE = /["']/;

/**
 * Whether ssh reads this line differently from rig's parser: a leading `=` or quotes hide a
 * `Host` keyword from rig, and quotes in `Host` patterns change what they match. rig won't
 * edit or list a file with such a line, since it could find the wrong block boundaries.
 */
const isUnusual = (text: string): boolean => {
    const line = parseLine(text);
    if (line.kind !== 'keyword') {
        return false;
    }
    if (line.keyword === '' || QUOTE.test(line.keyword)) {
        return true;
    }
    return (
        line.keyword.toLowerCase() === 'host' &&
        QUOTE.test(beforeComment(line.value))
    );
};

/** The refusal for the first line rig can't edit around safely, or null if there's none. */
const unusualLine = (lines: readonly string[]): string | null => {
    const index = lines.findIndex(isUnusual);
    return index === -1
        ? null
        : `Line ${index + 1} of ${RIG_CONF_DISPLAY} uses = or quotes in a way rig can't edit safely; fix it by hand`;
};

/** Every pattern ssh might read from a `Host` line, including unusual forms, without quotes. */
const looseHostPatterns = (text: string): string[] => {
    const line = parseLine(text.replace(/^[ \t\r\f]*=/, ''));
    if (
        line.kind !== 'keyword' ||
        line.keyword.replaceAll(/["']/g, '').toLowerCase() !== 'host'
    ) {
        return [];
    }
    return tokenize(line.value).map((pattern) =>
        pattern.replaceAll(/["']/g, ''),
    );
};

const parseBlocks = (lines: readonly string[]): Block[] => {
    const blocks: Block[] = [];
    let current: Block | null = null;
    lines.forEach((text, index) => {
        const line = parseLine(text);
        if (line.kind === 'blank') {
            return;
        }
        if (line.kind === 'comment') {
            // An indented comment right under a block's last line is a note on that block. Any
            // other comment is left for what follows, as people write one above each Host.
            if (current !== null && line.indented && current.end === index) {
                current.end = index + 1;
            }
            return;
        }
        const keyword = line.keyword.toLowerCase();
        if (keyword === 'host' || keyword === 'match') {
            const patterns = keyword === 'host' ? tokenize(line.value) : [];
            const [only] = patterns;
            current = {
                start: index,
                end: index + 1,
                managed:
                    patterns.length === 1 &&
                    only !== undefined &&
                    isValidHostAlias(only) &&
                    !beforeComment(line.value).includes('"')
                        ? only
                        : null,
            };
            blocks.push(current);
            return;
        }
        if (current !== null) {
            current.end = index + 1;
        }
    });
    return blocks;
};

const fieldOf = (keyword: string): HostField | undefined =>
    FIELDS.find(
        (field) => HostKeyword[field].toLowerCase() === keyword.toLowerCase(),
    );

const fieldLines = (
    values: HostValues,
    skip: ReadonlySet<HostField> = new Set(),
): string[] =>
    FIELDS.flatMap((field) => {
        const value = values[field];
        return value === undefined || skip.has(field)
            ? []
            : [`    ${HostKeyword[field]} ${value}`];
    });

const blockText = (name: string, values: HostValues): string =>
    `${[`Host ${name}`, ...fieldLines(values)].join('\n')}\n`;

const findManaged = (
    lines: readonly string[],
    name: string,
):
    | { ok: true; block: Block; name: string }
    | { ok: false; message: string } => {
    const unusual = unusualLine(lines);
    if (unusual !== null) {
        return { ok: false, message: unusual };
    }
    const lower = name.toLowerCase();
    const matches = parseBlocks(lines).filter(
        (block) => block.managed?.toLowerCase() === lower,
    );
    const [block] = matches;
    if (block === undefined || block.managed === null) {
        return {
            ok: false,
            message: `Host '${name}' is not in ${RIG_CONF_DISPLAY}`,
        };
    }
    if (matches.length > 1) {
        return {
            ok: false,
            message: `Host '${name}' appears in more than one Host block in ${RIG_CONF_DISPLAY}; fix it by hand`,
        };
    }
    return { ok: true, block, name: block.managed };
};

/**
 * Appends a block for `name`, keeping every existing byte. `text` is null when rig.conf
 * doesn't exist yet, which gives a new file with the header. `values` must already be valid.
 */
export const addHost = (
    text: string | null,
    name: string,
    values: HostValues,
): EditResult => {
    const block = blockText(name, values);
    if (text === null) {
        return { ok: true, text: `${RIG_CONF_HEADER}\n\n${block}`, name };
    }
    const lower = name.toLowerCase();
    const taken = text
        .split('\n')
        .some((line) =>
            looseHostPatterns(line).some(
                (pattern) => pattern.toLowerCase() === lower,
            ),
        );
    if (taken) {
        return {
            ok: false,
            message: `Host '${name}' is already in ${RIG_CONF_DISPLAY} (use rig host update)`,
        };
    }
    if (text === '') {
        return { ok: true, text: block, name };
    }
    let prefix = text.endsWith('\n') ? text : `${text}\n`;
    const lines = prefix.split('\n');
    if (!isBlank(lines[lines.length - 2] ?? '')) {
        prefix += '\n';
    }
    return { ok: true, text: `${prefix}${block}`, name };
};

/**
 * Sets the given keywords in `name`'s block. The first line with each keyword is rewritten in
 * place, keeping its trailing comment and line ending; later ones are dropped, and missing ones
 * are added after the block's last line. Every other line is kept byte for byte.
 */
export const updateHost = (
    text: string,
    name: string,
    values: HostValues,
): EditResult => {
    const lines = text.split('\n');
    const found = findManaged(lines, name);
    if (!found.ok) {
        return found;
    }
    const { start, end } = found.block;
    const seen = new Set<HostField>();
    const body = lines.slice(start + 1, end).flatMap((text) => {
        const line = parseLine(text);
        if (line.kind !== 'keyword') {
            return [text];
        }
        const field = fieldOf(line.keyword);
        const value = field === undefined ? undefined : values[field];
        if (field === undefined || value === undefined) {
            return [text];
        }
        if (seen.has(field)) {
            return [];
        }
        seen.add(field);
        return [
            `${line.indent}${HostKeyword[field]} ${value}${trailingComment(line.value)}${lineEnd(text)}`,
        ];
    });
    const eol = lineEnd(lines[start] ?? '');
    const added = fieldLines(values, seen).map((line) => `${line}${eol}`);
    return {
        ok: true,
        text: [
            ...lines.slice(0, start + 1),
            ...body,
            ...added,
            ...lines.slice(end),
        ].join('\n'),
        name: found.name,
    };
};

/**
 * Removes `name`'s block and at most one blank line next to it. Every other line is kept,
 * including comments above the `Host` line.
 */
export const deleteHost = (text: string, name: string): EditResult => {
    const lines = text.split('\n');
    const found = findManaged(lines, name);
    if (!found.ok) {
        return found;
    }
    let { start, end } = found.block;
    // The empty string after a final newline is the end of the file, not a blank line
    const atEnd =
        end === lines.length || (end === lines.length - 1 && lines[end] === '');
    const blankAbove = start > 0 && isBlank(lines[start - 1] ?? '');
    const blankBelow = !atEnd && isBlank(lines[end] ?? '');
    // Drop a blank line only where one would be left doubled, so a kept comment above the
    // block never ends up joined to the next host
    if (blankBelow && (start === 0 || blankAbove)) {
        end += 1;
    } else if (blankAbove && atEnd) {
        start -= 1;
    }
    return {
        ok: true,
        text: [...lines.slice(0, start), ...lines.slice(end)].join('\n'),
        name: found.name,
    };
};

/**
 * rig's managed blocks in file order, with the first value of each keyword. Refuses the same
 * lines as update and delete, since block boundaries there may not be the ones ssh sees.
 */
export const listHosts = (text: string): ListResult => {
    const lines = text.split('\n');
    const unusual = unusualLine(lines);
    if (unusual !== null) {
        return { ok: false, message: unusual };
    }
    const rows = parseBlocks(lines).flatMap((block) => {
        if (block.managed === null) {
            return [];
        }
        const row: HostRow = { name: block.managed, identityFiles: [] };
        for (const text of lines.slice(block.start + 1, block.end)) {
            const line = parseLine(text);
            if (line.kind !== 'keyword') {
                continue;
            }
            const field = fieldOf(line.keyword);
            const [value] = tokenize(line.value);
            if (field === undefined || value === undefined) {
                continue;
            }
            if (field === 'identityFile') {
                row.identityFiles.push(value);
            } else if (row[field] === undefined) {
                row[field] = value;
            }
        }
        return [row];
    });
    return { ok: true, rows };
};

/** Replaces control characters, so text from a file can't move the cursor or recolour the terminal. */
export const sanitize = (value: string): string =>
    value.replace(/\p{Cc}/gu, '?');

const TABLE_HEADINGS = ['HOST', 'HOSTNAME', 'USER', 'PORT', 'IDENTITYFILE'];

/** A plain-text table: each column padded to its widest cell plus two spaces. */
export const formatHostTable = (rows: readonly HostRow[]): string => {
    const cells = (row: HostRow): string[] =>
        [
            row.name,
            row.hostname,
            row.user,
            row.port,
            row.identityFiles.join(','),
        ].map((cell) =>
            cell === undefined || cell === '' ? '-' : sanitize(cell),
        );
    const table = [TABLE_HEADINGS, ...rows.map(cells)];
    const widths = TABLE_HEADINGS.map(
        (_, column) =>
            Math.max(...table.map((row) => (row[column] ?? '').length)) + 2,
    );
    const last = TABLE_HEADINGS.length - 1;
    return table
        .map((row) =>
            row
                .map((cell, column) =>
                    column === last ? cell : cell.padEnd(widths[column] ?? 0),
                )
                .join(''),
        )
        .map((line) => `${line}\n`)
        .join('');
};

const escapeGlob = (text: string): string =>
    text.replaceAll(/[\\*?[\]{}!]/g, '\\$&');

/** An `Include` path as a Bun.Glob pattern that matches what ssh's glob would. */
const includePattern = (path: string, home: string): string => {
    // ssh's glob doesn't expand braces, so they only match themselves
    const pattern = path.replaceAll(/[{}]/g, '\\$&');
    if (pattern.startsWith('~/')) {
        return join(escapeGlob(home), pattern.slice(2));
    }
    if (pattern.startsWith('/')) {
        return pattern;
    }
    return join(escapeGlob(home), '.ssh', pattern);
};

/**
 * Whether `~/.ssh/config` includes rig.conf where ssh applies it to every host: a top-level
 * `Include` before the first `Host` or `Match`. Nested includes aren't followed.
 */
export const findInclude = (
    mainConfigText: string,
    home: string,
    rigConfPath: string,
): IncludeStatusType => {
    let inBlock = false;
    let misplaced = false;
    for (const text of mainConfigText.split('\n')) {
        const line = parseLine(text);
        if (line.kind !== 'keyword') {
            continue;
        }
        const keyword = line.keyword.toLowerCase();
        if (keyword === 'host' || keyword === 'match') {
            inBlock = true;
            continue;
        }
        if (
            keyword !== 'include' ||
            !tokenize(line.value).some((path) =>
                new Bun.Glob(includePattern(path, home)).match(rigConfPath),
            )
        ) {
            continue;
        }
        if (!inBlock) {
            return IncludeStatus.ok;
        }
        misplaced = true;
    }
    return misplaced ? IncludeStatus.misplaced : IncludeStatus.missing;
};

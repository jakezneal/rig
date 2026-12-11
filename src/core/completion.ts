import type { ArgDef, CommandDef, Resolvable } from 'citty';
import { shQuote } from './remote-script.ts';

// Client and repo completion plug in here: add a kind, a `_rig_<kind>` zsh helper and
// VALUE_KINDS entries; nothing else in the generator changes.
export const ValueKind = {
    none: 'none',
    host: 'host',
    shell: 'shell',
    file: 'file',
} as const;
export type ValueKindType = (typeof ValueKind)[keyof typeof ValueKind];

/** Keyed by the space-joined command path plus the argument name. Anything else completes nothing. */
export const VALUE_KINDS: Record<string, ValueKindType> = {
    'connect host': ValueKind.host,
    'code host': ValueKind.host,
    'claude host': ValueKind.host,
    'clone host': ValueKind.host,
    'host update name': ValueKind.host,
    'host delete name': ValueKind.host,
    'host add identity-file': ValueKind.file,
    'host update identity-file': ValueKind.file,
    'shell-init shell': ValueKind.shell,
};

export type CompletionPositional = {
    name: string;
    required: boolean;
    kind: ValueKindType;
};

export type CompletionOption = {
    name: string;
    description: string;
    takesValue: boolean;
    kind: ValueKindType;
    choices?: string[];
};

export type CompletionNode = {
    name: string;
    description: string;
    positionals: CompletionPositional[];
    options: CompletionOption[];
    subcommands: CompletionNode[];
};

const isThunk = <T>(
    value: Resolvable<T>,
): value is (() => T) | (() => Promise<T>) => typeof value === 'function';

const resolve = async <T>(
    value: Resolvable<T> | undefined,
): Promise<T | undefined> =>
    value !== undefined && isThunk(value) ? await value() : await value;

const kindOf = (path: readonly string[], arg: string): ValueKindType =>
    VALUE_KINDS[[...path, arg].join(' ')] ?? ValueKind.none;

const describeArgs = (
    path: readonly string[],
    args: Record<string, ArgDef>,
): Pick<CompletionNode, 'positionals' | 'options'> => {
    const positionals: CompletionPositional[] = [];
    const options: CompletionOption[] = [];
    for (const [name, arg] of Object.entries(args)) {
        const kind = kindOf(path, name);
        if (arg.type === 'positional') {
            positionals.push({ name, required: arg.required === true, kind });
        } else if (arg.type === 'boolean') {
            options.push({
                name,
                description: arg.description ?? '',
                takesValue: false,
                kind: ValueKind.none,
            });
        } else {
            const choices = arg.type === 'enum' ? arg.options : undefined;
            options.push({
                name,
                description: arg.description ?? '',
                takesValue: true,
                kind,
                ...(choices === undefined ? {} : { choices }),
            });
        }
    }
    return { positionals, options };
};

/** Walks a citty command tree, resolving every lazy `meta`, `args` and `subCommands`, and skipping hidden commands. */
export const describeCommands = async (
    def: CommandDef,
    path: string[] = [],
): Promise<CompletionNode> => {
    const meta = await resolve(def.meta);
    const args = (await resolve(def.args)) ?? {};
    const subCommands = (await resolve(def.subCommands)) ?? {};
    const subcommands: CompletionNode[] = [];
    for (const [key, entry] of Object.entries(subCommands)) {
        const sub = await resolve(entry);
        if (sub === undefined || (await resolve(sub.meta))?.hidden === true) {
            continue;
        }
        subcommands.push(await describeCommands(sub, [...path, key]));
    }
    return {
        name: path.at(-1) ?? meta?.name ?? '',
        description: meta?.description ?? '',
        ...describeArgs(path, args),
        subcommands,
    };
};

/** The `_arguments` action for a value kind. Enum options use their own choices instead.  */
export const valueAction = (
    kind: ValueKindType,
    shells: readonly string[],
): string => {
    switch (kind) {
        case ValueKind.host:
            return '_rig_hosts';
        case ValueKind.shell:
            return `(${shells.join(' ')})`;
        case ValueKind.file:
            return '_files';
        case ValueKind.none:
            return '_rig_none';
    }
};

// Backslash-escaped so zsh's spec parser shows the text as written; shQuote then keeps the
// shell from touching `$`, backticks and quotes.
const escapeSpec = (s: string): string => s.replace(/[\\[\]:]/g, '\\$&');

const fnName = (path: readonly string[]): string =>
    path.length === 0
        ? '_rig'
        : `_rig_cmd_${path.join('_').replaceAll('-', '_')}`;

const optionSpec = (
    option: CompletionOption,
    shells: readonly string[],
): string => {
    const desc =
        option.description === '' ? '' : `[${escapeSpec(option.description)}]`;
    if (!option.takesValue) {
        return shQuote(`--${option.name}${desc}`);
    }
    const action =
        option.choices === undefined
            ? valueAction(option.kind, shells)
            : `(${option.choices.map(escapeSpec).join(' ')})`;
    return shQuote(`--${option.name}=${desc}:${option.name}:${action}`);
};

const positionalSpec = (
    p: CompletionPositional,
    index: number,
    shells: readonly string[],
): string =>
    shQuote(
        `${index + 1}:${p.required ? '' : ':'}${p.name}:${valueAction(p.kind, shells)}`,
    );

const HELP_SPECS = [
    shQuote('(- *)-h[Show help]'),
    shQuote('(- *)--help[Show help]'),
];
const VERSION_SPECS = [
    shQuote('(- *)-v[Show the version]'),
    shQuote('(- *)--version[Show the version]'),
];

const commandFunctions = (
    node: CompletionNode,
    path: readonly string[],
    shells: readonly string[],
): string[] => {
    const name = fnName(path);
    const root = path.length === 0;
    const flags = [...HELP_SPECS, ...(root ? VERSION_SPECS : [])];
    if (node.subcommands.length === 0) {
        const specs = [
            ...flags,
            ...node.options.map((o) => optionSpec(o, shells)),
            ...node.positionals.map((p, i) => positionalSpec(p, i, shells)),
        ];
        return [`${name}() {`, `    _arguments ${specs.join(' ')}`, '}'];
    }
    const lines = [
        `${name}() {`,
        '    local curcontext="$curcontext" state line',
        '    typeset -A opt_args',
        `    _arguments -C ${[...flags, shQuote('1: :->command'), shQuote('*:: :->args')].join(' ')}`,
        '    case $state in',
        '        command)',
        '            local -a cmds',
        `            cmds=(${node.subcommands
            .map((s) =>
                shQuote(`${escapeSpec(s.name)}:${escapeSpec(s.description)}`),
            )
            .join(' ')})`,
        '            _describe -t commands command cmds',
        '            ;;',
        '        args)',
        '            case $words[1] in',
        ...node.subcommands.map(
            (s) =>
                `                ${shQuote(s.name)}) ${fnName([...path, s.name])} ;;`,
        ),
        '            esac',
        '            ;;',
        '    esac',
        '}',
    ];
    return [
        ...lines,
        ...node.subcommands.flatMap((s) =>
            commandFunctions(s, [...path, s.name], shells),
        ),
    ];
};

const NONE_FUNCTION = [
    '# Shows the hint but returns 0 with no matches: a failing action makes _arguments offer option names instead',
    '_rig_none() {',
    '    local -a desc',
    '    zparseopts -D -E X:=desc',
    `    (( $#desc )) && _message -r "\${desc[2]}"`,
    '    return 0',
    '}',
];

const HOSTS_FUNCTION = [
    '_rig_hosts() {',
    '    emulate -L zsh',
    '    setopt extendedglob',
    '    local file="$HOME/.ssh/config.d/rig.conf" line rest tok',
    '    local -a hosts',
    '    [[ -f "$file" && -r "$file" ]] || return 0',
    '    # A read loop, never cat or a substitution: pressing TAB must not start a program.',
    '    # It returns 0 with no hosts too, for the reason given at _rig_none.',
    '    while IFS= read -r line || [[ -n "$line" ]]; do',
    '        [[ "$line" == [[:space:]]#[Hh][Oo][Ss][Tt][[:space:]=]##* ]] || continue',
    `        rest=\${line##[[:space:]]#[Hh][Oo][Ss][Tt][[:space:]=]##}`,
    `        for tok in \${=rest}; do`,
    '            [[ "$tok" == \\#* ]] && break',
    '            [[ "$tok" == [A-Za-z0-9_][A-Za-z0-9_.-]# ]] && hosts+=("$tok")',
    '        done',
    '    done < "$file" 2>/dev/null',
    `    hosts=(\${(u)hosts})`,
    '    (( $#hosts )) || return 0',
    '    local expl',
    '    _wanted hosts expl host compadd -a hosts',
    '}',
];

const REGISTRATION = [
    'autoload -Uz add-zsh-hook',
    'if (( $+functions[compdef] )); then',
    '    compdef _rig rig',
    'else',
    '    _rig_compdef() {',
    '        add-zsh-hook -d precmd _rig_compdef',
    '        (( $+functions[compdef] )) && compdef _rig rig',
    '        return 0',
    '    }',
    '    add-zsh-hook precmd _rig_compdef',
    'fi',
];

/** zsh that completes the commands, flags and values described by `root`. Starts no program, and does nothing in a non-interactive shell. */
export const zshCompletion = (
    root: CompletionNode,
    shells: readonly string[],
): string =>
    [
        "# Completion: generated from rig's command definitions. Works once zsh's completion system is loaded.",
        'if [[ -o interactive ]]; then',
        ...[
            ...NONE_FUNCTION,
            ...HOSTS_FUNCTION,
            ...commandFunctions(root, [], shells),
            ...REGISTRATION,
        ].map((l) => (l === '' ? l : `    ${l}`)),
        'fi',
    ].join('\n');

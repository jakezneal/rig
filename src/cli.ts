import { defineCommand } from 'citty';
import { version } from '../package.json';

// Each command is loaded only when used. Root `--help` loads every top-level command's
// `meta` and `args`, so the top level of each command file must stay cheap.
export const main = defineCommand({
    meta: {
        name: 'rig',
        version,
        description: 'Connect to your dev machines',
    },
    subCommands: {
        account: () =>
            import('./commands/account/index.ts').then((m) => m.default),
        connect: () => import('./commands/connect.ts').then((m) => m.default),
        code: () => import('./commands/code.ts').then((m) => m.default),
        claude: () => import('./commands/claude.ts').then((m) => m.default),
        clone: () => import('./commands/clone.ts').then((m) => m.default),
        host: () => import('./commands/host/index.ts').then((m) => m.default),
        'self-update': () =>
            import('./commands/self-update.ts').then((m) => m.default),
        'shell-init': () =>
            import('./commands/shell-init.ts').then((m) => m.default),
    },
});

import { defineCommand } from 'citty';

export default defineCommand({
    meta: {
        name: 'account',
        description:
            'Manage the Claude accounts in ~/.claude/accounts on a host or this machine',
    },
    subCommands: {
        list: () => import('./list.ts').then((m) => m.default),
        add: () => import('./add.ts').then((m) => m.default),
        login: () => import('./login.ts').then((m) => m.default),
        delete: () => import('./delete.ts').then((m) => m.default),
    },
});

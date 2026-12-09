import { defineCommand } from 'citty';

export default defineCommand({
    meta: {
        name: 'host',
        description:
            'Manage the ssh hosts rig keeps in ~/.ssh/config.d/rig.conf',
    },
    subCommands: {
        add: () => import('./add.ts').then((m) => m.default),
        update: () => import('./update.ts').then((m) => m.default),
        delete: () => import('./delete.ts').then((m) => m.default),
        list: () => import('./list.ts').then((m) => m.default),
    },
});

import { defineCommand } from 'citty';

export default defineCommand({
    meta: {
        name: 'delete',
        description: 'Delete a host from ~/.ssh/config.d/rig.conf',
    },
    args: {
        name: {
            type: 'positional',
            description: 'Host alias',
            required: true,
        },
    },
    async run({ rawArgs }) {
        const { runHost } = await import('../../core/host.ts');
        const { homedir } = await import('node:os');
        process.exitCode = await runHost('delete', rawArgs, {
            home: homedir(),
            out: (text) => process.stdout.write(text),
            err: (text) => process.stderr.write(text),
        });
    },
});

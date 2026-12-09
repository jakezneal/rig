import { defineCommand } from 'citty';

export default defineCommand({
    meta: {
        name: 'list',
        description: 'List the hosts in ~/.ssh/config.d/rig.conf',
    },
    async run({ rawArgs }) {
        const { runHost } = await import('../../core/host.ts');
        const { homedir } = await import('node:os');
        process.exitCode = await runHost('list', rawArgs, {
            home: homedir(),
            out: (text) => process.stdout.write(text),
            err: (text) => process.stderr.write(text),
        });
    },
});

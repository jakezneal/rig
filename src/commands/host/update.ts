import { defineCommand } from 'citty';

export default defineCommand({
    meta: {
        name: 'update',
        description: "Change a host's options in ~/.ssh/config.d/rig.conf",
    },
    args: {
        name: {
            type: 'positional',
            description: 'Host alias, as used with ssh and rig connect',
            required: true,
        },
        hostname: {
            type: 'string',
            description: 'Host name or IP address to connect to',
            valueHint: 'address',
        },
        user: {
            type: 'string',
            description: 'User to log in as',
            valueHint: 'user',
        },
        port: {
            type: 'string',
            description: 'Port, 1 to 65535',
            valueHint: 'port',
        },
        'identity-file': {
            type: 'string',
            description: 'Private key, as ~/… or an absolute path',
            valueHint: 'path',
        },
    },
    async run({ rawArgs }) {
        const { runHost } = await import('../../core/host.ts');
        const { homedir } = await import('node:os');
        process.exitCode = await runHost('update', rawArgs, {
            home: homedir(),
            out: (text) => process.stdout.write(text),
            err: (text) => process.stderr.write(text),
        });
    },
});

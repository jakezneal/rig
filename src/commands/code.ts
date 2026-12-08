import { defineCommand } from 'citty';

export default defineCommand({
    meta: {
        name: 'code',
        description: 'Open a project on a host in VS Code (Remote-SSH)',
    },
    args: {
        host: {
            type: 'positional',
            description: 'Host name, as in ~/.ssh/config',
            required: true,
        },
        client: {
            type: 'positional',
            description: 'Client name',
            required: true,
        },
        repo: {
            type: 'positional',
            description: 'repo[/subfolder...]',
            required: false,
        },
        profile: {
            type: 'string',
            description: 'VS Code profile to open the project with',
        },
    },
    run() {
        console.error('rig code is not implemented yet');
        process.exitCode = 1;
    },
});

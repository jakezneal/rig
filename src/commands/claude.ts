import { defineCommand } from 'citty';

export default defineCommand({
    meta: {
        name: 'claude',
        description: 'Start Claude Code in a project on a host',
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
    },
    run() {
        console.error('rig claude is not implemented yet');
        process.exitCode = 1;
    },
});

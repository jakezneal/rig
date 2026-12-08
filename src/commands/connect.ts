import { defineCommand } from 'citty';

export default defineCommand({
    meta: {
        name: 'connect',
        description:
            "Attach to a project's tmux session on a host over mosh, or open a plain mosh session",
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
            required: false,
        },
        repo: {
            type: 'positional',
            description: 'repo[/subfolder...]',
            required: false,
        },
        session: {
            type: 'string',
            description:
                "Add a name to the session's, for a second session in the same folder",
        },
    },
    run() {
        console.error('rig connect is not implemented yet');
        process.exitCode = 1;
    },
});

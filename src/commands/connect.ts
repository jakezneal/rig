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
    async run({ rawArgs }) {
        const { loadConfigOrReport } = await import('../core/config.ts');
        const config = await loadConfigOrReport();
        if (config === null) {
            return;
        }
        const { CONNECT_USAGE, planConnect } =
            await import('../core/connect.ts');
        const plan = planConnect(rawArgs, config);
        if (!plan.ok) {
            process.stderr.write(`⚠️ ${plan.message}\n`);
            if (plan.usage) {
                process.stderr.write(`${CONNECT_USAGE}\n`);
            }
            process.exitCode = 1;
            return;
        }
        const { findProgram, runInherit } = await import('../core/exec.ts');
        const mosh = findProgram('mosh');
        if (mosh === null) {
            process.stderr.write(
                '⚠️ mosh is not installed (brew install mosh)\n',
            );
            process.exitCode = 1;
            return;
        }
        process.stdout.write(`${plan.banner}\n`);
        process.exitCode = await runInherit([mosh, ...plan.args]);
    },
});

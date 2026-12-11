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
    async run({ rawArgs }) {
        const { loadConfigOrReport } = await import('../core/config.ts');
        const config = await loadConfigOrReport();
        if (config === null) {
            return;
        }
        const { CLAUDE_USAGE, planClaude } = await import('../core/claude.ts');
        const plan = planClaude(rawArgs, config);
        if (!plan.ok) {
            process.stderr.write(`⚠️ ${plan.message}\n`);
            if (plan.usage) {
                process.stderr.write(`${CLAUDE_USAGE}\n`);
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

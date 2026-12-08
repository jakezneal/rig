import { defineCommand } from 'citty';

export default defineCommand({
    meta: {
        name: 'shell-init',
        description:
            'Print shell integration (folder memory in rig sessions) to source from your shell startup file',
    },
    args: {
        shell: {
            type: 'positional',
            description: 'Shell to print it for (zsh)',
            required: true,
        },
    },
    async run({ rawArgs }) {
        const { planShellInit, SHELL_INIT_USAGE } =
            await import('../core/shell-init.ts');
        const plan = planShellInit(rawArgs);
        if (!plan.ok) {
            process.stderr.write(`⚠️ ${plan.message}\n`);
            process.stderr.write(`${SHELL_INIT_USAGE}\n`);
            process.exitCode = 1;
            return;
        }
        process.stdout.write(`${plan.script}\n`);
    },
});

import { defineCommand } from 'citty';

export default defineCommand({
    meta: {
        name: 'shell-init',
        description:
            'Print shell integration (folder memory in rig sessions and completion) to source from your shell startup file',
    },
    args: {
        shell: {
            type: 'positional',
            description: 'Shell to print it for (zsh)',
            required: true,
        },
    },
    async run({ rawArgs }) {
        const { buildZshInit, planShellInit, SHELL_INIT_USAGE } =
            await import('../core/shell-init.ts');
        const plan = planShellInit(rawArgs);
        if (!plan.ok) {
            process.stderr.write(`⚠️ ${plan.message}\n`);
            process.stderr.write(`${SHELL_INIT_USAGE}\n`);
            process.exitCode = 1;
            return;
        }
        const { main } = await import('../cli.ts');
        process.stdout.write(`${await buildZshInit(main)}\n`);
    },
});

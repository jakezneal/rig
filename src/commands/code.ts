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
    async run({ rawArgs }) {
        const { CODE_USAGE, planCode } = await import('../core/code.ts');
        const plan = planCode(rawArgs);
        if (!plan.ok) {
            process.stderr.write(`⚠️ ${plan.message}\n`);
            if (plan.usage) {
                process.stderr.write(`${CODE_USAGE}\n`);
            }
            process.exitCode = 1;
            return;
        }
        const { findProgram } = await import('../core/exec.ts');
        const code = findProgram('code');
        if (code === null) {
            process.stderr.write(
                "⚠️ The VS Code CLI (code) is not installed (Command Palette: Shell Command: Install 'code' command in PATH)\n",
            );
            process.exitCode = 1;
            return;
        }
        const ssh = findProgram('ssh');
        if (ssh === null) {
            process.stderr.write('⚠️ ssh is not installed\n');
            process.exitCode = 1;
            return;
        }
        process.stdout.write(`${plan.banner}\n`);
        const { openInCode } = await import('../core/launch.ts');
        process.exitCode = await openInCode({
            ssh,
            code,
            host: plan.host,
            dir: plan.target.dir,
            profile: plan.profile,
        });
    },
});

import { defineCommand } from 'citty';

export default defineCommand({
    meta: {
        name: 'clone',
        description:
            'Clone a repo into a client folder on a host, then optionally open it',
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
        url: {
            type: 'positional',
            description: 'Repository URL, as given to git clone',
            required: true,
        },
        name: {
            type: 'positional',
            description: 'Folder name (default: from the URL)',
            required: false,
        },
        // Booleans are declared so citty doesn't count a flag's next token as its value
        code: {
            type: 'boolean',
            description: 'Then open the clone in VS Code',
        },
        claude: {
            type: 'boolean',
            description: 'Then start Claude Code in the clone',
        },
        profile: {
            type: 'string',
            description:
                'VS Code profile to open the clone with (needs --code)',
        },
    },
    async run({ rawArgs }) {
        const { loadConfigOrReport } = await import('../core/config.ts');
        const config = await loadConfigOrReport();
        if (config === null) {
            return;
        }
        const { CLONE_USAGE, planClone } = await import('../core/clone.ts');
        const plan = planClone(rawArgs, config);
        if (!plan.ok) {
            process.stderr.write(`⚠️ ${plan.message}\n`);
            if (plan.usage) {
                process.stderr.write(`${CLONE_USAGE}\n`);
            }
            process.exitCode = 1;
            return;
        }
        const { findProgram, runInherit } = await import('../core/exec.ts');
        let code: string | null = null;
        if (plan.code) {
            code = findProgram('code');
            if (code === null) {
                process.stderr.write(
                    "⚠️ The VS Code CLI (code) is not installed (Command Palette: Shell Command: Install 'code' command in PATH)\n",
                );
                process.exitCode = 1;
                return;
            }
        }
        let mosh: string | null = null;
        if (plan.claude) {
            mosh = findProgram('mosh');
            if (mosh === null) {
                process.stderr.write(
                    '⚠️ mosh is not installed (brew install mosh)\n',
                );
                process.exitCode = 1;
                return;
            }
        }
        const ssh = findProgram('ssh');
        if (ssh === null) {
            process.stderr.write('⚠️ ssh is not installed\n');
            process.exitCode = 1;
            return;
        }
        const { CLAUDE_SCRIPT, moshArgs, sshCloneArgs } =
            await import('../core/remote-script.ts');
        const { host, target } = plan;
        process.stdout.write(`${plan.banner}\n`);
        const cloned = await runInherit([
            ssh,
            ...sshCloneArgs(
                host,
                plan.clientDir,
                target.dir,
                plan.url,
                process.stdin.isTTY === true,
            ),
        ]);
        if (cloned !== 0) {
            process.exitCode = cloned;
            return;
        }
        if (code !== null) {
            const { codeBanner } = await import('../core/code.ts');
            const { openInCode } = await import('../core/launch.ts');
            process.stdout.write(
                `${codeBanner(host, target.label, plan.profile)}\n`,
            );
            const opened = await openInCode({
                ssh,
                code,
                host,
                dir: target.dir,
                profile: plan.profile,
            });
            if (opened !== 0) {
                process.exitCode = opened;
                return;
            }
        }
        if (mosh !== null) {
            const { claudeBanner } = await import('../core/claude.ts');
            process.stdout.write(`${claudeBanner(host, target)}\n`);
            process.exitCode = await runInherit([
                mosh,
                ...moshArgs(host, target, CLAUDE_SCRIPT),
            ]);
        }
    },
});

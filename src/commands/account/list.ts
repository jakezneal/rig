import { defineCommand } from 'citty';

export default defineCommand({
    meta: {
        name: 'list',
        description: 'List the Claude accounts on a host or this machine',
    },
    args: {
        host: {
            type: 'positional',
            description:
                'Host name, as in ~/.ssh/config (leave out for this machine)',
            required: false,
        },
    },
    async run({ rawArgs }) {
        const { processAccountDeps, runAccount } =
            await import('../../core/account.ts');
        process.exitCode = await runAccount(
            'list',
            rawArgs,
            processAccountDeps(),
        );
    },
});

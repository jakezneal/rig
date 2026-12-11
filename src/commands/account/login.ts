import { defineCommand } from 'citty';

export default defineCommand({
    meta: {
        name: 'login',
        description: 'Log in to a Claude account on a host or this machine',
    },
    // Both positionals are optional to citty, so the one-argument local form reaches run;
    // runAccount checks the count
    args: {
        host: {
            type: 'positional',
            description:
                'Host name, as in ~/.ssh/config (leave out for this machine)',
            required: false,
        },
        name: {
            type: 'positional',
            description: 'Account name, a folder in ~/.claude/accounts',
            required: false,
        },
    },
    async run({ rawArgs }) {
        const { processAccountDeps, runAccount } =
            await import('../../core/account.ts');
        process.exitCode = await runAccount(
            'login',
            rawArgs,
            processAccountDeps(),
        );
    },
});

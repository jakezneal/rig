import { defineCommand } from 'citty';

export default defineCommand({
    meta: {
        name: 'delete',
        description:
            'Delete a Claude account, with its login and settings, on a host or this machine',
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
        // Declared so citty doesn't count the next token as its value
        yes: {
            type: 'boolean',
            description:
                "Delete without asking (needed when stdin isn't a terminal)",
        },
    },
    async run({ rawArgs }) {
        const { processAccountDeps, runAccount } =
            await import('../../core/account.ts');
        process.exitCode = await runAccount(
            'delete',
            rawArgs,
            processAccountDeps(),
        );
    },
});

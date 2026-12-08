import { defineCommand } from 'citty';

export default defineCommand({
    meta: {
        name: 'self-update',
        description: 'Update rig to the latest GitHub release',
    },
    async run({ rawArgs }) {
        const { planSelfUpdateArgs, SELF_UPDATE_USAGE } =
            await import('../core/self-update.ts');
        const plan = planSelfUpdateArgs(rawArgs);
        if (!plan.ok) {
            process.stderr.write(`⚠️ ${plan.message}\n`);
            process.stderr.write(`${SELF_UPDATE_USAGE}\n`);
            process.exitCode = 1;
            return;
        }
        const { runSelfUpdate, systemDeps } =
            await import('../core/updater.ts');
        process.exitCode = await runSelfUpdate(systemDeps());
    },
});

import { constants } from 'node:os';

export const findProgram = (name: string): string | null => Bun.which(name);

/**
 * Runs a program with this terminal's stdio and waits. SIGINT and SIGQUIT are ignored while it
 * runs, so Ctrl-C reaches the child and rig doesn't exit and leave it behind. Returns the exit
 * code, or 128 plus the signal number if the child was killed by a signal.
 */
export const runInherit = async (cmd: string[]): Promise<number> => {
    const ignore = () => undefined;
    process.on('SIGINT', ignore);
    process.on('SIGQUIT', ignore);
    try {
        const proc = Bun.spawn({
            cmd,
            stdin: 'inherit',
            stdout: 'inherit',
            stderr: 'inherit',
        });
        const code = await proc.exited;
        if (proc.signalCode) {
            const num =
                constants.signals[
                    proc.signalCode as keyof typeof constants.signals
                ];
            return 128 + (num ?? 0);
        }
        return code;
    } finally {
        process.off('SIGINT', ignore);
        process.off('SIGQUIT', ignore);
    }
};

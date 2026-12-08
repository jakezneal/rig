import { constants } from 'node:os';

export const findProgram = (name: string): string | null => Bun.which(name);

/** The child's exit code, or 128 plus the signal number if a signal killed it. */
const exitStatus = (
    code: number,
    signalCode: string | number | null,
): number => {
    if (signalCode) {
        const num =
            typeof signalCode === 'number'
                ? signalCode
                : constants.signals[
                      signalCode as keyof typeof constants.signals
                  ];
        return 128 + (num ?? 0);
    }
    return code;
};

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
        return exitStatus(code, proc.signalCode);
    } finally {
        process.off('SIGINT', ignore);
        process.off('SIGQUIT', ignore);
    }
};

/**
 * Runs a program with no stdin, its stderr shown on this terminal (or discarded if `quiet`),
 * and its stdout captured. Installs no signal handlers, so Ctrl-C stops both rig and the child.
 * With `timeoutMs`, the child is killed if it is still running after that long. Returns the
 * exit code (or 128 plus the signal number) and everything the child wrote to stdout.
 */
export const runCapture = async (
    cmd: string[],
    options: { timeoutMs?: number; quiet?: boolean } = {},
): Promise<{ exitCode: number; stdout: string }> => {
    const proc = Bun.spawn({
        cmd,
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: options.quiet ? 'ignore' : 'inherit',
        timeout: options.timeoutMs,
        killSignal: 'SIGKILL',
    });
    const [stdout, code] = await Promise.all([
        new Response(proc.stdout).text(),
        proc.exited,
    ]);
    return { exitCode: exitStatus(code, proc.signalCode), stdout };
};

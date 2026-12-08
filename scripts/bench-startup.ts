// Times `rig --help` started three ways: the installed source path (a symlink to index.ts, run
// through its `#!/usr/bin/env bun` shebang), the compiled binary (dist/rig) and, as a reference
// only, `bun index.ts`. The verdict and the budget use the two installs only.
// The samples are interleaved, so a change in machine load hits every way alike.
// Usage: bun scripts/bench-startup.ts [--runs <n>]
import {
    existsSync,
    mkdtempSync,
    readdirSync,
    rmSync,
    statSync,
    symlinkSync,
} from 'node:fs';
import { loadavg, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dir, '..');
const binary = join(root, 'dist/rig');
const WARMUPS = 5;
const BUDGET_MS = 50;

const runsArg = process.argv.indexOf('--runs');
const runs = runsArg === -1 ? 30 : Number(process.argv[runsArg + 1]);
if (!Number.isInteger(runs) || runs < 1) {
    console.error('--runs needs a whole number of at least 1');
    process.exit(2);
}

function newestMtime(path: string): number {
    const stat = statSync(path);
    if (!stat.isDirectory()) return stat.mtimeMs;
    return readdirSync(path).reduce(
        (newest, name) => Math.max(newest, newestMtime(join(path, name))),
        stat.mtimeMs,
    );
}

for (const need of ['bun.lock', 'node_modules']) {
    if (!existsSync(join(root, need))) {
        console.error(`${need} is missing: run \`bun install\` first`);
        process.exit(2);
    }
}

const stale =
    !existsSync(binary) ||
    statSync(binary).mtimeMs <
        Math.max(
            newestMtime(join(root, 'index.ts')),
            newestMtime(join(root, 'src')),
            newestMtime(join(root, 'package.json')),
            newestMtime(join(root, 'bun.lock')),
            statSync(join(root, 'node_modules')).mtimeMs,
        );
if (stale) {
    console.log('Building dist/rig...');
    const build = Bun.spawnSync({
        cmd: ['bun', 'run', 'build'],
        cwd: root,
        stdout: 'inherit',
        stderr: 'inherit',
    });
    if (build.exitCode !== 0) process.exit(build.exitCode ?? 1);
}

function time(cmd: string[]): number {
    const start = Bun.nanoseconds();
    const proc = Bun.spawnSync({
        cmd,
        cwd: root,
        stdout: 'ignore',
        stderr: 'ignore',
    });
    const ms = (Bun.nanoseconds() - start) / 1e6;
    if (proc.exitCode !== 0) {
        console.error(`${cmd.join(' ')} exited ${proc.exitCode}`);
        process.exit(1);
    }
    return ms;
}

function percentile(sorted: number[], p: number): number {
    return sorted[
        Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
    ]!;
}

const linkDir = mkdtempSync(join(tmpdir(), 'rig-bench-'));
const link = join(linkDir, 'rig');
symlinkSync(join(root, 'index.ts'), link);
process.on('exit', () => rmSync(linkDir, { recursive: true, force: true }));

const targets = [
    { name: 'source (symlink, shebang)', cmd: [link, '--help'], install: true },
    { name: 'binary (dist/rig)', cmd: [binary, '--help'], install: true },
    {
        name: 'reference (bun index.ts)',
        cmd: [process.execPath, 'index.ts', '--help'],
        install: false,
    },
];

for (let i = 0; i < WARMUPS; i++) for (const t of targets) time(t.cmd);
const samples = targets.map(() => [] as number[]);
for (let i = 0; i < runs; i++)
    targets.forEach((t, n) => samples[n]!.push(time(t.cmd)));

const results = targets.map((t, n) => {
    const sorted = samples[n]!.sort((a, b) => a - b);
    return {
        name: t.name,
        install: t.install,
        median: percentile(sorted, 50),
        p90: percentile(sorted, 90),
    };
});

for (const r of results)
    console.log(
        `${r.name.padEnd(28)} median ${r.median.toFixed(1)} ms   p90 ${r.p90.toFixed(1)} ms`,
    );
console.log(
    `Load average (1, 5, 15 min): ${loadavg()
        .map((n) => n.toFixed(1))
        .join(', ')}. Results flip when the machine is busy.`,
);
const faster = results
    .filter((r) => r.install)
    .reduce((a, b) => (b.median < a.median ? b : a));
console.log(
    `Faster install: ${faster.name} (${runs} interleaved runs each, after ${WARMUPS} warm-ups)`,
);
if (faster.median > BUDGET_MS) {
    console.error(
        `Over budget: the faster install's median is ${faster.median.toFixed(1)} ms, above ${BUDGET_MS} ms`,
    );
    process.exit(1);
}

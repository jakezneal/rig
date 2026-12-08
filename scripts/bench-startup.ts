// Times `rig --help` started three ways: the installed source path (a symlink to index.ts, run
// through its `#!/usr/bin/env bun` shebang), this Mac's compiled binary (dist/rig-darwin-<arch>)
// and, as a reference only, `bun index.ts`. The budget applies to both installs: the exit code is 1
// if either median is over it. The samples are interleaved, so a change in machine load hits
// every way alike.
// Usage: bun scripts/bench-startup.ts [--runs <n>] [--budget <ms>]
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
import { nativeTarget, TARGETS } from './build.ts';

const root = resolve(import.meta.dir, '..');
const target = nativeTarget();
if (target === undefined) {
    process.stderr.write('bench supports macOS arm64 and x64 only\n');
    process.exit(2);
}
const outfile = TARGETS[target].outfile;
const binary = join(root, outfile);
const WARMUPS = 5;

const runsArg = process.argv.indexOf('--runs');
const runs = runsArg === -1 ? 30 : Number(process.argv[runsArg + 1]);
if (!Number.isInteger(runs) || runs < 1) {
    process.stderr.write('--runs needs a whole number of at least 1\n');
    process.exit(2);
}

const budgetArg = process.argv.indexOf('--budget');
const budget = budgetArg === -1 ? 50 : Number(process.argv[budgetArg + 1]);
if (!Number.isFinite(budget) || budget <= 0) {
    process.stderr.write('--budget needs a number of milliseconds above 0\n');
    process.exit(2);
}

const newestMtime = (path: string): number => {
    const stat = statSync(path);
    if (!stat.isDirectory()) {
        return stat.mtimeMs;
    }
    return readdirSync(path).reduce(
        (newest, name) => Math.max(newest, newestMtime(join(path, name))),
        stat.mtimeMs,
    );
};

for (const need of ['bun.lock', 'node_modules']) {
    if (!existsSync(join(root, need))) {
        process.stderr.write(`${need} is missing: run \`bun install\` first\n`);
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
            newestMtime(join(root, 'scripts/build.ts')),
            newestMtime(join(root, 'bun.lock')),
            statSync(join(root, 'node_modules')).mtimeMs,
        );
if (stale) {
    process.stdout.write(`Building ${outfile}...\n`);
    const build = Bun.spawnSync({
        cmd: [process.execPath, join(root, 'scripts/build.ts'), target],
        cwd: root,
        stdout: 'inherit',
        stderr: 'inherit',
    });
    if (build.exitCode !== 0) {
        process.exit(build.exitCode ?? 1);
    }
}

const time = (cmd: string[]): number => {
    const start = Bun.nanoseconds();
    const proc = Bun.spawnSync({
        cmd,
        cwd: root,
        stdout: 'ignore',
        stderr: 'ignore',
    });
    const ms = (Bun.nanoseconds() - start) / 1e6;
    if (proc.exitCode !== 0) {
        process.stderr.write(`${cmd.join(' ')} exited ${proc.exitCode}\n`);
        process.exit(1);
    }
    return ms;
};

const percentile = (sorted: number[], p: number): number =>
    sorted[
        Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)
    ]!;

const linkDir = mkdtempSync(join(tmpdir(), 'rig-bench-'));
const link = join(linkDir, 'rig');
symlinkSync(join(root, 'index.ts'), link);
process.on('exit', () => rmSync(linkDir, { recursive: true, force: true }));

const targets = [
    { name: 'source (symlink, shebang)', cmd: [link, '--help'], install: true },
    { name: `binary (${outfile})`, cmd: [binary, '--help'], install: true },
    {
        name: 'reference (bun index.ts)',
        cmd: [process.execPath, 'index.ts', '--help'],
        install: false,
    },
];

for (let i = 0; i < WARMUPS; i++) {
    for (const t of targets) {
        time(t.cmd);
    }
}
const samples = targets.map(() => [] as number[]);
for (let i = 0; i < runs; i++) {
    targets.forEach((t, n) => samples[n]!.push(time(t.cmd)));
}

const results = targets.map((t, n) => {
    const sorted = samples[n]!.sort((a, b) => a - b);
    return {
        name: t.name,
        install: t.install,
        median: percentile(sorted, 50),
        p90: percentile(sorted, 90),
    };
});

for (const r of results) {
    process.stdout.write(
        `${r.name.padEnd(34)} median ${r.median.toFixed(1)} ms   p90 ${r.p90.toFixed(1)} ms\n`,
    );
}
process.stdout.write(
    `Load average (1, 5, 15 min): ${loadavg()
        .map((n) => n.toFixed(1))
        .join(', ')}. Results flip when the machine is busy.\n`,
);
const installs = results.filter((r) => r.install);
const faster = installs.reduce((a, b) => (b.median < a.median ? b : a));
process.stdout.write(
    `Faster install: ${faster.name} (${runs} interleaved runs each, after ${WARMUPS} warm-ups)\n`,
);
const over = installs.filter((r) => r.median > budget);
for (const r of over) {
    process.stderr.write(
        `Over budget: ${r.name} median is ${r.median.toFixed(1)} ms, above ${budget} ms\n`,
    );
}
if (over.length > 0) {
    process.exit(1);
}

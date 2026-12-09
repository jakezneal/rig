import {
    chmodSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { TARGETS } from '../scripts/build.ts';

const root = resolve(import.meta.dir, '..');

type Step = {
    name?: string;
    id?: string;
    if?: string;
    uses?: string;
    run?: string;
    with?: Record<string, unknown>;
    env?: Record<string, string>;
};
type Job = {
    name?: string;
    'runs-on'?: string;
    needs?: string | string[];
    uses?: string;
    permissions?: Record<string, string>;
    steps?: Step[];
};
type Workflow = {
    on: Record<string, unknown>;
    permissions: Record<string, string>;
    concurrency?: unknown;
    jobs: Record<string, Job>;
};

const FILES = ['ci.yml', 'release.yml'] as const;

const source = async (file: string): Promise<string> =>
    Bun.file(resolve(root, '.github/workflows', file)).text();

const load = async (file: string): Promise<Workflow> =>
    Bun.YAML.parse(await source(file)) as Workflow;

const steps = (workflow: Workflow, job: string): Step[] =>
    workflow.jobs[job]?.steps ?? [];

const runs = (workflow: Workflow, job: string): string[] =>
    steps(workflow, job).flatMap((s) => (s.run ? [s.run.trim()] : []));

describe.each(FILES)('%s', (file) => {
    test('pins every action to a commit SHA with a version comment', async () => {
        const lines = (await source(file))
            .split('\n')
            .filter((line) => /^\s*(-\s+)?uses:/.test(line));
        expect(lines.length).toBeGreaterThan(0);
        for (const line of lines) {
            const ref = line.replace(/^\s*(-\s+)?uses:\s*/, '');
            if (ref.startsWith('./')) {
                continue;
            }
            expect(ref).toMatch(/^[\w.-]+\/[\w./-]+@[0-9a-f]{40} # v\d+/);
        }
    });

    test('top-level permissions are contents: read', async () => {
        expect((await load(file)).permissions).toEqual({ contents: 'read' });
    });

    test('no run script contains an expression', async () => {
        const workflow = await load(file);
        for (const job of Object.keys(workflow.jobs)) {
            for (const run of runs(workflow, job)) {
                expect(run).not.toContain('${{');
            }
        }
    });
});

describe('ci.yml', () => {
    test('runs on pull requests, pushes to main and workflow_call', async () => {
        const { on } = await load('ci.yml');
        expect(Object.keys(on).sort()).toEqual([
            'pull_request',
            'push',
            'workflow_call',
        ]);
        expect(on.push).toEqual({ branches: ['main'] });
    });

    test('has one checks job on macos-latest', async () => {
        const { jobs } = await load('ci.yml');
        expect(Object.keys(jobs)).toEqual(['checks']);
        expect(jobs.checks?.['runs-on']).toBe('macos-latest');
        expect(jobs.checks?.permissions).toBeUndefined();
    });

    test("checkout doesn't keep the token", async () => {
        const checkout = steps(await load('ci.yml'), 'checks').find((s) =>
            s.uses?.startsWith('actions/checkout@'),
        );
        expect(checkout?.with).toEqual({ 'persist-credentials': false });
    });

    test('sets up Bun from .bun-version', async () => {
        const bun = steps(await load('ci.yml'), 'checks').find((s) =>
            s.uses?.startsWith('oven-sh/setup-bun@'),
        );
        expect(bun?.with).toEqual({ 'bun-version-file': '.bun-version' });
        expect(await Bun.file(resolve(root, '.bun-version')).text()).toMatch(
            /^\d+\.\d+\.\d+\n?$/,
        );
    });

    test('runs the checks in order, then smoke-runs both binaries', async () => {
        const commands = runs(await load('ci.yml'), 'checks');
        const expected = [
            'bun install --frozen-lockfile',
            'bun check',
            'bunx oxlint --deny-warnings index.ts src scripts test',
            'bun run format:check',
            'bun test',
            'bun run build',
        ];
        const at = expected.map((c) => commands.indexOf(c));
        expect(at.every((i) => i !== -1)).toBe(true);
        expect([...at].sort((a, b) => a - b)).toEqual(at);
        const smoke = commands.findIndex((c) =>
            c.includes('dist/rig-darwin-arm64 --version'),
        );
        expect(smoke).toBeGreaterThan(at.at(-1) as number);
        expect(commands[smoke]).toContain(
            'arch -x86_64 dist/rig-darwin-x64 --version',
        );
    });
});

describe('release.yml', () => {
    const RELEASE_PERMISSIONS = {
        contents: 'write',
        'pull-requests': 'write',
        'id-token': 'write',
        attestations: 'write',
    };

    test('runs on pushes to main only', async () => {
        const { on } = await load('release.yml');
        expect(on).toEqual({ push: { branches: ['main'] } });
    });

    test('calls ci.yml, then a release job on macos-latest', async () => {
        const { jobs } = await load('release.yml');
        expect(Object.keys(jobs)).toEqual(['ci', 'release']);
        expect(jobs.ci?.uses).toBe('./.github/workflows/ci.yml');
        expect(jobs.ci?.permissions).toEqual({ contents: 'read' });
        expect(jobs.release?.needs).toBe('ci');
        expect(jobs.release?.['runs-on']).toBe('macos-latest');
    });

    test('the release job adds only the permissions it needs', async () => {
        const { jobs } = await load('release.yml');
        expect(jobs.release?.permissions).toEqual(RELEASE_PERMISSIONS);
    });

    test("checkout doesn't keep the token", async () => {
        const checkout = steps(await load('release.yml'), 'release').find((s) =>
            s.uses?.startsWith('actions/checkout@'),
        );
        expect(checkout?.with).toEqual({ 'persist-credentials': false });
    });

    test('changesets/action tags but leaves the release to gh', async () => {
        const action = steps(await load('release.yml'), 'release').find((s) =>
            s.uses?.startsWith('changesets/action@'),
        );
        // The check step's if: reads steps.changesets.outputs.has-changesets
        expect(action?.id).toBe('changesets');
        expect(action?.with).toEqual({
            'publish-script': 'bun run release',
            'create-github-releases': false,
        });
    });

    test('builds, smoke-runs and sums the binaries before tagging', async () => {
        const all = steps(await load('release.yml'), 'release');
        const index = (match: (s: Step) => boolean) => all.findIndex(match);
        const build = index((s) => s.run?.trim() === 'bun run build');
        const smoke = index(
            (s) =>
                s.run?.includes('dist/rig-darwin-arm64 --version') === true &&
                s.run.includes('arch -x86_64 dist/rig-darwin-x64 --version'),
        );
        const sums = index((s) => s.run?.includes('SHA256SUMS') === true);
        const tag = index(
            (s) => s.uses?.startsWith('changesets/action@') === true,
        );
        expect(build).toBeGreaterThan(-1);
        expect(smoke).toBeGreaterThan(build);
        expect(sums).toBeGreaterThan(smoke);
        expect(tag).toBeGreaterThan(sums);
    });

    test('attests and creates the release only when the tag has no release', async () => {
        const all = steps(await load('release.yml'), 'release');
        const check = all.find((s) => s.run?.includes('git ls-remote'));
        expect(check?.id).toBe('check');
        expect(check?.run).toContain('gh release view');
        // While changesets are pending, the action leaves the Version PR's bumped package.json
        // checked out, so the check would read the next version
        expect(check?.if).toBe(
            "steps.changesets.outputs.has-changesets == 'false'",
        );
        const attest = all.find((s) => s.uses?.startsWith('actions/attest@'));
        const create = all.find((s) => s.run?.includes('gh release create'));
        for (const step of [attest, create]) {
            expect(step?.if).toBe("steps.check.outputs.needed == 'true'");
        }
        expect(attest?.with).toEqual({
            'subject-path': 'dist/rig-darwin-arm64\ndist/rig-darwin-x64\n',
        });
        expect(all.indexOf(attest as Step)).toBeGreaterThan(
            all.indexOf(check as Step),
        );
        expect(all.indexOf(create as Step)).toBeGreaterThan(
            all.indexOf(attest as Step),
        );
    });

    test('the check fails when changesets/action left no tag', async () => {
        const check = steps(await load('release.yml'), 'release').find(
            (s) => s.id === 'check',
        );
        const root = mkdtempSync(join(tmpdir(), 'rig-release-check-'));
        try {
            const bin = join(root, 'bin');
            mkdirSync(bin);
            const stubs: Record<string, string> = {
                bun: 'echo 1.2.3',
                // No matching tag: ls-remote prints nothing and exits 0
                git: 'exit 0',
                gh: `echo "$*" >> "${join(root, 'gh.log')}"`,
            };
            for (const [name, body] of Object.entries(stubs)) {
                writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`);
                chmodSync(join(bin, name), 0o755);
            }
            const output = join(root, 'output');
            writeFileSync(output, '');
            // GitHub runs run: scripts on macOS with bash -e
            const proc = Bun.spawnSync({
                cmd: ['/bin/bash', '-e', '-c', check?.run ?? ''],
                cwd: root,
                env: { PATH: `${bin}:/usr/bin:/bin`, GITHUB_OUTPUT: output },
                stdout: 'pipe',
                stderr: 'pipe',
            });
            expect(proc.exitCode).toBe(1);
            expect(proc.stdout.toString()).toContain(
                '::error::No tag v1.2.3 after changesets/action ran; check its warnings, then rerun this workflow\n',
            );
            expect(readFileSync(output, 'utf8')).not.toContain('needed=');
            expect(existsSync(join(root, 'gh.log'))).toBe(false);
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    test('one gh release create call uploads exactly the binaries and SHA256SUMS', async () => {
        const all = steps(await load('release.yml'), 'release');
        const creates = all.filter((s) => s.run?.includes('gh release create'));
        expect(creates).toHaveLength(1);
        const run = creates[0]?.run ?? '';
        expect(run.match(/gh release create/g)).toHaveLength(1);
        expect(run).not.toContain('gh release upload');
        const command = run.slice(run.indexOf('gh release create'));
        const assets = [...command.matchAll(/\bdist\/(\S+)/g)].map((m) =>
            (m[1] as string).replace(/["']/g, ''),
        );
        const expected = [
            ...Object.values(TARGETS).map((t) => basename(t.outfile)),
            'SHA256SUMS',
        ];
        expect(assets.sort()).toEqual(expected.sort());
        expect(command).toContain('--verify-tag');
        expect(command).toContain('--notes-file');
        expect(run).toContain('bun scripts/release-notes.ts "$VERSION"');
    });

    test('the checksums cover every target', async () => {
        const sums = steps(await load('release.yml'), 'release').find((s) =>
            s.run?.includes('> SHA256SUMS'),
        );
        const names = Object.values(TARGETS).map((t) => basename(t.outfile));
        expect(sums?.run?.trim()).toBe(
            `cd dist && shasum -a 256 ${names.join(' ')} > SHA256SUMS`,
        );
    });

    test('GitHub tokens reach scripts only through env', async () => {
        const all = steps(await load('release.yml'), 'release');
        for (const step of all.filter((s) => s.run?.includes('gh release'))) {
            expect(step.env?.GH_TOKEN).toBe(`\${{ github.token }}`);
        }
    });
});

test('package.json release scripts run Changesets', async () => {
    const { scripts } = await Bun.file(resolve(root, 'package.json')).json();
    expect(scripts.changeset).toBe('changeset');
    expect(scripts.version).toBe('changeset version');
    expect(scripts.release).toBe('changeset publish');
});

test('.changeset/config.json versions and tags the private package', async () => {
    const config = await Bun.file(
        resolve(root, '.changeset/config.json'),
    ).json();
    expect(config.privatePackages).toEqual({ version: true, tag: true });
    expect(config.baseBranch).toBe('main');
    expect(config.commit).toBe(false);
    expect(config.changelog).toBe('@changesets/cli/changelog');
});

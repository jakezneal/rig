import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'bun:test';

const root = resolve(import.meta.dir, '..');
const index = resolve(root, 'index.ts');

function rig(...args: string[]) {
    const proc = Bun.spawnSync({
        cmd: [process.execPath, index, ...args],
        cwd: root,
        stdout: 'pipe',
        stderr: 'pipe',
    });
    // citty colours its help text and upper-cases positional names; compare plain text
    const plain = (text: Buffer) =>
        text.toString().replace(/\u001B\[[0-9;]*m/g, '');
    return {
        exitCode: proc.exitCode,
        stdout: plain(proc.stdout),
        stderr: plain(proc.stderr),
    };
}

describe('help', () => {
    test('rig --help lists connect, code and claude with descriptions', () => {
        const { exitCode, stdout } = rig('--help');
        expect(exitCode).toBe(0);
        expect(stdout).toContain('connect');
        expect(stdout).toContain("Attach to a project's tmux session");
        expect(stdout).toContain('code');
        expect(stdout).toContain('Open a project on a host in VS Code');
        expect(stdout).toContain('claude');
        expect(stdout).toContain('Start Claude Code in a project on a host');
    });

    test("rig --help doesn't list host or account yet", () => {
        const { stdout } = rig('--help');
        expect(stdout).not.toMatch(/^\s+host\b/m);
        expect(stdout).not.toMatch(/^\s+account\b/m);
    });

    test('connect --help shows <host> [client] [repo] and --session', () => {
        const { exitCode, stdout } = rig('connect', '--help');
        expect(exitCode).toBe(0);
        expect(stdout).toMatch(/<HOST> \[CLIENT\] \[REPO\]/);
        expect(stdout).toContain('--session');
        expect(stdout).not.toContain('--profile');
    });

    test('code --help shows <host> <client> [repo] and --profile', () => {
        const { exitCode, stdout } = rig('code', '--help');
        expect(exitCode).toBe(0);
        expect(stdout).toMatch(/<HOST> <CLIENT> \[REPO\]/);
        expect(stdout).toContain('--profile');
    });

    test('claude --help shows <host> <client> [repo]', () => {
        const { exitCode, stdout } = rig('claude', '--help');
        expect(exitCode).toBe(0);
        expect(stdout).toMatch(/<HOST> <CLIENT> \[REPO\]/);
    });
});

describe('skeleton commands', () => {
    for (const name of ['connect', 'code', 'claude']) {
        test(`rig ${name} says it isn't implemented and exits 1`, () => {
            const { exitCode, stdout, stderr } = rig(
                name,
                'jarvis',
                'personal',
                'dotfiles',
            );
            expect(exitCode).toBe(1);
            expect(stderr).toContain(`rig ${name} is not implemented yet`);
            expect(stdout).toBe('');
        });
    }
});

describe('structure', () => {
    test('every entry in main.subCommands is a function, so commands load only when used', async () => {
        const { main } = await import('../src/cli.ts');
        const entries = Object.entries(main.subCommands ?? {});
        expect(entries.map(([name]) => name).sort()).toEqual([
            'claude',
            'code',
            'connect',
        ]);
        for (const [, loader] of entries)
            expect(typeof loader).toBe('function');
    });

    test('index.ts has no static import from src/commands/', async () => {
        const source = await Bun.file(index).text();
        expect(source).not.toMatch(/^\s*import[^\n]*src\/commands\//m);
        expect(source).not.toMatch(/\bfrom\s+["'][^"']*commands\//);
    });

    test('package.json declares the rig bin', async () => {
        const pkg = await Bun.file(resolve(root, 'package.json')).json();
        expect(pkg.bin).toEqual({ rig: './index.ts' });
    });

    test('index.ts starts with a bun shebang and is executable', async () => {
        const source = await Bun.file(index).text();
        expect(source.startsWith('#!/usr/bin/env bun\n')).toBe(true);
        expect(statSync(index).mode & 0o111).not.toBe(0);
    });

    test('./index.ts --help gives the same output as bun index.ts --help', () => {
        const direct = Bun.spawnSync({
            cmd: [index, '--help'],
            cwd: root,
            stdout: 'pipe',
            stderr: 'pipe',
        });
        expect(direct.exitCode).toBe(0);
        expect(direct.stdout.toString().replace(/\u001B\[[0-9;]*m/g, '')).toBe(
            rig('--help').stdout,
        );
    });
});

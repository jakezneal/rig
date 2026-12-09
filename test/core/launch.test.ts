import {
    chmodSync,
    existsSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, test } from 'bun:test';
import { openInCode } from '../../src/core/launch.ts';
import { sshFolderArgs } from '../../src/core/remote-script.ts';

const roots: string[] = [];
afterEach(() => {
    for (const r of roots.splice(0)) {
        rmSync(r, { recursive: true, force: true });
    }
});

/** Fake ssh and code programs, each writing its arguments one per line to its own log. */
const sandbox = (sshReply: string, sshExit = 0) => {
    const root = mkdtempSync(join(tmpdir(), 'rig-launch-'));
    roots.push(root);
    const fake = (name: string, body: string) => {
        const file = join(root, name);
        writeFileSync(
            file,
            `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > "${root}/${name}.log"\n${body}`,
        );
        chmodSync(file, 0o755);
        return file;
    };
    const reply = join(root, 'reply');
    writeFileSync(reply, sshReply);
    const log = (name: string) => {
        const file = join(root, `${name}.log`);
        return existsSync(file)
            ? readFileSync(file, 'utf8').trimEnd().split('\n')
            : null;
    };
    return {
        ssh: fake('ssh', `cat "${reply}"\nexit ${sshExit}\n`),
        code: fake('code', 'exit 7\n'),
        log,
    };
};

describe('openInCode', () => {
    test("looks up the folder, then opens it, returning code's exit code", async () => {
        const sb = sandbox('Welcome\n/home/u/Code/c/r\n');
        const exit = await openInCode({
            ssh: sb.ssh,
            code: sb.code,
            host: 'h',
            dir: 'Code/c/r',
            profile: 'P',
        });
        expect(exit).toBe(7);
        expect(sb.log('ssh')).toEqual(sshFolderArgs('h', 'Code/c/r'));
        expect(sb.log('code')).toEqual([
            '--remote',
            'ssh-remote+h',
            '--profile',
            'P',
            '/home/u/Code/c/r',
        ]);
    });
    test("a failed lookup returns ssh's exit code and opens nothing", async () => {
        const sb = sandbox('', 255);
        const exit = await openInCode({
            ssh: sb.ssh,
            code: sb.code,
            host: 'h',
            dir: 'Code/c/r',
        });
        expect(exit).toBe(255);
        expect(sb.log('code')).toBeNull();
    });
    test('an unreadable reply returns 1 and opens nothing', async () => {
        const sb = sandbox('not a path\n');
        const exit = await openInCode({
            ssh: sb.ssh,
            code: sb.code,
            host: 'h',
            dir: 'Code/c/r',
        });
        expect(exit).toBe(1);
        expect(sb.log('code')).toBeNull();
    });
});

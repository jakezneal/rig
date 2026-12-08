import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'bun:test';
import { machOArch, nativeTarget, TARGETS } from '../scripts/build.ts';

const root = join(import.meta.dir, '..');
const bytes = (...b: number[]) => Uint8Array.from(b);

describe('machOArch', () => {
    test('reads arm64 from a thin 64-bit Mach-O header', () => {
        expect(machOArch(bytes(0xcf, 0xfa, 0xed, 0xfe, 0x0c, 0, 0, 1))).toBe(
            'arm64',
        );
    });
    test('reads x64 from a thin 64-bit Mach-O header', () => {
        expect(machOArch(bytes(0xcf, 0xfa, 0xed, 0xfe, 0x07, 0, 0, 1))).toBe(
            'x64',
        );
    });
    test('rejects a script', () => {
        const header = new TextEncoder().encode('#!/usr/bin/env bun');
        expect(machOArch(header)).toBeNull();
    });
    test('rejects a universal binary', () => {
        expect(machOArch(bytes(0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 2))).toBeNull();
    });
    test('rejects a header shorter than 8 bytes', () => {
        expect(machOArch(bytes(0xcf, 0xfa, 0xed, 0xfe))).toBeNull();
    });
    test('rejects an unknown CPU type', () => {
        expect(
            machOArch(bytes(0xcf, 0xfa, 0xed, 0xfe, 0x12, 0, 0, 0)),
        ).toBeNull();
    });
});

describe('TARGETS', () => {
    test('has exactly the two macOS targets', () => {
        expect(Object.keys(TARGETS).sort()).toEqual([
            'darwin-arm64',
            'darwin-x64',
        ]);
    });
    test('derives every field from the key', () => {
        const targets: Record<
            string,
            { bunTarget: string; outfile: string; arch: string }
        > = TARGETS;
        for (const [key, target] of Object.entries(targets)) {
            expect(target.bunTarget).toBe(`bun-${key}`);
            expect(target.outfile).toBe(`dist/rig-${key}`);
            expect(key.endsWith(`-${target.arch}`)).toBe(true);
        }
    });
});

describe('nativeTarget', () => {
    test('maps macOS CPUs to targets', () => {
        expect(nativeTarget('darwin', 'x64')).toBe('darwin-x64');
        expect(nativeTarget('darwin', 'arm64')).toBe('darwin-arm64');
    });
    test('returns undefined for anything else', () => {
        expect(nativeTarget('linux', 'x64')).toBeUndefined();
        expect(nativeTarget('darwin', 'ia32')).toBeUndefined();
    });
});

describe('package.json scripts', () => {
    test('build scripts go through scripts/build.ts with a target', async () => {
        const { scripts } = await Bun.file(join(root, 'package.json')).json();
        expect(scripts.build).toBe('bun scripts/build.ts');
        for (const key of Object.keys(TARGETS)) {
            expect(scripts[`build:${key}`]).toBe(`bun scripts/build.ts ${key}`);
        }
    });
});

test('importing scripts/build.ts builds nothing', async () => {
    const list = () =>
        existsSync(join(root, 'dist')) ? readdirSync(join(root, 'dist')) : [];
    const before = list().map((n) => [
        n,
        statSync(join(root, 'dist', n)).mtimeMs,
    ]);
    await import(`../scripts/build.ts?again=${Date.now()}`);
    const after = list().map((n) => [
        n,
        statSync(join(root, 'dist', n)).mtimeMs,
    ]);
    expect(after).toEqual(before);
});

export type MachOArch = 'arm64' | 'x64';

const MH_MAGIC_64 = [0xcf, 0xfa, 0xed, 0xfe];
const CPU_TYPE_ARM64 = 0x0100000c;
const CPU_TYPE_X86_64 = 0x01000007;

/** CPU of a thin 64-bit Mach-O file from its first 8 bytes, or null for anything else. */
export const machOArch = (header: Uint8Array): MachOArch | null => {
    if (header.length < 8) {
        return null;
    }
    if (!MH_MAGIC_64.every((byte, i) => header[i] === byte)) {
        return null;
    }
    const cpu = new DataView(
        header.buffer,
        header.byteOffset,
        header.byteLength,
    ).getUint32(4, true);
    if (cpu === CPU_TYPE_ARM64) {
        return 'arm64';
    }
    if (cpu === CPU_TYPE_X86_64) {
        return 'x64';
    }
    return null;
};

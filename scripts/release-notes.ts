// Prints one version's CHANGELOG.md entry, for the GitHub release notes.
// Usage: bun scripts/release-notes.ts <version>   (reads CHANGELOG.md in the current folder)
import { join } from 'node:path';

const escapeRegExp = (text: string): string =>
    text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The body of the `## <version>` section: heading excluded, up to the next `## ` heading,
 * trimmed. Null if there is no such section.
 */
export const changelogEntry = (
    changelog: string,
    version: string,
): string | null => {
    const lines = changelog.replace(/\r\n/g, '\n').split('\n');
    const heading = new RegExp(`^## ${escapeRegExp(version)}\\s*$`);
    const start = lines.findIndex((line) => heading.test(line));
    if (start === -1) {
        return null;
    }
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((line) => line.startsWith('## '));
    return (end === -1 ? rest : rest.slice(0, end)).join('\n').trim();
};

if (import.meta.main) {
    const [version, ...extra] = process.argv.slice(2);
    if (version === undefined || extra.length > 0) {
        process.stderr.write('Usage: bun scripts/release-notes.ts <version>\n');
        process.exit(1);
    }
    const file = Bun.file(join(process.cwd(), 'CHANGELOG.md'));
    const entry = (await file.exists())
        ? changelogEntry(await file.text(), version)
        : null;
    if (entry === null) {
        process.stderr.write(`⚠️ No CHANGELOG entry for ${version}\n`);
        process.exit(1);
    }
    process.stdout.write(`${entry}\n`);
}

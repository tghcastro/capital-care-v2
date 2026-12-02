import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Static: reads the source trees; no module is loaded.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

function sourceFiles(relative: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
    }
  };
  walk(path.join(ROOT, relative));
  return out;
}

describe('Identity boundaries', () => {
  it('BA8 no source reads X-User-Id', () => {
    const trees = ['apps/api/src', 'modules/ledger/src', 'modules/identity/src', 'packages/shared/src'];
    const files = trees.flatMap(sourceFiles).filter((file) => !file.includes(`${path.sep}__test__${path.sep}`));
    expect(files.length).toBeGreaterThan(40);

    const offenders = files.filter((file) => /x-user-id/i.test(fs.readFileSync(file, 'utf8')));

    expect(offenders.map((file) => path.relative(ROOT, file))).toEqual([]);
  });

  it('BA46 the ledger and identity modules never import each other', () => {
    const importsOf = (file: string) =>
      [...fs.readFileSync(file, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
    const ledger = sourceFiles('modules/ledger/src');
    const identity = sourceFiles('modules/identity/src');
    expect(ledger.length).toBeGreaterThan(10);
    expect(identity.length).toBeGreaterThan(5);

    const ledgerOffenders = ledger.filter((f) => importsOf(f).some((s) => s?.includes('@capital-care/identity') || s?.includes('modules/identity')));
    const identityOffenders = identity.filter((f) => importsOf(f).some((s) => s?.includes('@capital-care/ledger') || s?.includes('modules/ledger')));

    expect(ledgerOffenders).toEqual([]);
    expect(identityOffenders).toEqual([]);
  });
});

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// scripts/release.sh (CAP-37) in a throwaway clone whose `origin` is a local bare repository.
const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

let dir: string;
let work: string;
let origin: string;

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout.trim();
}

function commit(message: string): void {
  git(work, 'commit', '-q', '--allow-empty', '-m', message);
  git(work, 'push', '-q', 'origin', 'main');
}

function release(...args: string[]) {
  const result = spawnSync('bash', ['scripts/release.sh', ...args], { cwd: work, encoding: 'utf8' });
  return { code: result.status, stdout: result.stdout, stderr: result.stderr };
}

function remoteTags(): string[] {
  return git(origin, 'tag', '--list').split('\n').filter(Boolean);
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capital-care-release-sh-'));
  origin = path.join(dir, 'origin.git');
  work = path.join(dir, 'work');
  git(dir, 'init', '-q', '--bare', '-b', 'main', origin);
  git(dir, 'clone', '-q', origin, work);
  for (const [key, value] of [
    ['user.email', 'test@example.test'],
    ['user.name', 'Test'],
    ['commit.gpgsign', 'false'],
    ['tag.gpgsign', 'false'],
  ] as const) {
    git(work, 'config', key, value);
  }
  git(work, 'checkout', '-q', '-b', 'main');
  fs.mkdirSync(path.join(work, 'scripts'));
  for (const file of ['release.sh', 'release_notes.py']) {
    fs.copyFileSync(path.join(SCRIPTS, file), path.join(work, 'scripts', file));
  }
  fs.writeFileSync(path.join(work, '.gitignore'), '__pycache__/\n');
  git(work, 'add', '.');
  git(work, 'commit', '-q', '-m', 'feat: first');
  git(work, 'push', '-q', '-u', 'origin', 'main');
  git(work, 'tag', '-a', 'v0.1.0', '-m', 'Release v0.1.0');
  git(work, 'push', '-q', 'origin', 'v0.1.0');
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('release.sh', () => {
  it('picks a minor version for a feat, prints the notes and pushes the tag', () => {
    commit('fix: a\n\nCloses CAP-2');
    commit('feat: b\n\nCloses CAP-3');

    const { code, stdout } = release();

    expect(code).toBe(0);
    expect(stdout).toContain('Release v0.2.0 (commits since v0.1.0 ask for: minor)');
    expect(stdout).toContain('### Closed issues\n\n- CAP-2\n- CAP-3\n');
    expect(remoteTags()).toEqual(['v0.1.0', 'v0.2.0']);
  });

  it('picks a patch version for fixes only', () => {
    commit('fix: a');
    expect(release().code).toBe(0);
    expect(remoteTags()).toEqual(['v0.1.0', 'v0.1.1']);
  });

  it('refuses when there is nothing to release', () => {
    commit('docs: a');
    const { code, stderr } = release();
    expect(code).toBe(1);
    expect(stderr).toContain('Nothing to release: no feat or fix commit since v0.1.0.');
    expect(remoteTags()).toEqual(['v0.1.0']);
  });

  it('refuses to choose a major version on its own', () => {
    commit('feat!: drop the old API');
    const { code, stderr } = release();
    expect(code).toBe(1);
    expect(stderr).toContain('needs a major version (1.0.0)');
    expect(remoteTags()).toEqual(['v0.1.0']);
  });

  it('releases an explicit version chosen by the owner', () => {
    commit('feat!: drop the old API');
    expect(release('v0.2.0').code).toBe(0);
    expect(remoteTags()).toEqual(['v0.1.0', 'v0.2.0']);
  });

  it('refuses an explicit version that is not higher than the last release', () => {
    commit('fix: a');
    for (const version of ['0.1.0', '0.0.9']) {
      const { code, stderr } = release(version);
      expect(code, version).toBe(1);
      expect(stderr).toContain(`${version} is not higher than the last release v0.1.0.`);
    }
    expect(release('1.2').code).toBe(1);
    expect(remoteTags()).toEqual(['v0.1.0']);
  });

  it('creates nothing on a dry run', () => {
    commit('feat: b\n\nCloses CAP-3');
    const { code, stdout } = release('--dry-run');
    expect(code).toBe(0);
    expect(stdout).toContain('## v0.2.0');
    expect(stdout).toContain('Dry run: no tag was created.');
    expect(git(work, 'tag', '--list')).toBe('v0.1.0');
    expect(remoteTags()).toEqual(['v0.1.0']);
  });

  it('refuses to run with uncommitted changes', () => {
    commit('fix: a');
    fs.writeFileSync(path.join(work, 'dirty.txt'), 'x');
    const { code, stderr } = release();
    expect(code).toBe(1);
    expect(stderr).toContain('uncommitted changes');
  });
});

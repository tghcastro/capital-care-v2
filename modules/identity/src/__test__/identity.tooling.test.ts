import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Reads the tooling and documents that follow the switch to signed-in sessions (CAP-5, S7).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const read = (relative: string): string => fs.readFileSync(path.join(ROOT, relative), 'utf8');

function filesUnder(dir: string, ext: string): string[] {
  return fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory()) return filesUnder(relative, ext);
    return entry.name.endsWith(ext) ? [relative] : [];
  });
}

const BRUNO = 'tools/bruno/capital-care';

/** The value of a top-level `name { ... }` block of a .bru file, or '' when absent. */
function block(bru: string, name: string): string {
  const match = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{\\n([\\s\\S]*?)^\\}`, 'm').exec(bru);
  return match?.[1] ?? '';
}

function requestsTo(method: string, urlPath: string): string[] {
  return filesUnder(BRUNO, '.bru')
    .map(read)
    .filter((bru) => block(bru, method).includes(`url: {{baseUrl}}${urlPath}`));
}

/** A line mentioning X-User-Id must say it is history. */
function xUserIdOnlyAsHistory(text: string): string[] {
  return text
    .split('\n')
    .filter((line) => /x-user-id/i.test(line))
    .filter((line) => !/history|before CAP-5|until CAP-5|replaced/i.test(line));
}

describe('Identity tooling', () => {
  it('BA42 the Bruno collection signs in and sends the bearer token', () => {
    const bruFiles = filesUnder(BRUNO, '.bru');
    expect(bruFiles.length).toBeGreaterThan(50);

    // No request, environment or script sends or deletes X-User-Id any more.
    for (const file of bruFiles) {
      expect(read(file), file).not.toMatch(/x-user-id/i);
    }

    // Every request sends the access token: the collection-level header.
    const collection = read(`${BRUNO}/collection.bru`);
    expect(block(collection, 'headers')).toContain('Authorization: Bearer {{accessToken}}');

    // Before the first request, the collection signs in and stores both users' tokens.
    const preRequest = block(collection, 'script:pre-request');
    expect(preRequest).toContain('/auth/sign-in');
    expect(preRequest).toContain('bru.setVar("accessToken"');
    expect(preRequest).toContain('bru.setVar("otherAccessToken"');
    expect(preRequest).toContain('TEST_USER_PASSWORD_PREFIX');

    // A request that overrides Authorization sends another user's token, never a forged id.
    for (const file of bruFiles) {
      const headers = block(read(file), 'headers');
      if (/Authorization:/.test(headers) && file !== `${BRUNO}/collection.bru`) {
        expect(headers, file).toContain('Authorization: Bearer {{otherAccessToken}}');
      }
    }

    // The old "Missing X-User-Id" requests are missing-token requests: no Authorization, 401.
    const missingToken = bruFiles.filter((file) => /without access token|Missing access token/.test(file));
    expect(missingToken.map((file) => path.basename(file)).sort()).toEqual([
      '05 Missing access token.bru',
      '07 Missing access token.bru',
      '07 Missing access token.bru',
      '19 Balance without access token.bru',
    ]);
    for (const file of missingToken) {
      const bru = read(file);
      expect(block(bru, 'script:pre-request'), file).toContain('req.deleteHeader("Authorization")');
      expect(block(bru, 'assert'), file).toContain('res.status: eq 401');
    }

    // Wrong credentials and refresh with no cookie answer 401.
    const signIns = requestsTo('post', '/auth/sign-in');
    const wrong = signIns.filter((bru) => block(bru, 'assert').includes('res.status: eq 401'));
    expect(wrong).toHaveLength(1);
    expect(block(wrong[0] ?? '', 'assert')).toContain('Invalid email or password');
    expect(signIns.some((bru) => block(bru, 'assert').includes('res.status: eq 200'))).toBe(true);

    const refreshes = requestsTo('post', '/auth/refresh');
    expect(refreshes).toHaveLength(1);
    expect(block(refreshes[0] ?? '', 'script:pre-request')).toContain('req.deleteHeader("Cookie")');
    expect(block(refreshes[0] ?? '', 'assert')).toContain('res.status: eq 401');
  });

  it('BA43 the CI image runs start with AUTH_JWT_SECRET and seed the test users', () => {
    const workflow = read('.github/workflows/ci-cd.yml');

    // The secret is a non-secret CI value of at least 32 characters.
    const secret = /^ {2}CI_AUTH_JWT_SECRET: (\S+)$/m.exec(workflow)?.[1] ?? '';
    expect(secret.length).toBeGreaterThanOrEqual(32);
    const prefix = /^ {2}TEST_USER_PASSWORD_PREFIX: (\S+)$/m.exec(workflow)?.[1] ?? '';
    expect(`${prefix}1`.length).toBeGreaterThanOrEqual(12);

    // Every container the pipeline starts gets the secret: smoke, API tests, published image.
    const runs = workflow.split('\n').filter((line) => /docker run /.test(line));
    expect(runs.map((line) => /--name (\S+)/.exec(line)?.[1]).sort()).toEqual(['api-tests', 'published', 'smoke']);
    for (const line of runs) {
      expect(line).toContain('-e AUTH_JWT_SECRET="$CI_AUTH_JWT_SECRET"');
    }

    // The test users are seeded in the API-tests container, after it starts and before Bruno runs.
    const start = workflow.indexOf('docker run -d --name api-tests');
    const seed = workflow.search(
      /docker exec -e TEST_USER_PASSWORD_PREFIX="\$TEST_USER_PASSWORD_PREFIX" api-tests node dist\/seed\.js/,
    );
    const bruno = workflow.indexOf('@usebruno/cli');
    expect(start).toBeGreaterThan(-1);
    expect(seed).toBeGreaterThan(start);
    expect(bruno).toBeGreaterThan(seed);
  });

  it('BA44 the documents describe the bearer token and not X-User-Id', () => {
    const D = 'docs/tech/definitions/';
    const expectations: Record<string, string[]> = {
      [`${D}security.md`]: [
        'Authorization: Bearer',
        'cc_refresh',
        'AUTH_JWT_SECRET',
        'AUTH_ACCESS_TOKEN_TTL_SECONDS',
        'AUTH_SESSION_IDLE_TTL_SECONDS',
        'AUTH_COOKIE_SECURE',
        'requireUser',
        'modules/identity',
        'db:seed',
      ],
      [`${D}web.md`]: ['Authorization: Bearer', 'cc_refresh', '/sign-in', '/settings/password', '/auth/refresh'],
      [`${D}logging.md`]: ['auth.sign_in', 'auth.sign_out', 'auth.password_change', 'u***1@capital-care.test'],
      [`${D}ci-cd.md`]: ['AUTH_JWT_SECRET', 'seed.js', 'TEST_USER_PASSWORD_PREFIX', 'Authorization: Bearer'],
      [`${D}architecture.md`]: [
        'modules/identity',
        'requireUser',
        'AUTH_JWT_SECRET',
        'AUTH_ACCESS_TOKEN_TTL_SECONDS',
        'AUTH_SESSION_IDLE_TTL_SECONDS',
        'AUTH_COOKIE_SECURE',
        'TEST_USER_PASSWORD_PREFIX',
      ],
      [`${D}database.md`]: [
        'modules/identity/src/shared/persistence/migrations',
        '__drizzle_migrations_identity',
        'user_session',
      ],
      '.env.example': [
        'AUTH_JWT_SECRET',
        'AUTH_ACCESS_TOKEN_TTL_SECONDS',
        'AUTH_SESSION_IDLE_TTL_SECONDS',
        'AUTH_COOKIE_SECURE',
        'TEST_USER_PASSWORD_PREFIX',
      ],
      'tools/AGENTS.md': ['Authorization: Bearer {{accessToken}}', 'TEST_USER_PASSWORD_PREFIX', 'Auth/'],
      'README.md': [
        'Authorization: Bearer',
        'cc_refresh',
        'AUTH_JWT_SECRET',
        'pnpm db:seed',
        'modules/identity',
        '/sign-in',
      ],
    };

    expect(Object.keys(expectations)).toHaveLength(9);
    for (const [file, terms] of Object.entries(expectations)) {
      const text = read(file);
      for (const term of terms) {
        expect(text, `${file} names ${term}`).toContain(term);
      }
      expect(xUserIdOnlyAsHistory(text), `${file} mentions X-User-Id outside history`).toEqual([]);
    }
  });
});

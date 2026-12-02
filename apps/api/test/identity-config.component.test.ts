import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getIdentityConfig } from '@capital-care/identity';
import { closeLedgerDatabase } from '@capital-care/ledger';
import { closeIdentityDatabase } from '@capital-care/identity';
import { createApp } from '../src/app.js';

// Component: createApp() refuses to start on a bad auth setting (the assembly main.ts uses).
const VARS = ['DB_PATH', 'AUTH_JWT_SECRET', 'AUTH_ACCESS_TOKEN_TTL_SECONDS', 'AUTH_SESSION_IDLE_TTL_SECONDS'] as const;
const saved = Object.fromEntries(VARS.map((name) => [name, process.env[name]]));
let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'capital-care-config-'));
  process.env.DB_PATH = path.join(dir, 'test.db');
});

afterEach(() => {
  closeLedgerDatabase();
  closeIdentityDatabase();
  fs.rmSync(dir, { recursive: true, force: true });
  for (const name of VARS) {
    const value = saved[name];
    if (value === undefined) Reflect.deleteProperty(process.env, name);
    else process.env[name] = value;
  }
});

describe('Identity config', () => {
  it('BA9 AUTH_JWT_SECRET must be at least 32 characters', () => {
    Reflect.deleteProperty(process.env, 'AUTH_JWT_SECRET');
    expect(() => createApp()).toThrow(/AUTH_JWT_SECRET/);

    process.env.AUTH_JWT_SECRET = 's'.repeat(31);
    expect(() => createApp()).toThrow(/AUTH_JWT_SECRET/);

    process.env.AUTH_JWT_SECRET = 's'.repeat(32);
    expect(() => createApp()).not.toThrow();
  });

  it('BA10 the lifetimes must be whole numbers of at least 1', () => {
    for (const name of ['AUTH_ACCESS_TOKEN_TTL_SECONDS', 'AUTH_SESSION_IDLE_TTL_SECONDS'] as const) {
      for (const value of ['0', '-1', '1.5', 'abc', '']) {
        process.env[name] = value;
        expect(() => createApp(), `${name}=${value}`).toThrow(new RegExp(name));
      }
      process.env[name] = '1';
      expect(() => createApp()).not.toThrow();
      closeLedgerDatabase();
      closeIdentityDatabase();
      Reflect.deleteProperty(process.env, name);
    }
  });

  it('BA10 the lifetimes default to 900 and 604800', () => {
    Reflect.deleteProperty(process.env, 'AUTH_ACCESS_TOKEN_TTL_SECONDS');
    Reflect.deleteProperty(process.env, 'AUTH_SESSION_IDLE_TTL_SECONDS');

    const config = getIdentityConfig();

    expect(config.accessTokenTtlSeconds).toBe(900);
    expect(config.sessionIdleTtlSeconds).toBe(604800);
    expect(() => createApp()).not.toThrow();
  });
});

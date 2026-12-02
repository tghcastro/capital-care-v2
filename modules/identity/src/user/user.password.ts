/**
 * Password hashing with Argon2id (plan door 3) and the password rule.
 */

import { hash, verify } from '@node-rs/argon2';
import type { PasswordHasher } from './user.types.js';

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

// @node-rs/argon2: algorithm 2 is Argon2id; the other options keep the library defaults.
const ARGON2ID = 2;

export const argon2Hasher: PasswordHasher = {
  hash: (password) => hash(password, { algorithm: ARGON2ID }),
  verify: async (passwordHash, password) => {
    try {
      return await verify(passwordHash, password);
    } catch {
      return false;
    }
  },
};

export function isValidPasswordLength(password: string): boolean {
  const length = [...password].length;
  return length >= PASSWORD_MIN_LENGTH && length <= PASSWORD_MAX_LENGTH;
}

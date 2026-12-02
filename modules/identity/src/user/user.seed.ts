/**
 * Creates the five test users (S5). Existing users are skipped and keep their password.
 */

import { PASSWORD_MIN_LENGTH, isValidPasswordLength } from './user.password.js';
import type { UserService } from './user.service.js';

export const TEST_USER_COUNT = 5;

export function testUserEmail(n: number): string {
  return `user${n}@capital-care.test`;
}

/** Checks the prefix before any user is created; returns the process exit code. */
export async function seedTestUsersWith(
  service: UserService,
  prefix: string | undefined,
  print: (line: string) => void,
): Promise<number> {
  if (!prefix || !isValidPasswordLength(`${prefix}${TEST_USER_COUNT}`)) {
    print(
      `TEST_USER_PASSWORD_PREFIX must be set, and <prefix><n> must be at least ${PASSWORD_MIN_LENGTH} characters; no user was created`,
    );
    return 1;
  }
  for (let n = 1; n <= TEST_USER_COUNT; n += 1) {
    const email = testUserEmail(n);
    const outcome = await service.createUserIfMissing({
      email,
      name: `Test User ${n}`,
      password: `${prefix}${n}`,
    });
    print(outcome === 'created' ? `created ${email}` : `skipped ${email} (already exists)`);
  }
  return 0;
}

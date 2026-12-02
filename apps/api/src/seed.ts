/**
 * Test users
 *
 * Creates user1@capital-care.test to user5@capital-care.test with passwords
 * `<TEST_USER_PASSWORD_PREFIX><n>`; users that exist are skipped and keep their
 * password. Run after the migration step (`pnpm db:seed`, or `node dist/seed.js`
 * in the image). Never called by main.ts.
 */

import { closeIdentityDatabase, seedTestUsers } from '@capital-care/identity';

try {
  process.exitCode = await seedTestUsers();
} finally {
  closeIdentityDatabase();
}

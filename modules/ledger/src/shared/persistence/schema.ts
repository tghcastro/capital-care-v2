/**
 * Schema barrel export for Drizzle Kit
 *
 * This file aggregates all entity/table definitions from the module.
 * Each aggregate owns its own entity file (e.g. account/account.entity.ts);
 * they are re-exported here to give drizzle-kit a single entry point
 * for generating migrations. The `user` table belongs to modules/identity
 * (CAP-5); ledger rows keep only the owner's id in `userId`.
 */

export * from '../../account/account.entity.js';
export * from '../../category/category.entity.js';
export * from '../../transaction/transaction.entity.js';

/**
 * The audit record of sign-in, sign-out and password change events (plan door 5).
 * One line per event; never a password or a token.
 */

import type { IdentityLogger } from './user.types.js';

export type AuditEvent = 'auth.sign_in' | 'auth.sign_out' | 'auth.password_change';
export type AuditReason =
  | 'unknown_email'
  | 'wrong_password'
  | 'user_deleted'
  | 'no_session'
  | 'wrong_current_password'
  | 'invalid_new_password';

/** `u***1@capital-care.test`: first and last character of the local part, the whole domain. */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  const local = at === -1 ? email : email.slice(0, at);
  const domain = at === -1 ? '' : email.slice(at);
  const chars = [...local];
  if (chars.length === 0) return `***${domain}`;
  if (chars.length <= 2) return `${chars[0]}***${domain}`;
  return `${chars[0]}***${chars[chars.length - 1]}${domain}`;
}

export interface AuditEntry {
  event: AuditEvent;
  outcome: 'success' | 'failure';
  reason?: AuditReason;
  userId?: string;
  email?: string;
}

export function writeAudit(logger: IdentityLogger, entry: AuditEntry): void {
  const record: Record<string, unknown> = { event: entry.event, outcome: entry.outcome };
  if (entry.reason) record.reason = entry.reason;
  if (entry.userId) record.userId = entry.userId;
  if (entry.email) record.email = maskEmail(entry.email);
  logger.info(record, entry.event);
}

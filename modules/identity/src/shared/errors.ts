/**
 * Errors of the identity module. The auth router turns each into its status and an RFC 7807
 * style body `{ type, detail }`, like the ledger's controllers.
 */

export abstract class IdentityError extends Error {
  abstract readonly statusCode: number;
  abstract readonly type: string;

  constructor(message: string) {
    super(message);
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class UnauthorizedError extends IdentityError {
  readonly statusCode = 401;
  readonly type = 'UnauthorizedError';
}

export class ValidationError extends IdentityError {
  readonly statusCode = 400;
  readonly type = 'ValidationError';
}

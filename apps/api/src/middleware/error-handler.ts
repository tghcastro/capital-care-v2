/**
 * Final error-handling middleware (last in the chain).
 *
 * - A ledger `DomainError` is an expected error: it answers its status and message.
 * - A body-parser error is a client mistake: it answers its 4xx with a fixed message, never the
 *   parser's own text.
 * - Anything else is unexpected: the caller gets `500` "Something went wrong" with a random
 *   reference, and the full error goes to the structured logs under the same reference
 *   (docs/tech/definitions/logging.md). The log record never holds the request body, headers,
 *   query values or the parameters of a failed SQL query.
 */

import { randomUUID } from 'node:crypto';
import { STATUS_CODES } from 'node:http';
import type { ErrorRequestHandler } from 'express';
import { DomainError } from '@capital-care/ledger';

export interface ErrorLogger {
  error(record: Record<string, unknown>, message: string): void;
}

interface LoggedError {
  type: string;
  message: string;
  stack: string[];
  code?: string;
  cause?: LoggedError;
}

/** Causes logged below the error itself; also ends a cause chain that loops back on itself. */
const MAX_CAUSE_DEPTH = 5;

/** Drizzle's `DrizzleQueryError` appends `\nparams: <values>` to its message: keep the SQL only. */
function sanitizeMessage(message: string): string {
  const paramsAt = message.search(/\r?\nparams:/);
  return paramsAt === -1 ? message : message.slice(0, paramsAt);
}

/** Only the frames: the first lines of `stack` repeat the message, parameters included. */
function stackFrames(stack: unknown): string[] {
  if (typeof stack !== 'string') return [];
  return stack
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .map((line) => line.trim());
}

function describeError(value: unknown, depth = 0): LoggedError {
  // A thrown string or object may hold anything: log only its kind, never its content.
  if (!(value instanceof Error)) {
    return { type: typeof value, message: 'non-Error value thrown', stack: [] };
  }
  const logged: LoggedError = {
    type: value.name || value.constructor.name,
    message: sanitizeMessage(value.message),
    stack: stackFrames(value.stack),
  };
  const code = (value as { code?: unknown }).code;
  if (typeof code === 'string') logged.code = code;
  if (value.cause !== undefined && depth < MAX_CAUSE_DEPTH) {
    logged.cause = describeError(value.cause, depth + 1);
  }
  return logged;
}

/** body-parser's errors carry a `type` such as `entity.parse.failed` and a 4xx `status`. */
function clientErrorOf(err: unknown): { status: number; title: string; detail: string } | null {
  if (typeof err !== 'object' || err === null) return null;
  const { type, status, expose } = err as { type?: unknown; status?: unknown; expose?: unknown };
  if (type === 'entity.parse.failed') {
    return { status: 400, title: 'Bad Request', detail: 'The request body is not valid JSON' };
  }
  if (type === 'entity.too.large') {
    return { status: 413, title: 'Payload Too Large', detail: 'The request body is too large' };
  }
  if (
    typeof type === 'string' &&
    expose === true &&
    typeof status === 'number' &&
    status >= 400 &&
    status < 500
  ) {
    return {
      status,
      title: STATUS_CODES[status] ?? 'Bad Request',
      detail: 'The request could not be read',
    };
  }
  return null;
}

export function createErrorHandler(logger: ErrorLogger): ErrorRequestHandler {
  return (err: unknown, req, res, _next) => {
    if (err instanceof DomainError) {
      res.status(err.statusCode).json({
        type: 'about:blank',
        title: err.constructor.name,
        status: err.statusCode,
        detail: err.message,
        instance: req.url,
      });
      return;
    }

    const clientError = clientErrorOf(err);
    if (clientError) {
      res
        .status(clientError.status)
        .json({ type: 'about:blank', ...clientError, instance: req.url });
      return;
    }

    const reference = randomUUID();
    logger.error(
      { reference, method: req.method, path: req.path, status: 500, err: describeError(err) },
      'unexpected error'
    );
    res.status(500).json({
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
      detail: 'Something went wrong',
      instance: req.url,
      reference,
    });
  };
}

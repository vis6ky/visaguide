import type { NextFunction, Request, Response } from 'express';

export function errorHandlerMiddleware(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  const status =
    typeof err === 'object' &&
    err !== null &&
    'status' in err &&
    typeof (err as { status?: unknown }).status === 'number'
      ? (err as { status: number }).status
      : 500;

  if (status >= 500) {
    console.error(
      'Unhandled API error:',
      err instanceof Error ? err.message : 'Internal server error'
    );
  }

  if (res.headersSent) {
    return;
  }

  res.status(status).json({
    error:
      status === 400
        ? 'Malformed JSON request payload.'
        : status >= 500
          ? 'Internal server error.'
          : err instanceof Error
            ? err.message
            : 'Request failed.',
  });
}

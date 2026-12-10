/** Domain errors with stable codes the REST layer maps onto HTTP status codes. */
export class GatewayError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status: number = 500,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'GatewayError';
  }
}

export const badRequest = (msg: string, details?: unknown) =>
  new GatewayError('bad_request', msg, 400, details);

export const unauthorized = (msg = 'unauthorized') =>
  new GatewayError('unauthorized', msg, 401);

export const forbidden = (msg = 'forbidden') =>
  new GatewayError('forbidden', msg, 403);

export const notFound = (msg = 'not found') =>
  new GatewayError('not_found', msg, 404);

export const quotaExceeded = (msg: string, details?: unknown) =>
  new GatewayError('quota_exceeded', msg, 429, details);

export const upstream = (msg: string, details?: unknown) =>
  new GatewayError('upstream_error', msg, 502, details);

export const validationFailed = (msg: string, details?: unknown) =>
  new GatewayError('validation_failed', msg, 422, details);

export const failedJob = (msg: string, details?: unknown) =>
  new GatewayError('job_failed', msg, 422, details);

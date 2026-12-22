/** The gateway appends the address it saw; whatever stands before it in X-Forwarded-For, the client wrote. */
export const clientOf = (request: Request): string =>
  request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim() || request.headers.get('x-real-ip')?.trim() || 'unknown'

import { ApiError } from '@/lib/api/api-error'
import { NEEDS_PERSON } from './wire'

export class ConnectorNeedsPersonError extends ApiError {
  constructor(summary: string) {
    super(403, 'CONNECTOR_NEEDS_PERSON', 'The person decides this call on its card.', { reason: NEEDS_PERSON, summary })
  }
}

export class ConnectorSignInError extends ApiError {
  constructor(connector: string) {
    super(409, 'CONNECTOR_SIGNED_OUT', `${connector} does not accept the sign-in. The person signs in again on the Connectors page.`, {
      reason: 'connector-signed-out',
      connector,
    })
  }
}

export class ConnectorUnreachableError extends ApiError {
  constructor(connector: string) {
    super(502, 'CONNECTOR_UNREACHABLE', `${connector} did not answer as an MCP server. Nothing is known about whether it did anything.`, {
      reason: 'connector-unreachable',
      connector,
    })
  }
}

export class ConnectorAddressError extends ApiError {
  constructor(message: string) {
    super(400, 'CONNECTOR_ADDRESS', message, { reason: 'connector-address' })
  }
}

type ErrorClass<T extends Error> = abstract new (...args: never[]) => T

export function foundIn<T extends Error>(error: unknown, kind: ErrorClass<T>): T | null {
  let current: unknown = error
  for (let depth = 0; depth < 6 && current instanceof Error; depth += 1) {
    if (current instanceof kind) return current
    current = current.cause
  }
  return null
}

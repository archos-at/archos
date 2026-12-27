import { ProtocolError, ProtocolErrorCode, ResourceNotFoundError } from '@modelcontextprotocol/server'
import type { ReadRefusal } from '../discovery'

export function resourceError(uri: string, { refusal, status }: ReadRefusal): ProtocolError {
  return status < 500 ? new ResourceNotFoundError(uri, refusal) : new ProtocolError(ProtocolErrorCode.InternalError, refusal)
}

export function throwIfBroken(uri: string, read: { body: unknown } | ReadRefusal): void {
  if ('refusal' in read && read.status >= 500) throw resourceError(uri, read)
}

import type { FilesRefused } from '../files-contract/types.generated'
import type { FILES_ROUTES } from './routes'

export class FilesRefusal extends Error {
  constructor(
    readonly route: keyof typeof FILES_ROUTES,
    readonly status: number,
    readonly refused: FilesRefused
  ) {
    super(`the file service refused ${route}: ${refused.error} (${refused.message})`)
    this.name = 'FilesRefusal'
  }
}

export class FilesContractBroken extends Error {
  constructor(
    readonly route: keyof typeof FILES_ROUTES,
    readonly status: number,
    readonly body: string
  ) {
    super(`the file service answered ${route} with ${status} outside its contract: ${body.slice(0, 2000)}`)
    this.name = 'FilesContractBroken'
  }
}

export class FilesUnreachable extends Error {
  constructor(
    readonly route: keyof typeof FILES_ROUTES,
    readonly reason: string,
    cause: unknown
  ) {
    super(`the file service was not reached for ${route} (${reason})`, { cause })
    this.name = 'FilesUnreachable'
  }
}

const MAX_CAUSE_DEPTH = 5

export function filesUnreachable(error: unknown): FilesUnreachable | undefined {
  let current = error
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current instanceof Error; depth += 1) {
    if (current instanceof FilesUnreachable) return current
    current = current.cause
  }
  return undefined
}

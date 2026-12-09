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

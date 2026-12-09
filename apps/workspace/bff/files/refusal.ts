import type { FILES_ROUTES, FilesRefused } from '../files-contract.generated'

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

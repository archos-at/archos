import { ConflictError } from '@/lib/api/errors'
import type { OlderRevisionChoice, OlderTitleBlock } from './sheet-revisions-wire'

/** An upload that would land as the next revision while its title block reads older: it waits for "Upload anyway". */
export class OlderTitleBlockError extends ConflictError {
  constructor(readonly older: OlderTitleBlock) {
    super('This file’s title block reads older than the current revision. Send olderRevision: accept to upload it anyway.', older)
  }
}

export function readOlderRevisionChoice(value: FormDataEntryValue | null): OlderRevisionChoice | undefined {
  return value === 'warn' || value === 'accept' ? value : undefined
}

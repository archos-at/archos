/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_UPLOAD_BATCH_EFFECTS } from '@/lib/db/schema/upload-batches'
import {
  ARCHIVE_THREAD_RENDER_EFFECTS,
  INBOUND_ATTACHMENT_EFFECTS,
  INBOUND_THREAD_APPEND_EFFECTS,
} from './batch-effects'

describe('who hears what when filed mail lands', () => {
  it('names every effect the batch row has, so a sixth column is decided here too', () => {
    for (const effects of [
      INBOUND_ATTACHMENT_EFFECTS,
      INBOUND_THREAD_APPEND_EFFECTS,
      ARCHIVE_THREAD_RENDER_EFFECTS,
    ]) {
      expect(Object.keys(effects).sort()).toEqual(Object.keys(DEFAULT_UPLOAD_BATCH_EFFECTS).sort())
    }
  })
})

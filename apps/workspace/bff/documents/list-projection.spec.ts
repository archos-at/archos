/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { makeDocument } from '@/test-utils/db-fixtures'
import { deliveredAs } from './index-in-name'
import { toDocumentWireRow } from './list-projection'

describe('toDocumentWireRow', () => {
  it('says the index of the name the file arrived under where the title block prints another', () => {
    const row = makeDocument({
      filename: 'Plan.pdf',
      contentHash: 'sha256:aa',
      pageCount: 1,
      metadata: deliveredAs('Plan_Index_B.pdf', 'sha256:aa'),
      revisionFacts: { revision: 'C' },
    } as never)

    expect(toDocumentWireRow({ ...row, assignees: [] } as never).revisionFacts).toEqual({ revision: 'C', fileNameSaysIndex: 'B' })
  })
})

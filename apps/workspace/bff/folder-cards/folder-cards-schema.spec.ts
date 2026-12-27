// @disk-inputs: tests/fixtures/folder-cards.schema.json
/**
 * @vitest-environment node
 */
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { expectGenerated } from '@/test-utils/generated-file'
import { folderCardsJsonSchema } from './folder-cards-schema'
import { FOLDER_CARD_WIRE_SCHEMAS } from './types'

const FIXTURE = join(process.cwd(), 'tests/fixtures/folder-cards.schema.json')

describe('folder card JSON Schema', () => {
  it('matches the committed fixture the Python tier loads', () => {
    const generated = `${JSON.stringify(folderCardsJsonSchema(), null, 2)}\n`
    expectGenerated(FIXTURE, generated)
  })

  it('exports every schema the contract map names, and only those', () => {
    expect(Object.keys(folderCardsJsonSchema().$defs as object).sort()).toEqual(
      Object.keys(FOLDER_CARD_WIRE_SCHEMAS).sort(),
    )
  })
})

/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import * as agent from '@/shared/vocabularies.generated'
import {
  OFFICE_SHELF_COLLECTION_PREFIX,
  OFFICE_SHELF_COLLECTION_PREFIXES,
  OFFICE_SHELF_TARGET_COLLECTION_PREFIX,
} from './collection-prefix'

describe('the office-shelf collection prefix', () => {
  it('is the same constant in TypeScript and Python', () => {
    expect([OFFICE_SHELF_TARGET_COLLECTION_PREFIX, OFFICE_SHELF_COLLECTION_PREFIX]).toEqual(agent.OFFICE_SHELF_COLLECTION_PREFIXES)
  })

  it('names the new prefix before the old one', () => {
    expect(OFFICE_SHELF_COLLECTION_PREFIXES).toEqual(['office_shelf_', 'archiv_'])
  })
})

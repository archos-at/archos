/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'

import catalogFixture from '../../tests/fixtures/retrieval_settings_catalog.json'

import {
  RETRIEVAL_SETTINGS,
  validateRetrievalSettingValue,
} from './catalog'

describe('retrieval settings catalog', () => {
  it('matches the cross-language contract fixture byte-for-byte', () => {
    expect(
      RETRIEVAL_SETTINGS.map(({ key, defaultValue, min, max, allowedValues, label, description }) => ({
        key,
        defaultValue,
        min,
        max,
        ...(allowedValues ? { allowedValues: [...allowedValues] } : {}),
        label,
        description,
      }))
    ).toEqual(catalogFixture)
  })
})

describe('validateRetrievalSettingValue', () => {
  it('accepts values at the bounds', () => {
    expect(validateRetrievalSettingValue('knowledge.top_k', 1)).toBeNull()
    expect(validateRetrievalSettingValue('knowledge.top_k', 50)).toBeNull()
    expect(validateRetrievalSettingValue('knowledge.max_chunks_per_document', 0)).toBeNull()
  })

  it('rejects values outside the bounds', () => {
    expect(validateRetrievalSettingValue('knowledge.top_k', 0)).toMatch(/zwischen 1 und 50/)
    expect(validateRetrievalSettingValue('knowledge.top_k', 51)).toMatch(/zwischen 1 und 50/)
  })

  it('rejects non-integers', () => {
    expect(validateRetrievalSettingValue('knowledge.top_k', 8.5)).toMatch(/ganze Zahlen/)
  })

  it('enforces the discrete RIS page sizes over the numeric range', () => {
    expect(validateRetrievalSettingValue('ris.page_size', 20)).toBeNull()
    expect(validateRetrievalSettingValue('ris.page_size', 30)).toMatch(/nur 10, 20, 50, 100/)
  })

  it('rejects unknown keys', () => {
    expect(validateRetrievalSettingValue('unknown.key', 1)).toMatch(/Unbekannte Einstellung/)
  })
})

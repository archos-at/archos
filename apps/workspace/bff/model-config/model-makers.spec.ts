import { describe, expect, it } from 'vitest'
import records from './model-makers.json'
import { makerOf } from './model-makers'

describe('the company a model belongs to', () => {
  it('is read from the record of the vendor that heads its id, with the country of its seat', () => {
    expect(makerOf('anthropic/claude-opus-5.5')).toEqual({ company: 'Anthropic', seatCountryId: 'US' })
    expect(makerOf('mistralai/mistral-large')).toEqual({ company: 'Mistral AI', seatCountryId: 'FR' })
  })

  it('is unknown for a vendor no record holds, and for an id without a vendor', () => {
    expect(makerOf('typesafe/jev-1.13')).toBeNull()
    expect(makerOf('gpt-6-luna')).toBeNull()
    expect(makerOf('/gpt-6-luna')).toBeNull()
  })

  it('has one record per vendor, each with a country written as two capital letters', () => {
    const vendors = records.map(({ vendor }) => vendor)
    expect(new Set(vendors).size).toBe(vendors.length)
    for (const record of records) expect(record.country).toMatch(/^[A-Z]{2}$/)
  })
})

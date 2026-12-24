import { describe, expect, it } from 'vitest'
import records from './model-makers.json'
import { makerOf, modelName, modelsNamed } from './model-makers'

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

describe('the name a person reads for a model', () => {
  it('is the catalogue’s name, without the company that stands beside it already', () => {
    expect(modelName('anthropic/claude-opus-5.5', 'Anthropic: Claude Opus 5.5')).toBe('Claude Opus 5.5')
    expect(modelName('openai/gpt-6-luna', 'GPT-6 Luna')).toBe('GPT-6 Luna')
  })

  it('is made from the id where the catalogue has none, spelled as the maker’s record spells its words', () => {
    expect(modelName('anthropic/claude-opus-5.5')).toBe('Claude Opus 5.5')
    expect(modelName('openai/gpt-6-luna')).toBe('GPT 6 Luna')
    expect(modelName('openai/gpt-6-luna', 'openai/gpt-6-luna')).toBe('GPT 6 Luna')
    expect(modelName('deepseek/deepseek-v4-flash:free')).toBe('DeepSeek V4 Flash')
    expect(modelName('typesafe/jev-1.13')).toBe('Jev 1.13')
  })

  it('names each model of a list with fallbacks', () => {
    expect(modelsNamed('anthropic/claude-opus-5.5, openai/gpt-6-luna', (id) => (id === 'openai/gpt-6-luna' ? 'OpenAI: GPT-6 Luna' : null))).toBe('Claude Opus 5.5, GPT-6 Luna')
  })

  it('spells only words of the record’s own vendor', () => {
    for (const record of records as { vendor: string; spelled?: Record<string, string> }[]) {
      for (const [word, spelled] of Object.entries(record.spelled ?? {})) {
        expect(word).toMatch(/^[a-z0-9.]+$/)
        expect(spelled.toLowerCase()).toBe(word)
      }
    }
  })
})

import { describe, expect, it } from 'vitest'
import { agreementQuote, quoteOccursIn, TOPIC_TAGS_MAX, topicTags } from './topic-vocabulary'

describe('topicTags', () => {
  it('keeps each tag once, trimmed, in the order given, up to the limit', () => {
    expect(topicTags([' A-201 ', 'DG', 'a-201', '', 'Dachgeschoss'])).toEqual(['A-201', 'DG', 'Dachgeschoss'])
    expect(topicTags(Array.from({ length: 30 }, (_, index) => `T${index}`))).toHaveLength(TOPIC_TAGS_MAX)
  })
})

describe('agreement quotes', () => {
  const mail = 'Sehr geehrte Damen und Herren,\n\nwir bestätigen die Lastannahme\n  von 5,0 kN/m² für den Träger DG.\nMfG'

  it('folds whitespace so a quote taken across a line break still matches', () => {
    expect(agreementQuote('  die Lastannahme\n  von 5,0 kN/m² ')).toBe('die Lastannahme von 5,0 kN/m²')
    expect(quoteOccursIn(mail, 'die Lastannahme von 5,0 kN/m²')).toBe(true)
  })

  it('refuses a quote the mail does not contain, or an empty one', () => {
    expect(quoteOccursIn(mail, 'von 6,0 kN/m²')).toBe(false)
    expect(quoteOccursIn(mail, '   ')).toBe(false)
  })
})

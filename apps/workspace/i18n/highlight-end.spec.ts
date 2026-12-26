import { describe, expect, it } from 'vitest'
import { locales } from './config'
import { cadCopy } from './namespaces/cad'
import { highlightEnd } from './highlight-end'

describe('the end of a highlight', () => {
  it('is named to the agent in the words on the button the person presses, in every language', () => {
    for (const locale of locales) expect(highlightEnd[locale]).toBe(cadCopy.messages[locale].shown.end)
  })
})

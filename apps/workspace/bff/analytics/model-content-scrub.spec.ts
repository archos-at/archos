import { describe, expect, test } from 'vitest'
import { scrubEvent } from './posthog'

const click = (properties: Record<string, unknown>) =>
  scrubEvent({ uuid: 'u', event: '$autocapture', properties } as Parameters<typeof scrubEvent>[0])?.properties ?? {}

const INSIDE_A_CHANGE = [
  'span:attr__aria-label="Wand \\"Nord\\" herausnehmen"attr__data-text="kept"nth-child="1"nth-of-type="1"text="Wand Nord 30 cm"',
  'button:attr__data-attr="cad-change-row-show"attr__title="Wand Nord"nth-child="2"nth-of-type="1"',
  'div:attr__data-model-content="true"attr__data-testid="cad-change"nth-child="1"nth-of-type="1"',
].join(';')

describe('a click on what shows the model', () => {
  test('is counted by where it went, never by the names and values it showed', () => {
    const chain = String(click({ $elements_chain: INSIDE_A_CHANGE }).$elements_chain)
    expect(chain).not.toMatch(/Wand|Nord|30 cm/)
    expect(chain).toContain('attr__data-attr="cad-change-row-show"')
    expect(chain).toContain('attr__data-text="kept"')
    expect(chain).toContain('attr__data-testid="cad-change"')
  })

  test('loses the names in the element list too', () => {
    const elements = click({
      $elements: [
        { tag_name: 'button', $el_text: 'Wand Nord', 'attr__aria-label': 'Wand Nord', 'attr__data-attr': 'cad-change-take' },
        { tag_name: 'div', 'attr__data-model-content': 'true' },
      ],
    }).$elements
    expect(elements).toEqual([
      { tag_name: 'button', 'attr__data-attr': 'cad-change-take' },
      { tag_name: 'div', 'attr__data-model-content': 'true' },
    ])
  })

  test('elsewhere keeps what it showed, as before', () => {
    const chain = 'button:attr__aria-label="Neues Projekt"nth-child="1"nth-of-type="1"text="Neues Projekt"'
    expect(click({ $elements_chain: chain }).$elements_chain).toBe(chain)
  })
})

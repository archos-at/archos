import { describe, expect, it } from 'vitest'
import { pageContent, readPageSource } from './page-source'
import { sourceTextOf } from './source-text'

const DIAGRAM = '```mermaid\ngraph TD\n```'
const FORMULA = '$$\nE\n$$'

const kindsIn = (markdown: string): (string | undefined)[] => (pageContent(readPageSource(markdown)).content ?? []).map(({ type }) => type)

describe('the words of a diagram or a formula', () => {
  it('stand in the field without what holds them', () => {
    expect(sourceTextOf(DIAGRAM).text).toBe('graph TD')
    expect(sourceTextOf(FORMULA).text).toBe('E')
  })

  it.each(['graph LR\n```\nA', '```\n````\n`````', '~~~\nA', '$$\nA', '# Titel\n\n- [ ] Punkt', 'a\n$$\nb'])('stay one block whatever is written: %j', (text) => {
    for (const markdown of [DIAGRAM, FORMULA]) {
      const written = sourceTextOf(markdown).around(text)
      expect(sourceTextOf(written).text).toBe(text)
      expect(kindsIn(`Vor\n\n${written}\n\nNach`)).toEqual(['paragraph', 'source', 'paragraph'])
    }
  })

  it.each([
    [DIAGRAM, '```mermaid\ngraph LR\n```', 'graph LR'],
    [DIAGRAM, '```\ngraph LR\n```\n', 'graph LR'],
    [DIAGRAM, '~~~mermaid\ngraph LR\n~~~', 'graph LR'],
    [FORMULA, '$$\nx^2\n$$', 'x^2'],
    [FORMULA, '$$x^2$$', 'x^2'],
    [FORMULA, '\\[ x^2 \\]', 'x^2'],
    [FORMULA, '$x^2$', 'x^2'],
  ])('lose the fence they were pasted with: %j', (markdown, pasted, text) => {
    expect(sourceTextOf(sourceTextOf(markdown).around(pasted)).text).toBe(text)
  })

  it('keep a fence that is only a part of them', () => {
    const text = '```ts\nlet a\n```'
    expect(sourceTextOf(sourceTextOf(DIAGRAM).around(text)).text).toBe(text)
    expect(sourceTextOf(sourceTextOf(FORMULA).around('$a$ und $b$')).text).toBe('$a$ und $b$')
  })
})

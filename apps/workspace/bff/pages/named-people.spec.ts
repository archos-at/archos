// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { peopleNamedIn } from './named-people'

const ANNA = ':person[Anna Weber]{user="user_anna"}'
const JAKOB = ':person[Jakob Holzer]{user="user_jakob"}'

const excerptsOf = (markdown: string): Record<string, string> =>
  Object.fromEntries(peopleNamedIn(markdown).map(({ targetId, excerpt }) => [targetId, excerpt]))

describe('the people a page names', () => {
  it('come with the line that names them, in words', () => {
    expect(peopleNamedIn(`# Jour fixe\n\nDie **Türbreite** prüft ${ANNA} bis [Freitag](/app/files?doc=1).\n\nEnde.`)).toEqual([
      { targetId: 'user_anna', display: 'Anna Weber', excerpt: 'Die Türbreite prüft @Anna Weber bis Freitag.' },
    ])
  })

  it('come without the sources of that line', () => {
    expect(excerptsOf(`${ANNA} misst 1,20 m :cite[Plan, S. 3]{document="a.pdf" page="3"} nach.`)).toEqual({ user_anna: '@Anna Weber misst 1,20 m nach.' })
  })

  it('are both told the same line when it names two', () => {
    const line = '@Anna Weber und @Jakob Holzer messen nach.'
    expect(excerptsOf(`${ANNA} und ${JAKOB} messen nach.`)).toEqual({ user_anna: line, user_jakob: line })
  })

  it('count once, where the page names them first', () => {
    expect(excerptsOf(`Erst ${ANNA}.\n\nDann ${ANNA} und ${JAKOB}.`)).toEqual({
      user_anna: 'Erst @Anna Weber.',
      user_jakob: 'Dann @Anna Weber und @Jakob Holzer.',
    })
  })

  it.each([
    ['a heading', `## Offen für ${ANNA}`, 'Offen für @Anna Weber'],
    ['a checklist', `- [ ] Fluchtweg: ${ANNA}\n- [ ] Lift`, 'Fluchtweg: @Anna Weber'],
    ['a quote', `> Laut ${ANNA} passt es.`, 'Laut @Anna Weber passt es.'],
    ['a callout', `:::callout{tone="tip"}\nFragen an ${ANNA}.\n:::`, 'Fragen an @Anna Weber.'],
    ['a table', `| Punkt | Wer |\n| --- | --- |\n| Lift | ${ANNA} |`, 'Lift · @Anna Weber'],
  ])('are found in %s', (_, markdown, excerpt) => {
    expect(excerptsOf(markdown)).toEqual({ user_anna: excerpt })
  })

  it('stay in the excerpt of a long line', () => {
    const [named] = peopleNamedIn(`${'Vorher steht viel Text. '.repeat(30)}Das prüft ${ANNA} morgen. ${'Danach auch. '.repeat(30)}`)
    expect(named?.excerpt).toContain('Das prüft @Anna Weber morgen.')
    expect(named?.excerpt.length).toBeLessThanOrEqual(160)
  })

  it.each([
    ['a code block', `\`\`\`\n${ANNA}\n\`\`\``],
    ['code in a line', `So geht es: \`${ANNA}\``],
    ['an escaped element', `So geht es: \\${ANNA}`],
    ['an element without a person', ':person[Anna Weber] und :person[Anna Weber]{user=""}'],
    ['a name in plain words', 'Das prüft @Anna Weber.'],
  ])('are nobody in %s', (_, markdown) => {
    expect(peopleNamedIn(markdown)).toEqual([])
  })
})

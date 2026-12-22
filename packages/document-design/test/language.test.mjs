import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BUILD, DesignSystemRefused, HOUSE_LANGUAGE, LANGUAGE, compile, rulesFor } from '../src/index.mjs'
import { clone, defaultSource } from './support.mjs'

const compiled = (language, { readme = '', edit = () => {} } = {}) => {
  const source = defaultSource()
  const design = { ...clone(source.design), language: { ...HOUSE_LANGUAGE, ...language } }
  edit(design)
  return compile({ ...source, design, readme, scope: 'organization' }).files
}
const carriers = Object.entries(BUILD).filter(([name]) => name !== 'officeTheme')

test('the house language changes nothing: a look that names it is the look that does not', () => {
  const plain = compile({ ...defaultSource(), scope: 'organization' }).files
  const named = compiled({})
  for (const [, path] of carriers) assert.equal(named.get(path), plain.get(path), path)
})

for (const [axis, options] of Object.entries(LANGUAGE)) {
  for (const option of options.slice(1)) {
    test(`${axis}: ${option} reaches the files, not only the rules`, () => {
      const [house, own] = [compiled({}), compiled({ [axis]: option })]
      const moved = carriers.filter(([, path]) => house.get(path) !== own.get(path)).map(([name]) => name)
      assert.ok(moved.includes('printCss'), `${axis}: ${option} moves ${moved}`)
      const design = { name: 'Atelier Nord' }
      assert.notEqual(rulesFor({ ...design, language: HOUSE_LANGUAGE }, ''), rulesFor({ ...design, language: { ...HOUSE_LANGUAGE, [axis]: option } }, ''))
    })
  }
}

test('titles in the accent take its colour and strong ones the heaviest file, in Word and in PDF', () => {
  const files = compiled({ titles: 'strong', accent: 'titles' })
  const { title, heading1 } = JSON.parse(files.get(BUILD.wordStyles)).default
  assert.deepEqual([title.run.color, title.run.font], ['C42B1C', 'General Sans Semibold'])
  assert.equal(heading1.run.color, 'C42B1C')
  assert.match(files.get(BUILD.printCss), /--title: #c42b1c;/)
  assert.match(files.get(BUILD.printCss), /h1, h2, h3 \{[^}]*font-weight: 600/)
})

test('an accent too light to read is refused for titles and key figures, and fine for a finding', () => {
  const light = (design) => (design.color.accent.value = '#e8743b')
  assert.doesNotThrow(() => compiled({}, { edit: light }))
  for (const accent of ['titles', 'figures']) {
    assert.throws(
      () => compiled({ accent }, { edit: light }),
      (error) => error instanceof DesignSystemRefused && error.problems.some((problem) => /color\.accent #e8743b reaches .* against paper/.test(problem)),
    )
  }
})

test('a choice nobody offers, and one left out, are refused by name', () => {
  assert.throws(() => compiled({ corners: 'wavy' }), /language\.corners "wavy" is not one of square, round/)
  assert.throws(() => compiled({ shadow: 'big' }), /language\.shadow is not a slot/)
  assert.throws(() => compiled({}, { edit: (design) => delete design.language.tables }), /language\.tables undefined is not one of/)
})

test('the office’s own words come after its choices and before what always holds', () => {
  const rules = rulesFor({ name: 'Atelier Nord', language: HOUSE_LANGUAGE }, '# Ours\nTitles in lower case.')
  const order = ['## Its choices', '## In its own words', '### Ours', 'Titles in lower case.', '## What holds in every office'].map((part) => rules.indexOf(part))
  assert.ok(order.every((at, index) => at > (order[index - 1] ?? -1)), String(order))
  assert.doesNotMatch(rulesFor({ name: 'A', language: HOUSE_LANGUAGE }, '  '), /own words/)
})

test('a look without choices keeps its README word for word', () => {
  assert.equal(rulesFor({ name: 'A' }, 'As it was.'), 'As it was.')
})

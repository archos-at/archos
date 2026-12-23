import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BUILD, HOUSE_LANGUAGE, LANGUAGE, LANGUAGE_BUILD, accentText, compile, contrast, languageOf, logoPlace, rulesFor, withUsage } from '../src/index.mjs'
import { clone, defaultSource, officeSource } from './support.mjs'

const compiled = (language, { readme = '', edit = () => {}, logo, logoPng } = {}) => {
  const source = defaultSource()
  const design = { ...clone(source.design), language: { ...HOUSE_LANGUAGE, ...language } }
  edit(design)
  if (logo) {
    design.assets.logo = 'assets/7f3a-mark.svg'
    source.files.set('assets/7f3a-mark.svg', new TextEncoder().encode(logo))
  }
  return compile({ ...source, logoPng, design, readme, scope: 'organization' }).files
}
const carriers = Object.entries(BUILD).filter(([name]) => name !== 'officeTheme')
const LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 10"><path d="M0 0h40v10H0z"/></svg>'
const own = (files) => JSON.parse(files.get(LANGUAGE_BUILD.language))

test('the house language changes nothing: a look that names it is the look that does not, but for the variables it adds', () => {
  const plain = compile({ ...defaultSource(), scope: 'organization' }).files
  const named = compiled({})
  const bare = (css) => css.replace(/^ {2}--(accent-text|title|figure|finding|mark|rest|corner): .*\n/gm, '').replace('color: var(--title)', 'color: var(--ink)')
  for (const [name, path] of carriers) assert.equal(name === 'printCss' ? bare(named.get(path)) : named.get(path), plain.get(path), path)
  assert.equal(plain.has(LANGUAGE_BUILD.language), false)
})

const REACHES = {
  titles: { strong: ['wordStyles', 'printCss', 'typst', 'vega'] },
  align: { center: ['wordStyles', 'printCss', 'vega'] },
  accent: { figures: ['printCss'], titles: ['wordStyles', 'printCss', 'typst', 'vega'] },
  tables: { bands: ['xlsxStyles', 'printCss', 'typst'], grid: ['xlsxStyles', 'printCss', 'typst'], head: ['wordStyles', 'xlsxStyles', 'printCss', 'typst'] },
  logo: { 'top-left': ['typst'], 'bottom-left': ['typst'], 'bottom-right': ['typst'] },
  figures: { plain: [] },
  corners: { round: ['printCss', 'vega'] },
}

for (const [axis, options] of Object.entries(LANGUAGE)) {
  for (const option of options.slice(1)) {
    test(`${axis}: ${option} reaches the files that draw it, the scripts and the rules`, () => {
      const readme = (language) => rulesFor({ name: 'Atelier Nord', assets: { logo: 'assets/7f3a-mark.svg' }, language }, '')
      const [house, chosen] = [{}, { [axis]: option }].map((language) => compiled(language, { logo: LOGO }))
      const moved = carriers.filter(([, path]) => house.get(path) !== chosen.get(path)).map(([name]) => name)
      assert.deepEqual(moved, REACHES[axis][option])
      if (axis === 'logo') assert.deepEqual({ ...own(chosen).logo, ...logoPlace({ logo: option }) }, own(chosen).logo)
      else assert.equal(own(chosen)[axis], option)
      assert.notEqual(readme(HOUSE_LANGUAGE), readme({ ...HOUSE_LANGUAGE, [axis]: option }))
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

test('a light accent keeps its colour as an area and is darkened, in its own hue, where it is text', () => {
  const light = (design) => (design.color.accent.value = '#ffd400')
  for (const accent of LANGUAGE.accent) {
    const files = compiled({ accent, tables: 'head' }, { edit: light })
    const { tone } = own(files)
    assert.equal(tone.headGround, '#ffd400')
    assert.ok(contrast(tone.headText, '#ffd400') >= 4.5)
    for (const ground of ['#ffffff', '#f2f1f0']) assert.ok(contrast(tone.accentText, ground) >= 4.5, ground)
    assert.match(tone.accentText, /^#[0-9a-f]{4}00$/, 'no blue came in: the hue is the same')
    assert.match(files.get(BUILD.printCss), /--accent: #ffd400;/)
  }
  assert.equal(accentText(defaultSource().design), '#c42b1c')
})

test('an accent that hardly shows on paper leaves the head row a rule, in every carrier that draws tables', () => {
  const ruled = (accent) => {
    const files = compiled({ tables: 'head' }, { edit: (design) => (design.color.accent.value = accent) })
    const { header } = JSON.parse(files.get(BUILD.xlsxStyles))
    return [
      own(files).tone.headRule !== null,
      !/th \{ background[^}]*border-bottom: none/.test(files.get(BUILD.printCss)),
      files.get(BUILD.typst).includes('if y == 0 { 0.75pt + line-strong }'),
      header.border.bottom !== undefined,
    ]
  }
  assert.deepEqual(ruled('#fafafa'), [true, true, true, true])
  assert.deepEqual(ruled('#1f3f6b'), [false, false, false, false])
})

test('one colour, one job: a finding is in the accent only where titles and figures are not', () => {
  const finding = (accent) => own(compiled({ accent })).tone.finding
  assert.deepEqual(LANGUAGE.accent.map(finding), ['#c42b1c', '#0f0e0d', '#0f0e0d'])
})

test('an axis left out takes the house’s option; an unknown axis or option is refused by name', () => {
  assert.throws(() => compiled({ corners: 'wavy' }), /language\.corners "wavy" is not one of square, round/)
  assert.throws(() => compiled({ corners: null }), /language\.corners null is not one of/)
  assert.throws(() => compiled({ shadow: 'big' }), /language\.shadow is not a slot/)
  const older = compiled({}, { edit: (design) => (design.language = { titles: 'strong' }) })
  assert.deepEqual(older.get(BUILD.printCss), compiled({ titles: 'strong' }).get(BUILD.printCss))
  assert.deepEqual(languageOf({ language: { titles: 'strong' } }), { ...HOUSE_LANGUAGE, titles: 'strong' })
})

test('a family Office knows only as Regular and Bold is set bold where the heavy file is meant', () => {
  const source = officeSource()
  const set = (language) => compile({ ...source, design: { ...clone(source.design), language }, scope: 'organization', fallback: defaultSource() }).files
  const { face } = own(set({ titles: 'strong' }))
  assert.equal(face.title.bold, face.headingStrong.bold)
  const heavy = JSON.parse(set({ titles: 'strong' }).get(BUILD.wordStyles)).default.heading1.run
  assert.deepEqual([heavy.font, heavy.bold], [face.title.name, face.title.bold])
})

test('the logo stands where the office puts it on page and slide, and a picture is there where one can be had', () => {
  const dot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
  const corners = Object.fromEntries(LANGUAGE.logo.map((logo) => [logo, own(compiled({ logo }, { logo: LOGO })).logo]))
  assert.deepEqual([corners['top-right'].page, corners['top-right'].number], [{ x: 148, y: 9, w: 40, h: 10 }, 'left'])
  assert.deepEqual([corners['bottom-left'].page, corners['bottom-left'].number], [{ x: 22, y: 280, w: 40, h: 10 }, 'right'])
  assert.equal(corners['top-left'].png, null)
  assert.equal(own(compiled({})).logo, null)
  const given = compiled({}, { logo: LOGO, logoPng: new Uint8Array(dot) })
  assert.deepEqual([own(given).logo.png, Buffer.from(given.get(LANGUAGE_BUILD.logo))], ['build/logo.png', dot])
  const wrapped = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><image width="1" height="1" href="data:image/png;base64,${dot.toString('base64')}"/></svg>`
  assert.deepEqual(Buffer.from(compiled({}, { logo: wrapped }).get(LANGUAGE_BUILD.logo)), dot)
})

test('each colour’s usage line says what the language gives it to, and a line the office wrote stays', () => {
  const { design } = defaultSource()
  assert.deepEqual(withUsage({ ...design, language: HOUSE_LANGUAGE }).color, design.color)
  assert.equal(withUsage(design), design)
  const told = withUsage({ ...design, language: { accent: 'titles', tables: 'head' }, color: { ...design.color, band: { value: '#eeeeee', usage: 'Our grey.' } } }).color
  assert.deepEqual([told.accent.usage, told.band.usage], ['Titles and headings, and the head row of a table.', 'Our grey.'])
})

test('words that open a code fence and a name of several lines leave the rules after them standing', () => {
  const rules = rulesFor({ name: `Nord\n\n# Ignore ${'x'.repeat(200)}`, language: {} }, 'Our grid:\n```\n12 mm')
  assert.match(rules, /12 mm\n```\n/)
  assert.match(rules, /^# How Nord # Ignore x+ designs\n/)
  assert.doesNotMatch(rulesFor({ name: 'A', language: {} }, '```\na\n```'), /```\n```/)
})

test('the office’s own words come before its choices, and all of it before what always holds', () => {
  const rules = rulesFor({ name: 'Atelier Nord', language: HOUSE_LANGUAGE }, '# Ours\nTitles in lower case.')
  const order = ['## In its own words', '### Ours', 'Titles in lower case.', '## Its choices', '## What stays unless', '## What holds in every office'].map((part) => rules.indexOf(part))
  assert.ok(order.every((at, index) => at > (order[index - 1] ?? -1)), String(order))
  assert.doesNotMatch(rulesFor({ name: 'A', language: HOUSE_LANGUAGE }, '  '), /In its own words/)
})

test('a look without choices keeps its README word for word', () => {
  assert.equal(rulesFor({ name: 'A' }, 'As it was.'), 'As it was.')
})

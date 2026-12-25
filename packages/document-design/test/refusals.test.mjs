import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DesignSystemRefused, compile } from '../src/index.mjs'
import { clone, officeSource } from './support.mjs'

function refused(change, expected) {
  const source = officeSource()
  const design = clone(source.design)
  const files = new Map(source.files)
  const input = { ...source, design, files }
  change(design, files, input)
  try {
    compile(input)
  } catch (error) {
    assert.ok(error instanceof DesignSystemRefused, error.message)
    assert.ok(
      error.problems.some((problem) => expected.test(problem)),
      `expected a problem matching ${expected}, got:\n${error.problems.join('\n')}`,
    )
    return
  }
  assert.fail(`compiled, though ${expected} should refuse it`)
}

const cases = [
  ['a missing colour slot', (d) => delete d.color.band, /color\.band is missing/],
  ['a missing type slot', (d) => delete d.type.mono, /type\.mono is missing/],
  ['a missing print size', (d) => delete d.type.print.footer, /type\.print\.footer is missing/],
  ['a missing usage line', (d) => (d.color.ink.usage = ''), /color\.ink\.usage is empty/],
  ['an unknown top-level key', (d) => (d.logoColour = '#000000'), /design\.logoColour is not a slot/],
  ['an unknown colour slot', (d) => (d.color.highlight = { value: '#ffff00', usage: 'x' }), /color\.highlight is not a slot/],
  ['an unknown key inside a slot', (d) => (d.color.ink.dark = '#ffffff'), /color\.ink\.dark is not a slot/],
  ['a colour that is not six-digit hex', (d) => (d.color.ink.value = '#123'), /color\.ink\.value "#123" is not a six-digit hex colour/],
  ['a schema other than 1', (d) => (d.schema = 2), /schema 2 is not 1/],
  ['fewer than three series', (d) => d.color.series.splice(2), /color\.series holds 3 to 5 colours/],
  ['more than five series', (d) => d.color.series.push(...d.color.series.slice(0, 3)), /color\.series holds 3 to 5 colours/],
  ['a size that is not positive', (d) => (d.type.slide.body = 0), /type\.slide\.body is not a positive number/],
  ['an unknown page size', (d) => (d.page.size = 'B5'), /page\.size "B5" is not one of/],
  ['a weight without a file', (d) => (d.type.body.weight = 500), /type\.body\.weight 500 has no file/],
  ['a weight written as text', (d) => (d.type.body.weight = '400'), /type\.body\.weight "400" is not a number/],
  ['a weight that names an italic file', (d) => (d.type.body.weight = '400italic'), /type\.body\.weight "400italic" is not a number/],
  ['a font key that is no weight', (d) => (d.type.body.files.regular = 'fonts/GeneralSans-Regular.ttf'), /type\.body\.files\.regular is not a weight/],
  ['a font outside fonts/', (d) => (d.type.body.files['400'] = '../GeneralSans-Regular.ttf'), /is not a \.ttf or \.otf under fonts\//],
  ['a template of the wrong kind', (d) => (d.templates.docx = 'templates/report.docx'), /templates\.docx is not null or a \.dotx/],
  ['an unknown scope', (d, f, input) => (input.scope = 'person'), /scope "person" is not one of/],
  ['text under 4.5:1 against paper', (d) => (d.color.text.value = '#a0aec0'), /color\.text #a0aec0 reaches 2\.\d+:1 against paper/],
  ['ink under 4.5:1 against band', (d) => (d.color.band.value = '#3a4a6a'), /color\.ink #14213d reaches \d\.\d+:1 against band/],
  ['faint under 4.5:1 against paper', (d) => (d.color.faint.value = '#a0aec0'), /color\.faint #a0aec0 reaches 2\.\d+:1 against paper/],
  ['faint under 4.5:1 against band', (d) => (d.color.faint.value = '#64748b'), /color\.faint #64748b reaches 4\.\d+:1 against band/],
  ['muted under 4.5:1 against band', (d) => (d.color.muted.value = '#8a96a8'), /color\.muted #8a96a8 reaches \d\.\d+:1 against band/],
  ['a font file that is missing', (d, f) => f.delete('fonts/GeneralSans-Regular.ttf'), /type\.body\.files\.400 fonts\/GeneralSans-Regular\.ttf is not in the design system/],
  ['a font file that is no font', (d, f) => f.set('fonts/GeneralSans-Regular.ttf', Buffer.from('not a font')), /is not a TrueType or OpenType font/],
  ['a font file of another face', (d) => (d.type.body.family = 'Inter'), /is the face "General Sans", not "Inter"/],
  ['a font file of another weight', (d) => (d.type.heading.files = { 600: 'fonts/GeneralSans-Regular.ttf' }), /has the weight 400, not 600/],
  ['an upright file named italic', (d) => (d.type.body.files['400italic'] = 'fonts/GeneralSans-Regular.ttf'), /is not italic/],
  ['a font without a licence name', (d) => (d.type.mono.licence.name = ''), /type\.mono\.licence\.name is empty/],
  ['a font licence that does not say whether it may be embedded', (d) => delete d.type.mono.licence.embed, /type\.mono\.licence\.embed is missing/],
  ['a licence text that is missing', (d, f) => f.delete('fonts/OFL.txt'), /type\.mono\.licence\.text fonts\/OFL\.txt is not in the design system/],
  ['a font file no slot names', (d, f) => f.set('fonts/Extra.ttf', f.get('fonts/GeneralSans-Regular.ttf')), /fonts\/Extra\.ttf is a font no type slot names/],
  [
    'a font file with two licence entries',
    (d) => (d.type.body = { ...d.type.mono, licence: { ...d.type.mono.licence, embed: false } }),
    /fonts\/SourceCodePro-Regular\.ttf carries two licence entries/,
  ],
  ['a template that is missing', (d, f) => f.delete('templates/report.dotx'), /templates\.docx templates\/report\.dotx is not in the design system/],
  ['a template that is no Office file', (d, f) => f.set('templates/report.dotx', Buffer.from('text')), /is not an Office file/],
  ['an asset that is no SVG', (d, f) => f.set('assets/logo.svg', Buffer.from('GIF89a')), /assets\.logo assets\/logo\.svg is not an SVG/],
  ['an empty README', (d, f, input) => (input.readme = ' '), /README\.md is empty/],
  ['a slide without a gap', (d) => (d.slide = { margin: { top: 12, side: 15, bottom: 12 } }), /slide\.gap is missing/],
  ['a slide margin that is not positive', (d) => (d.slide = { margin: { top: 12, side: 0, bottom: 12 }, gap: 7.5 }), /slide\.margin\.side is not a positive number of millimetres/],
  ['a slide bottom margin too small for the footer', (d) => (d.slide = { margin: { top: 12, side: 15, bottom: 5 }, gap: 7.5 }), /slide\.margin\.bottom 5 leaves no room for the footer/],
  ['slide side margins that leave less than half the width', (d) => (d.slide = { margin: { top: 12, side: 70, bottom: 12 }, gap: 7.5 }), /slide\.margin\.side 70 leaves less than half/],
]

for (const [name, change, expected] of cases) {
  test(`refuses ${name}`, () => refused(change, expected))
}

test('every problem is reported at once, not only the first', () => {
  const source = officeSource()
  const design = clone(source.design)
  design.color.text.value = '#cccccc'
  const files = new Map(source.files)
  files.delete('fonts/OFL.txt')
  try {
    compile({ ...source, design, files })
    assert.fail('compiled')
  } catch (error) {
    assert.equal(error.problems.length, 3, error.message)
  }
})

test('a design system may name its own slide frame, and may leave it out', () => {
  const source = officeSource()
  const design = { ...clone(source.design), slide: { margin: { top: 12, side: 18, bottom: 12 }, gap: 6 } }
  assert.doesNotThrow(() => compile({ ...source, design }))
  assert.equal('slide' in source.design, false, 'the office fixture names no slide frame and compiles')
})

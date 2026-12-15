import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BUILD, MANIFEST, compile, contrast } from '../src/index.mjs'
import today from '../../../apps/code-runner/src/house-style/brand/document-colors.json' with { type: 'json' }
import { clone, defaultSource, matchSnapshots, officeSource } from './support.mjs'

test('the brand default compiles to every file the contract names, as its snapshots hold them', () => {
  const { files } = compile(defaultSource())
  assert.deepEqual([...files.keys()], [MANIFEST, ...Object.values(BUILD)])
  assert.deepEqual(matchSnapshots('default', files), [])
})

test('the brand default is General Sans with Source Code Pro, every face licensed for embedding', () => {
  const { manifest } = compile(defaultSource())
  assert.equal(manifest.scope, 'platform')
  assert.equal('locale' in manifest, false)
  assert.deepEqual(manifest.lifted, [])
  assert.deepEqual(
    manifest.fonts.map(({ file, weight, style, office, licence, embed }) => [file, weight, style, office, licence, embed]),
    [
      ['fonts/GeneralSans-Italic.ttf', 400, 'italic', 'General Sans', 'ITF FFL 2.0', true],
      ['fonts/GeneralSans-Medium.ttf', 500, 'normal', 'General Sans Medium', 'ITF FFL 2.0', true],
      ['fonts/GeneralSans-Regular.ttf', 400, 'normal', 'General Sans', 'ITF FFL 2.0', true],
      ['fonts/GeneralSans-Semibold.ttf', 600, 'normal', 'General Sans Semibold', 'ITF FFL 2.0', true],
      ['fonts/SourceCodePro-Regular.ttf', 400, 'normal', 'Source Code Pro', 'OFL-1.1', true],
    ],
  )
})

test('the brand default keeps the print colours the runner uses today, with faint text in ink-muted, which reaches 4.5:1', () => {
  const { color } = defaultSource().design
  const slots = { ink: 'ink', text: 'ink-hover', muted: 'ink-muted', faint: 'ink-muted', line: 'line', lineStrong: 'line-strong', band: 'surface-sunken', accent: 'markup', accentSoft: 'markup-soft' }
  for (const [slot, token] of Object.entries(slots)) assert.equal(color[slot].value, today[token], slot)
  assert.equal(color.paper.value, '#ffffff')
  assert.deepEqual(color.series.map((s) => s.value), [today.ink, today['ink-muted'], today['line-strong']])
})

test('an office system with another palette and a template compiles, its too-light series colour lifted toward ink', () => {
  const source = officeSource()
  const { files, manifest } = compile({ ...source, scope: 'organization' })
  assert.deepEqual(matchSnapshots('office', files), [])
  assert.equal(manifest.lifted.length, 1)
  const [lifted] = manifest.lifted
  assert.equal(lifted.slot, 'series.2')
  assert.equal(lifted.from, '#cbd5e0')
  assert.ok(contrast(lifted.to, '#fdfcf8') >= 3, `${lifted.to} reaches 3:1 on paper`)
  assert.ok(contrast(lifted.from, '#fdfcf8') < 3)
  const vega = JSON.parse(files.get(BUILD.vega))
  assert.equal(vega.range.category[2], lifted.to)
  assert.match(files.get(BUILD.officeTheme), new RegExp(`<a:accent4><a:srgbClr val="${lifted.to.slice(1).toUpperCase()}"/>`))
  assert.match(files.get(BUILD.printCss), new RegExp(`--series-3: ${lifted.to};`))
})

test('the revision changes with any input byte, and not with the order of keys in design.json', () => {
  const source = officeSource()
  const { manifest } = compile(source)
  const reordered = { ...source, design: Object.fromEntries(Object.entries(source.design).reverse()) }
  assert.equal(compile(reordered).manifest.revision, manifest.revision)
  const files = new Map(source.files)
  files.set('templates/report.dotx', Buffer.concat([files.get('templates/report.dotx'), Buffer.from([0])]))
  assert.notEqual(compile({ ...source, files }).manifest.revision, manifest.revision)
  assert.notEqual(compile({ ...source, readme: `${source.readme}.` }).manifest.revision, manifest.revision)
})

test('a face that may not be embedded is named in the Office theme, and PDF falls back to the brand face', () => {
  const source = officeSource()
  const design = clone(source.design)
  design.type.heading.licence.embed = false
  const brand = defaultSource()
  const { files, manifest } = compile({ ...source, design, fallback: brand })
  assert.match(files.get(BUILD.officeTheme), /<a:majorFont><a:latin typeface="General Sans Semibold"\/>/)
  const embedded = manifest.fonts.filter((font) => font.embed).map((font) => font.file)
  assert.deepEqual(embedded, ['fonts/GeneralSans-Regular.ttf', 'fonts/SourceCodePro-Regular.ttf', 'build/fonts/GeneralSans-Medium.ttf', 'build/fonts/GeneralSans-Semibold.ttf'])
  assert.deepEqual(manifest.fonts.filter((font) => !font.embed).map((font) => font.file), ['fonts/GeneralSans-Semibold.ttf'])
  assert.deepEqual(files.get('build/fonts/GeneralSans-Semibold.ttf'), brand.files.get('fonts/GeneralSans-Semibold.ttf'))
  const css = files.get(BUILD.printCss)
  assert.equal(css.match(/@font-face/g).length, embedded.length, 'one face for every font PDF may embed, none for the other')
  assert.match(css, /h1, h2, h3 \{ font-family: var\(--font-heading\); font-weight: 500;/)
  assert.match(files.get(BUILD.typst), /#show heading: set text\(font: font.heading, weight: 500,/)
})

test('a face the brand default would replace needs the brand default to be given', () => {
  const source = officeSource()
  const design = clone(source.design)
  design.type.heading.licence.embed = false
  assert.throws(() => compile({ ...source, design }), /type.heading.licence.embed is false, so PDF falls back to the brand face/)
})

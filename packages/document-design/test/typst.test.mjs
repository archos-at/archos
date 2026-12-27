import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { BUILD, compile } from '../src/index.mjs'
import { REPO, defaultSource, officeSource, requireOrSkip } from './support.mjs'

const COMPILER = '@myriaddreamin/typst-ts-web-compiler'
const resolveInRunner = (specifier) => {
  try {
    return createRequire(join(REPO, 'apps/code-runner/package.json')).resolve(specifier)
  } catch {
    return null
  }
}
const PDF = 1
const DIAGNOSTICS = 2
const encoder = new TextEncoder()

const DOCUMENT = [
  '= Die Schätzung liegt 9 % über dem Budget',
  'Laufender Text mit #raw("BT-04") und _Hervorhebung_.',
  '#table(columns: 2, [Raum], [Fläche], [Büro], [32,40 m²])',
  '#text(fill: accent)[Befund] #box(width: 1cm, height: 3mm, fill: series.at(2)) #line(length: 1cm, stroke: line-color)',
].join('\n')

async function typst(fonts) {
  const { initSync, TypstCompilerBuilder } = await import(pathToFileURL(resolveInRunner(COMPILER)).href)
  initSync({ module: readFileSync(resolveInRunner(`${COMPILER}/wasm`)) })
  const files = new Map()
  const builder = new TypstCompilerBuilder()
  await builder.set_access_model(files, (p) => (files.has(p) ? 1 : 0), (p) => files.has(p), (p) => p, (p) => files.get(p))
  for (const font of fonts) await builder.add_raw_font(font)
  const compiler = await builder.build()
  return (source) => {
    files.clear()
    files.set('/doc/main.typ', encoder.encode(source))
    compiler.reset()
    const world = compiler.snapshot('/doc', '/doc/main.typ', null)
    try {
      const output = world.get_artifact(PDF, DIAGNOSTICS)
      if (!output?.result) throw new Error(JSON.stringify(output?.diagnostics))
      return { pdf: Buffer.from(output.result).toString('latin1'), diagnostics: output.diagnostics ?? [] }
    } finally {
      world.free()
    }
  }
}

const loaded = (source, manifest) => manifest.fonts.filter((font) => font.embed).map((font) => source.files.get(font.file))

for (const [name, read, faces] of [
  ['the brand default', defaultSource, ['GeneralSans-Medium', 'GeneralSans-Regular', 'GeneralSans-Semibold', 'GeneralSans-Italic', 'SourceCodePro-Regular']],
  ['the office system', officeSource, ['GeneralSans-Semibold', 'GeneralSans-Regular', 'SourceCodePro-Regular']],
]) {
  test(`${name}: typst.typ compiles with the runner's Typst build, given only the design system's fonts`, async (t) => {
    if (!requireOrSkip(t, resolveInRunner(COMPILER), "apps/code-runner's Typst compiler")) return
    const source = read()
    const { files, manifest } = compile(source)
    const run = await typst(loaded(source, manifest))
    const { pdf, diagnostics } = run(`${files.get(BUILD.typst)}\n${DOCUMENT}`)
    assert.deepEqual(diagnostics.filter((d) => d.severity !== 'warning'), [])
    assert.deepEqual(diagnostics.map((d) => d.message).filter((m) => /font/i.test(m)), [], 'no font is missing')
    for (const face of faces) assert.match(pdf, new RegExp(`/BaseFont /[A-Z]{6}\\+${face}`), face)
  })
}

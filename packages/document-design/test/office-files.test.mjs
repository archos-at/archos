import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { BUILD, compile } from '../src/index.mjs'
import { defaultSource, fromApp, officeSource, requireOrSkip } from './support.mjs'

const RUNNER = 'apps/code-runner'
const docx = fromApp(RUNNER, 'docx')
const ExcelJS = fromApp(RUNNER, 'exceljs')
const PptxGenJS = fromApp(RUNNER, 'pptxgenjs')
const JSZip = fromApp(RUNNER, 'jszip')
const saxes = fromApp(RUNNER, 'saxes')
const installed = docx && ExcelJS && PptxGenJS && JSZip && saxes

const THEMES = { docx: 'word/theme/theme1.xml', xlsx: 'xl/theme/theme1.xml', pptx: 'ppt/theme/theme1.xml' }

function parse(xml) {
  const parser = new saxes.SaxesParser({ xmlns: true })
  const elements = []
  parser.on('opentag', (node) => elements.push({ name: node.local, uri: node.uri, attributes: Object.fromEntries(Object.entries(node.attributes).map(([k, a]) => [k, a.value])) }))
  parser.write(xml).close()
  return elements
}

function wordFonts(manifest, files) {
  const byName = new Map()
  for (const font of manifest.fonts.filter((f) => f.embed)) {
    const entry = byName.get(font.office) ?? { name: font.office }
    entry[font.style === 'italic' ? 'italic' : 'data'] = Buffer.from(files.get(font.file))
    byName.set(font.office, entry)
  }
  return [...byName.values()].filter((entry) => entry.data)
}

async function wordFile(source, compiled) {
  const styles = JSON.parse(compiled.files.get(BUILD.wordStyles))
  const document = new docx.Document({
    styles,
    fonts: wordFonts(compiled.manifest, source.files),
    sections: [{
      children: [
        new docx.Paragraph({ text: 'Kostenschätzung', heading: docx.HeadingLevel.TITLE }),
        new docx.Paragraph({ text: 'Die Schätzung liegt 9 % über dem Budget', heading: docx.HeadingLevel.HEADING_1 }),
        new docx.Paragraph('Laufender Text.'),
        new docx.Paragraph({ text: 'Quelle: Kostenaufstellung', style: 'Caption' }),
        new docx.Paragraph({ text: 'Fläche', style: 'TableHead' }),
      ],
    }],
  })
  return docx.Packer.toBuffer(document)
}

async function workbookFile(compiled) {
  const styles = JSON.parse(compiled.files.get(BUILD.xlsxStyles))
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('Raumbuch')
  sheet.addRow(['Raum', 'Fläche'])
  sheet.addRow(['Büro', 32.4])
  sheet.addRow(['Summe', 32.4])
  const place = (cell, style) => Object.assign(cell, structuredClone(style))
  sheet.getRow(1).eachCell((cell) => place(cell, styles.header))
  place(sheet.getCell('A2'), styles.cell)
  place(sheet.getCell('B2'), styles.number)
  sheet.getRow(3).eachCell((cell) => place(cell, styles.total))
  return Buffer.from(await workbook.xlsx.writeBuffer())
}

async function deckFile() {
  const deck = new PptxGenJS()
  deck.layout = 'LAYOUT_16x9'
  deck.addSlide().addText('Eine Folie sagt eine Sache', { x: 0.6, y: 0.5, w: 8, h: 1 })
  return deck.write({ outputType: 'nodebuffer' })
}

async function themed(bytes, part, theme) {
  const zip = await JSZip.loadAsync(bytes)
  assert.ok(zip.file(part), `${part} is in the file before the theme is written`)
  zip.file(part, theme)
  return zip.generateAsync({ type: 'nodebuffer' })
}

async function themedFiles(source) {
  const compiled = compile(source)
  const theme = compiled.files.get(BUILD.officeTheme)
  return {
    compiled,
    theme,
    docx: await themed(await wordFile(source, compiled), THEMES.docx, theme),
    xlsx: await themed(await workbookFile(compiled), THEMES.xlsx, theme),
    pptx: await themed(await deckFile(), THEMES.pptx, theme),
  }
}

for (const [name, read] of [['the brand default', defaultSource], ['the office system', officeSource]]) {
  test(`${name}: office-theme.xml is a DrawingML theme whose slots hold the design system`, (t) => {
    if (!requireOrSkip(t, saxes, `${RUNNER}'s dependencies`)) return
    const { files, manifest } = compile(read())
    const elements = parse(files.get(BUILD.officeTheme))
    assert.equal(elements[0].name, 'theme')
    assert.equal(elements[0].uri, 'http://schemas.openxmlformats.org/drawingml/2006/main')
    const scheme = (slot) => elements[elements.findIndex((e) => e.name === slot) + 1].attributes.val
    const series = JSON.parse(files.get(BUILD.vega)).range.category
    const design = read().design
    assert.equal(scheme('dk1'), design.color.ink.value.slice(1).toUpperCase())
    assert.equal(scheme('lt1'), design.color.paper.value.slice(1).toUpperCase())
    assert.equal(scheme('accent2'), series[0].slice(1).toUpperCase())
    const latin = elements.filter((e) => e.name === 'latin').map((e) => e.attributes.typeface)
    const office = (slot) => manifest.fonts.find((f) => f.family === design.type[slot].family && f.weight === design.type[slot].weight && f.style === 'normal').office
    assert.deepEqual(latin, [office('heading'), office('body')])
  })

  test(`${name}: the theme goes into a real .docx, .xlsx and .pptx made with the runner's libraries, which reopen with it`, async (t) => {
    if (!requireOrSkip(t, installed, `${RUNNER}'s dependencies`)) return
    const made = await themedFiles(read())
    for (const [format, part] of Object.entries(THEMES)) {
      const zip = await JSZip.loadAsync(made[format])
      assert.equal(await zip.file(part).async('string'), made.theme, `${format} carries the theme`)
    }
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(made.xlsx)
    const header = workbook.getWorksheet('Raumbuch').getCell('A1')
    const styles = JSON.parse(made.compiled.files.get(BUILD.xlsxStyles))
    assert.equal(header.font.name, styles.header.font.name)
    assert.deepEqual(header.font.color, styles.header.font.color)
    const sheetStyles = await (await JSZip.loadAsync(made.xlsx)).file('xl/styles.xml').async('string')
    assert.match(sheetStyles, new RegExp(`<sz val="${styles.header.font.size}"/>`), 'the size as written; ExcelJS reads sizes back as integers')
    assert.deepEqual(header.border.bottom, styles.header.border.bottom)
    const word = await JSZip.loadAsync(made.docx)
    const wordStyles = await word.file('word/styles.xml').async('string')
    assert.match(wordStyles, new RegExp(`w:ascii="${made.compiled.manifest.fonts.find((f) => f.weight === read().design.type.body.weight && f.style === 'normal').office}"`))
  })
}

test('Word embeds General Sans, each weight under its own Office name', async (t) => {
  if (!requireOrSkip(t, installed, `${RUNNER}'s dependencies`)) return
  const source = defaultSource()
  const word = await JSZip.loadAsync(await wordFile(source, compile(source)))
  const embedded = Object.keys(word.files).filter((path) => path.startsWith('word/fonts/'))
  assert.equal(embedded.length, 5, embedded.join(', '))
  const table = await word.file('word/fontTable.xml').async('string')
  for (const name of ['General Sans', 'General Sans Medium', 'General Sans Semibold', 'Source Code Pro']) {
    assert.match(table, new RegExp(`<w:font w:name="${name}">.*?<w:embedRegular`, 's'), name)
  }
  assert.match(table, /<w:font w:name="General Sans">.*?<w:embedItalic/s)
})

test('LibreOffice opens the themed files and converts each to PDF', async (t) => {
  if (!installed) return t.skip(`${RUNNER}'s dependencies are not installed`)
  const soffice = ['soffice', 'libreoffice'].find((command) => {
    try {
      execFileSync('which', [command], { stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  })
  if (!soffice) return t.skip('LibreOffice is not installed')
  const dir = mkdtempSync(join(tmpdir(), 'document-design-'))
  const made = await themedFiles(defaultSource())
  for (const format of Object.keys(THEMES)) writeFileSync(join(dir, `sample.${format}`), made[format])
  for (const format of Object.keys(THEMES)) {
    execFileSync(soffice, ['--headless', `-env:UserInstallation=file://${dir}/profile`, '--convert-to', 'pdf', '--outdir', join(dir, format), join(dir, `sample.${format}`)], { stdio: 'ignore', timeout: 120000 })
    assert.deepEqual(readdirSync(join(dir, format)), ['sample.pdf'], format)
  }
})

import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { BUILD, compile } from '../src/index.mjs'
import { defaultSource, fromApp, officeSource, requireOrSkip } from './support.mjs'

const playwright = fromApp('apps/website', 'playwright')
let browser

before(async () => {
  if (playwright) browser = await playwright.chromium.launch()
})

after(async () => {
  await browser?.close()
})

const page = (css) => `<!doctype html><html lang="de"><head><meta charset="utf-8"><style>${css}</style></head><body>
<h1 id="title">Kostenschätzung</h1>
<h2 id="heading">Die Schätzung liegt 9 % über dem Budget</h2>
<p id="body">Laufender Text über dem Budget.</p>
<p>Mit <code id="mono">BT-04</code> und <em id="italic">Hervorhebung</em>.</p>
<table><thead><tr><th id="head">Raum</th><th>Fläche</th></tr></thead><tbody><tr><td>Büro</td><td>32,40 m²</td></tr></tbody></table>
</body></html>`

async function renderedFonts(css) {
  const context = await browser.newContext()
  const tab = await context.newPage()
  await tab.setContent(page(css))
  await tab.evaluate(() => document.fonts.ready)
  const cdp = await context.newCDPSession(tab)
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')
  const { root } = await cdp.send('DOM.getDocument')
  const fonts = {}
  for (const id of ['title', 'heading', 'body', 'mono', 'italic', 'head']) {
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: `#${id}` })
    const { fonts: used } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })
    fonts[id] = used.map((font) => font.postScriptName || font.familyName)
  }
  const checks = await tab.evaluate(() => ({
    regular: document.fonts.check('400 10pt "General Sans"'),
    medium: document.fonts.check('500 13pt "General Sans"'),
    semibold: document.fonts.check('600 8.5pt "General Sans"'),
    italic: document.fonts.check('italic 400 10pt "General Sans"'),
    mono: document.fonts.check('400 10pt "Source Code Pro"'),
    loaded: [...document.fonts].filter((face) => face.status === 'loaded').map((face) => `${face.family.replaceAll('"', '')} ${face.weight} ${face.style}`),
  }))
  const pdf = await tab.pdf({ preferCSSPageSize: true, printBackground: true })
  await context.close()
  return { fonts, checks, pdf: pdf.toString('latin1') }
}

test('print.css of the brand default loads General Sans in Chromium and sets every element in it', async (t) => {
  if (!requireOrSkip(t, playwright, 'Playwright (apps/website)')) return
  const { fonts, checks, pdf } = await renderedFonts(compile(defaultSource()).files.get(BUILD.printCss))
  assert.deepEqual(
    { regular: checks.regular, medium: checks.medium, semibold: checks.semibold, italic: checks.italic, mono: checks.mono },
    { regular: true, medium: true, semibold: true, italic: true, mono: true },
  )
  assert.deepEqual(checks.loaded.sort(), ['General Sans 400 italic', 'General Sans 400 normal', 'General Sans 500 normal', 'General Sans 600 normal', 'Source Code Pro 400 normal'])
  assert.deepEqual(fonts, {
    title: ['GeneralSans-Medium'],
    heading: ['GeneralSans-Medium'],
    body: ['GeneralSans-Regular'],
    mono: ['SourceCodePro-Regular'],
    italic: ['GeneralSans-Italic'],
    head: ['GeneralSans-Semibold'],
  })
  assert.match(pdf, /GeneralSans-Medium/, 'the PDF embeds General Sans')
  assert.match(pdf, /\/MediaBox \[0 0 59[45]\.\d+ 841\.\d+\]/, 'the page is A4')
})

test('print.css of the office system sets its own faces and page', async (t) => {
  if (!requireOrSkip(t, playwright, 'Playwright (apps/website)')) return
  const { fonts, pdf } = await renderedFonts(compile(officeSource()).files.get(BUILD.printCss))
  assert.equal(fonts.heading[0], 'GeneralSans-Semibold')
  assert.equal(fonts.body[0], 'GeneralSans-Regular')
  assert.match(pdf, /GeneralSans-Semibold/)
})

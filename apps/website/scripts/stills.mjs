#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dev } from 'astro'
import { chromium } from 'playwright'
import sharp from 'sharp'
import { installedChromium } from '../../../scripts/browser/chromium.mjs'
import { STAMP, STILLS, stillsSource } from './stills-source.mjs'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const PAGES = { de: ['/', '/baurecht/'], en: ['/en/', '/en/building-law/'] }
const VIEWPORTS = { wide: 1440, middle: 900, narrow: 390 }
const SHARPNESS = 2
const QUALITY = 90

const server = await dev({ root: ROOT, logLevel: 'error', server: { port: 4490 }, devToolbar: { enabled: false } })
const base = `http://localhost:${server.address.port}`
const browser = await chromium.launch({ executablePath: installedChromium() ?? undefined })
const drawn = new Map()
try {
  for (const [locale, pages] of Object.entries(PAGES)) {
    for (const [crop, width] of Object.entries(VIEWPORTS)) {
      const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: SHARPNESS, reducedMotion: 'reduce' })
      for (const path of pages) {
        await page.goto(base + path)
        await page.evaluate(() => document.fonts.ready)
        for (const name of await page.locator('[data-picture]').evaluateAll((all) => all.map((root) => root.dataset.picture))) {
          const still = `${name}-${crop}-${locale}`
          if (drawn.has(still)) continue
          const picture = page.locator(`[data-picture="${name}"]`)
          await picture.scrollIntoViewIfNeeded()
          await picture.and(page.locator('[data-live]')).waitFor()
          await picture.evaluate((root) => {
            const scene = root.querySelector('.picture-scene')
            Object.assign(root.style, { position: 'fixed', inset: '0 auto auto 0', width: scene.style.width, height: scene.style.height, aspectRatio: 'auto', zIndex: '99' })
            document.body.append(root)
          })
          await page.waitForTimeout(300)
          drawn.set(still, await sharp(await picture.screenshot()).webp({ quality: QUALITY }).toBuffer())
          await picture.evaluate((root) => root.remove())
        }
      }
      await page.close()
    }
  }
  mkdirSync(STILLS, { recursive: true })
  for (const [still, picture] of drawn) writeFileSync(`${STILLS}${still}.webp`, picture)
  writeFileSync(STAMP, `${JSON.stringify({ source: stillsSource() })}\n`)
} finally {
  await browser.close()
  await server.stop()
}
console.log(`${drawn.size} stills`)

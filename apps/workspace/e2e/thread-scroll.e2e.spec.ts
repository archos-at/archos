import { afterAll, beforeAll, describe, expect, it } from 'bun:test'
import { fileURLToPath } from 'node:url'
import tailwind from '@tailwindcss/postcss'
import postcss from 'postcss'
import { chromium, type Browser } from 'playwright-core'
import { chromiumPath } from '../../../scripts/browser/chromium.mjs'
import { CHAT_COLUMN_FULL_HEIGHT, THREAD_SCROLL } from '@/components/ui/thread-column'

const APP = fileURLToPath(new URL('..', import.meta.url))
const PALETTE_WIDTH = 300
const DESK_WIDTH = 1280

const page = (width: number): string => `<!doctype html><html lang="de"><head><meta charset="utf-8"><style>CSS</style></head>
<body style="margin:0"><div class="${CHAT_COLUMN_FULL_HEIGHT} flex flex-col" style="width:${width}px;height:600px">
<div class="${THREAD_SCROLL}" data-testid="thread"><div style="height:4000px">Antwort</div></div></div></body></html>`

describe('the thread scrolls with a scrollbar where the chat is narrow', () => {
  let browser: Browser
  let css: string

  beforeAll(async () => {
    css = (await postcss([tailwind({ base: APP })]).process("@import './app/globals.css';", { from: `${APP}thread.css` })).css
    browser = await chromium.launch({ executablePath: chromiumPath({ own: chromium.executablePath() }) })
  })
  afterAll(() => browser?.close())

  const scrollbarAt = async (width: number) => {
    const tab = await browser.newPage({ viewport: { width: DESK_WIDTH, height: 800 } })
    await tab.setContent(page(width).replace('CSS', css))
    const shown = await tab.getByTestId('thread').evaluate((thread) => {
      const style = getComputedStyle(thread)
      return { width: style.scrollbarWidth, gutter: style.scrollbarGutter }
    })
    await tab.close()
    return shown
  }

  it('in a palette beside the model, the scrollbar shows where in a long answer you are, and keeps its room', async () => {
    expect(await scrollbarAt(PALETTE_WIDTH)).toEqual({ width: 'thin', gutter: 'stable' })
  })

  it('on a wide desk it stays hidden, so the answer shares the column of the field below it', async () => {
    expect((await scrollbarAt(DESK_WIDTH)).width).toBe('none')
  })
})

/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { MAX_ICON_BYTES, findIcon, iconIsFresh, iconsOfPage } from './icon'
import type { Outbound } from './outbound'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><rect width="1" height="1"/></svg>'
const SERVER = 'https://mcp.service.example/mcp'

function web(pages: Record<string, string | Uint8Array>): Outbound & { asked: string[] } {
  const asked: string[] = []
  return {
    asked,
    fetch: async (url) => {
      asked.push(String(url))
      const page = pages[String(url)]
      if (page === undefined) return new Response('no', { status: 404 })
      const html = typeof page === 'string' && page.includes('<link')
      return new Response(page as BodyInit, { headers: { 'content-type': html ? 'text/html; charset=utf-8' : 'application/octet-stream' } })
    },
    close: async () => undefined,
  }
}

describe('the picture of a connected service', () => {
  it('is the one its server names, the largest first and never the dark one', async () => {
    const outbound = web({ 'https://cdn.example/64.png': PNG })
    const found = await findIcon(
      SERVER,
      {
        icons: [
          { src: 'https://cdn.example/dark.png', sizes: ['512x512'], theme: 'dark' },
          { src: 'https://cdn.example/16.png', sizes: ['16x16'] },
          { src: 'https://cdn.example/64.png', sizes: ['64x64'] },
        ],
      },
      outbound,
    )
    expect(found).toMatchObject({ type: 'image/png', namedByServer: true })
    expect(outbound.asked).toEqual(['https://cdn.example/64.png'])
  })

  it('may be written into what the server says', async () => {
    const src = `data:image/svg+xml;base64,${Buffer.from(SVG).toString('base64')}`
    expect(await findIcon(SERVER, { icons: [{ src }] }, web({}))).toMatchObject({ type: 'image/svg+xml', namedByServer: true })
    const plain = `data:image/svg+xml,${encodeURIComponent(SVG)}`
    expect(await findIcon(SERVER, { icons: [{ src: plain }] }, web({}))).toMatchObject({ type: 'image/svg+xml' })
  })

  it('is else the one of the website the address belongs to', async () => {
    const outbound = web({
      'https://service.example/': '<html><link rel="shortcut icon" href="/small.ico"><link rel=apple-touch-icon href="/touch.png"></html>',
      'https://service.example/touch.png': PNG,
    })
    expect(await findIcon(SERVER, {}, outbound)).toMatchObject({ type: 'image/png', namedByServer: false })
  })

  it('is found at the top of a page however long that is', async () => {
    const page = `<html><link rel="icon" href="/mark.png">${'<p>text</p>'.repeat(200_000)}</html>`
    const outbound = web({ 'https://service.example/': page, 'https://service.example/mark.png': PNG })
    expect(await findIcon(SERVER, {}, outbound)).toMatchObject({ type: 'image/png' })
  })

  it('is found on the last of its sites when the others name some that do not load', async () => {
    const broken = '<link rel="icon" href="/a.svg"><link rel="icon" href="/b.svg">'
    const outbound = web({
      'https://docs.service.example/': broken,
      'https://mcp.service.example/': broken,
      'https://service.example/': '<link rel="icon" href="/mark.png">',
      'https://service.example/mark.png': PNG,
    })
    const named = [{ src: 'https://cdn.example/1.png' }, { src: 'https://cdn.example/2.png' }]
    expect(await findIcon(SERVER, { icons: named, websiteUrl: 'https://docs.service.example/' }, outbound)).toMatchObject({ type: 'image/png' })
  })

  it('falls back to the picture browsers ask every website for', async () => {
    expect(await findIcon(SERVER, {}, web({ 'https://service.example/favicon.ico': PNG }))).toMatchObject({ type: 'image/png' })
  })

  it('does not take the picture of a host that many share for the one of its tenant', async () => {
    const outbound = web({ 'https://github.io/favicon.ico': PNG, 'https://vercel.app/favicon.ico': PNG })
    for (const shared of ['https://office.github.io/mcp', 'https://office.vercel.app/mcp']) expect(await findIcon(shared, {}, outbound)).toBeNull()
  })

  it.each([
    ['a page instead of a picture', '<!doctype html><title>Sign in</title><svg></svg>'],
    ['a picture that is too large', Buffer.concat([PNG, Buffer.alloc(MAX_ICON_BYTES)])],
    ['a file of another kind', Buffer.from('%PDF-1.7')],
  ])('is none where the service sends %s', async (_, sent) => {
    expect(await findIcon(SERVER, {}, web({ 'https://service.example/favicon.ico': sent }))).toBeNull()
  })

  it.each([
    `<?xml version="1.0"?>\n<!-- made by hand --><!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/x.dtd">\n${SVG}`,
    `\uFEFF${SVG}`,
  ])('knows a drawing by what stands before it: %j', async (sent) => {
    expect(await findIcon(SERVER, {}, web({ 'https://service.example/favicon.ico': sent }))).toMatchObject({ type: 'image/svg+xml' })
  })

  it('finishes with what only a linear reader finishes', async () => {
    const pages = [`<!-- -->`.repeat(30_000), ' '.repeat(200_000), '<!--'.repeat(60_000)]
    for (const sent of pages) expect(await findIcon(SERVER, {}, web({ 'https://service.example/favicon.ico': sent }))).toBeNull()
    expect(iconsOfPage('<link '.repeat(150_000), 'https://service.example/')).toEqual([])
    expect(iconsOfPage(`<link rel${' '.repeat(900_000)}>`, 'https://service.example/')).toEqual([])
    expect(iconsOfPage(`<link${' rel="icon'.repeat(90_000)}>`, 'https://service.example/')).toEqual([])
  })

  it('gives up after a few tries', async () => {
    const links = Array.from({ length: 40 }, (_, at) => `<link rel="icon" href="/${at}.png">`).join('')
    const outbound = web({ 'https://service.example/': links, 'https://mcp.service.example/': links })
    expect(await findIcon(SERVER, { websiteUrl: 'https://service.example/' }, outbound)).toBeNull()
    expect(outbound.asked.length).toBeLessThanOrEqual(9)
  })

  it('reads the links of a page in any order and spelling, the scalable one first', () => {
    const html = `
      <LINK HREF='/a.png?x=1&amp;y=2' sizes="32x32" rel='icon'>
      <link rel="mask-icon" href="/mask.svg">
      <link rel="icon" media="(prefers-color-scheme: dark)" href="/dark.svg">
      <link rel="icon" type="image/svg+xml" href="mark.svg">
      <link rel="stylesheet" href="/x.css">`
    expect(iconsOfPage(html, 'https://service.example/start/')).toEqual([
      'https://service.example/start/mark.svg',
      'https://service.example/a.png?x=1&y=2',
    ])
  })

  it('counts the first of an attribute written twice and passes over one without a value', () => {
    expect(iconsOfPage('<link crossorigin rel="icon" href=/a.png href="/b.png" data-href="/c.png">', 'https://service.example/')).toEqual([
      'https://service.example/a.png',
    ])
  })
})

describe('when a picture is looked for again', () => {
  const HOUR = 60 * 60 * 1000
  const DAY = 24 * HOUR
  it.each([
    ['one that was found', true, 29 * DAY, true],
    ['one that was found', true, 31 * DAY, false],
    ['none, which may have been a site that was down', false, 0.9 * HOUR, true],
    ['none, which may have been a site that was down', false, 1.1 * HOUR, false],
  ])('%s: found %j, %d ms ago', (_, wasFound, age, fresh) => expect(iconIsFresh(new Date(Date.now() - age), wasFound)).toBe(fresh))

  it('is at once where nobody ever looked', () => expect(iconIsFresh(null, false)).toBe(false))
})

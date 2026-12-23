/**
 * @vitest-environment node
 */
import { describe, expect, it } from 'vitest'
import { readRanking } from './ranking'

const inParts = (parts: string[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(new TextEncoder().encode(part))
      controller.close()
    },
  })

const answering = (...parts: string[]) => ({ fetch: async () => new Response(inParts(parts)), close: async () => undefined })

const read = (domains: string[], ...parts: string[]) => readRanking(new Set(domains), answering(...parts), AbortSignal.timeout(5_000))

describe('the public ranking of websites', () => {
  it('is read across the seams of what arrives', async () => {
    const ranks = await read(['notion.com', 'last.example'], 'GlobalRank,TldRank,Dom', 'ain,TLD\r\n1,1,google.com,com\r', '\n2,2,not', 'ion.com,com\n30', '0,3,last.example,example')
    expect([...ranks]).toEqual([['notion.com', 2], ['last.example', 300]])
  })

  it('finds its columns by their names', async () => {
    expect([...(await read(['a.com'], 'Domain,GlobalRank\na.com,7\n'))]).toEqual([['a.com', 7]])
    await expect(read(['a.com'], '<!doctype html>\n')).rejects.toThrow('other columns')
  })

  it('passes over a line it cannot read', async () => {
    expect([...(await read(['a.com', 'b.com'], 'GlobalRank,Domain\nx,a.com\n\n4,b.com\n'))]).toEqual([['b.com', 4]])
  })
})

import 'server-only'
import type { Outbound } from '../outbound'
import { CLIENT_NAME } from './registry'

const RANKED_WEBSITES = 'https://downloads.majestic.com/majestic_million.csv'
export const MAX_RANKING_BYTES = 200 * 1024 * 1024

async function* linesOf(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  let rest = ''
  for await (const text of body.pipeThrough(new TextDecoderStream() as ReadableWritablePair<string, Uint8Array>)) {
    const lines = (rest + text).split(/\r?\n/)
    rest = lines.pop() ?? ''
    yield* lines
  }
  if (rest) yield rest
}

/** The ranks of `domains` among the best-linked websites, 1 the best. The file is read line by line; the other domains are not kept. */
export async function readRanking(domains: ReadonlySet<string>, outbound: Outbound, signal: AbortSignal): Promise<Map<string, number>> {
  const response = await outbound.fetch(RANKED_WEBSITES, { signal, headers: { accept: 'text/csv', 'user-agent': CLIENT_NAME } })
  if (!response.ok || !response.body) throw new Error(`The ranking answered ${response.status}`)
  const lines = linesOf(response.body)
  const columns = ((await lines.next()).value ?? '').split(',')
  const [rankAt, domainAt] = [columns.indexOf('GlobalRank'), columns.indexOf('Domain')]
  if (rankAt < 0 || domainAt < 0) throw new Error('The ranking has other columns than it had')
  const ranks = new Map<string, number>()
  for await (const line of lines) {
    const cells = line.split(',')
    const domain = cells[domainAt]
    const rank = Number(cells[rankAt])
    if (domain && domains.has(domain) && !ranks.has(domain) && Number.isInteger(rank) && rank > 0) ranks.set(domain, rank)
  }
  return ranks
}

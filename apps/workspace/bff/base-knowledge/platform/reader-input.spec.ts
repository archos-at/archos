import { expect, it } from 'vitest'
import { readerInput } from './reader-input'

const entry = { recordId: 'work:a', type: 'work', claims: [] } as unknown as Parameters<typeof readerInput>[0]
const passage = (url: string, quote: string) => ({ url, quote, around: `… ${quote} …` }) as Parameters<typeof readerInput>[1][number]

it('reads the same pages the same, in whatever order they were compared', () => {
  const passages = [passage('https://b.example.org', 'one'), passage('https://a.example.org', 'two'), passage('https://a.example.org', 'one')]
  const first = readerInput(entry, passages, new Map())
  expect(readerInput(entry, [...passages].reverse(), new Map())).toEqual(first)
  expect(first.sources.map(({ url, quote }) => [url, quote])).toEqual([
    ['https://a.example.org', 'one'],
    ['https://a.example.org', 'two'],
    ['https://b.example.org', 'one'],
  ])
})

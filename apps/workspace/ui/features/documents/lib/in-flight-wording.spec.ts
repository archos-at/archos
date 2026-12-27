import { describe, expect, it } from 'vitest'
import { filesWaitingSchema } from '@/lib/files-contract/zod.generated'
import { files as de } from '@/i18n/dictionaries/de/files'
import { files as en } from '@/i18n/dictionaries/en/files'

describe('why a file waits', () => {
  it.each([['de', de], ['en', en]] as const)('has words for every reason the file service gives (%s)', (_locale, words) => {
    expect(Object.keys(words.status.waitingFor).sort()).toEqual([...filesWaitingSchema.options].sort())
  })
})

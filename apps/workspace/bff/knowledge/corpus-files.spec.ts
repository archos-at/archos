import { describe, expect, it } from 'vitest'
import { corpusDocumentId, corpusFileId } from './corpus-files'

describe('the ids of the base corpus', () => {
  it('are the ones the agent gives the same files', () => {
    expect(corpusDocumentId('richtlinie.pdf')).toBe('039b8c41-44f9-55f9-8b4c-95011d9a4970')
    expect(corpusFileId('richtlinie.pdf', 'ab12')).toBe('0bf55662-eea4-5cdc-a3ca-c6098dba38e3')
  })
})

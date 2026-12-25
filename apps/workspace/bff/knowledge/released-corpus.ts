import 'server-only'
import { corpusCountriesFor } from '@/lib/base-knowledge/context/corpus-countries'
import { getCached } from '@/lib/cache'
import { getReleasedKnowledgeBaseStatus, type KnowledgeBaseStatus, type KnowledgeFile } from './service'
import { streamReleasedKnowledgeBaseDocument } from './source-pdf'

interface CorpusReader {
  organizationId: string | null
}

async function countriesOf(reader: CorpusReader): Promise<string[]> {
  return reader.organizationId ? corpusCountriesFor(reader.organizationId) : []
}

export async function getKnowledgeBaseStatusFor(reader: CorpusReader): Promise<KnowledgeBaseStatus> {
  return getReleasedKnowledgeBaseStatus(await countriesOf(reader))
}

const FILES_KEPT_MS = 60 * 1000

export type ReleasedFile = Pick<KnowledgeFile, 'fileName' | 'displayTitle' | 'currentSha256'>

export async function releasedCorpusFiles(organizationId: string): Promise<ReleasedFile[]> {
  return getCached(`released-corpus-files:${organizationId}`, FILES_KEPT_MS, async () => {
    const { files } = await getKnowledgeBaseStatusFor({ organizationId })
    return files.map(({ fileName, displayTitle, currentSha256 }) => ({ fileName, displayTitle, currentSha256 }))
  })
}

export async function streamKnowledgeBaseDocumentFor(reader: CorpusReader, fileName: string): Promise<Response> {
  return streamReleasedKnowledgeBaseDocument(fileName, await countriesOf(reader))
}

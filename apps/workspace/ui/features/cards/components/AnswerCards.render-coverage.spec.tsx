// @disk-inputs: ../../contracts/cards/schemas.json, ../contracts/cards/schemas.json, contracts/cards/schemas.json
import { discriminatedOptions } from '@/lib/api/zod-union'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { answerCardSchema } from '@/shared/cards/schemas'
import { loadCardJsonSchema } from '@/test-utils/card-json-schema'

const cardJsonSchema = loadCardJsonSchema()

const READY_MODEL = {
  id: 'model-1',
  documentId: 'doc-1',
  projectId: 'p1',
  filename: 'haus-a.ifc',
  displayName: null,
  status: 'ready',
  schemaVersion: 'IFC4',
  elementCount: 120,
  errorMessage: null,
  summary: null,
  arrivedAt: '2026-02-11T09:00:00.000Z',
}

vi.mock('@/features/bim/hooks/use-bim-model', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/bim/hooks/use-bim-model')>()
  return {
    ...actual,
    useProjectBimModels: () => ({
      data: [READY_MODEL],
      isLoading: false,
      error: null,
      reload: () => {},
    }),
  }
})

const RESOLVED_FILE = {
  id: 'file-1',
  filename: 'einreichplan.pdf',
  displayName: null,
  fileSize: 1024,
  contentType: 'application/pdf',
  status: 'ready',
  folderId: null,
  createdAt: '2026-01-01T00:00:00Z',
  errorMessage: null,
  summary: 'Einreichplan mit Fluchtwegen.',
  pageCount: 3,
  chunkCount: 7,
  contentTypes: null,
  tags: null,
}

vi.mock('@/features/documents/hooks/use-surfaced-documents', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/features/documents/hooks/use-surfaced-documents')
  >()
  return {
    ...actual,
    useSurfacedDocuments: (documents: { file_name: string }[]) => ({
      resolved: documents.map((surfaced, position) => ({
        key: `${surfaced.file_name}-${position}`,
        surfaced,
        file: { ...RESOLVED_FILE, filename: surfaced.file_name },
        docSource: 'project' as const,
      })),
      isLoading: false,
      error: false,
      retry: () => {},
    }),
  }
})

interface JsonSchemaDocument {
  $defs: Record<
    string,
    {
      required?: string[]
      properties?: { type?: { const?: string; default?: string } }
    }
  >
}

const ALL_TYPES = [...discriminatedOptions(answerCardSchema).keys()].filter(
  (type): type is string => typeof type === 'string'
)

const REQUIRED_FIELDS: Record<string, string[]> = Object.fromEntries(
  Object.values((cardJsonSchema as JsonSchemaDocument).$defs)
    .map((definition) => {
      const literal = definition.properties?.type?.const ?? definition.properties?.type?.default
      if (typeof literal !== 'string') return null
      return [literal, [...new Set(['type', ...(definition.required ?? [])])]] as const
    })
    .filter((entry): entry is readonly [string, string[]] => entry !== null)
)

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }))
  )
})

afterEach(() => vi.unstubAllGlobals())

describe('every card type renders', () => {
  it('knows what every type requires, so a minimal card is really minimal', () => {
    const unknown = ALL_TYPES.filter((type) => !REQUIRED_FIELDS[type])
    expect(
      unknown,
      'card type is in the Zod union but not in contracts/cards/schemas.json — regenerate the schema'
    ).toEqual([])
  })
})

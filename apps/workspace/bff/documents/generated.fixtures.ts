import { vi } from 'vitest'
import { aiProvenanceMarking } from '@/lib/ai-provenance'
import type { AuthorizedSession } from '@/lib/auth/types'
import { GENERATED_DOCUMENT_FOLDER_NAME, type FileGeneratedDocumentInput, type GeneratedRenderContext } from './generated'

export const SESSION = {
  userId: 'user-1',
  email: 'architektin@example.at',
  name: 'Architektin',
  accessToken: 'token',
  organizationId: 'org-1',
  organizationMembershipId: 'om-1',
  role: 'editor',
  permissions: ['project:documents:write'],
  featureFlags: null,
} as AuthorizedSession

export const FOLDER = {
  id: 'folder-1',
  projectId: 'proj-1',
  parentId: null,
  name: GENERATED_DOCUMENT_FOLDER_NAME,
  path: GENERATED_DOCUMENT_FOLDER_NAME,
  createdAt: new Date('2026-08-20T00:00:00Z'),
  updatedAt: new Date('2026-08-20T00:00:00Z'),
}

export const renderedBytes = (marking: string) => new TextEncoder().encode(`report ${marking}`)

export const render = vi.fn((context: GeneratedRenderContext) => ({
  bytes: renderedBytes(context.marking),
  contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  marking: context.marking,
}))

export const REPORT_MARKING = aiProvenanceMarking({ runId: 'run_7' })

export const filingInput = (overrides: Partial<FileGeneratedDocumentInput> = {}): FileGeneratedDocumentInput => ({
  session: SESSION,
  projectId: 'proj-1',
  producer: 'deep_research',
  ref: 'run_7',
  title: 'Brandschutz Straßenhäuser',
  render,
  ...overrides,
})

export const SERVICE_SHA256 = 'cd'.repeat(32)

export interface SentUpload {
  home: string
  limit?: number
  contentType: string
  body: Uint8Array
}

export const storedAsSent = async (_organizationId: string, id: string, sent: SentUpload) => ({
  id,
  home: sent.home,
  media: sent.contentType,
  size: sent.body.byteLength,
  sha256: SERVICE_SHA256,
  created: '2026-12-08T00:00:00Z',
})

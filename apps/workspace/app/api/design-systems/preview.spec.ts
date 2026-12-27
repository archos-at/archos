// @disk-inputs: shared/document-design/default/**
/**
 * @vitest-environment node
 *
 * design-system-preview through the door: an outside agent asks for each format's sample
 * and gets that file back. The chat tier's run is stubbed at the BFF's client; the route
 * against the real runner is packages/agent/tests/tools/execute/test_design_preview_with_the_runner.py.
 */
import { randomUUID } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/document-design/preview-client', () => ({ makeDesignSample: vi.fn() }))
vi.mock('@/lib/skills/platform-repository', () => ({
  findPlatformSkillRowByName: vi.fn(async (name: string) => ({ id: `skill-${name}`, name, published: name !== 'unpublished' })),
  listPlatformSkillFiles: vi.fn(async (id: string) =>
    id === 'skill-document-design'
      ? [{ path: 'scripts/chart.js', content: Buffer.from('export const toSvg = () => "<svg/>"') }]
      : [
          { path: 'SKILL.md', content: Buffer.from(`# ${id} reads /workspace/skills/pptx/ in prose`) },
          {
            path: 'scripts/sample.js',
            content: Buffer.from(
              'import { toSvg } from "/workspace/skills/document-design/scripts/chart.js";\n' +
                'import "/workspace/skills/unpublished/x.js";\nexport default () => 1'
            ),
          },
        ]
  ),
}))
vi.mock('@/lib/document-design/repository', () => ({
  findDesignSystemRow: vi.fn(async () => null),
  findScopedDesignSystemRow: vi.fn(async () => null),
  listDesignSystemFiles: vi.fn(async () => new Map()),
}))
vi.mock('@/lib/organizations/repository', () => ({ findOrganization: vi.fn() }))

vi.mock('@/lib/agent-api/script-run-link', () => ({ linkRunFile: vi.fn() }))

import { linkRunFile } from '@/lib/agent-api/script-run-link'
import brandDesign from '@/shared/document-design/default/design.json'
import { ServiceUnavailableError } from '@/lib/api/errors'
import { findOperation } from '@/lib/agent-api/catalog'
import { OperationInputError, callOperation, type BinaryBody } from '@/lib/agent-api/dispatch'
import type { AuthorizedSession } from '@/lib/auth/types'
import type { Organization } from '@/lib/db/schema/organizations'
import { makeDesignSample, type DesignSampleRequest } from '@/lib/document-design/preview-client'
import { findOrganization } from '@/lib/organizations/repository'

const member: AuthorizedSession = {
  userId: 'user-1',
  email: 'test@example.test',
  name: null,
  accessToken: '',
  organizationId: 'org-1',
  organizationMembershipId: 'om-1',
  role: 'member',
  permissions: [],
  featureFlags: null,
}

const SAMPLES = {
  pdf: { name: 'File-note.pdf', mediaType: 'application/pdf', bytes: Buffer.from('%PDF-1.7\n%sample') },
  docx: {
    name: 'Building-description.docx',
    mediaType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    bytes: Buffer.from('PK\u0003\u0004docx'),
  },
  xlsx: {
    name: 'Room-schedule.xlsx',
    mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    bytes: Buffer.from('PK\u0003\u0004xlsx'),
  },
  pptx: {
    name: 'Client-meeting.pptx',
    mediaType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    bytes: Buffer.from('PK\u0003\u0004pptx'),
  },
} as const

async function preview(id: string, format: string) {
  const op = findOperation('design-system-preview')
  if (!op) throw new Error('design-system-preview is not in the catalog')
  return callOperation(op, { idempotencyKey: randomUUID(), params: { id }, body: { format } }, member)
}

beforeEach(() => {
  vi.mocked(findOrganization).mockResolvedValue({ workosOrganizationId: 'org-1', homeCountry: 'DE' } as Organization)
  vi.mocked(makeDesignSample).mockReset()
  vi.mocked(makeDesignSample).mockImplementation(async (request: DesignSampleRequest) => {
    const sample = SAMPLES[request.format]
    return { format: request.format, name: sample.name, mediaType: sample.mediaType, base64: sample.bytes.toString('base64') }
  })
})

describe('design-system-preview through the door', () => {
  it('answers one file per format, made with the system mounted, that format skill’s folder and the published skills its scripts import', async () => {
    for (const format of ['pdf', 'docx', 'xlsx', 'pptx'] as const) {
      const result = await preview('platform-default', format)
      expect(result.status).toBe(200)
      const file = result.body as BinaryBody
      expect(file).toMatchObject({ binary: true, contentType: SAMPLES[format].mediaType, filename: SAMPLES[format].name })
      expect(Buffer.from(file.base64 ?? '', 'base64')).toEqual(SAMPLES[format].bytes)
    }

    const requests = vi.mocked(makeDesignSample).mock.calls.map(([request]) => request)
    expect(requests.map((request) => request.format)).toEqual(['pdf', 'docx', 'xlsx', 'pptx'])
    const [first] = requests
    const mounted = first.design.files.map((file) => file.path)
    expect(mounted).toEqual(expect.arrayContaining(['design.json', 'README.md', 'manifest.json', 'build/office-theme.xml', 'build/typst.typ']))
    expect(JSON.parse(Buffer.from(first.design.files.find((file) => file.path === 'manifest.json')?.base64 ?? '', 'base64').toString())).toMatchObject({
      locale: expect.any(String),
    })
    expect(first.design.revision).toMatch(/^[0-9a-f]{64}$/)
    expect(first.skill.map((file) => file.path)).toEqual(['SKILL.md', 'scripts/sample.js'])
    expect(Buffer.from(first.skill[0].base64, 'base64').toString()).toMatch(/^# skill-pdf/)
    expect(first.imports.map((skill) => [skill.name, skill.files.map((file) => file.path)])).toEqual([
      ['document-design', ['scripts/chart.js']],
    ])
  })

  it('says when no sample can be made right now, and refuses an unknown system or format', async () => {
    vi.mocked(makeDesignSample).mockRejectedValueOnce(new ServiceUnavailableError('the code runner is not reachable'))
    expect((await preview('platform-default', 'pdf')).status).toBe(503)
    expect((await preview(randomUUID(), 'pdf')).status).toBe(404)
    await expect(preview('platform-default', 'odt')).rejects.toThrow(OperationInputError)
    expect(vi.mocked(makeDesignSample)).toHaveBeenCalledTimes(1)
  })
})

describe('design-system-draft-preview through the door', () => {
  const LINKED = { url: 'https://files.test/x', expiresAt: '2026-12-22T12:00:00.000Z', stagedFileId: randomUUID() }

  async function draftPreview(accent: string, text = brandDesign.color.text.value) {
    const op = findOperation('design-system-draft-preview')
    if (!op) throw new Error('design-system-draft-preview is not in the catalog')
    const design = structuredClone(brandDesign)
    design.color.accent.value = accent
    design.color.text.value = text
    return callOperation(op, { idempotencyKey: randomUUID(), body: { format: 'pdf', design } }, member)
  }

  beforeEach(() => vi.mocked(linkRunFile).mockReset().mockResolvedValue({ linked: LINKED }))

  it('sets the sample in the look proposed and answers a handle document-look takes', async () => {
    const result = await draftPreview('#1d4ed8')
    expect(result.status).toBe(200)
    expect(result.body).toEqual({
      sample: { format: 'pdf', name: SAMPLES.pdf.name, mediaType: 'application/pdf', bytes: SAMPLES.pdf.bytes.byteLength, ...LINKED },
    })
    const mounted = vi.mocked(makeDesignSample).mock.calls[0][0].design.files
    const read = (path: string) => Buffer.from(mounted.find((file) => file.path === path)?.base64 ?? '', 'base64').toString()
    expect(JSON.parse(read('design.json')).color.accent.value).toBe('#1d4ed8')
    expect(read('build/print.css')).toContain('#1d4ed8')
    expect(vi.mocked(linkRunFile).mock.calls[0][0]).toEqual({ session: expect.objectContaining({ userId: member.userId, organizationId: member.organizationId }) })
  })

  it('refuses a draft a save would refuse, before anything is made', async () => {
    const result = await draftPreview('#1d4ed8', '#bbbbbb')
    expect(result.status).toBe(422)
    expect(JSON.stringify(result.body)).toContain('color.text #bbbbbb')
    expect(makeDesignSample).not.toHaveBeenCalled()
    expect(linkRunFile).not.toHaveBeenCalled()
  })

  it('says when the sample cannot be kept to look at', async () => {
    vi.mocked(linkRunFile).mockResolvedValue({ refused: 'the file store could not be reached' })
    expect((await draftPreview('#1d4ed8')).status).toBe(503)
  })
})

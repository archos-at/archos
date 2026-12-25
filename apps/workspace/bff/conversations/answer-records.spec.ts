// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))
vi.mock('@/lib/base-knowledge/context/edition-uses', () => ({ recordEditionUses: vi.fn(async () => 0) }))
vi.mock('./licensed-answers', () => ({ markLicensedAnswers: vi.fn(async () => undefined) }))

import { captureServer } from '@/lib/analytics/posthog-server'
import { recordPersistedAnswers } from './answer-records'

const officeNorm = { shelf: 'office_shelf', edition_id: 'edition_office_1', file_name: 'OENORM_B_1600.pdf' }
const answer = (sources: unknown[], role: 'assistant' | 'user' = 'assistant') => ({ id: 'm1', role, content: 'Mindestens 90 cm.', metadata: { sources } })
const record = (projectId: string | null, ...answers: ReturnType<typeof answer>[]) =>
  recordPersistedAnswers('org_1', projectId, 'conv_1', answers, [])

describe('an answer that cites the office’s own norms', () => {
  beforeEach(() => vi.clearAllMocks())

  it('is counted once with the norms it cites, however often it cites each', async () => {
    await record('project_1', answer([officeNorm, { ...officeNorm, page: 4 }, { ...officeNorm, edition_id: 'edition_office_2' }]))
    expect(captureServer).toHaveBeenCalledOnce()
    expect(captureServer).toHaveBeenCalledWith({
      event: 'office_norm_cited',
      distinctId: null,
      organizationId: 'org_1',
      properties: { office_norms: 2, has_project: true },
    })
  })

  it('is no answer from other files of the shelf, from the law, or without a source', async () => {
    await record(
      null,
      answer([{ shelf: 'office_shelf', file_name: 'Honorar.pdf' }, { shelf: 'base', edition_id: 'edition:oib-rl-4-2023' }, 'junk', null]),
      answer([]),
      answer([officeNorm], 'user'),
    )
    expect(captureServer).not.toHaveBeenCalled()
  })
})

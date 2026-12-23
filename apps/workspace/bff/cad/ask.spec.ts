// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./device-repository', async (original) => ({ ...(await original<object>()), listLiveModels: vi.fn() }))

import { ApiError } from '@/lib/api/errors'
import { modelOf } from './ask'
import { listLiveModels, type LiveModel } from './device-repository'

const OWNER = { organizationId: 'org_1', userId: 'user_1' }
const PROJECT = '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11'
const OTHER_PROJECT = '6f0c2d1e-1b7a-4c55-8d0e-2a9c4b7e3f10'
const NOW = new Date('2026-12-23T12:00:00Z')

const open = (projectName: string, linkedProjectId: string | null, projectKey = projectName): LiveModel =>
  ({
    instance: { id: projectKey, deviceId: 'device_1', projectKey, projectName, lastSeenAt: NOW },
    deviceName: 'Studio',
    linkedProjectId,
    linkedModelId: null,
    shares: null,
    linkedProjectName: null,
    linkedProjectStatus: null,
  }) as LiveModel

async function refusalOf(work: Promise<unknown>): Promise<ApiError> {
  const error = await work.then(
    () => null,
    (thrown: unknown) => thrown
  )
  expect(error).toBeInstanceOf(ApiError)
  return error as ApiError
}

beforeEach(() => {
  vi.mocked(listLiveModels).mockReset()
})

describe('the model a question about this project goes to', () => {
  it('is this project’s model while it is open', async () => {
    const mine = open('Haus Huber', PROJECT)
    vi.mocked(listLiveModels).mockResolvedValue([open('Bestand', OTHER_PROJECT), mine])

    expect(await modelOf(OWNER, PROJECT)).toBe(mine)
  })

  it('is refused as not open when nothing is open at all', async () => {
    vi.mocked(listLiveModels).mockResolvedValue([])

    const refused = await refusalOf(modelOf(OWNER, PROJECT))

    expect(refused.message).toBe('No model of this project is open in the CAD program. Open it, and link it to this project if it is new.')
    expect(refused.details).toEqual({ reason: 'no_model' })
  })

  it('names the model that is open when it belongs to another project or to none, with its own reason', async () => {
    vi.mocked(listLiveModels).mockResolvedValue([open('Bestand', OTHER_PROJECT), open('Bestand', OTHER_PROJECT, 'copy'), open('Skizze', null)])

    const refused = await refusalOf(modelOf(OWNER, PROJECT))

    expect(refused.message).toContain('No model of this project is open in the CAD program; open is "Bestand" (linked to another project), "Skizze" (linked to no project).')
    expect(refused.message).toContain('Nothing was changed.')
    expect(refused.details).toEqual({
      reason: 'other_model',
      changed: 'none',
      open: [
        { name: 'Bestand', link: 'other_project' },
        { name: 'Skizze', link: 'no_project' },
      ],
    })
  })

  it('says the asked-for model is not open when another model of this project is', async () => {
    vi.mocked(listLiveModels).mockResolvedValue([open('Haus Huber Variante', PROJECT, 'variant')])

    const refused = await refusalOf(modelOf(OWNER, PROJECT, 'main'))

    expect(refused.message).toContain(
      'The model of this project that was asked for is not open in the CAD program; open is "Haus Huber Variante" (another model of this project).'
    )
    expect(refused.details).toEqual({ reason: 'no_model', changed: 'none', open: ['Haus Huber Variante'] })
  })
})

// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./device-repository', async (original) => ({ ...(await original<object>()), listLiveModels: vi.fn() }))

import { modelOf } from './ask'
import { listLiveModels, type LiveModel } from './device-repository'

const OWNER = { organizationId: 'org_1', userId: 'user_1' }
const PROJECT = '0d7b3a5e-7c1c-4a4e-9a63-6a4a1f5f1c11'
const OTHER_PROJECT = '6f0c2d1e-1b7a-4c55-8d0e-2a9c4b7e3f10'

const open = (projectName: string, linkedProjectId: string | null): LiveModel =>
  ({
    instance: { id: projectName, deviceId: 'device_1', projectKey: projectName, projectName, lastSeenAt: new Date() },
    deviceName: 'Studio',
    linkedProjectId,
    linkedModelId: null,
    shares: null,
    linkedProjectName: null,
    linkedProjectStatus: null,
  }) as LiveModel

beforeEach(() => {
  vi.mocked(listLiveModels).mockReset()
})

describe('the model a question about this project goes to', () => {
  it('is this project’s model while it is open, and never another project’s', async () => {
    const mine = open('Haus Huber', PROJECT)
    vi.mocked(listLiveModels).mockResolvedValue([open('Bestand', OTHER_PROJECT), mine])
    expect(await modelOf(OWNER, PROJECT)).toBe(mine)

    vi.mocked(listLiveModels).mockResolvedValue([open('Bestand', OTHER_PROJECT)])
    await expect(modelOf(OWNER, PROJECT)).rejects.toMatchObject({
      details: { reason: 'other_model', changed: 'none', open: [{ name: 'Bestand', link: 'other_project' }] },
    })
  })
})

/**
 * @vitest-environment node
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/cad/installer-reports', () => ({ acceptInstallerReport: vi.fn() }))
import installOutcome from '../../../../../../../contracts/cad-install-outcome.json'
import { acceptInstallerReport } from '@/lib/cad/installer-reports'
import { CAD_INSTALLER_REPORT_CLIENT_LIMIT, CAD_INSTALLER_REPORT_INSTALL_LIMIT, createInProcessStore, setLimitStore, type LimitStore } from '@/lib/limits'
import { POST } from './route'

const { example } = installOutcome.report
const ADDRESS = '203.0.113.7'

const send = (body: unknown, address = ADDRESS) =>
  POST(
    new Request('https://app.example.com/api/cad/installer/reports', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': address },
      body: JSON.stringify(body),
    })
  )

const installId = (index: number) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`

let subjects: string[] = []

beforeEach(() => {
  vi.clearAllMocks()
  subjects = []
  const store = createInProcessStore()
  const watched: LimitStore = {
    consume: (rule, subject, cost) => {
      subjects.push(subject)
      return store.consume(rule, subject, cost)
    },
  }
  setLimitStore(watched)
})

describe('POST /api/cad/installer/reports', () => {
  it('takes the report without anyone signed in and answers 202 with nothing in it', async () => {
    const response = await send(example)
    expect(response.status).toBe(202)
    expect(await response.text()).toBe('')
    expect(acceptInstallerReport).toHaveBeenCalledWith(example)
  })

  it('counts the caller by a stand-in for its address, never by the address', async () => {
    await send(example)
    expect(subjects).not.toHaveLength(0)
    expect(subjects.join(' ')).not.toContain(ADDRESS)
    await send(example)
    expect(subjects[0]).toBe(subjects[3])
  })

  it.each([
    ['a name for an install id', { ...example, install: 'PC-07' }],
    ['a path for a reason', { ...example, reason: 'C:\\Users\\anna\\setup.exe:1' }],
    ['no outcome', { ...example, outcome: undefined }],
  ])('refuses %s with 400 and keeps nothing', async (_, body) => {
    expect((await send(body)).status).toBe(400)
    expect(acceptInstallerReport).not.toHaveBeenCalled()
  })

  it('stops one installation past its limit, while another still gets through', async () => {
    const { limit, burst } = CAD_INSTALLER_REPORT_INSTALL_LIMIT
    const most = Math.min(limit, burst?.limit ?? limit)
    const statuses: number[] = []
    for (let index = 0; index <= most; index += 1) statuses.push((await send(example, `198.51.100.${index}`)).status)
    expect(statuses.slice(0, most).every((status) => status === 202)).toBe(true)
    expect(statuses[most]).toBe(429)
    expect((await send({ ...example, install: installId(1) })).status).toBe(202)
  })

  it('stops one address past its limit, whatever installations it names', async () => {
    const { limit, burst } = CAD_INSTALLER_REPORT_CLIENT_LIMIT
    const most = Math.min(limit, burst?.limit ?? limit)
    const statuses: number[] = []
    for (let index = 0; index <= most; index += 1) statuses.push((await send({ ...example, install: installId(index) })).status)
    expect(statuses[most]).toBe(429)
    expect((await send({ ...example, install: installId(most + 1) }, '192.0.2.1')).status).toBe(202)
  })
})

/**
 * @vitest-environment node
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const resolveSkillsForAgent = vi.fn()
const readPublishedSkillFiles = vi.fn()
vi.mock('@/lib/skills/service', () => ({ resolveSkillsForAgent: (...args: unknown[]) => resolveSkillsForAgent(...args) }))
vi.mock('@/lib/skills/platform-service', () => ({ readPublishedSkillFiles: (...args: unknown[]) => readPublishedSkillFiles(...args) }))
vi.mock('@/lib/db/tenant-context', () => ({ withTenant: (_scope: unknown, fn: () => unknown) => fn() }))

const { namedSkills, skillsForRun } = await import('./script-run-skills')

const principal = { session: { organizationId: 'o1', userId: 'u1' } } as never

function platform(name: string, id: string) {
  return { id, name, delivery: 'files', revision: `r-${id}`, files: [{ path: 'SKILL.md', size: 1, sha256: 'x', is_text: true }] }
}

const text = (value: string) => Buffer.from(value).toString('base64')

beforeEach(() => {
  resolveSkillsForAgent.mockReset()
  readPublishedSkillFiles.mockReset()
})

describe('the skills a script-run mounts', () => {
  it('reads the skills a source names by their path', () => {
    expect(namedSkills('import a from "/workspace/skills/pptx/scripts/a.js"; readFile("/workspace/skills/pdf/SKILL.md")')).toEqual(['pptx', 'pdf'])
  })

  it('mounts a named platform skill in the person’s reach and the skills its scripts import', async () => {
    resolveSkillsForAgent.mockResolvedValue({ skills: [platform('pptx', 's1'), platform('document-design', 's2')] })
    readPublishedSkillFiles.mockImplementation(async (id: string) => ({
      files:
        id === 's1'
          ? [{ path: 'scripts/deck.js', base64: text('import "/workspace/skills/document-design/scripts/chart.js"') }]
          : [{ path: 'scripts/chart.js', base64: text('export {}') }],
    }))
    const mounted = await skillsForRun(principal, 'import "/workspace/skills/pptx/scripts/deck.js"', 1024)

    expect(resolveSkillsForAgent).toHaveBeenCalledWith('o1', undefined, { userId: 'u1', projectId: null })
    expect(mounted.skills).toEqual(['pptx', 'document-design'])
    expect(mounted.files.map((file) => file.path)).toEqual(['/workspace/skills/pptx/scripts/deck.js', '/workspace/skills/document-design/scripts/chart.js'])
  })

  it('says why a named skill is not in the run', async () => {
    resolveSkillsForAgent.mockResolvedValue({
      skills: [{ ...platform('ours', 's3'), delivery: null, revision: '', files: [] }, platform('pdf', 's4')],
    })
    readPublishedSkillFiles.mockResolvedValue({ files: [{ path: 'scripts/big.js', base64: text('x'.repeat(64)) }] })
    const mounted = await skillsForRun(principal, '"/workspace/skills/ours/" "/workspace/skills/pdf/" "/workspace/skills/nope/"', 10)

    expect(mounted.files).toEqual([])
    expect(mounted.leftOut).toEqual({
      ours: 'it holds no files beside its SKILL.md',
      pdf: 'its 64 bytes do not fit beside this run’s other inputs',
      nope: 'no skill of this name is in reach',
    })
  })

  it('resolves nothing when the source names no skill', async () => {
    expect(await skillsForRun(principal, 'export default () => 1', 1024)).toEqual({ files: [], skills: [], leftOut: {} })
    expect(resolveSkillsForAgent).not.toHaveBeenCalled()
  })
})

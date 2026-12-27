/**
 * @vitest-environment node
 */
import { describe, expect, it, vi } from 'vitest'
import type { TaskPlan } from '@/lib/db/schema/task-model'

vi.mock('@/lib/db', () => ({ getDb: vi.fn(() => { throw new Error('no database in this test') }) }))
vi.mock('@/lib/analytics/posthog-server', () => ({ captureServer: vi.fn() }))

const { planAfterPromptPatch, promptOf, templateLinkOf, templatesFor } = await import('./follow')
const { BUILTIN_TEMPLATES } = await import('./catalog')

const builtin = BUILTIN_TEMPLATES[0]
const plan = (overrides: Partial<TaskPlan> = {}): TaskPlan => ({
  prompt: 'Alter Auftrag',
  skill: { name: '', description: '', content: '' } as unknown as TaskPlan['skill'],
  dataSources: null,
  templateId: builtin.id,
  customized: false,
  ...overrides,
})

describe('a task set up from a template', () => {
  it('runs on the template’s current instructions while it follows', async () => {
    const templates = await templatesFor('org-1', [plan()])
    expect(promptOf(plan(), templates)).toBe(builtin.prompt)
    expect(templateLinkOf(plan(), templates)).toEqual({ id: builtin.id, name: builtin.name, source: 'builtin', follows: true })
  })

  it('keeps its own instructions once customized', async () => {
    const own = plan({ customized: true, prompt: 'Eigener Auftrag' })
    const templates = await templatesFor('org-1', [own])
    expect(promptOf(own, templates)).toBe('Eigener Auftrag')
    expect(templateLinkOf(own, templates)?.follows).toBe(false)
  })

  it('shows no link once the template is gone', () => {
    expect(templateLinkOf(plan(), new Map())).toBeNull()
  })
})

describe('changing the instructions of a task', () => {
  it('keeps following when the instructions come back unchanged', async () => {
    const next = await planAfterPromptPatch('org-1', plan(), { prompt: ` ${builtin.prompt} ` })
    expect(next.customized).toBe(false)
  })

  it('becomes the task’s own version when they differ', async () => {
    const next = await planAfterPromptPatch('org-1', plan(), { prompt: 'Neu' })
    expect(next).toMatchObject({ prompt: 'Neu', customized: true })
  })

  it('follows the template again on request, with its instructions', async () => {
    const next = await planAfterPromptPatch('org-1', plan({ customized: true, prompt: 'Eigen' }), { followTemplate: true })
    expect(next).toMatchObject({ prompt: builtin.prompt, customized: false })
  })

  it('refuses to follow a template that is gone', async () => {
    await expect(planAfterPromptPatch('org-1', plan({ templateId: 'builtin:gone' }), { followTemplate: true })).rejects.toMatchObject({
      status: 409,
    })
  })

  it('just changes a task without a template', async () => {
    const next = await planAfterPromptPatch('org-1', plan({ templateId: null }), { prompt: 'Neu' })
    expect(next).toMatchObject({ prompt: 'Neu', customized: false })
  })
})

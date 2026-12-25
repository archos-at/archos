// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type { TaskTemplateView } from '@/lib/task-templates/wire'
import { draftFromTemplate } from './template-draft'

const template: TaskTemplateView = {
  id: 'builtin:compare-files',
  source: 'builtin',
  name: 'Dateien abgleichen',
  description: null,
  category: 'compare',
  skillName: 'listen-abgleich',
  prompt: '/listen-abgleich Gleiche die Dateien der Grundlage Zeile für Zeile ab.',
  grounding: { minDocuments: 2, guideline: 'optional', guidelines: [] },
  cadence: 'new-files',
  scheduleCron: null,
  createdByName: null,
  createdAt: null,
  canEdit: false,
  usedBy: 0,
}

describe('draftFromTemplate', () => {
  it('carries the template into the wizard with an empty basis to fill', () => {
    const draft = draftFromTemplate(template)
    expect(draft.prompt).toBe(template.prompt)
    expect(draft.grounding).toEqual({ documents: [], guidelines: [] })
    expect(draft.template?.minDocuments).toBe(2)
  })

  it('starts a cadence the wizard cannot schedule yet as a manual task', () => {
    expect(draftFromTemplate(template).cadence).toBe('manual')
  })
})

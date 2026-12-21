import type { TaskTemplateView } from '@/lib/task-templates/wire'
import type { Cadence, ScheduleDraft } from '@/features/jobs'

const CADENCE_OF: Record<TaskTemplateView['cadence'], Cadence> = {
  manual: 'manual',
  once: 'once',
  recurring: 'recurring',
  'new-files': 'manual',
}

export function draftFromTemplate(template: TaskTemplateView): ScheduleDraft {
  return {
    name: template.name,
    prompt: template.prompt,
    grounding: { documents: [], guidelines: [] },
    cadence: CADENCE_OF[template.cadence],
    scheduleCron: template.scheduleCron,
    template: {
      id: template.id,
      name: template.name,
      source: template.source,
      skillName: template.skillName,
      minDocuments: template.grounding.minDocuments,
      guidelineNeed: template.grounding.guideline,
      suggestedGuidelines: template.grounding.guidelines,
    },
  }
}

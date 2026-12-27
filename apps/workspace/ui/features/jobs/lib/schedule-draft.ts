import type { GroundingGuideline, TaskGrounding } from '@/lib/tasks/grounding'
import type { TemplateGuidelineNeed, TemplateSource } from '@/lib/task-templates/wire'
import type { Cadence } from './schedule'

export interface DraftTemplate {
  id: string
  name: string
  source: TemplateSource
  skillName: string | null
  minDocuments: number
  guidelineNeed: TemplateGuidelineNeed
  suggestedGuidelines: GroundingGuideline[]
}

export interface ScheduleDraft {
  name: string
  prompt: string
  grounding?: TaskGrounding | null
  cadence?: Cadence
  scheduleCron?: string | null
  template?: DraftTemplate | null
}

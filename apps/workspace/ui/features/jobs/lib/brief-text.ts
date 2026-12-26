import { taskBriefSchema, type TaskBrief } from '@/lib/tasks/brief'

type Translate = (key: string, values?: Record<string, string | number>) => string

export function outputSummary(t: Translate, brief: Pick<TaskBrief, 'output'>): string {
  const format = t(`brief.format.${brief.output.format}`)
  return brief.output.template ? t('brief.withTemplate', { format, template: brief.output.template }) : format
}

export const folderName = (t: Translate, folder: string | null | undefined): string => folder?.trim() || t('brief.projectFolder')

export function briefOf(value: unknown): TaskBrief | null {
  if (typeof value !== 'object' || value === null) return null
  const { approverName: _, ...brief } = value as Record<string, unknown>
  return taskBriefSchema.safeParse(brief).data ?? null
}

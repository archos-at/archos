import { skillActivityOf, skillLabel } from '@/features/skills/lib/skill-activity'
import type { StoredThinkingStep } from '@/lib/conversations/message-provenance'
import { TOOL_STEP_KINDS } from '@/shared/agent-tools.generated'

export interface ExecutedStep {
  key: string
  label: string
  prefix?: string
  mono?: string
  skill?: boolean
  running: boolean
}

const LEGAL_DATABASE = 'ris'

const STORED_TURN_LABEL_KEYS: Record<string, string> = {
  advanced_web_search_tool: 'webSearch',
  ris_search_tool: LEGAL_DATABASE,
  ris_fetch_tool: LEGAL_DATABASE,
  ris_lookup_tool: LEGAL_DATABASE,
  ris_catalog_lookup_tool: LEGAL_DATABASE,
  // Retired for `look` (ADR-0128); a read-side alias, because stored turns carry it.
  view_knowledge_image: 'drawing',
  emit_card: 'card',
  compliance_check: 'compliance',
  submit_draft: 'filing',
  document_annotations: 'annotations',
  move_document: 'fileProposal',
  rename_document: 'fileProposal',
  create_folder: 'fileProposal',
  assign_document: 'fileProposal',
  set_doc_class: 'fileProposal',
  deep_research: 'deepResearch',
  // Names the tools had before they were renamed; stored turns keep them.
  web_search_tool: 'webSearch',
  create_task: 'task',
  task_delegate: 'task',
  remember: 'note',
  memory_note_create: 'note',
  project_lookup: 'otherProjects',
  file_draft: 'filing',
  ifc_query: 'model',
  mark: 'annotations',
  point: 'annotations',
  highlight: 'annotations',
  reply: 'annotations',
  marks: 'annotations',
  room: 'annotations',
  view_guide: 'view',
  call: 'workspace',
  annotation_delete: 'workspace',
  annotation_update: 'workspace',
  annotation_reply_create: 'workspace',
  cross_project_projects: 'workspace',
  personal_memory_create: 'workspace',
  personal_memory_forget: 'workspace',
  project_memory_create: 'workspace',
  organization_memory_create: 'workspace',
}

const TOOL_LABEL_KEYS: Record<string, string> = { ...STORED_TURN_LABEL_KEYS, ...TOOL_STEP_KINDS }

export const stepNameLabel = (tool: string, t: (key: string) => string): string | null => {
  const key = TOOL_LABEL_KEYS[tool]
  return key ? t(`thinking.stepName.${key}`) : null
}

const skillChip = (
  step: Pick<StoredThinkingStep, 'kind' | 'skill' | 'detail' | 'turnEvent'>,
  t: (key: string) => string
): Pick<ExecutedStep, 'key' | 'label' | 'prefix' | 'mono'> | null => {
  const activity = skillActivityOf(step)
  if (!activity || activity.phase === 'offered' || activity.hidden) return null
  const named = skillLabel(activity)
  if (!named) return null
  const key = `skill:${activity.name ?? named.text}`
  const template = t('thinking.stepName.skill')
  const label = template.replace('{name}', named.text)
  if (!named.mono) return { key, label }
  return { key, label, prefix: template.split('{name}')[0].trim(), mono: named.text }
}

const ESTATE_LABEL_KEYS: Record<string, string> = {
  read_file: 'reading',
  ls: 'documents',
  glob: 'documents',
  grep: 'documents',
}

const OWN_FILE_LABEL_KEYS: Readonly<Record<string, string | undefined>> = {
  drafts: 'draft',
  skills: undefined,
  results: 'results',
  history: 'history',
}

const toolLabelKey = (tool: string, mount: unknown): string | undefined => {
  if (typeof mount === 'string' && ESTATE_LABEL_KEYS[tool]) {
    return mount in OWN_FILE_LABEL_KEYS ? OWN_FILE_LABEL_KEYS[mount] : ESTATE_LABEL_KEYS[tool]
  }
  return TOOL_LABEL_KEYS[tool]
}

const toolChip = (
  step: Pick<StoredThinkingStep, 'kind' | 'tool' | 'detail'>,
  t: (key: string) => string
): Pick<ExecutedStep, 'key' | 'label'> | null => {
  if (step.kind !== 'tool' || !step.tool) return null
  const key = toolLabelKey(step.tool, step.detail?.mount)
  const label = key ? t(`thinking.stepName.${key}`) : null
  return label ? { key: label, label } : null
}

export const deriveExecutedSteps = (
  steps: readonly Pick<
    StoredThinkingStep,
    'kind' | 'tool' | 'skill' | 'detail' | 'turnEvent' | 'isComplete' | 'scope'
  >[],
  t: (key: string) => string
): ExecutedStep[] => {
  const seen = new Map<string, ExecutedStep>()
  for (const step of steps) {
    if (step.scope === 'deep') continue
    const chip = step.kind === 'skill' ? skillChip(step, t) : toolChip(step, t)
    if (!chip) continue
    const existing = seen.get(chip.key)
    if (existing) {
      existing.running = !step.isComplete
      continue
    }
    seen.set(chip.key, {
      ...chip,
      ...(step.kind === 'skill' ? { skill: true } : {}),
      running: !step.isComplete,
    })
  }
  return Array.from(seen.values())
}

import { z } from 'zod'
import { uploadScreeningPolicySchema } from '@/lib/upload-screening/policy'
import type { ProjectScreeningOverride } from '@/lib/upload-screening/project-policy'
import { refusalOf } from './api-error'

const OverrideSchema = z.object({
  addedNameTerms: z.array(z.string()),
  removedNameTerms: z.array(z.string()),
})

const ProjectUploadScreeningSchema = z.object({
  policy: uploadScreeningPolicySchema,
  office: uploadScreeningPolicySchema,
  officeSuggested: z.boolean(),
  override: OverrideSchema,
  canManage: z.boolean(),
})

export type ProjectUploadScreeningState = z.infer<typeof ProjectUploadScreeningSchema>

const url = (projectId: string): string => `/api/projects/${encodeURIComponent(projectId)}/upload-screening`

export async function getProjectUploadScreening(projectId: string): Promise<ProjectUploadScreeningState> {
  const response = await fetch(url(projectId))
  if (!response.ok) throw await refusalOf(response, 'Failed to load the project screening')
  return ProjectUploadScreeningSchema.parse(await response.json())
}

export async function saveProjectUploadScreening(
  projectId: string,
  override: ProjectScreeningOverride
): Promise<ProjectUploadScreeningState> {
  const response = await fetch(url(projectId), {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(override),
  })
  if (!response.ok) throw await refusalOf(response, 'Failed to save the project screening')
  return ProjectUploadScreeningSchema.parse(await response.json())
}

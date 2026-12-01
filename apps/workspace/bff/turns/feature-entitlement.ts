import 'server-only'
import { isTaskAutomationEnabledForOrg } from '@/lib/workos/feature-flags'
import { findProjectTenancy } from '@/lib/projects/repository'
import { isProjectClosed } from '@/lib/projects/project-status'

export interface FeatureEntitlement {
  tasks: boolean
}

export async function featureEntitlement(
  organizationId: string | undefined,
  projectId: string | null | undefined,
): Promise<FeatureEntitlement> {
  const [tasks, project] = await Promise.all([
    isTaskAutomationEnabledForOrg(organizationId),
    projectId ? findProjectTenancy(projectId) : Promise.resolve(null),
  ])
  const closed = project !== null && project.organizationId === organizationId && isProjectClosed(project)
  return { tasks: tasks && !closed }
}

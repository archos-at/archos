import 'server-only'
import { isOrgFeatureEnabled, isTaskAutomationEnabledForOrg } from '@/lib/workos/feature-flags'
import { FEATURE_FLAGS } from '@/lib/authz/feature-flags'
import { findProjectTenancy } from '@/lib/projects/repository'
import { isProjectClosed } from '@/lib/projects/project-status'

export interface FeatureEntitlement {
  tasks: boolean
  licensedText: boolean
}

export async function featureEntitlement(
  organizationId: string | undefined,
  projectId: string | null | undefined,
): Promise<FeatureEntitlement> {
  const [tasks, project, licensedText] = await Promise.all([
    isTaskAutomationEnabledForOrg(organizationId),
    projectId ? findProjectTenancy(projectId) : Promise.resolve(null),
    organizationId ? isOrgFeatureEnabled(FEATURE_FLAGS.licensedSeam, organizationId) : Promise.resolve(false),
  ])
  const closed = project !== null && project.organizationId === organizationId && isProjectClosed(project)
  return { tasks: tasks && !closed, licensedText }
}

import type { ProjectMemberRoleSlug } from '@/lib/projects/participants-client'

export type ProjectRole = ProjectMemberRoleSlug

export interface Member {
  organizationMembershipId: string
  userId: string
  email: string | null
  name: string
  profilePictureUrl: string | null
  role: ProjectRole | null
  officeAccess?: boolean
}

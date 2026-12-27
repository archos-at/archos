import { z } from 'zod'
import { refusalOf } from './api-error'

const OrganizationRoleSchema = z.object({
  slug: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  custom: z.boolean(),
  permissions: z.array(z.string()).optional(),
})

const AssignablePermissionSchema = z.object({ slug: z.string(), grantable: z.boolean() })

const OrganizationRolesSchema = z.object({
  roles: z.array(OrganizationRoleSchema),
  assignable: z.array(AssignablePermissionSchema).nullable(),
})

const RoleResponseSchema = z.object({ role: OrganizationRoleSchema })

export type OrganizationRole = z.infer<typeof OrganizationRoleSchema>
export type AssignablePermission = z.infer<typeof AssignablePermissionSchema>
export type OrganizationRoles = z.infer<typeof OrganizationRolesSchema>

export interface CustomRoleFields {
  name: string
  description: string | null
  permissions: string[]
}

const roleUrl = (slug: string): string => `/api/organization/roles/${encodeURIComponent(slug)}`

export async function listOrganizationRoles(signal?: AbortSignal): Promise<OrganizationRoles> {
  const response = await fetch('/api/organization/roles', { signal })
  if (!response.ok) throw await refusalOf(response, 'Failed to load the roles')
  return OrganizationRolesSchema.parse(await response.json())
}

export async function createCustomRole(fields: CustomRoleFields): Promise<OrganizationRole> {
  const response = await fetch('/api/organization/roles', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  })
  if (!response.ok) throw await refusalOf(response, 'Failed to create the role')
  return RoleResponseSchema.parse(await response.json()).role
}

export async function updateCustomRole(slug: string, fields: Partial<CustomRoleFields>): Promise<OrganizationRole> {
  const response = await fetch(roleUrl(slug), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fields),
  })
  if (!response.ok) throw await refusalOf(response, 'Failed to update the role')
  return RoleResponseSchema.parse(await response.json()).role
}

export async function deleteCustomRole(slug: string): Promise<void> {
  const response = await fetch(roleUrl(slug), { method: 'DELETE' })
  if (!response.ok) throw await refusalOf(response, 'Failed to delete the role')
}

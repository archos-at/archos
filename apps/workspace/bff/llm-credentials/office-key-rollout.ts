import 'server-only'

export type OfficeKeyRollout = (organizationId: string) => boolean

export function officeKeyRollout(offices = process.env.OFFICE_MODEL_KEYS_FOR ?? ''): OfficeKeyRollout {
  const listed = new Set(offices.split(',').map((entry) => entry.trim()).filter(Boolean))
  return (organizationId) => listed.has('all') || listed.has(organizationId)
}

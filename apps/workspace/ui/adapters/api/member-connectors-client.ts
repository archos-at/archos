import { memberConnectorsSchema } from '@/lib/connectors/wire'

export async function saveMemberConnectorsAllowed(allowed: boolean): Promise<boolean> {
  const response = await fetch('/api/organization/connectors', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ allowed }),
  })
  if (!response.ok) throw new Error(`Request failed: ${response.status}`)
  return memberConnectorsSchema.parse(await response.json()).allowed
}

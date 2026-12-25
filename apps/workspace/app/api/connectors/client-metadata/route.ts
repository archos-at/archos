import { publicApiRoute } from '@/lib/api/handler'
import { clientMetadataDocument } from '@/lib/connectors/sign-in'

export const GET = publicApiRoute(async () => clientMetadataDocument(), {
  why: 'the sign-in servers of connected services read who asks for a sign-in; it says nothing about an office or a person',
})

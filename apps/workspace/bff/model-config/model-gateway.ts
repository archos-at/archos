import 'server-only'
import { modelGateway } from '@/lib/legal'
import { getActiveCredentialProvider } from '@/lib/llm-credentials/service'
import type { ModelMaker } from './model-makers'

/** The company the list of processors names as the gateway to the models; none where the office's own key reaches a model without it. */
export async function modelGatewayOf(organizationId: string): Promise<ModelMaker | null> {
  const { company, seatCountryId, credentialProvider } = modelGateway()
  const ownKey = await getActiveCredentialProvider(organizationId)
  return ownKey === null || ownKey === credentialProvider ? { company, seatCountryId } : null
}

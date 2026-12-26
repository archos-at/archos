import { apiRoute } from '@/lib/api/handler'
import { listOfficeModels } from '@/lib/cad/states/model-copies'

export const GET = apiRoute(({ session }) => listOfficeModels(session), {
  authz: { enforcedBy: 'listOfficeModels (cad-connector flag; names only models of projects and files the reader may open)' },
})

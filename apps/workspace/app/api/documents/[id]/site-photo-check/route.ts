import { apiRoute } from '@/lib/api/handler'
import { checkSitePhoto, readSitePhotoCheck } from '@/lib/annotations/site-photo'

type Params = { id: string }

export const GET = apiRoute<Params>(async ({ session, params }) => readSitePhotoCheck(session, params.id), {
  authz: {
    enforcedBy:
      'readSitePhotoCheck -> getAccessibleDocument (read) on the photo, then the linked marks under documentVisibleTo and the hidden folders',
  },
})

export const POST = apiRoute<Params>(async ({ session, params }) => checkSitePhoto(session, params.id), {
  authz: {
    enforcedBy:
      'checkSitePhoto -> getAccessibleDocument (write) on the photo, then the project’s open marks under documentVisibleTo and the hidden folders, no restricted folder',
  },
})

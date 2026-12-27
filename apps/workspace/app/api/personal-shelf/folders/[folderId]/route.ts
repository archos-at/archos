import { apiRoute } from '@/lib/api/handler'
import { deleteFolderHandler, updateFolderHandler } from '@/lib/documents/folder-route-handlers'
import { deletePersonalShelfFolder, updatePersonalShelfFolder } from '@/lib/personal-shelf/folder-service'
import type { BinFolderResult } from '@/lib/projects/folder-bin'

type Params = { folderId: string }

export const PATCH = apiRoute<Params>(
  updateFolderHandler<Params>(
    (params, session, patch) => updatePersonalShelfFolder(session, { folderId: params.folderId, ...patch }),
  ),
  { authz: { enforcedBy: 'updatePersonalShelfFolder (requireShelfWrite: the caller’s own shelf, personalShelf(session.userId))' } }
)

export const DELETE = apiRoute<Params>(
  deleteFolderHandler<Params, BinFolderResult>((params, session, request) => deletePersonalShelfFolder(session, params.folderId, request)),
  {
    authz: {
      enforcedBy:
        'deletePersonalShelfFolder -> moveFolderToBin (requireShelfWrite: the caller’s own shelf through the personal shelf door; refused under a legal hold)',
    },
  }
)

import { apiRoute, parseJsonBody } from '@/lib/api/handler'
import { startBinEntryRun } from '@/lib/projects/bin-entry-runs/service'
import { startBinEntryRunSchema } from '@/lib/projects/bin-entry-runs/types'

export const POST = apiRoute(
  async ({ session, request }) => startBinEntryRun(session, await parseJsonBody(request, startBinEntryRunSchema)),
  {
    status: 202,
    authz: {
      enforcedBy:
        'startBinEntryRun: binPolicyOf(shelf).access (project:view | any member on the office shelf | the owner through the personal shelf door), ' +
        'then mayRestore (project:documents:write | org:office_shelf:manage, or any member for a page | the owner) or assertMayPurge (project:manage | org:office_shelf:manage | the owner); ' +
        'only entries whose folder the reader may read; each entry again in the job through restoreFolderFromBin or purgeFolderFromBinNow, which refuses a legal hold',
    },
  }
)

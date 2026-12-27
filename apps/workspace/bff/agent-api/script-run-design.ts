import 'server-only'

import { withTenant } from '@/lib/db/tenant-context'
import { resolveDesignSystem } from '@/lib/document-design/resolve'
import type { AgentPrincipal } from './principal'

export const RUN_DESIGN_ROOT = '/workspace/design/'

export type WireFile = { path: string; base64: string }

export interface MountedDesign {
  files: WireFile[]
  name: string | null
  revision: string | null
  leftOut: string | null
}

export const NO_DESIGN: MountedDesign = Object.freeze({ files: [], name: null, revision: null, leftOut: null })

export function bytesOf(files: readonly { base64: string }[]): number {
  return files.reduce((sum, { base64 }) => sum + Buffer.byteLength(base64, 'base64'), 0)
}

export async function designForRun(principal: AgentPrincipal, budgetBytes: number): Promise<MountedDesign> {
  const { organizationId, userId } = principal.session
  try {
    const served = await withTenant({ organizationId, userId }, () =>
      resolveDesignSystem({ organizationId, projectId: principal.projectId ?? null }),
    )
    const size = bytesOf(served.files)
    if (size > budgetBytes) return { ...NO_DESIGN, leftOut: `its ${size} bytes do not fit beside this run’s other inputs` }
    const files = served.files.map(({ path, base64 }) => ({ path: `${RUN_DESIGN_ROOT}${path}`, base64 }))
    return { files, name: served.name, revision: served.revision, leftOut: null }
  } catch (error) {
    console.error('[mcp] script-run could not resolve the design system', error)
    return { ...NO_DESIGN, leftOut: 'the design system could not be read' }
  }
}

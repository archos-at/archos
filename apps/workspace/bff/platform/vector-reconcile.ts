import 'server-only'
import { declareOrganization } from '@/lib/documents/declare-changed'
import { listOrganizationsWithDocuments } from '@/lib/documents/declare-repository'

export interface DeclarationReconcileResult {
  organizations: number
  documents: number
  failures: { organizationId: string; error: string }[]
}

export async function reconcileDeclarations(): Promise<DeclarationReconcileResult> {
  const result: DeclarationReconcileResult = { organizations: 0, documents: 0, failures: [] }
  for (const organizationId of await listOrganizationsWithDocuments()) {
    result.organizations += 1
    try {
      result.documents += await declareOrganization(organizationId)
    } catch (error) {
      result.failures.push({ organizationId, error: error instanceof Error ? error.message : 'unknown error' })
    }
  }
  return result
}

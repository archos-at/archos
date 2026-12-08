import type { FilesDocument } from '../files-contract.generated'

export interface Declaring {
  readAgain?: boolean
}

export async function declareDocuments(
  organizationId: string,
  documentIds: readonly string[],
  declaring: Declaring = {}
): Promise<FilesDocument[]> {
  throw new Error(`declaring ${documentIds.length} documents of ${organizationId} is not built yet (${JSON.stringify(declaring)})`)
}

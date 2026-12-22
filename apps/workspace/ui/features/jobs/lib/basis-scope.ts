interface ChosenBasis {
  documents: readonly unknown[]
  guidelines: readonly unknown[]
}

export type BasisScope = 'project' | 'files' | 'guidelines' | 'filesAndGuidelines'

export function basisScope(grounding: ChosenBasis | null | undefined): BasisScope {
  const files = (grounding?.documents.length ?? 0) > 0
  const guidelines = (grounding?.guidelines.length ?? 0) > 0
  if (files) return guidelines ? 'filesAndGuidelines' : 'files'
  return guidelines ? 'guidelines' : 'project'
}

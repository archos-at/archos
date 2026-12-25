export interface PageShelfFacts {
  readonly icon: string | null
  readonly parent: { readonly id: string; readonly title: string } | null
  readonly editedAt: string
  readonly editedBy: string | null
}

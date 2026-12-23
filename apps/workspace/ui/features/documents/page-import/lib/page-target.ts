export type PageTarget =
  | { readonly kind: 'page'; readonly href: string; readonly title: string }
  | { readonly kind: 'file'; readonly href: string; readonly name: string }
  | { readonly kind: 'picture'; readonly src: string; readonly href: string; readonly name: string }
  | { readonly kind: 'web'; readonly url: string }
  | { readonly kind: 'words'; readonly name: string }

export type TargetOf = (destination: string) => PageTarget

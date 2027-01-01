export function joinTexts(...texts: string[]): string {
  return texts.filter((text) => text.trim().length > 0).join('\n\n')
}

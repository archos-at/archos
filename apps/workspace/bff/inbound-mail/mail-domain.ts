export function asciiLower(value: string): string {
  return value.replace(/[A-Z]/g, (letter) => letter.toLowerCase())
}

export function mailDomainOf(address: string): string {
  const at = address.lastIndexOf('@')
  return at === -1 ? '' : address.slice(at + 1)
}

export function isOnMailDomain(domain: string | null, ours: string): boolean {
  const own = asciiLower(ours)
  return domain !== null && own !== '' && (domain === own || domain.endsWith(`.${own}`))
}

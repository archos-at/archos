export function humanizeKey(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((word) => (/^id$/i.test(word) ? 'ID' : word.toLowerCase()))
  if (words.length === 0) return key
  const [first, ...rest] = words
  return [first === 'ID' ? first : first.charAt(0).toUpperCase() + first.slice(1), ...rest].join(' ')
}

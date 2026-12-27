const SOUNDS: readonly (readonly [string, string])[] = [['ph', 'f'], ['th', 't'], ['ck', 'k'], ['tz', 'z'], ['y', 'i']]
const MIN_GUESSED_LENGTH = 5

export function tidyLine(typed: string): string {
  return typed
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\\/g, '/')
    .replace(/(?<=\d[a-z]?)\s*-\s*(?=\d)/giu, '-')
    .replace(/(?<![\p{L}\d/-])(\d{4,5})\s*-\s*(?=\p{L}{2})/gu, '$1 ')
    .replace(/(?<!\bgnr\s*\.?)(?<=\p{L}{3}\.?)(?=\d)/giu, ' ')
    .replace(/(?<=\d)(?=\p{L}{3})/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function soundReplacements(): readonly (readonly [string, string])[] {
  return SOUNDS
}

export function soundOf(key: string): string {
  return SOUNDS.reduce((sound, [spelled, heard]) => sound.replaceAll(spelled, heard), key)
}

export function nearSpellings(key: string): string[] {
  const sound = soundOf(key)
  if (sound.length < MIN_GUESSED_LENGTH) return []
  const spellings = new Set([sound])
  for (let index = 0; index < sound.length; index += 1) {
    const before = sound.slice(0, index)
    const after = sound.slice(index + 1)
    spellings.add(`${before}_${after}`)
    spellings.add(`${before}_${sound.slice(index)}`)
    spellings.add(`${before}${after}`)
    if (after) spellings.add(`${before}${after[0]}${sound[index]}${after.slice(1)}`)
  }
  return [...spellings].map((spelling) => `${spelling}%`)
}

export function isNear(key: string, typed: string): boolean {
  if (key.startsWith(typed)) return true
  const sound = soundOf(key)
  return nearSpellings(typed).some((pattern) => {
    const spelling = pattern.slice(0, -1)
    return sound.length >= spelling.length && [...spelling].every((letter, index) => letter === '_' || letter === sound[index])
  })
}

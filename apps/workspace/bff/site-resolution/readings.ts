import { countryOf, parseAddress, postcodeAndPlace, type ParsedAddress, type PostalPart } from './parse'

export interface Reading {
  street: string
  houseNumber: string | null
  postcode: string | null
  place: string | null
  statedCountry: string | null
}

const HOUSE = /^\d+[a-z]?(?:[-/]\d+[a-z]?)*$/i
const POSTCODE = /^(?:([a-z]{1,3})-)?(\d{4,5})$/i
const LETTER = /\p{L}/u
const MAX_READINGS = 4

function commaReading(segments: readonly string[]): Reading | null {
  let statedCountry: string | null = null
  let postal: PostalPart | null = null
  let street: string | null = null
  const loose: string[] = []
  for (const segment of segments) {
    const country = countryOf(segment)
    if (country) {
      statedCountry = country
      continue
    }
    const postcode: PostalPart | null = postal ? null : postcodeAndPlace(segment)
    if (postcode) postal = postcode
    else if (!street && LETTER.test(segment)) street = segment
    else loose.push(segment)
  }
  if (!street) return null
  const tokens = street.split(' ')
  const last = tokens[tokens.length - 1]
  const numbered = tokens.length > 1 && HOUSE.test(last)
  return {
    street: numbered ? tokens.slice(0, -1).join(' ') : street,
    houseNumber: numbered ? last : null,
    postcode: postal?.postcode ?? null,
    place: postal?.place ?? loose[0] ?? null,
    statedCountry: postal?.country ?? statedCountry,
  }
}

interface Numbers {
  postcode: string | null
  postcodeIndex: number
  houseIndex: number
  statedCountry: string | null
}

function numbersOf(tokens: readonly string[]): Numbers {
  const leading = POSTCODE.exec(tokens[0] ?? '')
  const lettered = (index: number) => tokens.slice(0, index).some((token) => LETTER.test(token) && !POSTCODE.test(token))
  const houseIndex = tokens.findIndex((token, index) => index > 0 && HOUSE.test(token) && lettered(index) && !(leading && index === 0))
  const after = houseIndex >= 0 ? tokens.findIndex((token, index) => index === houseIndex + 1 && POSTCODE.test(token)) : -1
  const postcodeIndex = leading ? 0 : after
  const match = postcodeIndex >= 0 ? POSTCODE.exec(tokens[postcodeIndex]) : null
  return {
    postcode: match?.[2] ?? null,
    postcodeIndex,
    houseIndex,
    statedCountry: match?.[1] ? countryOf(match[1]) : null,
  }
}

function lettersBetween(tokens: readonly string[], from: number, to: number, skip: number): string[] {
  return tokens.slice(from, to).filter((_, offset) => from + offset !== skip)
}

function splits(words: readonly string[], base: Omit<Reading, 'street' | 'place'>, placeFirst: boolean): Reading[] {
  const readings: Reading[] = [{ ...base, street: words.join(' '), place: null }]
  for (let cut = 1; cut < words.length; cut += 1) {
    const head = words.slice(0, cut).join(' ')
    const tail = words.slice(cut).join(' ')
    readings.push(placeFirst ? { ...base, street: tail, place: head } : { ...base, street: head, place: tail })
  }
  return readings
}

function spaceReadings(line: string): Reading[] {
  let tokens = line.split(' ').filter(Boolean)
  const trailing = tokens.length > 1 ? countryOf(tokens[tokens.length - 1]) : null
  if (trailing) tokens = tokens.slice(0, -1)
  const numbers = numbersOf(tokens)
  const statedCountry = numbers.statedCountry ?? trailing
  if (numbers.houseIndex < 0) {
    const words = lettersBetween(tokens, 0, tokens.length, numbers.postcodeIndex)
    if (words.length === 0) return []
    const base = { houseNumber: null, postcode: numbers.postcode, statedCountry }
    return splits(words, base, numbers.postcodeIndex === 0)
  }
  const base = { houseNumber: tokens[numbers.houseIndex], postcode: numbers.postcode, statedCountry }
  const before = lettersBetween(tokens, 0, numbers.houseIndex, numbers.postcodeIndex)
  const after = lettersBetween(tokens, numbers.houseIndex + 1, tokens.length, numbers.postcodeIndex)
  const asPostcode = !numbers.postcode && POSTCODE.test(base.houseNumber) ? { ...base, houseNumber: null, postcode: base.houseNumber } : null
  if (after.length > 0) {
    const numbered = { ...base, street: before.join(' '), place: after.join(' ') }
    return asPostcode ? [{ ...asPostcode, street: numbered.street, place: numbered.place }, numbered] : [numbered]
  }
  const placeFirst = splits(before, base, true)
  return asPostcode ? [...placeFirst, ...splits(before, asPostcode, false)] : placeFirst
}

function unique(readings: readonly Reading[]): Reading[] {
  const seen = new Set<string>()
  return readings.filter((reading) => {
    const key = JSON.stringify(reading)
    if (seen.has(key) || !reading.street) return false
    seen.add(key)
    return true
  })
}

export function looseReadings(typed: string): Reading[] {
  const line = typed.replace(/\s+/g, ' ').trim()
  if (!line) return []
  const segments = line.split(',').map((part) => part.trim()).filter(Boolean)
  const readings = segments.length > 1 ? [commaReading(segments)].filter((reading): reading is Reading => reading !== null) : spaceReadings(line)
  return unique(readings).slice(0, MAX_READINGS)
}

function asParsed(reading: Reading): ParsedAddress | null {
  if (!reading.houseNumber) return null
  const slash = reading.houseNumber.indexOf('/')
  return {
    street: reading.street,
    houseNumber: reading.houseNumber,
    doorless: slash > 0 ? reading.houseNumber.slice(0, slash) : null,
    postcode: reading.postcode,
    place: reading.place,
    statedCountry: reading.statedCountry,
  }
}

export function addressReadings(typed: string): ParsedAddress[] {
  const parsed = parseAddress(typed)
  const loose = looseReadings(typed).map(asParsed).filter((reading): reading is ParsedAddress => reading !== null)
  const all = parsed ? [parsed, ...loose] : loose
  const seen = new Set<string>()
  return all.filter((reading) => {
    const key = JSON.stringify([reading.street, reading.houseNumber, reading.postcode, reading.place])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

import { placeKeysOf } from './match'
import { houseKey, streetKey } from './normalize'
import type { Reading } from './readings'
import { soundOf } from './spelling'
import type { RegisterRow, StreetRow } from './store'

type Score = number[]

function byScore<T>(rows: readonly T[], score: (row: T) => Score, tie: (a: T, b: T) => number): T[] {
  const scored = rows.map((row) => ({ row, score: score(row) }))
  scored.sort((a, b) => {
    for (let index = 0; index < a.score.length; index += 1) {
      const difference = b.score[index] - a.score[index]
      if (difference !== 0) return difference
    }
    return tie(a.row, b.row)
  })
  return scored.map(({ row }) => row)
}

const flag = (value: boolean): number => (value ? 1 : 0)

function inPlace(placeKeys: readonly string[], typed: readonly string[]): boolean {
  return typed.length > 0 && placeKeys.some((key) => typed.includes(key))
}

export function rankStreets(rows: readonly StreetRow[], reading: Reading, limit: number): StreetRow[] {
  const prefix = streetKey(reading.street)
  const places = reading.place ? placeKeysOf(reading.place) : []
  return byScore(
    rows,
    (row) => [
      flag(row.streetKey === prefix),
      flag(soundOf(row.streetKey) === soundOf(prefix)),
      flag(inPlace(row.placeKeys, places)),
      flag(row.postcode === reading.postcode),
      row.addressCount,
    ],
    (a, b) => a.streetName.localeCompare(b.streetName) || a.postcode.localeCompare(b.postcode)
  ).slice(0, limit)
}

export function rankAddresses(rows: readonly RegisterRow[], reading: Reading, limit: number): RegisterRow[] {
  const prefix = streetKey(reading.street)
  const house = houseKey(reading.houseNumber ?? '')
  const places = reading.place ? placeKeysOf(reading.place) : []
  return byScore(
    rows,
    (row) => [
      flag(streetKey(row.streetName) === prefix),
      flag(row.houseKey === house),
      flag(inPlace(row.placeKeys, places)),
      flag(row.postcode === reading.postcode),
      -row.houseKey.length,
    ],
    (a, b) =>
      a.houseKey.localeCompare(b.houseKey, undefined, { numeric: true }) ||
      a.municipalityName.localeCompare(b.municipalityName) ||
      a.addressId.localeCompare(b.addressId)
  ).slice(0, limit)
}

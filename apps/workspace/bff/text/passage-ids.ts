import { outsideCode } from './outside-code'

const ID = String.raw`S\d{1,5}`
const RANGE = String.raw`${ID}(?:[^\S\n]*[–-][^\S\n]*${ID})?`
const PLACE = String.raw`(?:Seiten?|S\.|pp?\.|pages?|Pkt\.?|Punkt|Abs\.?|Abschnitt|Kapitel|Tab\.?|Tabelle|§)`
const LOCATOR = String.raw`[^\S\n]*[,:]?[^\S\n]*${PLACE}[^\[\]\n;]{0,60}`
const JOIN = String.raw`[^\S\n]*(?:[,;&/]|und|and)[^\S\n]*`
const CITED = new RegExp(String.raw`(?<!\\)\[\^?(${RANGE}(?:${JOIN}${RANGE})*(?:${LOCATOR})?)\](?!\()`, 'gi')

/** The ids an answer cites its passages by, such as [S12], where they stand in a text outside its code. */
export function passageIdsIn(markdown: string): string[] {
  const found = new Set<string>()
  outsideCode(markdown, (words) => {
    for (const [written] of words.matchAll(CITED)) found.add(written)
    return words
  })
  return [...found]
}

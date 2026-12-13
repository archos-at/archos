export const TOPIC_NAME_MAX = 120
export const TOPIC_DEFINITION_MAX = 300
export const TOPIC_TAG_MAX = 60
export const TOPIC_TAGS_MAX = 20
export const PROJECT_TOPICS_LIMIT = 500
export const TOPIC_MAILS_LIMIT = 300
export const TOPIC_SPLIT_LINKS_MAX = 200

/** Tags of a topic: trimmed, case-insensitively unique, in the order given, at most TOPIC_TAGS_MAX. */
export function topicTags(tags: readonly string[]): string[] {
  const seen = new Set<string>()
  const kept: string[] = []
  for (const raw of tags) {
    const tag = raw.trim()
    const key = tag.toLowerCase()
    if (!tag || seen.has(key)) continue
    seen.add(key)
    kept.push(tag)
    if (kept.length === TOPIC_TAGS_MAX) break
  }
  return kept
}

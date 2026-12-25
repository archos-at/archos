import { describe, expect, it } from 'vitest'
import { TOPIC_TAGS_MAX, topicTags } from './topic-vocabulary'

describe('topicTags', () => {
  it('keeps each tag once, trimmed, in the order given, up to the limit', () => {
    expect(topicTags([' A-201 ', 'DG', 'a-201', '', 'Dachgeschoss'])).toEqual(['A-201', 'DG', 'Dachgeschoss'])
    expect(topicTags(Array.from({ length: 30 }, (_, index) => `T${index}`))).toHaveLength(TOPIC_TAGS_MAX)
  })
})

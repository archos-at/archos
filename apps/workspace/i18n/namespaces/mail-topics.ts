import { mailTopics as en } from '../dictionaries/en/mail-topics'
import { mailTopics as de } from '../dictionaries/de/mail-topics'
import { defineNamespace } from '../namespace'

export const mailTopicsCopy = defineNamespace('mailTopics', { en, de })

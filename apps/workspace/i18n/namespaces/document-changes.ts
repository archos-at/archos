import { documentChanges as en } from '../dictionaries/en/document-changes'
import { documentChanges as de } from '../dictionaries/de/document-changes'
import { defineNamespace } from '../namespace'

export const documentChangesCopy = defineNamespace('documentChanges', { en, de })

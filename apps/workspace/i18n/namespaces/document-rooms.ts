import { documentRooms as en } from '../dictionaries/en/document-rooms'
import { documentRooms as de } from '../dictionaries/de/document-rooms'
import { defineNamespace } from '../namespace'

export const documentRoomsCopy = defineNamespace('documentRooms', { en, de })

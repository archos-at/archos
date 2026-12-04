import { roomSchedule as en } from '../dictionaries/en/room-schedule'
import { roomSchedule as de } from '../dictionaries/de/room-schedule'
import { defineNamespace } from '../namespace'

export const roomScheduleCopy = defineNamespace('roomSchedule', { en, de })

import { PERSONAL_CHAT_PATH, type RailMode } from './org-sections'

export { PERSONAL_CHAT_PATH, PERSONAL_SHELF_PATH, chatSideOf, railModeOf, type RailMode } from './org-sections'

/** Where a side stands in the switch: what belongs to it leaves that way and arrives from there. */
export const SIDE_DIRECTION: Record<RailMode, -1 | 1> = { personal: -1, project: 1 }

export const NEW_PERSONAL_CHAT_HREF = `${PERSONAL_CHAT_PATH}?new=1`

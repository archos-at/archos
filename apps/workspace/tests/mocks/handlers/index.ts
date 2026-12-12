import { inboxHandlers } from './inbox'
import { uploadScreeningHandlers } from './upload-screening'
import { userPreferencesHandlers } from './user-preferences'

export const handlers = [...userPreferencesHandlers, ...uploadScreeningHandlers, ...inboxHandlers]

export { userPreferencesHandlers }
export { uploadScreeningHandlers }

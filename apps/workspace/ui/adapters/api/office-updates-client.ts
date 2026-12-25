import { cadJson } from './cad-request'
import type { CadOfficeUpdates, CadOfficeUpdatesStanding } from '@/lib/cad/update-wire'

export const OFFICE_UPDATES_PATH = '/api/organization/cad-updates'

export const saveOfficeUpdates = (choice: CadOfficeUpdates): Promise<CadOfficeUpdatesStanding> =>
  cadJson<CadOfficeUpdatesStanding>(OFFICE_UPDATES_PATH, { method: 'PUT', body: choice })

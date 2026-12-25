import { cadJson } from './cad-request'
import type { CadOfficeReports, CadOfficeReportsStanding } from '@/lib/cad/machine-telemetry'

export const OFFICE_REPORTS_PATH = '/api/organization/cad-reports'

export const saveOfficeReports = (choice: CadOfficeReports): Promise<CadOfficeReportsStanding> =>
  cadJson<CadOfficeReportsStanding>(OFFICE_REPORTS_PATH, { method: 'PUT', body: choice })

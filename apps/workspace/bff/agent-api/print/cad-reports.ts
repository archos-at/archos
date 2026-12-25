import { type Chosen, at, column, within } from './layout'

const OFFICE_REPORT_COLUMNS = [column('computers report', 'level'), within('chosen at', 'set', 'chosenAt'), within('chosen by', 'set', 'by')]

export const officeReports: Chosen = (body) =>
  typeof at(body, 'level') === 'string' ? { noun: 'settings', rows: [body], columns: OFFICE_REPORT_COLUMNS } : null

import type { en } from '../en'

export const searchExport: typeof en.searchExport = {
  fileName: 'Planliste {date}',
  sheet: 'Planliste',
  columns: {
    planNumber: 'Plannummer',
    planIndex: 'Index',
    planDate: 'Planstand',
    scale: 'Maßstab',
    name: 'Name',
    title: 'Titel',
    documentType: 'Dokumentart',
    project: 'Projekt',
    folder: 'Ordner',
    documentDate: 'Dokumentdatum',
    uploadedAt: 'Hochgeladen',
    uploadedBy: 'Hochgeladen von',
    author: 'Verfasser',
    pages: 'Seiten',
    current: 'Aktuelle Fassung',
    status: 'Status',
  },
  yes: 'ja',
  no: 'nein',
  unconfirmed: 'neuere liegt vor, nicht bestätigt',
  unclear: 'unklar',
  officeShelf: 'Bürobibliothek',
}

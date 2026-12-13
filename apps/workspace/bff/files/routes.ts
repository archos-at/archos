import type {
  FilesAdoptableObjectData,
  FilesBytesData,
  FilesDeclareData,
  FilesDeclareManyData,
  FilesDocumentData,
  FilesFileData,
  FilesForgetDocumentData,
  FilesForgetFileData,
  FilesForgetHomeData,
  FilesLinkData,
  FilesPageData,
  FilesPageWordsData,
  FilesPagesData,
  FilesPdfData,
  FilesPictureData,
  FilesStatesData,
  FilesThumbnailData,
  FilesUploadData,
  FilesUsageData,
  FilesZipData,
} from '../files-contract/types.generated'

interface FilesOperations {
  declare_many: FilesDeclareManyData
  states: FilesStatesData
  document: FilesDocumentData
  declare: FilesDeclareData
  forget_document: FilesForgetDocumentData
  file: FilesFileData
  upload: FilesUploadData
  forget_file: FilesForgetFileData
  bytes: FilesBytesData
  link: FilesLinkData
  pages: FilesPagesData
  page: FilesPageData
  picture: FilesPictureData
  page_words: FilesPageWordsData
  thumbnail: FilesThumbnailData
  forget_home: FilesForgetHomeData
  pdf: FilesPdfData
  usage: FilesUsageData
  adoptable_object: FilesAdoptableObjectData
  zip: FilesZipData
}

export const FILES_ROUTES = {
  declare_many: { method: 'PUT', path: '/v1/documents' },
  states: { method: 'POST', path: '/v1/documents/states' },
  document: { method: 'GET', path: '/v1/documents/{id}' },
  declare: { method: 'PUT', path: '/v1/documents/{id}' },
  forget_document: { method: 'DELETE', path: '/v1/documents/{id}' },
  file: { method: 'GET', path: '/v1/files/{id}' },
  upload: { method: 'PUT', path: '/v1/files/{id}' },
  forget_file: { method: 'DELETE', path: '/v1/files/{id}' },
  bytes: { method: 'GET', path: '/v1/files/{id}/bytes' },
  link: { method: 'POST', path: '/v1/files/{id}/link' },
  pages: { method: 'GET', path: '/v1/files/{id}/pages' },
  page: { method: 'GET', path: '/v1/files/{id}/pages/{number}' },
  picture: { method: 'GET', path: '/v1/files/{id}/pages/{number}/picture' },
  page_words: { method: 'GET', path: '/v1/files/{id}/pages/{number}/words' },
  thumbnail: { method: 'GET', path: '/v1/files/{id}/thumbnail' },
  forget_home: { method: 'DELETE', path: '/v1/homes/{home}' },
  pdf: { method: 'POST', path: '/v1/pdf' },
  usage: { method: 'GET', path: '/v1/usage' },
  adoptable_object: { method: 'GET', path: '/v1/adoptable' },
  zip: { method: 'POST', path: '/v1/zip' },
} as const satisfies {
  [Route in keyof FilesOperations]: { method: 'GET' | 'PUT' | 'POST' | 'DELETE'; path: FilesOperations[Route]['url'] }
}

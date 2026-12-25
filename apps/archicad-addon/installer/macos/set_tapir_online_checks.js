ObjC.import('Foundation')

const defaults = {
  repositories: [
    {
      displayName: 'Tapir',
      repoOwner: 'ENZYME-APD',
      repoName: 'tapir-archicad-automation',
      relativeLoc: 'builtin-scripts',
      token: '',
      excludeFromDownloadPattern: '',
    },
  ],
  localFolders: [],
  askUpdatingAddOnBeforeEachExecution: false,
  uvLocation: '',
  pythonLocation: '',
}

const files = $.NSFileManager.defaultManager
const home = $.NSHomeDirectory().js
const path = `${home}/Documents/Tapir/config.json`
const memory = `${home}/Library/Application Support/WorkspacePanel/tapir-online-checks.json`
const folderOf = (file) => $(file).stringByDeletingLastPathComponent.js

function read(file) {
  if (!files.fileExistsAtPath(file)) return null
  const text = $.NSString.stringWithContentsOfFileEncodingError(file, $.NSUTF8StringEncoding, null)
  if (text.isNil()) throw new Error(`${file} cannot be read`)
  const value = JSON.parse(text.js.replace(/^\uFEFF/, ''))
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${file} does not hold a JSON object`)
  return value
}

function write(file, value) {
  files.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(folderOf(file), true, $(), null)
  const json = $(JSON.stringify(value, null, 4))
  if (!json.writeToFileAtomicallyEncodingError(file, true, $.NSUTF8StringEncoding, null)) throw new Error(`${file} cannot be written`)
}

function remove(file) {
  files.removeItemAtPathError(file, null)
  const folder = folderOf(file)
  if (files.contentsOfDirectoryAtPathError(folder, null).count === 0) files.removeItemAtPathError(folder, null)
}

function restore() {
  const kept = read(memory)
  if (kept === null) return
  const config = read(path)
  if (config !== null && config.onlineChecks === 'onRequest') {
    const { onlineChecks, ...others } = config
    if (kept.noFile && JSON.stringify(others) === JSON.stringify(defaults)) remove(path)
    else if ('before' in kept) write(path, { ...config, onlineChecks: kept.before })
    else if (!kept.noFile) write(path, others)
  }
  remove(memory)
}

function run([wish]) {
  if (wish === 'restore') return restore()
  const config = read(path)
  if (read(memory) === null) write(memory, config === null ? { noFile: true } : 'onlineChecks' in config ? { before: config.onlineChecks } : {})
  write(path, { ...(config ?? defaults), onlineChecks: 'onRequest' })
}

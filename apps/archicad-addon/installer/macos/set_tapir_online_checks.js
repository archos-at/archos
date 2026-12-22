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

function run(given) {
  const files = $.NSFileManager.defaultManager
  const path = given[0] || `${$.NSHomeDirectory().js}/Documents/Tapir/config.json`
  let config = defaults
  if (files.fileExistsAtPath(path)) {
    const text = $.NSString.stringWithContentsOfFileEncodingError(path, $.NSUTF8StringEncoding, null)
    if (text.isNil()) throw new Error(`${path} cannot be read`)
    config = JSON.parse(text.js.replace(/^\uFEFF/, ''))
    if (config === null || typeof config !== 'object' || Array.isArray(config)) throw new Error(`${path} does not hold a JSON object`)
  }
  const folder = $(path).stringByDeletingLastPathComponent
  files.createDirectoryAtPathWithIntermediateDirectoriesAttributesError(folder, true, $(), null)
  const json = $(JSON.stringify({ ...config, onlineChecks: 'onRequest' }, null, 4))
  if (!json.writeToFileAtomicallyEncodingError(path, true, $.NSUTF8StringEncoding, null)) throw new Error(`${path} cannot be written`)
}

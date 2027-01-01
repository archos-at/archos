const PE_SIGNATURE_AT = 0x3c
const OPTIONAL_HEADER = 24
const PE32_PLUS = 0x20b
const CERTIFICATES = 4

function certificateBytes(program) {
  const header = program.readUInt32LE(PE_SIGNATURE_AT) + OPTIONAL_HEADER
  const directories = header + (program.readUInt16LE(header) === PE32_PLUS ? 112 : 96)
  return program.readUInt32LE(directories + CERTIFICATES * 8 + 4)
}

/** Whether the system knows who published a program that opens on a double-click: on Windows by the certificate in it, on a Mac by the ticket Apple's check leaves in the app. Otherwise it warns. */
export function namesPublisher({ kind, system }, content) {
  if (system === 'windows' && kind === 'program') return certificateBytes(content) > 0
  if (system === 'macos' && kind === 'app') return content.includes('.app/Contents/CodeResources')
  return undefined
}

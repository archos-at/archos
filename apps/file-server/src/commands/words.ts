import type { Language } from '../config/language.ts'
import { DEFAULT_WORKSPACE, PRODUCT_NAME, PROGRAM_VERSION } from '../config/product.ts'
import type { Status } from '../link/status.ts'

const german = {
  help: `${PRODUCT_NAME} File Server ${PROGRAM_VERSION}
Lässt ${PRODUCT_NAME} in ausgewählten Ordnern dieses Servers nachsehen.

  file-server                     Einrichtung im Browser
  file-server connect             Verbinden ohne Bildschirm
      --code CODE                   aus ${PRODUCT_NAME}: Organisation, Dateiserver
      --folder NAME=PFAD            freigegebener Ordner, mehrmals möglich
      --saves NAME                  dort dürfen neue Dateien abgelegt werden
      --hide NAME                   Ordner dieses Namens bleiben im Büro
      --workspace ADRESSE           sonst ${DEFAULT_WORKSPACE}
  file-server folders             Freigegebene Ordner zeigen
      add NAME=PFAD [--saves]       Ordner freigeben
      remove NAME                   Freigabe beenden
      hide NAME                     Ordner dieses Namens bleiben im Büro, in jedem Projekt
      unhide NAME                   sie gehören wieder dazu
  file-server status [--json]     Stand der Verbindung
  file-server install             Als Dienst einrichten, der mit dem Server startet
      --account NAME                unter diesem Konto, Kennwort in FILE_SERVER_PASSWORD (Windows)
  file-server uninstall [--yes]   Dienst, Programm und Einstellungen entfernen
  file-server run                 Im Vordergrund laufen lassen
  file-server mcp --folder PFAD   MCP-Server über stdin und stdout, ohne ${PRODUCT_NAME}
  file-server disconnect          Verbindung trennen

Ende: 0 gut, 1 Fehler, 2 falscher Aufruf.
Bei status: 0 verbunden, 3 nicht verbunden, 4 läuft nicht, 5 ${PRODUCT_NAME} nicht erreichbar.`,
  noScreen: 'Dieser Server hat keinen Bildschirm. Verbinden Sie ihn hier mit einer Zeile:\n\n  file-server connect --code CODE --folder Projekte=/pfad/zu/Projekte\n\nOder öffnen Sie die Einrichtung für einen Browser: file-server setup --no-browser',
  setupOpen: (address: string) => `Die Einrichtung ist im Browser offen. Falls nicht, öffnen Sie diese Adresse auf diesem Server. Sie gilt für einen Besuch:\n\n  ${address}\n\nDieses Fenster bleibt so lange offen. Abbrechen mit Strg+C.`,
  setupClosed: 'Die Einrichtung ist geschlossen.',
  askCode: `Code aus ${PRODUCT_NAME}: `,
  connected: (organization: string | null, workspace: string) => `Verbunden mit ${organization ?? PRODUCT_NAME} (${workspace}).`,
  runsAlready: 'Der Dienst läuft und übernimmt das in wenigen Sekunden.',
  installNext: 'Damit das Programm mit dem Server startet: file-server install',
  installed: 'Der Dienst ist eingerichtet und läuft.',
  installedAs: (dataFolder: string) => `Einstellungen und Protokoll: ${dataFolder}`,
  reallyRemove: `Dienst, Programm und Einstellungen entfernen? Ihre Dateien bleiben unberührt. (ja/nein) `,
  yes: /^(?:j|ja|y|yes)$/i,
  notRemoved: 'Nichts wurde entfernt.',
  removed: `Entfernt. Ihre Dateien sind unberührt.`,
  removedUntold: `${PRODUCT_NAME} war dabei nicht erreichbar. Entfernen Sie den Server dort unter Organisation, Dateiserver.`,
  disconnected: 'Der Server ist getrennt. Die freigegebenen Ordner bleiben für das nächste Mal gemerkt.',
  folderAdded: (name: string) => `Freigegeben: ${name}`,
  folderRemoved: (name: string) => `Nicht mehr freigegeben: ${name}`,
  folderHidden: (name: string) => `Bleibt im Büro: ${name}. ${PRODUCT_NAME} findet, liest und speichert nichts in Ordnern dieses Namens.`,
  folderUnhidden: (name: string) => `Gehört wieder dazu: ${name}`,
  hidden: 'Bleiben im Büro, in jedem Projekt',
  noFolders: 'Kein Ordner ist freigegeben.',
  saves: 'neue Dateien erlaubt',
  unreachable: 'nicht erreichbar',
  states: {
    connected: 'verbunden',
    connecting: 'verbindet sich gerade',
    away: `läuft, erreicht ${PRODUCT_NAME} aber nicht`,
    revoked: `in ${PRODUCT_NAME} getrennt. Neuer Code nötig: file-server setup oder file-server connect`,
    not_connected: 'läuft, ist aber mit nichts verbunden',
    config: 'läuft, kann seine Einstellungen aber nicht lesen',
    still: 'läuft nicht. Starten mit: file-server install (als Dienst) oder file-server run',
  } satisfies Record<Status['state'] | 'still', string>,
  state: 'Zustand',
  organization: 'Büro',
  since: 'Seit',
  lastContact: 'Zuletzt erreicht',
  folders: 'Ordner',
  reading: 'Gelesen',
  readingOf: (read: string, files: string, scans: string) => `${read} von ${files} Dateien, davon ${scans} ohne Text`,
  log: 'Protokoll',
  runStarted: (dataFolder: string) => `Läuft. Protokoll: ${dataFolder}\nBeenden mit Strg+C.`,
  missing: (option: string) => `Es fehlt: ${option}`,
  unknown: (command: string) => `Den Befehl „${command}“ gibt es nicht.`,
}

type Words = typeof german

const english: Words = {
  help: `${PRODUCT_NAME} File Server ${PROGRAM_VERSION}
Lets ${PRODUCT_NAME} look things up in chosen folders of this server.

  file-server                     Set up in the browser
  file-server connect             Connect without a screen
      --code CODE                   from ${PRODUCT_NAME}: Organization, File server
      --folder NAME=PATH            a folder to share, can be repeated
      --saves NAME                  new files may be put there
      --hide NAME                   folders of this name stay with the office
      --workspace ADDRESS           otherwise ${DEFAULT_WORKSPACE}
  file-server folders             Show the shared folders
      add NAME=PATH [--saves]       share a folder
      remove NAME                   stop sharing it
      hide NAME                     folders of this name stay with the office, in every project
      unhide NAME                   they are included again
  file-server status [--json]     How the connection is doing
  file-server install             Set up as a service that starts with the server
      --account NAME                under this account, password in FILE_SERVER_PASSWORD (Windows)
  file-server uninstall [--yes]   Remove the service, the program and its settings
  file-server run                 Run in the foreground
  file-server mcp --folder PATH   MCP server over stdin and stdout, without ${PRODUCT_NAME}
  file-server disconnect          End the connection

Exit codes: 0 fine, 1 failed, 2 called wrongly.
For status: 0 connected, 3 not connected, 4 not running, 5 ${PRODUCT_NAME} cannot be reached.`,
  noScreen: 'This server has no screen. Connect it here with one line:\n\n  file-server connect --code CODE --folder Projects=/path/to/Projects\n\nOr open the setup for a browser: file-server setup --no-browser',
  setupOpen: (address) => `The setup is open in the browser. If not, open this address on this server. It works for one visit:\n\n  ${address}\n\nThis window stays open meanwhile. Cancel with Ctrl+C.`,
  setupClosed: 'The setup is closed.',
  askCode: `Code from ${PRODUCT_NAME}: `,
  connected: (organization, workspace) => `Connected to ${organization ?? PRODUCT_NAME} (${workspace}).`,
  runsAlready: 'The service is running and takes this over within seconds.',
  installNext: 'To have the program start with the server: file-server install',
  installed: 'The service is set up and running.',
  installedAs: (dataFolder) => `Settings and log: ${dataFolder}`,
  reallyRemove: 'Remove the service, the program and its settings? Your files are not touched. (yes/no) ',
  yes: /^(?:j|ja|y|yes)$/i,
  notRemoved: 'Nothing was removed.',
  removed: 'Removed. Your files are untouched.',
  removedUntold: `${PRODUCT_NAME} could not be reached. Remove the server there under Organization, File server.`,
  disconnected: 'The server is disconnected. The shared folders are remembered for the next time.',
  folderAdded: (name) => `Shared: ${name}`,
  folderRemoved: (name) => `No longer shared: ${name}`,
  folderHidden: (name) => `Stays with the office: ${name}. ${PRODUCT_NAME} finds, reads and saves nothing in folders of this name.`,
  folderUnhidden: (name) => `Included again: ${name}`,
  hidden: 'Stay with the office, in every project',
  noFolders: 'No folder is shared.',
  saves: 'new files allowed',
  unreachable: 'cannot be reached',
  states: {
    connected: 'connected',
    connecting: 'connecting',
    away: `running, but cannot reach ${PRODUCT_NAME}`,
    revoked: `disconnected in ${PRODUCT_NAME}. It needs a new code: file-server setup or file-server connect`,
    not_connected: 'running, but not connected to anything',
    config: 'running, but cannot read its settings',
    still: 'not running. Start it with: file-server install (as a service) or file-server run',
  },
  state: 'State',
  organization: 'Office',
  since: 'Since',
  lastContact: 'Last contact',
  folders: 'Folders',
  reading: 'Read',
  readingOf: (read, files, scans) => `${read} of ${files} files, ${scans} of them without text`,
  log: 'Log',
  runStarted: (dataFolder) => `Running. Log: ${dataFolder}\nEnd with Ctrl+C.`,
  missing: (option) => `Missing: ${option}`,
  unknown: (command) => `There is no command “${command}”.`,
}

export const commandWords = (language: Language): Words => (language === 'de' ? german : english)

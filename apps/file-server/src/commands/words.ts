import type { Language } from '../config/language.ts'
import { DEFAULT_WORKSPACE, PRODUCT_NAME, PROGRAM_VERSION } from '../config/product.ts'
import type { Status, UpdateNews } from '../link/status.ts'

const german = {
  help: `${PRODUCT_NAME} File Server ${PROGRAM_VERSION}
Lässt ${PRODUCT_NAME} in ausgewählten Ordnern dieses Servers nachsehen.

  file-server               Einrichten
  file-server connect       Verbinden, ohne Bildschirm. Fragt, was fehlt
  file-server folders       Ordner freigeben und verbergen
  file-server status        Wie es steht
  file-server log           Was angesehen wurde und was das Haus verließ
  file-server install       Als Dienst, der mit dem Server startet
  file-server disconnect    Verbindung beenden
  file-server uninstall     Alles entfernen, nur Ihre Dateien nicht
  file-server run           Im Vordergrund laufen
  file-server mcp           Für ein KI-Programm auf diesem Rechner, ohne ${PRODUCT_NAME}

Mehr zu einem Befehl: file-server connect --help`,
  helpOf: {
    connect: `file-server connect

  --code CODE            aus ${PRODUCT_NAME}: Organisation, Büroserver
  --folder NAME=PFAD     Ordner, den ${PRODUCT_NAME} sehen darf, mehrmals möglich
  --saves NAME           dort darf es neue Dateien ablegen
  --hide NAME            Ordner dieses Namens sieht es nie, mehrmals möglich
  --workspace ADRESSE    sonst ${DEFAULT_WORKSPACE}

Was fehlt, fragt es.`,
    folders: `file-server folders

Zeigen, mit --json für Programme

  add NAME=PFAD [--saves]    freigeben, mit --saves auch für neue Dateien
  remove NAME                nicht mehr freigeben
  hide NAME                  Ordner dieses Namens nie zeigen, in jedem Projekt
  unhide NAME                wieder zeigen

Gilt nach wenigen Sekunden, ohne Neustart.`,
    status: `file-server status

Mit --json für Programme

Ende: 0 verbunden, 3 nicht verbunden, 4 läuft nicht,
      5 ${PRODUCT_NAME} nicht erreichbar, 6 nur für Administratoren`,
    log: `file-server log [WORT]

Die letzten 50 Zeilen, mit WORT nur die mit diesem Wort.

  -f          weiter mitlesen
  -n ANZAHL   so viele Zeilen

  angesehen   was in einem Ordner liegt
  gesucht     nach einem Namen oder Wortlaut
  zitiert     einzelne Zeilen gingen an ${PRODUCT_NAME}
  gelesen     der Text ging an ${PRODUCT_NAME}
  gesendet    die Datei ging an ${PRODUCT_NAME}
  abgelegt    eine neue Datei kam von ${PRODUCT_NAME}

Diese Liste bleibt auf dem Server.`,
    install: `file-server install

Als Dienst, der mit dem Server startet

  --account NAME   Windows: dieses Konto, Kennwort in FILE_SERVER_PASSWORD`,
    uninstall: `file-server uninstall

Dienst, Programm und Einstellungen entfernen

  --yes   ohne zu fragen`,
    mcp: `file-server mcp --folder PFAD

MCP-Server über stdin und stdout

  --folder NAME=PFAD   mehrmals möglich
  --hide NAME          Ordner dieses Namens nie zeigen`,
  } as Record<string, string>,
  noScreen: 'Hier fehlen Bildschirm und Tastatur. Verbinden Sie den Server mit einer Zeile:\n\n  file-server connect --code CODE --folder Projekte=/pfad/zu/Projekte',
  setupOpens: 'Die Einrichtung öffnet sich in einem eigenen Fenster.',
  forEverybody: `${PRODUCT_NAME} startet dann mit diesem Mac, auch wenn niemand angemeldet ist. Mit „Abbrechen“ läuft es nur, solange Sie angemeldet sind.`,
  setupOpen: (address: string) => `Die Einrichtung ist in einem eigenen Fenster offen. Falls nicht, öffnen Sie auf diesem Server:\n\n  ${address}\n\nAbbrechen mit Strg+C.`,
  setupWaits: (address: string) => `Öffnen Sie auf diesem Server im Browser:\n\n  ${address}\n\nDie Adresse gilt für einen Besuch. Abbrechen mit Strg+C.`,
  noBrowser: 'Das Fenster der Einrichtung braucht Edge oder Chrome. Beide fehlen auf diesem Server, deshalb geht es hier in der Konsole weiter.',
  renew: (here: string, opened: string) => `Auf diesem Server läuft Version ${here}, geöffnet haben Sie Version ${opened}. Verbindung und Ordner bleiben. Erneuern? (Ja/nein) `,
  anyKey: 'Drücken Sie eine Taste, um dieses Fenster zu schließen.',
  setupClosed: 'Die Einrichtung ist geschlossen.',
  askCode: `Code aus ${PRODUCT_NAME}: `,
  connectWith: (office: string) => `Verbinden mit ${office}? (Ja/nein) `,
  nothingConnected: 'Es wurde nichts verbunden.',
  connected: (organization: string | null, workspace: string) => `Verbunden mit ${organization ?? PRODUCT_NAME} (${workspace}).`,
  runsAlready: 'Der Dienst läuft und übernimmt das in wenigen Sekunden.',
  installNext: 'Damit das Programm mit dem Server startet: file-server install',
  installed: `Der Dienst läuft und startet mit dem Server. Weiter geht es in ${PRODUCT_NAME}.

  file-server log        Was angesehen wurde und was das Haus verließ
  file-server folders    Ordner freigeben und verbergen`,
  reallyRemove: `Dienst, Programm und Einstellungen entfernen? Ihre Dateien bleiben unberührt. (ja/nein) `,
  yes: /^(?:j|ja|y|yes)$/i,
  notRemoved: 'Nichts wurde entfernt.',
  removed: `Entfernt. Ihre Dateien sind unberührt.`,
  removedUntold: `${PRODUCT_NAME} war dabei nicht erreichbar. Entfernen Sie den Server dort unter Organisation, Büroserver.`,
  disconnected: 'Der Server ist getrennt. Die freigegebenen Ordner bleiben für das nächste Mal gemerkt.',
  folderAdded: (name: string) => `Freigegeben: ${name}`,
  folderRemoved: (name: string) => `Nicht mehr freigegeben: ${name}`,
  folderUnhidden: (name: string) => `Nicht mehr verborgen: ${name}`,
  startedAnew: 'Wo der Dienst schreiben darf, hat sich geändert. Dafür wurde er einmal neu gestartet.',
  hiddenBeforeFolders: (name: string) => `Verborgen: ${name}. Das gilt für jeden Ordner, den Sie freigeben.`,
  hiddenFound: (name: string, places: string, examples: readonly string[], more: boolean) => `Verborgen: ${name}. Gefunden in ${more ? `${places} Ordnern, darunter ` : ''}${examples.join(', ')}.`,
  hiddenNotFound: (name: string, near: readonly string[], complete: boolean) =>
    `${complete ? `Kein Ordner in den obersten drei Ebenen heißt „${name}“.` : `Ein Ordner „${name}“ wurde bisher nicht gefunden.`}${near.length > 0 ? ` Meinten Sie ${near.join(' oder ')}?` : ''}\nDer Name ist vorgemerkt: Kommt so ein Ordner dazu, bleibt er verborgen.`,
  hideInstead: (name: string, near: string) => `Kein Ordner heißt „${name}“. Stattdessen ${near} verbergen? (ja/nein) `,
  whichFolders: `In welche Ordner darf ${PRODUCT_NAME} sehen? Alles darunter gehört dazu.`,
  inside: (folders: number, latest: string | null) => `${folders} Ordner${latest ? `, zuletzt ${latest}` : ''}`,
  numberOrPath: 'Nummern oder Pfad: ',
  pathOfFolder: 'Pfad (Tab ergänzt): ',
  anotherFolder: 'Noch einer? (Eingabetaste: fertig) ',
  noSuchNumber: 'Diese Nummer gibt es nicht.',
  privateFound: 'Diese Ordner klingen, als gingen sie nur das Büro etwas an:',
  inFolder: (name: string) => `in ${name}`,
  inFolders: (places: string) => `in ${places} Ordnern`,
  keepPrivate: 'Verborgen halten? (Ja/nein) ',
  hidden: 'Verborgen',
  noFolders: 'keiner ist freigegeben',
  saves: 'auch für neue Dateien',
  unreachable: 'nicht erreichbar',
  states: {
    connected: 'verbunden',
    connecting: 'verbindet sich gerade',
    away: `läuft, erreicht ${PRODUCT_NAME} aber nicht`,
    revoked: `in ${PRODUCT_NAME} getrennt. Mit einem neuen Code geht es weiter: file-server connect`,
    not_connected: 'läuft, ist aber mit nichts verbunden',
    config: 'läuft, kann seine Einstellungen aber nicht lesen',
    still: 'läuft nicht. Als Dienst starten: file-server install',
  } satisfies Record<Status['state'] | 'still', string>,
  stateSince: (state: string, since: string) => `${state}, seit ${since}`,
  state: 'Zustand',
  organization: 'Büro',
  lastContact: 'Zuletzt erreicht',
  version: 'Version',
  upToDate: 'aktuell',
  updates: {
    coming: (version: string) => `${version} wird gerade geladen`,
    stuck: (version: string) => `${version} gibt es, kam aber nicht an`,
    failed: (version: string) => `${version} lief hier nicht und wird nach einer Woche noch einmal versucht`,
    by_hand: (version: string) => `${version} gibt es. Hier müssen Sie sie selbst laden`,
  } satisfies Record<UpdateNews['state'], unknown>,
  folders: 'Ordner',
  files: 'Dateien',
  readSoFar: (files: string, done: string) => `${done} von ${files} gelesen`,
  allRead: (files: string, without: string) => `${files} gelesen, davon ${without} ohne Text`,
  log: 'Protokoll',
  did: { listed: 'angesehen', searched: 'gesucht', quoted: 'zitiert', read: 'gelesen', sent: 'gesendet', saved: 'abgelegt' },
  didWidth: 9,
  wording: (written: string) => `„${written}“`,
  found: (files: string) => `${files} gefunden`,
  nothingLooked: `${PRODUCT_NAME} hat auf diesem Server noch nichts angesehen.`,
  nothingLookedOf: (word: string) => `Keine Zeile mit „${word}“.`,
  runStarted: (dataFolder: string) => `Läuft. Protokoll: ${dataFolder}\nBeenden mit Strg+C.`,
  missing: (option: string) => `Es fehlt: ${option}`,
  unknown: (command: string) => `Den Befehl „${command}“ gibt es nicht.`,
}

type Words = typeof german

const english: Words = {
  help: `${PRODUCT_NAME} File Server ${PROGRAM_VERSION}
Lets ${PRODUCT_NAME} look things up in chosen folders of this server.

  file-server               Set up
  file-server connect       Connect without a screen. Asks for what is missing
  file-server folders       Share and hide folders
  file-server status        How it is doing
  file-server log           What was looked at and what left the office
  file-server install       As a service that starts with the server
  file-server disconnect    End the connection
  file-server uninstall     Remove everything but your files
  file-server run           Run in the foreground
  file-server mcp           For an AI program on this computer, without ${PRODUCT_NAME}

More about a command: file-server connect --help`,
  helpOf: {
    connect: `file-server connect

  --code CODE            from ${PRODUCT_NAME}: Organization, Office server
  --folder NAME=PATH     a folder ${PRODUCT_NAME} may see, can be repeated
  --saves NAME           it may put new files there
  --hide NAME            it never sees folders of this name, can be repeated
  --workspace ADDRESS    otherwise ${DEFAULT_WORKSPACE}

It asks for what is missing.`,
    folders: `file-server folders

Show them, with --json for programs

  add NAME=PATH [--saves]    share, with --saves for new files too
  remove NAME                stop sharing
  hide NAME                  never show folders of this name, in any project
  unhide NAME                show them again

Takes effect within seconds, without a restart.`,
    status: `file-server status

With --json for programs

Exit codes: 0 connected, 3 not connected, 4 not running,
            5 ${PRODUCT_NAME} cannot be reached, 6 administrators only`,
    log: `file-server log [WORD]

The last 50 lines, with WORD only those that hold it.

  -f          keep reading
  -n NUMBER   this many lines

  listed      what lies in a folder
  searched    for a name or a wording
  quoted      single lines went to ${PRODUCT_NAME}
  read        the text went to ${PRODUCT_NAME}
  sent        the file went to ${PRODUCT_NAME}
  saved       a new file came from ${PRODUCT_NAME}

This list stays on the server.`,
    install: `file-server install

As a service that starts with the server

  --account NAME   Windows: this account, password in FILE_SERVER_PASSWORD`,
    uninstall: `file-server uninstall

Remove the service, the program and its settings

  --yes   without asking`,
    mcp: `file-server mcp --folder PATH

MCP server over stdin and stdout

  --folder NAME=PATH   can be repeated
  --hide NAME          never show folders of this name`,
  },
  noScreen: 'There is neither a screen nor a keyboard here. Connect the server with one line:\n\n  file-server connect --code CODE --folder Projects=/path/to/Projects',
  setupOpens: 'The setup opens in a window of its own.',
  forEverybody: `${PRODUCT_NAME} then starts with this Mac, even when nobody is signed in. With “Cancel” it only runs while you are signed in.`,
  setupOpen: (address) => `The setup is open in a window of its own. If not, open this on this server:\n\n  ${address}\n\nCancel with Ctrl+C.`,
  setupWaits: (address) => `Open this in a browser on this server:\n\n  ${address}\n\nThe address works for one visit. Cancel with Ctrl+C.`,
  noBrowser: 'The setup window needs Edge or Chrome. This server has neither, so it goes on here in the console.',
  renew: (here, opened) => `This server runs version ${here}, and you opened version ${opened}. The connection and the folders stay. Renew? (Yes/no) `,
  anyKey: 'Press any key to close this window.',
  setupClosed: 'The setup is closed.',
  askCode: `Code from ${PRODUCT_NAME}: `,
  connectWith: (office) => `Connect to ${office}? (Yes/no) `,
  nothingConnected: 'Nothing was connected.',
  connected: (organization, workspace) => `Connected to ${organization ?? PRODUCT_NAME} (${workspace}).`,
  runsAlready: 'The service is running and takes this over within seconds.',
  installNext: 'To have the program start with the server: file-server install',
  installed: `The service is running and starts with the server. Go on in ${PRODUCT_NAME}.

  file-server log        What was looked at and what left the office
  file-server folders    Share and hide folders`,
  reallyRemove: 'Remove the service, the program and its settings? Your files are not touched. (yes/no) ',
  yes: /^(?:j|ja|y|yes)$/i,
  notRemoved: 'Nothing was removed.',
  removed: 'Removed. Your files are untouched.',
  removedUntold: `${PRODUCT_NAME} could not be reached. Remove the server there under Organization, Office server.`,
  disconnected: 'The server is disconnected. The shared folders are remembered for the next time.',
  folderAdded: (name) => `Shared: ${name}`,
  folderRemoved: (name) => `No longer shared: ${name}`,
  folderUnhidden: (name) => `No longer hidden: ${name}`,
  startedAnew: 'Where the service may write has changed, so it was started anew once.',
  hiddenBeforeFolders: (name) => `Hidden: ${name}. This holds for every folder you share.`,
  hiddenFound: (name, places, examples, more) => `Hidden: ${name}. Found in ${more ? `${places} folders, among them ` : ''}${examples.join(', ')}.`,
  hiddenNotFound: (name, near, complete) =>
    `${complete ? `No folder in the top three levels is called “${name}”.` : `No folder “${name}” has been found so far.`}${near.length > 0 ? ` Did you mean ${near.join(' or ')}?` : ''}\nThe name is noted: should such a folder be added, it stays hidden.`,
  hideInstead: (name, near) => `No folder is called “${name}”. Hide ${near} instead? (yes/no) `,
  whichFolders: `Which folders may ${PRODUCT_NAME} look into? Everything below them is included.`,
  inside: (folders, latest) => `${folders} folders${latest ? `, latest ${latest}` : ''}`,
  numberOrPath: 'Numbers or path: ',
  pathOfFolder: 'Path (Tab completes): ',
  anotherFolder: 'Another one? (Enter: done) ',
  noSuchNumber: 'There is no such number.',
  privateFound: 'These folders sound like the office’s own business:',
  inFolder: (name) => `in ${name}`,
  inFolders: (places) => `in ${places} folders`,
  keepPrivate: 'Keep them hidden? (Yes/no) ',
  hidden: 'Hidden',
  noFolders: 'none is shared',
  saves: 'for new files too',
  unreachable: 'cannot be reached',
  states: {
    connected: 'connected',
    connecting: 'connecting',
    away: `running, but cannot reach ${PRODUCT_NAME}`,
    revoked: `disconnected in ${PRODUCT_NAME}. A new code brings it back: file-server connect`,
    not_connected: 'running, but not connected to anything',
    config: 'running, but cannot read its settings',
    still: 'not running. Start it as a service: file-server install',
  },
  stateSince: (state, since) => `${state}, since ${since}`,
  state: 'State',
  organization: 'Office',
  lastContact: 'Last contact',
  version: 'Version',
  upToDate: 'up to date',
  updates: {
    coming: (version) => `${version} is being fetched`,
    stuck: (version) => `${version} exists but did not arrive`,
    failed: (version) => `${version} did not run here and is tried again after a week`,
    by_hand: (version) => `${version} exists. You have to fetch it yourself here`,
  },
  folders: 'Folders',
  files: 'Files',
  readSoFar: (files, done) => `${done} of ${files} read`,
  allRead: (files, without) => `${files} read, ${without} of them without text`,
  log: 'Log',
  did: { listed: 'listed', searched: 'searched', quoted: 'quoted', read: 'read', sent: 'sent', saved: 'saved' },
  didWidth: 8,
  wording: (written) => `“${written}”`,
  found: (files) => `${files} found`,
  nothingLooked: `${PRODUCT_NAME} has not looked at anything on this server yet.`,
  nothingLookedOf: (word) => `No line with “${word}”.`,
  runStarted: (dataFolder) => `Running. Log: ${dataFolder}\nEnd with Ctrl+C.`,
  missing: (option) => `Missing: ${option}`,
  unknown: (command) => `There is no command “${command}”.`,
}

export const commandWords = (language: Language): Words => (language === 'de' ? german : english)

import type { Language } from './language.ts'
import type { Problem, ProblemKind } from './problem.ts'
import { PRODUCT_NAME } from './product.ts'

export interface Words {
  title: string
  /** What to do about it. */
  hint: string
}

type Say = (details: Record<string, string>) => Words
const GUARDED_BY_MAC = /^\/(?:Volumes\/|Users\/[^/]+\/(?:Desktop|Documents|Downloads)(?:\/|$))/
const isGuarded = (path = ''): boolean => process.platform === 'darwin' && GUARDED_BY_MAC.test(path)
/** How a person finds this program in the settings of a Mac: the app by its name, everything else by its path. */
const programHere = (): string => (process.execPath.includes('.app/') ? `${PRODUCT_NAME} File Server` : process.execPath)
const quoted = { de: (name = '') => `„${name}“`, en: (name = '') => `“${name}”` }

const german: Record<ProblemKind, Say> = {
  no_rights: ({ path }) => ({ title: 'Das Programm darf seine Einstellungen hier nicht speichern.', hint: `Starten Sie es als Administrator. Es geht um ${path}.` }),
  not_allowed: () => ({ title: 'Windows hat das Programm nicht gestartet, weil niemand zugestimmt hat.', hint: 'Nichts wurde geändert. Öffnen Sie es noch einmal, und wählen Sie bei der Frage von Windows „Ja“.' }),
  config_broken: ({ path }) => ({ title: 'Die Einstellungen des Programms sind nicht lesbar.', hint: `Löschen Sie ${path} und verbinden Sie den Server neu.` }),
  data_folder_open: ({ path }) => ({ title: `In den Ordner ${quoted.de(path)} können nicht nur Administratoren schreiben.`, hint: 'Jemand anderes kann vorbereitet haben, was darin liegt. Wissen Sie nicht, woher er kommt, löschen Sie ihn und starten Sie das Programm noch einmal.' }),
  not_a_folder: ({ path }) => ({ title: `${quoted.de(path)} ist kein Ordner.`, hint: 'Wählen Sie den Ordner, in dem die Datei liegt.' }),
  folder_missing: ({ path }) => ({ title: `Den Ordner ${quoted.de(path)} gibt es auf diesem Server nicht.`, hint: 'Prüfen Sie die Schreibweise und ob das Laufwerk verbunden ist.' }),
  folder_closed: ({ path }) => ({
    title: `Das Programm darf den Ordner ${quoted.de(path)} nicht öffnen.`,
    hint: isGuarded(path) ? german.volume_closed({ program: programHere() }).hint : 'Geben Sie dem Konto, unter dem es läuft, das Recht zu lesen, oder starten Sie es als Administrator.',
  }),
  volume_closed: ({ program = '' }) => ({
    title: 'Der Mac lässt das Programm nicht in diesen Ordner.',
    hint: `Erlauben Sie es in den Systemeinstellungen unter Datenschutz & Sicherheit, Festplattenvollzugriff. Fügen Sie dort mit +${program.startsWith('/') ? ' und Befehl-Umschalt-G' : ''} hinzu: ${program}`,
  }),
  drive_missing: ({ drive }) => ({ title: `Das Laufwerk ${quoted.de(drive)} ist hier nicht zu sehen.`, hint: 'Liegt der Ordner im Netz, schreiben Sie statt des Buchstabens seine Adresse: \\\\Server\\Freigabe.' }),
  share_closed: ({ path }) => ({ title: `${quoted.de(path)} lässt sich von hier aus nicht öffnen.`, hint: 'Prüfen Sie die Schreibweise und ob Ihr Windows-Konto den Ordner öffnen darf.' }),
  folders_overlap: ({ path, other }) =>
    path === other
      ? { title: `${quoted.de(path)} ist schon freigegeben.`, hint: 'Ein Ordner braucht nur eine Freigabe.' }
      : { title: `${quoted.de(path)} und ${quoted.de(other)} liegen ineinander.`, hint: 'Geben Sie nur einen der beiden frei. Alles darunter gehört dazu.' },
  folder_name: ({ name }) => ({ title: `${quoted.de(name)} geht als Name eines Ordners nicht.`, hint: 'Ein Name hat höchstens 200 Zeichen und keinen Schrägstrich.' }),
  folder_unknown: ({ name }) => ({ title: `Einen freigegebenen Ordner ${quoted.de(name)} gibt es nicht.`, hint: 'Die freigegebenen Ordner zeigt: file-server folders' }),
  name_taken: ({ name }) => ({ title: `Der Name ${quoted.de(name)} ist schon vergeben.`, hint: 'Geben Sie dem Ordner einen anderen Namen.' }),
  too_many_folders: () => ({ title: 'Mehr als 100 Ordner lassen sich nicht freigeben.', hint: 'Geben Sie den Ordner frei, der sie enthält.' }),
  no_folder: () => ({ title: 'Es ist noch kein Ordner ausgewählt.', hint: `Wählen Sie mindestens einen Ordner, in den ${PRODUCT_NAME} sehen darf.` }),
  hidden_name: ({ name }) => ({ title: `${quoted.de(name)} ist kein Name eines Ordners.`, hint: 'Schreiben Sie nur den Namen, vollständig, ohne Pfad und ohne Sternchen.' }),
  not_hidden: ({ name }) => ({ title: `${quoted.de(name)} ist nicht verborgen.`, hint: 'Die verborgenen Namen zeigt: file-server folders' }),
  shared_and_hidden: ({ name }) => ({ title: `${quoted.de(name)} ist selbst ein freigegebener Ordner.`, hint: `Nehmen Sie die Freigabe zurück, wenn ${PRODUCT_NAME} ihn nicht sehen soll.` }),
  address: ({ address }) => ({ title: `${quoted.de(address)} ist keine Adresse von ${PRODUCT_NAME}.`, hint: 'Sie beginnt mit https:// und steht in der Adresszeile, wenn Sie dort angemeldet sind.' }),
  code: () => ({ title: 'Dieser Code gilt nicht.', hint: `Ein Code gilt nur einmal und nicht lange. Einen neuen bekommen Sie in ${PRODUCT_NAME} unter Organisation, Büroserver.` }),
  code_tries: () => ({ title: 'Das waren zu viele Versuche.', hint: 'Warten Sie einige Minuten und versuchen Sie es dann noch einmal.' }),
  code_missing: () => ({ title: 'Das ist noch kein ganzer Code.', hint: 'Er hat vier Gruppen mit je fünf Zeichen, zum Beispiel 7K3QD-M9XTB-4RWHZ-P2VCE.' }),
  unreachable: ({ host }) => ({ title: `${host ?? PRODUCT_NAME} ist von diesem Server aus nicht erreichbar.`, hint: 'Hat der Server Zugang zum Internet? Die Firewall muss ausgehende Verbindungen zu dieser Adresse über Port 443 erlauben.' }),
  certificate: ({ host }) => ({ title: `Der Verbindung zu ${host} traut dieser Server nicht.`, hint: 'Stimmen Datum und Uhrzeit? Wenn Ihre Firewall verschlüsselte Verbindungen prüft, muss ihr Zertifikat auf diesem Server installiert sein.' }),
  proxy: () => ({ title: 'Der Proxy Ihres Büros lässt die Verbindung nicht zu.', hint: `Erlauben Sie dort die Adresse von ${PRODUCT_NAME}. Verlangt er eine Anmeldung, setzen Sie HTTPS_PROXY mit Name und Kennwort.` }),
  not_workspace: ({ host }) => ({ title: `Unter ${host ?? 'dieser Adresse'} antwortet etwas anderes als ${PRODUCT_NAME}.`, hint: 'Prüfen Sie die Adresse und ob eine Anmeldeseite des Netzes dazwischenliegt.' }),
  workspace_busy: () => ({ title: `${PRODUCT_NAME} antwortet gerade nicht.`, hint: 'Versuchen Sie es in einigen Minuten noch einmal. Ihre Auswahl bleibt erhalten.' }),
  outdated: () => ({ title: 'Diese Version des Programms ist zu alt.', hint: `Laden Sie in ${PRODUCT_NAME} unter Organisation, Büroserver die neue herunter.` }),
  not_connected: () => ({ title: `Dieser Server ist nicht mit ${PRODUCT_NAME} verbunden.`, hint: 'Verbinden Sie ihn mit: file-server' }),
  already_running: ({ pid }) => ({ title: 'Das Programm läuft auf diesem Server schon.', hint: `Es ist der Prozess ${pid}. Seinen Stand zeigt: file-server status` }),
  no_service_manager: ({ command }) => ({ title: 'Dieses System startet Programme nicht auf dem üblichen Weg.', hint: `Es fehlt: ${command}. Lassen Sie „file-server run“ selbst mit dem Server starten.` }),
  service_refused: ({ said }) => ({ title: 'Das System hat es abgelehnt, das Programm einzurichten.', hint: said ? `Seine Antwort: ${said}` : 'Versuchen Sie es als Administrator noch einmal.' }),
  service_account: ({ account }) => ({ title: `Mit dem Konto ${quoted.de(account)} lässt sich das Programm nicht starten.`, hint: 'Prüfen Sie Name und Kennwort. Ein Konto der Domäne schreiben Sie als BUERO\\name. Ein Konto vom NAS kennt Windows nicht: Legen Sie hier ein Windows-Konto mit demselben Namen und Kennwort an.' }),
  service_shut_out: ({ names }) => ({ title: `Das Programm läuft, kann ${quoted.de(names)} aber nicht öffnen.`, hint: 'Ist das Gerät im Netz an, fehlt dem Konto des Programms dort das Recht. Geben Sie ihm ein anderes: beim Einrichten im Fenster, oder mit install.ps1 -Account BUERO\\name.' }),
  not_started: ({ log }) => ({ title: 'Das Programm ist eingerichtet, startet aber nicht.', hint: `Was es daran hindert, steht in ${log}. Manchmal hält ein Virenschutz ein neues Programm fest.` }),
  not_installable: () => ({ title: 'Diese Version des Programms lässt sich nicht einrichten.', hint: `Laden Sie in ${PRODUCT_NAME} unter Organisation, Büroserver das fertige Programm herunter. Diese hier startet mit: file-server run` }),
  another_service: ({ served }) => ({ title: 'Auf diesem Server läuft der Dienst schon, mit anderen Einstellungen.', hint: `Sie liegen in ${served}. Nichts wurde geändert. Rufen Sie das Programm ohne FILE_SERVER_DATA auf, dann ist dieser Dienst gemeint.` }),
  closed: ({ command }) => ({ title: 'Das darf hier nur ein Administrator.', hint: command ? `Rufen Sie auf: ${command}` : 'Öffnen Sie die Eingabeaufforderung als Administrator, und versuchen Sie es dort noch einmal.' }),
  update_untrusted: ({ reason }) => ({ title: 'Die neue Version ist nicht die, die veröffentlicht wurde.', hint: `Sie wurde verworfen, die bisherige läuft weiter. Prüft Ihre Firewall Downloads, nehmen Sie diesen aus. Angabe für die Hilfe: ${reason}` }),
  update_failed: ({ host, reason }) => ({ title: host ? `${host} gibt die neue Version nicht heraus.` : 'Die neue Version ließ sich nicht speichern oder starten.', hint: `Die bisherige läuft weiter, und das Programm versucht es von selbst wieder. Angabe für die Hilfe: ${reason}` }),
  usage: ({ text }) => ({ title: text ?? 'So lässt sich das Programm nicht aufrufen.', hint: 'Alle Befehle zeigt: file-server help' }),
  internal: ({ reason }) => ({ title: 'Im Programm ist ein Fehler aufgetreten.', hint: `Versuchen Sie es noch einmal. Bleibt es dabei, hilft diese Angabe weiter: ${reason}` }),
}

const english: Record<ProblemKind, Say> = {
  no_rights: ({ path }) => ({ title: 'The program is not allowed to save its settings here.', hint: `Start it as an administrator. The place is ${path}.` }),
  not_allowed: () => ({ title: 'Windows did not start the program, because nobody agreed to it.', hint: 'Nothing was changed. Open it again and choose “Yes” when Windows asks.' }),
  config_broken: ({ path }) => ({ title: 'The program’s settings cannot be read.', hint: `Delete ${path} and connect the server again.` }),
  data_folder_open: ({ path }) => ({ title: `Not only administrators can write to the folder ${quoted.en(path)}.`, hint: 'Somebody else may have prepared what is in it. If you do not know where it comes from, delete it and start the program again.' }),
  not_a_folder: ({ path }) => ({ title: `${quoted.en(path)} is not a folder.`, hint: 'Choose the folder the file is in.' }),
  folder_missing: ({ path }) => ({ title: `There is no folder ${quoted.en(path)} on this server.`, hint: 'Check the spelling, and whether the drive is connected.' }),
  folder_closed: ({ path }) => ({
    title: `The program is not allowed to open the folder ${quoted.en(path)}.`,
    hint: isGuarded(path) ? english.volume_closed({ program: programHere() }).hint : 'Give the account it runs under the right to read, or start it as an administrator.',
  }),
  volume_closed: ({ program = '' }) => ({
    title: 'The Mac does not let the program into this folder.',
    hint: `Allow it in System Settings under Privacy & Security, Full Disk Access. Add it there with +${program.startsWith('/') ? ' and Command-Shift-G' : ''}: ${program}`,
  }),
  drive_missing: ({ drive }) => ({ title: `The drive ${quoted.en(drive)} cannot be seen here.`, hint: 'If the folder is in the network, write its address instead of the letter: \\\\Server\\Share.' }),
  share_closed: ({ path }) => ({ title: `${quoted.en(path)} cannot be opened from here.`, hint: 'Check the spelling, and whether your Windows account may open the folder.' }),
  folders_overlap: ({ path, other }) =>
    path === other
      ? { title: `${quoted.en(path)} is already shared.`, hint: 'A folder is shared once.' }
      : { title: `${quoted.en(path)} and ${quoted.en(other)} lie inside each other.`, hint: 'Share only one of them. Everything below it is included.' },
  folder_name: ({ name }) => ({ title: `${quoted.en(name)} cannot be the name of a folder.`, hint: 'A name has at most 200 characters and no slash.' }),
  folder_unknown: ({ name }) => ({ title: `There is no shared folder ${quoted.en(name)}.`, hint: 'The shared folders are shown by: file-server folders' }),
  name_taken: ({ name }) => ({ title: `The name ${quoted.en(name)} is already in use.`, hint: 'Give the folder another name.' }),
  too_many_folders: () => ({ title: 'More than 100 folders cannot be shared.', hint: 'Share the folder that holds them.' }),
  no_folder: () => ({ title: 'No folder is chosen yet.', hint: `Choose at least one folder ${PRODUCT_NAME} may look into.` }),
  hidden_name: ({ name }) => ({ title: `${quoted.en(name)} is not the name of a folder.`, hint: 'Write only the name, in full, without a path and without an asterisk.' }),
  not_hidden: ({ name }) => ({ title: `${quoted.en(name)} is not hidden.`, hint: 'The hidden names are shown by: file-server folders' }),
  shared_and_hidden: ({ name }) => ({ title: `${quoted.en(name)} is itself a shared folder.`, hint: `Stop sharing it if ${PRODUCT_NAME} is not to see it.` }),
  address: ({ address }) => ({ title: `${quoted.en(address)} is not an address of ${PRODUCT_NAME}.`, hint: 'It begins with https:// and stands in the address bar when you are signed in there.' }),
  code: () => ({ title: 'This code is not valid.', hint: `A code works once and not for long. Get a new one in ${PRODUCT_NAME} under Organization, Office server.` }),
  code_tries: () => ({ title: 'Those were too many tries.', hint: 'Wait a few minutes, then try again.' }),
  code_missing: () => ({ title: 'This is not a complete code yet.', hint: 'It has four groups of five characters, such as 7K3QD-M9XTB-4RWHZ-P2VCE.' }),
  unreachable: ({ host }) => ({ title: `${host ?? PRODUCT_NAME} cannot be reached from this server.`, hint: 'Does the server have access to the internet? The firewall has to allow outgoing connections to this address on port 443.' }),
  certificate: ({ host }) => ({ title: `This server does not trust the connection to ${host}.`, hint: 'Are its date and time right? If your firewall inspects encrypted connections, its certificate has to be installed on this server.' }),
  proxy: () => ({ title: 'Your office’s proxy does not allow the connection.', hint: `Allow the address of ${PRODUCT_NAME} there. If it asks for a sign-in, set HTTPS_PROXY with name and password.` }),
  not_workspace: ({ host }) => ({ title: `Something other than ${PRODUCT_NAME} answers at ${host ?? 'this address'}.`, hint: 'Check the address, and whether a sign-in page of the network is in between.' }),
  workspace_busy: () => ({ title: `${PRODUCT_NAME} is not answering just now.`, hint: 'Try again in a few minutes. What you chose is kept.' }),
  outdated: () => ({ title: 'This version of the program is too old.', hint: `Download the new one in ${PRODUCT_NAME} under Organization, Office server.` }),
  not_connected: () => ({ title: `This server is not connected to ${PRODUCT_NAME}.`, hint: 'Connect it with: file-server' }),
  already_running: ({ pid }) => ({ title: 'The program already runs on this server.', hint: `It is process ${pid}. How it is doing is shown by: file-server status` }),
  no_service_manager: ({ command }) => ({ title: 'This system does not start programs the usual way.', hint: `Missing: ${command}. Have “file-server run” started with the server yourself.` }),
  service_refused: ({ said }) => ({ title: 'The system refused to set the program up.', hint: said ? `It said: ${said}` : 'Try again as an administrator.' }),
  service_account: ({ account }) => ({ title: `The program cannot be started with the account ${quoted.en(account)}.`, hint: 'Check the name and the password. An account of the domain is written OFFICE\\name. Windows does not know an account of the NAS: create a Windows account here with the same name and password.' }),
  service_shut_out: ({ names }) => ({ title: `The program is running, but it cannot open ${quoted.en(names)}.`, hint: 'If the device in the network is on, the program’s account has no right there. Give it another one: in the setup window, or with install.ps1 -Account OFFICE\\name.' }),
  not_started: ({ log }) => ({ title: 'The program is set up but does not start.', hint: `What keeps it from starting is written in ${log}. Sometimes a virus scanner holds a new program back.` }),
  not_installable: () => ({ title: 'This copy of the program cannot be set up as a service.', hint: `Download the finished program in ${PRODUCT_NAME} under Organization, Office server. This one is started with: file-server run` }),
  another_service: ({ served }) => ({ title: 'The service already runs on this server, with other settings.', hint: `They are in ${served}. Nothing was changed. Call the program without FILE_SERVER_DATA to mean that service.` }),
  closed: ({ command }) => ({ title: 'Only an administrator may do this here.', hint: command ? `Run: ${command}` : 'Open the command prompt as administrator and try again there.' }),
  update_untrusted: ({ reason }) => ({ title: 'The new version is not the one that was published.', hint: `It was thrown away, and the one before keeps running. If your firewall inspects downloads, leave this one out. For support: ${reason}` }),
  update_failed: ({ host, reason }) => ({ title: host ? `${host} does not hand out the new version.` : 'The new version could not be stored or started.', hint: `The one before keeps running, and the program tries again by itself. For support: ${reason}` }),
  usage: ({ text }) => ({ title: text ?? 'The program cannot be called like this.', hint: 'All commands are shown by: file-server help' }),
  internal: ({ reason }) => ({ title: 'Something went wrong in the program.', hint: `Try again. If it stays like this, this detail helps: ${reason}` }),
}

const dictionaries = { de: german, en: english }

export const wordsFor = ({ kind, details }: Pick<Problem, 'kind' | 'details'>, language: Language): Words => dictionaries[language][kind](details)

/** What another version of the program wrote down may be of a kind this one has no words for. */
export const wordsForReported = ({ kind, details }: { kind: string; details: Record<string, string> }, language: Language): Words | null =>
  Object.hasOwn(dictionaries[language], kind) ? wordsFor({ kind: kind as ProblemKind, details }, language) : null

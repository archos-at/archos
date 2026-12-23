import type { cadInstall as en } from '../en/cad-install'

export const cadInstall: typeof en = {
  action: 'Für {system} laden',
  system: { windows: 'Windows', macos: 'Mac' },
  which: 'Auf welchem Rechner läuft Ihr Archicad?',
  taken: 'Die Datei kommt in Ihre Downloads.',
  takenElsewhere: 'Die Datei kommt in Ihre Downloads. Öffnen Sie sie auf dem anderen Rechner.',
  again: 'Nicht angekommen? Noch einmal laden',
  now: 'Jetzt diese Datei öffnen und „Installieren“ wählen:',
  asks: {
    windows: 'Fragt Windows, ob die App Änderungen vornehmen darf: „Ja“. Verlangt es ein Kennwort, das Sie nicht haben, hilft Ihre IT.',
    macos: 'Fragt der Mac nach einem Kennwort, geben Sie Ihres ein. Dürfen Sie auf diesem Mac nichts installieren, hilft Ihre IT.',
  },
  stepOpen: 'Datei öffnen und „Installieren“ wählen.',
  whileOpen: 'Ist Archicad noch offen, wartet die Installation, bis Sie es schließen.',
  stepStart: 'Archicad starten. {productName} öffnet sich darin von selbst.',
  stepSignIn: 'Dort einmal anmelden.',
  warning: {
    windows:
      'Windows kennt die Datei noch nicht und fragt nach: „Weitere Informationen“, dann „Trotzdem ausführen“.',
    macos:
      'macOS hält die Datei zuerst zurück: Systemeinstellungen, „Datenschutz & Sicherheit“, ganz unten „Dennoch öffnen“.',
  },
  notYet: {
    windows: 'Für Windows gibt es {productName} in Archicad noch nicht.',
    macos: 'Für den Mac gibt es {productName} in Archicad noch nicht.',
  },
  none: 'Hier liegt noch keine Installationsdatei. Hat Ihre IT {productName} schon installiert, starten Sie Archicad und melden Sie sich dort an.',
  elsewhere: 'Eingerichtet wird es an dem Computer, an dem Sie mit Archicad arbeiten. Schicken Sie sich den Link und öffnen Sie ihn dort.',
  send: 'Link an mich schicken',
  others: 'Für einen anderen Rechner:',
  office: {
    open: 'Für das ganze Büro einrichten',
    card: 'Auf allen Rechnern des Büros einrichten. Das macht Ihre IT.',
    before: {
      title: 'Bevor Sie Ja sagen',
      changing: { label: 'Ändern', text: '{productName} fragt die Person vor dem Modell, bevor es etwas ändert. Wer „Machen und berichten“ wählt, bekommt Sicheres ohne Nachfrage erledigt. In den Einstellungen des Büros schalten Sie das für alle aus.' },
      copying: {
        label: 'Kopieren',
        text: 'Gehört ein Modell zu einem Projekt, kommt von selbst eine Kopie dorthin. Ohne Projekt wird nichts kopiert.',
        more: 'Was, wann, wer es sieht, wie Sie es abschalten',
      },
      place: { label: 'Speicherort', text: '{place}. Dort liegen Projekte, Dateien und Kopien.', more: 'Mehr zur Datensicherheit' },
      models: {
        label: 'Künstliche Intelligenz',
        text: 'Eine Frage geht mit den nötigen Angaben aus dem Modell an ein Sprachmodell, auch außerhalb der EU.',
        keptNot: 'Dort wird nichts davon gespeichert und nichts damit trainiert.',
        kept: 'Der Anbieter darf sie nach den jetzigen Einstellungen Ihres Büros speichern.',
        more: 'Einstellungen dazu',
      },
      contract: { label: 'Vertrag', text: 'Mit jedem Büro schließen wir einen Auftragsverarbeitungsvertrag.', more: 'Alle beteiligten Dienstleister' },
      people: { label: 'Zugang', text: 'Jede Person meldet sich einmal mit ihrem eigenen Zugang an. Wer noch keinen hat, braucht zuerst eine Einladung.', more: 'Personen einladen' },
    },
    body: 'Schicken Sie Ihrer IT diesen Text. Der Link zur Datei steht darin.',
    file: 'Datei für {system} laden',
    copy: 'Text kopieren',
    copied: 'Kopiert. Fügen Sie ihn in eine E-Mail ein.',
    notCopied: 'Der Browser lässt das Kopieren nicht zu. Der Text ist markiert: Strg+C oder ⌘C.',
    text: {
      title: '{productName} in Archicad auf unseren Rechnern einrichten',
      file: '{system}: Datei laden von {address}\nIn ihrem Ordner als Administrator ausführen:',
      before: 'Vorher:',
      versions: 'Archicad 25 bis 30 ist installiert und geschlossen. Läuft es, ändert dieser Befehl nichts. Wer die Datei selbst öffnet, wird gebeten, Archicad zu schließen.',
      rights: 'Administratorrechte sind nötig, auch wenn eine Person die Datei selbst öffnet. Einmal je Rechner genügt, für alle Personen daran.',
      unsigned: {
        windows: 'Die Windows-Datei ist noch nicht signiert. Windows oder der Virenschutz kann davor warnen.',
        macos: 'Die Mac-Datei ist noch nicht signiert. macOS kann sie zurückhalten.',
      },
      after: 'Hat es geklappt?',
      result: {
        windows:
          'Windows: Der Befehl endet mit 0, und unter den installierten Apps steht „{productName} in Archicad“. 5 heißt: keine Administratorrechte. 7: Archicad läuft, oder es fehlt eine passende Version. 20: installiert, aber die Erweiterung „Tapir“, über die {productName} mit Archicad spricht, ist schon da und zu alt; mit dem Zusatz /RENEWTAPIR wiederholen.',
        macos: 'Mac: Der Befehl endet mit 0. Sonst steht der Grund in /var/log/install.log.',
      },
      opens: '{productName} öffnet sich beim nächsten Start von Archicad. Jede Person meldet sich dort einmal mit ihrem eigenen Zugang an.',
      copies: 'Danach: Gehört ein Modell zu einem Projekt, kopiert {productName} es von selbst dorthin. Nachlesen und abschalten: {address}',
      later: 'Später:',
      update: 'Aktualisieren: die neue Datei mit demselben Befehl ausführen.',
      remove: 'Entfernen ({system}), bei geschlossenem Archicad:',
    },
  },
}

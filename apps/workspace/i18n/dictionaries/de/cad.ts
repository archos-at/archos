import type { en } from '../en'

const problems = {
  no_model:
    'Kein Modell dieses Projekts ist in Archicad geöffnet. Öffnen Sie es und versuchen Sie es erneut.',
  several_models:
    'Mehrere Modelle dieses Projekts sind geöffnet. Schließen Sie die anderen in Archicad.',
  offline: 'Archicad ist gerade nicht verbunden. Starten Sie es und versuchen Sie es erneut.',
  denied: 'Dafür fehlen Ihnen im Projekt die Rechte.',
  gone: 'Das ist nicht mehr vorhanden. Fragen Sie es neu an.',
  network: 'Keine Verbindung. Prüfen Sie Ihr Netzwerk und versuchen Sie es erneut.',
  drift: 'Das Modell hat sich inzwischen geändert. Fragen Sie die Änderung neu an.',
  refused:
    'Archicad hat das nicht zugelassen. Prüfen Sie, ob Elemente gesperrt, ausgeblendet oder von jemand anderem reserviert sind.',
  invalid: 'Archicad konnte das so nicht ausführen.',
  archicad:
    'Archicad hat einen Fehler gemeldet. Schließen Sie dort offene Dialoge und versuchen Sie es erneut.',
  unavailable:
    'Archicad ist beschäftigt. Beenden Sie dort den offenen Befehl oder Dialog und versuchen Sie es erneut.',
  timeout:
    'Archicad hat nicht rechtzeitig geantwortet. Schließen Sie dort offene Dialoge und versuchen Sie es erneut.',
  internal: 'Das hat nicht geklappt. Versuchen Sie es gleich noch einmal.',
}

export const cad: typeof en.cad = {
  title: 'Modell in Archicad',
  problems,
  header: {
    file: 'IFC im Projekt ablegen',
  },
  types: {
    Wall: 'Wand',
    Column: 'Stütze',
    Beam: 'Unterzug',
    Window: 'Fenster',
    Door: 'Tür',
    Object: 'Objekt',
    Lamp: 'Lampe',
    Slab: 'Decke',
    Roof: 'Dach',
    Mesh: 'Freifläche',
    Zone: 'Raum',
    CurtainWall: 'Fassade',
    Shell: 'Schale',
    Skylight: 'Dachfenster',
    Morph: 'Morph',
    Stair: 'Treppe',
    Railing: 'Geländer',
    Opening: 'Öffnung',
  },
  change: {
    eyebrow: 'Änderung am Modell',
    states: {
      previewed: 'Vorgeschlagen. Am Modell ist noch nichts geändert.',
      applying: 'Archicad führt die Änderung aus.',
      applied: 'In Archicad übernommen',
      refused: 'Nicht übernommen',
      unknown: 'Unklar, ob die Änderung übernommen wurde',
    },
    verified: '{verified} von {total} Werten im Modell bestätigt.',
    unverified:
      '{count, plural, one {# Wert ließ sich nicht bestätigen. Sehen Sie ihn in Archicad an.} other {# Werte ließen sich nicht bestätigen. Sehen Sie sie in Archicad an.}}',
    undo: 'In Archicad rückgängig unter Bearbeiten: „{name}“',
    drift:
      'Das Modell hat sich seit dem Vorschlag geändert, deshalb passt die Änderung nicht mehr.',
    refusedOther:
      'Archicad hat die Änderung nicht angenommen. Elemente können gesperrt, ausgeblendet oder von jemand anderem reserviert sein.',
    untouched: 'Am Modell wurde nichts geändert.',
    maybeTouched:
      'Teile der Änderung können im Modell sein. Sehen Sie in Archicad in der Rückgängig-Liste nach.',
    unknownBody:
      'Archicad hat während der Arbeit nicht mehr geantwortet. Öffnen Sie dort Bearbeiten: Steht „{title}“ als Schritt zum Rückgängigmachen, ist die Änderung im Modell.',
    proposeAgain: 'Neu vorschlagen lassen',
    proposeAgainAsk:
      'Bitte schlage die Änderung „{title}“ noch einmal vor, nach dem jetzigen Stand des Modells.',
    lookUp: 'Nachsehen lassen',
    lookUpAsk:
      'Bitte sieh im Modell nach, ob die Änderung „{title}“ übernommen wurde. Ändere dabei nichts.',
    accept: 'In Archicad übernehmen',
    accepting: 'Wird übernommen',
    dismissMeaning: 'Wenn Sie verwerfen, bleibt das Modell, wie es ist.',
    dismissed: 'Verworfen. Das Modell bleibt, wie es ist.',
    decided: 'Über diese Änderung ist schon entschieden.',
    loading: 'Änderung wird geladen',
    summary:
      '{rows, plural, one {# Wert} other {{rowsShown} Werte}} an {elements, plural, one {# Element} other {{elementsShown} Elementen}}',
    deletes: '{count, plural, one {# Element wird gelöscht} other {# Elemente werden gelöscht}}',
    deleted: '{count, plural, one {# Element gelöscht} other {# Elemente gelöscht}}',
    none: 'Das Modell hat diese Werte schon. Es gibt nichts zu ändern.',
  },
  table: {
    label: 'Änderungen, vorher und nachher',
    element: 'Element',
    before: 'Vorher',
    after: 'Nachher',
    delete: 'Löschen',
    create: 'Neu',
    modify: 'Ändern',
    gone: 'gelöscht',
    fresh: 'neu',
    noId: 'Ohne ID',
    story: 'Geschoss {index}',
    showAll: '{count, plural, one {# Zeile anzeigen} other {Alle {shown} Zeilen anzeigen}}',
    showLess: 'Weniger anzeigen',
    show: '{name} in Archicad zeigen',
    yes: 'ja',
    no: 'nein',
    empty: 'leer',
  },
  shown: {
    showing: 'Wird in Archicad gezeigt',
    shown: 'In Archicad hervorgehoben',
    missing: 'Im geöffneten Modell nicht gefunden',
    clear: 'Hervorhebung aufheben',
  },
  link: {
    title: 'Zu welchem Projekt gehört dieses Modell?',
    body: '„{model}“ ist noch nicht verknüpft. Danach kennt {productName} die Dokumente, Regeln und Gespräche des Projekts.',
    likely: 'Passt vermutlich',
    all: 'Projekte',
    search: 'Projekte suchen',
    clear: 'Suche leeren',
    none: 'Kein Projekt mit diesem Namen',
    noneAtAll: 'Sie haben noch kein Projekt',
    create: 'Projekte im Browser öffnen',
    linking: 'Wird verknüpft',
  },
  station: {
    loading: 'Ihr Modell wird gesucht',
    connecting: 'Verbindung zu Archicad wird aufgebaut',
    connectingHint: 'Das dauert einige Sekunden.',
    awayTitle: 'Archicad ist nicht verbunden',
    awayBody: 'Starten Sie Archicad auf „{device}“. Das Modell erscheint hier von selbst.',
    awayInside: 'Keine Verbindung zum Internet. Das Modell erscheint hier von selbst wieder.',
    awayAny: 'Starten Sie Archicad. Das Modell erscheint hier von selbst.',
    lastSeen: 'Zuletzt gesehen',
    noModelTitle: 'Kein Modell geöffnet',
    noModelBody: 'Öffnen Sie in Archicad ein Projekt. Es erscheint hier von selbst.',
    troubleTitle: 'Archicad hat ein Problem mit der Verbindung',
    troubleBody:
      'Schließen Sie offene Dialoge in Archicad. Bleibt das Problem, starten Sie Archicad neu.',
    failedTitle: 'Die Verbindung ließ sich nicht laden',
  },
  connect: {
    models: 'Verknüpfte Modelle',
    unlink: 'Vom Projekt lösen',
    untitled: 'Ohne Titel',
    title: 'Archicad',
    description:
      'Verbinden Sie Archicad auf Ihrem Rechner, damit {productName} das geöffnete Modell lesen, prüfen und ändern kann. Jede Änderung wartet auf Ihr Ja.',
    insideTitle: 'Dieses Archicad verbinden',
    insideBody:
      '{productName} kann dann das geöffnete Modell lesen, prüfen und zeigen. Ohne Ihr Ja ändert sich nichts.',
    insideAction: 'Verbinden',
    insideWaiting: 'Bestätigen Sie im Archicad-Fenster',
    outsideTitle: 'Archicad verbinden',
    outsideBody: 'Verbunden wird im {productName}-Fenster in Archicad.',
    stepOpen: 'Öffnen Sie in Archicad das {productName}-Fenster.',
    stepSignIn: 'Melden Sie sich dort mit demselben Konto an und wählen Sie „Verbinden“.',
    stepCode: 'Oder fügen Sie dort einen Code ein, den Sie hier erstellen.',
    create: 'Code erstellen',
    codeLabel: 'Einmaliger Code',
    codeValid:
      'Gültig bis {time}, für einen Rechner. Geben Sie ihn nicht weiter: Er öffnet Ihren Zugang.',
    codeOver: 'Dieser Code ist abgelaufen.',
    createAgain: 'Neuen Code erstellen',
    paste: 'Ich habe einen Code',
    pasteLabel: 'Code einfügen',
    pasteAction: 'Mit Code verbinden',
    refused:
      'Die Verbindung kam nicht zustande. Versuchen Sie es erneut und bestätigen Sie in Archicad.',
    devices: 'Verbundene Rechner',
    noDevices: 'Noch kein Rechner verbunden.',
    connectedSince: 'Verbunden seit {date}',
    device: 'Rechner',
    stateLive: 'Jetzt verbunden',
    stateAway: 'Läuft nicht',
    stateTrouble: 'Problem in Archicad',
    disconnect: 'Trennen',
    disconnectTitle: '„{device}“ trennen?',
    disconnectBody:
      '{productName} erreicht Archicad auf diesem Rechner dann nicht mehr. Ihre Modelle bleiben, wie sie sind.',
    cancel: 'Abbrechen',
  },
  work: {
    filed: 'IFC im Projekt abgelegt',
  },
}

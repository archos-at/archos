import type { en } from '../../en'

export const useCases: typeof en.helpPages.useCases = {
  'run-project': {
    summary: 'Vom ersten Tag bis zur Übergabe wissen, was entschieden ist, was offen ist und wer daran arbeitet.',
    when: [
      'Ein Auftrag kommt herein, und die Unterlagen liegen verstreut.',
      'Nach der Besprechung soll jeder wissen, was zu tun ist.',
      'Ein halbes Jahr später fragt jemand, warum es so entschieden wurde.',
    ],
  },
  'plans-and-models': {
    summary: 'Pläne und Modelle ansehen, messen, vergleichen und prüfen, bevor sie das Büro verlassen.',
    when: [
      'Morgen ist Abgabe, und jemand soll noch einmal darüberschauen.',
      'Eine neue Planfassung kommt, und Sie wollen wissen, was sich geändert hat.',
      'Sie brauchen Maße, Flächen oder Mengen, die nirgends angeschrieben sind.',
    ],
  },
  'create-documents': {
    summary: 'Berichte, Briefe, Listen und Notizen entstehen aus dem, was im Projekt schon liegt.',
    when: [
      'Der Bauherr wartet auf einen Bericht zum Stand.',
      'Aus einer Begehung mit Fotos soll ein Aktenvermerk werden.',
      'Eine Tabelle oder Präsentation soll aussehen wie alles aus Ihrem Büro.',
    ],
  },
  'hand-over-work': {
    summary: 'Arbeit abgeben, die {productName} für Sie erledigt, einmal oder jede Woche.',
    when: [
      'Etwas muss jeden Montag gemacht werden, und keiner denkt gern daran.',
      'Ihr Büro hat einen festen Ablauf, den nicht jeder auswendig kennt.',
      'Sie wollen das Ergebnis sehen und freigeben, aber nicht selbst daran sitzen.',
    ],
  },
  'files-and-mail': {
    summary: 'Unterlagen und E-Mails liegen dort, wo sie jeder im Projekt findet.',
    when: [
      'Der Plan ist irgendwo in einer E-Mail vom letzten Monat.',
      'Ein Fachplaner schickt zwanzig Dateien auf einmal.',
      'Sie suchen etwas und wissen nur noch, worum es darin ging.',
    ],
  },
  'work-together': {
    summary: 'Zeigen, fragen und übergeben, ohne dass etwas in einem Postfach verloren geht.',
    when: [
      'Eine Kollegin soll weitermachen, wo Sie aufgehört haben.',
      'Sie brauchen eine Entscheidung von jemandem, der gerade auf der Baustelle ist.',
      'Ein Fachplaner soll etwas zum Plan sagen.',
    ],
  },
  'find-answers': {
    summary: 'Antworten aus Ihren Projekten, dem Wissen Ihres Büros, dem Web und dem Baurecht, jede mit Quelle.',
    when: [
      'Jemand fragt am Telefon etwas, das in einem von hundert Dokumenten steht.',
      'Sie wollen wissen, wie Ihr Büro das beim letzten Mal gelöst hat.',
      'Sie brauchen die Stelle, die Sie der Behörde zeigen können.',
    ],
  },
  'run-office': {
    summary: 'Personen, Kosten und Vorgaben im Griff haben, und behalten, was das Büro gelernt hat.',
    when: [
      'Jemand fängt neu an und soll am ersten Tag arbeiten können.',
      'Alles, was das Büro verlässt, soll gleich aussehen.',
      'Was in einem Projekt gelernt wurde, soll im nächsten bekannt sein.',
    ],
  },
}

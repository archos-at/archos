import type { en } from '../../en'

export const person: typeof en.helpPages.features.person = {
  profile: {
    summary: 'Ihr Konto ansehen und Aussehen, Sprache und Ihre persönlichen Einstellungen anpassen.',
    when: [
      'Am Abend ist Ihnen die helle Oberfläche zu grell.',
      'Sie wollen nachsehen, was {productName} sich über Ihre Arbeitsweise gemerkt hat.',
    ],
    steps: [
      'Klicken Sie unten in der Seitenleiste auf Ihren Namen und dann auf [[nav.userMenu.profile]].',
      'Unter [[profile.appearance.title]] und [[profile.language.title]] stellen Sie Aussehen und Sprache ein.',
      'Unter [[profile.memory.title]] sehen und ändern Sie, was sich {productName} gemerkt hat.',
    ],
  },
  connectors: {
    summary: 'Andere Dienste mit Ihrer eigenen Anmeldung verbinden, damit {productName} dort für Sie nachsehen und arbeiten kann.',
    when: [
      'Die Aufgaben des Büros liegen in einem anderen Programm.',
      'Unterlagen eines Projekts stehen in einem Dienst, den der Bauherr vorgibt.',
    ],
    steps: [
      'Öffnen Sie in Ihrem Profil [[profile.connectors.title]].',
      'Wählen Sie [[connectors.add]] und suchen Sie den Dienst im Verzeichnis oder geben Sie seine Adresse ein.',
      'Melden Sie sich beim Dienst an.',
      'Will {productName} dort etwas tun, entscheiden Sie mit [[connectorChat.call.allowOnce]] oder [[connectorChat.call.decline]].',
    ],
    ask: 'Sieh in unserem Aufgabenprogramm nach, was zu diesem Projekt noch offen ist.',
  },
  help: {
    summary: 'Nachlesen, was {productName} für Ihre Arbeit tun kann und wie es geht.',
    when: [
      'Sie wissen, was Sie erledigen wollen, aber nicht, wo es geht.',
      'Eine Funktion wird Ihnen angeboten, und Sie wollen sie vorher verstehen.',
    ],
    steps: [
      'Klicken Sie auf Ihren Namen in der Seitenleiste und dann auf [[nav.userMenu.help]].',
      'Wählen Sie, was Sie erledigen wollen, oder suchen Sie nach einem Wort.',
      'Auf jeder Seite führt [[help.open]] an die richtige Stelle, und [[help.askAction]] lässt {productName} die Arbeit gleich beginnen.',
    ],
    ask: 'Was kannst du in diesem Projekt für mich erledigen?',
  },
  whats_new: {
    summary: 'Nachlesen, was sich an {productName} geändert hat.',
    when: [
      'Eine Schaltfläche sieht anders aus als letzte Woche.',
      'Sie wollen dem Büro beim Jour fixe sagen, was neu ist.',
    ],
    steps: [
      'Klicken Sie auf Ihren Namen in der Seitenleiste und dann auf [[nav.userMenu.whatsNew]].',
      'Die Änderungen stehen Woche für Woche da, und über [[whatsNew.filterLabel]] wählen Sie einen Bereich.',
      'Ob neue Wochen im Menü markiert werden, stellen Sie im Profil ein.',
    ],
  },
  onboarding: {
    summary: 'Das Büro einrichten, das erste Projekt anlegen und die wichtigsten Orte kennenlernen.',
    when: [
      'Ihr Büro beginnt gerade mit {productName}.',
      'Eine neue Kollegin will sich an ihrem ersten Tag zurechtfinden.',
    ],
    steps: [
      'Wer ein neues Büro anlegt, gibt den Namen und das Land an und bestätigt mit [[onboarding.form.submit]].',
      'Danach führt [[onboarding.firstSteps.create]] zum ersten Projekt.',
      'Den Rundgang starten Sie jederzeit über Ihren Namen und [[nav.userMenu.productTour]].',
    ],
  },
  product_feedback: {
    summary: 'Fehler und Ideen direkt an das Team hinter {productName} melden und die Antwort dort lesen.',
    when: [
      'Etwas funktioniert nicht so, wie Sie es erwarten.',
      'Beim Arbeiten fehlt Ihnen eine Funktion.',
    ],
    steps: [
      'Klicken Sie auf Ihren Namen in der Seitenleiste und dann auf [[feedback.threads.open]].',
      'Wählen Sie [[feedback.threads.new]], sagen Sie, worum es geht, und beschreiben Sie die Situation, gern mit Bild.',
      'Senden Sie mit [[feedback.dialog.send]] und lesen Sie die Antwort im selben Fenster.',
    ],
  },
}

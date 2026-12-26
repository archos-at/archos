import type { en } from '../../en'

export const knowledge: typeof en.helpPages.features.knowledge = {
  office_norms: {
    summary: 'Die Normen, Kommentare und Weisungen Ihres Büros hinterlegen, damit {productName} sich darauf stützen kann.',
    when: [
      'Das Büro hat eine neue Ausgabe einer ÖNORM gekauft.',
      'Eine Weisung der Baubehörde soll bei Fragen im Büro berücksichtigt werden.',
      'Sie wollen sehen, ob eine hinterlegte Ausgabe noch aktuell ist.',
    ],
    steps: [
      'Öffnen Sie [[nav.sections.baseKnowledge]] und laden Sie die Dateien hoch, wenn Sie die Bürobibliothek verwalten dürfen.',
      'Prüfen Sie Art, Bezeichnung und Ausgabe und wählen Sie [[baseKnowledge.norms.confirm]].',
      'Soll {productName} den Text einer gekauften Norm lesen, erlauben Sie das bei der Norm mit [[baseKnowledge.detail.allowAi]], wenn Ihre Lizenz es zulässt.',
    ],
    ask: 'Welche Norm zum Schallschutz hat unser Büro hinterlegt, und in welcher Ausgabe?',
  },
  law: {
    summary: 'Fragen zum Baurecht stellen und die Antwort mit Fundstelle bekommen.',
    when: [
      'Beim Entwurf ist unklar, wie breit der Fluchtweg sein muss.',
      'Die Behörde fragt nach, und Sie brauchen die genaue Stelle.',
      'Der Bauherr will wissen, ob eine Terrassenüberdachung bewilligt werden muss.',
    ],
    steps: [
      'Öffnen Sie den [[nav.sections.chat]] Ihres Projekts.',
      'Stellen Sie Ihre Frage und nennen Sie Gebäude und Ort, soweit das Projekt sie noch nicht kennt.',
      'Unter [[chat.answerSources.label]] klicken Sie eine Quelle an, um die Stelle selbst zu lesen.',
    ],
    ask: 'Wie breit muss der Fluchtweg in diesem Gebäude sein? Nenn mir die Fundstelle.',
  },
  web: {
    summary: 'Aktuelles aus dem Web mit Quelle holen, wenn Ihre Unterlagen die Antwort nicht enthalten.',
    when: [
      'Sie suchen das Datenblatt eines Fensters, das der Bauherr nennt.',
      'Sie wollen wissen, welche Hersteller eine Dachabdichtung dieser Art anbieten.',
      'Vor einem Angebot brauchen Sie die Öffnungszeiten und Ansprechpersonen eines Amtes.',
    ],
    steps: [
      'Fragen Sie im [[nav.sections.chat]] und sagen Sie dazu, dass im Web gesucht werden soll.',
      'Öffnen Sie die Quellen unter [[chat.answerSources.label]], bevor Sie etwas übernehmen.',
      'Die Administratorinnen und Administratoren können die [[organization.settings.webSearch]] für das ganze Büro abschalten.',
    ],
    ask: 'Such im Web das Datenblatt zu diesem Dachfenster und nenn mir die Quelle.',
  },
}

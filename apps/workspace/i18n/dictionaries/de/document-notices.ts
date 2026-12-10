import type { en } from '../en'

export const documentNotices: typeof en.documentNotices = {
  checkTitle: 'Mit dem Projekt verglichen: {name}',
  checkIntro:
    'Ich habe das neue Dokument „{name}“ mit den übrigen Unterlagen des Projekts abgeglichen. {count, plural, one {Eine Stelle ist} other {# Stellen sind}} am Dokument als Vorschlag markiert, noch nicht übernommen:',
  checkClosing:
    'Das ist ein Abgleich von Angaben zwischen Dokumenten, keine Prüfung gegen Vorschriften. Übernehmen oder verwerfen Sie die Vorschläge in der Prüfansicht.',
  revisionIntro:
    'Ich habe die neue Fassung „{newer}“ mit „{older}“ verglichen ({pages}). {count, plural, one {Eine Stelle ist} other {# Stellen sind}} am Dokument als Vorschlag markiert, noch nicht übernommen:',
  revisionSkipped: 'Weitere geänderte {pages} habe ich nicht angesehen; „Vergleichen“ im Dokument zeigt sie.',
  revisionClosing:
    'Grundlage ist ein Bildvergleich der beiden Fassungen, keine Prüfung gegen Vorschriften oder andere Unterlagen. Übernehmen oder verwerfen Sie die Vorschläge in der Prüfansicht.',
  pages: '{count, plural, one {Seite} other {Seiten}} {list}',
  item: '{index}. S. {page}: {body}',
  excerpt: 'S. {page}: {body}',
  markBody: 'Geändert gegenüber „{older}“: {label}.',
  markBodySaid: 'Geändert gegenüber „{older}“: {label}. {sentence}',
  markBasis: 'Bildvergleich mit „{older}“, S. {page}; von {productName} unaufgefordert vorgeschlagen, nicht geprüft',
}

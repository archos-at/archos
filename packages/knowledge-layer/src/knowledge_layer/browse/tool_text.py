from .tree import TREE_PARAGRAPH

_LIST_FILES_DESCRIPTION = (
    "Lists the reader's files as the Files pane shows them, with folder, Dokumentart and upload date, and "
    "filters them by what `ls` and `glob` cannot see: topic, upload date, newest first, and a document's "
    "chain of Fassungen with what changed between two of them. Paged and complete, unlike the prompt's "
    "inventory; it says which files exist, not what they contain.\n"
    "Inputs, all optional: with none, every file on Projektwissen, Bürobibliothek and Private Sitzung, ordered by "
    "folder, after an overview of the top-level folders with file counts. `folder=` one folder and everything "
    "below it. `name_contains=` words that must all appear in the file name or title (case and umlaut "
    "spelling ignored). `doc_class=` a Dokumentart key. `added_since=` YYYY-MM-DD. `sort=newest`. `topic=` a Thema "
    "recognised in the documents (Attika, Holzrahmenbau). `shelf=` project | office_shelf | session | base | "
    "personal (base, the platform OIB corpus, and personal are listed only when asked). `offset=` the next page, "
    "as the result says.\n"
    + TREE_PARAGRAPH
    + "`revisions_of=` a file name returns that document's chain of Fassungen, newest first, each with "
    "Index/Datum, upload date and what changed against the one before; other filters but `folder=` are "
    "ignored. It also lists each file's own versions, readable as `name@v2`. Add "
    '`compare_to=` another Fassung\'s file name or "previous" („was hat sich zwischen Index B und C geändert“), '
    "or any other file of the reader („vergleiche Raumliste und Raumprogramm“), for what changed, first → "
    "second: page by page in the printed text and the drawing reading, tables and lists row by row.\n"
    "Returns: a count, the subfolders, then one line per file: exact file name, title, folder, Dokumentart, page "
    "count, topics, the date a photo was taken, a Fassung mark (read from the name, or a replacement a person "
    "confirmed, with what changed), upload date, a one-line summary. An index, not a source: it is never cited, "
    "and a summary does not say what a file contains. File names are written exactly as returned; each becomes "
    "a link the reader can open."
)

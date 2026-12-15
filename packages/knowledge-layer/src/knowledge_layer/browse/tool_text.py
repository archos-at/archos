from .tree import TREE_PARAGRAPH

_LIST_FILES_DESCRIPTION = (
    "Lists the reader's files as the Files pane shows them and filters them by metadata `ls` and `glob` cannot "
    "see: Thema, Dokumentart, upload date, newest first, and a "
    "document's chain of Fassungen with what changed between two of them. Paged and complete, unlike the "
    "inventory.\n"
    "Inputs, all optional: with none, every file under /project/, /office/ and /chat/, ordered by folder, after an "
    "overview of the top-level folders with file counts. `folder=` one folder and everything below it. "
    "`name_contains=` words that must all appear in the file name or title (case and umlaut spelling ignored). "
    "`doc_class=` a Dokumentart key. `added_since=` YYYY-MM-DD. `topic=` a Thema recognised in the documents "
    "(Attika, Holzrahmenbau). `shelf=` one shelf by key: project (/project/), office_shelf (/office/), session "
    "(/chat/), base (/law/oib/) or personal (Meine Ablage); base and personal are listed only when asked. `sort=` "
    "folder (default), name or newest. `limit=` rows per page (default 40, at most 100); `offset=` the next page, "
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

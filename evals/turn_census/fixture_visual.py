from __future__ import annotations

import hashlib
import io
import json
from pathlib import Path
from typing import Any

from fixture_files import FilesProject
from fixture_files import FilesWorkspace
from fixture_files import FixtureFile
from fixture_files import document_id
from render_fixture_drawings import SPEC
from render_fixture_drawings import load_spec
from render_fixture_drawings import render_all

COLLECTION = "proj_visual_eval"
DESCRIPTION = "Aufstockung des Wohnhauses in der Hubergasse, Einreichpläne"
PDF_MEDIA = "application/pdf"
PICTURE_LONG_SIDE = 2048
A4 = (595.0, 842.0)


def load_project(spec: dict[str, Any] | None = None, path: Path = SPEC) -> FilesProject:
    spec = spec or load_spec(path)
    files = tuple(
        FixtureFile(
            name=drawing["file_name"],
            folder=drawing["folder"],
            added_at=None,
            revision_facts=None,
            pages=tuple(page["index_text"] for page in drawing["pages"]),
        )
        for drawing in spec["drawings"]
    )
    return FilesProject(COLLECTION, DESCRIPTION, files, {})


def _picture(pdf: bytes, number: int, long_side: int) -> bytes | None:
    import pypdfium2 as pdfium

    document = pdfium.PdfDocument(pdf)
    try:
        if not 1 <= number <= len(document):
            return None
        page = document[number - 1]
        image = page.render(scale=long_side / max(page.get_size())).to_pil().convert("RGB")
    finally:
        document.close()
    held = io.BytesIO()
    image.save(held, format="JPEG", quality=85)
    return held.getvalue()


class VisualWorkspace(FilesWorkspace):
    def __init__(self, pdfs: dict[str, bytes], project: FilesProject | None = None) -> None:
        super().__init__(project or load_project())
        self.pdfs = pdfs
        self.names = {document_id(self.project, name): name for name in pdfs}
        self.texts = {file.name: file.pages for file in self.project.files}

    @classmethod
    def rendered(cls, out: Path) -> VisualWorkspace:
        written = render_all(out)
        return cls({name: path.read_bytes() for name, path in written.items()})

    def document_file(self, query: dict[str, Any]) -> tuple[int, dict[str, Any]]:
        name = str(query.get("filename") or "")
        if query.get("collection") != self.project.collection or name not in self.pdfs:
            return 404, {"error": "Not found"}
        held = document_id(self.project, name)
        return 200, {"documentId": held, "fileId": held, "contentType": PDF_MEDIA, "versionId": None}

    def _described(self, file_id: str, name: str) -> dict[str, Any]:
        pdf = self.pdfs[name]
        return {
            "id": file_id,
            "home": f"project_{self.project_id}",
            "media": PDF_MEDIA,
            "size": len(pdf),
            "sha256": hashlib.sha256(pdf).hexdigest(),
            "created": "2026-01-01T00:00:00Z",
            "pages": len(self.texts.get(name, ())),
        }

    def _pages(self, name: str, query: dict[str, Any]) -> dict[str, Any]:
        start, limit = int(query.get("from") or 1), int(query.get("limit") or 200)
        numbered = list(enumerate(self.texts.get(name, ()), start=1))
        return {
            "pages": [
                {"number": number, "width": A4[0], "height": A4[1], "text": text, "read": None}
                for number, text in numbered
                if number >= start
            ][:limit]
        }

    def file_service(self, path: str, query: dict[str, Any]) -> tuple[str, bytes] | None:
        parts = path.strip("/").split("/")
        if parts[:2] != ["v1", "files"] or len(parts) < 3 or parts[2] not in self.names:
            return None
        name, rest = self.names[parts[2]], parts[3:]
        if not rest:
            return "application/json", json.dumps(self._described(parts[2], name)).encode("utf-8")
        if rest == ["bytes"]:
            return PDF_MEDIA, self.pdfs[name]
        if rest == ["pages"]:
            return "application/json", json.dumps(self._pages(name, query), ensure_ascii=False).encode("utf-8")
        if len(rest) == 3 and rest[0] == "pages" and rest[1].isdigit() and rest[2] == "picture":
            picture = _picture(self.pdfs[name], int(rest[1]), int(query.get("long_side") or PICTURE_LONG_SIDE))
            return None if picture is None else ("image/jpeg", picture)
        return None

    def env(self, bff_url: str, look: bool) -> dict[str, str]:
        return {
            "FILES_URL": bff_url,
            "FILES_TOKEN": "census-files",
            "NO_PROXY": "127.0.0.1,localhost",
            "no_proxy": "127.0.0.1,localhost",
            "VIEW_IMAGES_ENABLED": "1" if look else "0",
        }

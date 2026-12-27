from __future__ import annotations

import base64
import json
import os
from dataclasses import dataclass
from dataclasses import field
from datetime import datetime
from pathlib import Path

import pytest

from agent_host.mail_archive import reader
from agent_host.mail_archive.reader import Archive
from agent_host.mail_archive.reader import ArchiveError
from agent_host.mail_archive.reader import AttachmentTooLargeError
from agent_host.mail_archive.reader import UnreadableItemError
from agent_host.mail_archive.remote_file import RemoteFileError

UNICODE = 0x001F
INT32 = 0x0003
BOOLEAN = 0x000B
BINARY = 0x0102


@dataclass
class Entry:
    entry_type: int
    value_type: int
    value: object

    @property
    def data_as_string(self):
        return self.value

    @property
    def data_as_integer(self):
        return self.value

    @property
    def data_as_boolean(self):
        return self.value

    @property
    def data(self):
        return self.value


@dataclass
class RecordSet:
    entries: list[Entry]


def props(**tags: tuple[int, object]) -> list[RecordSet]:
    return [RecordSet([Entry(int(tag[1:], 16), kind, value) for tag, (kind, value) in tags.items()])]


@dataclass
class Attachment:
    long_filename: str | None
    payload: bytes = b""
    record_sets: list[RecordSet] = field(default_factory=list)

    @property
    def size(self):
        return len(self.payload)

    def read_buffer(self, size):
        return self.payload[:size]


@dataclass
class Recipients:
    record_sets: list[RecordSet]


@dataclass
class Message:
    subject: str
    message_class: str = "IPM.Note"
    sender_name: str = "Anna Berger"
    plain_text_body: bytes | None = b"Hallo"
    html_body: bytes | None = None
    rtf_body: bytes | None = None
    client_submit_time: datetime | None = datetime(2026, 9, 30, 8, 15)
    delivery_time: datetime | None = datetime(2026, 9, 30, 8, 16)
    attachments: list[Attachment] = field(default_factory=list)
    recipients: Recipients | None = None
    extra: dict[str, tuple[int, object]] = field(default_factory=dict)

    @property
    def record_sets(self):
        return props(x001A=(UNICODE, self.message_class), x5D01=(UNICODE, "anna@buero.at"), **self.extra)

    @property
    def number_of_attachments(self):
        return len(self.attachments)

    def get_attachment(self, index):
        return self.attachments[index]


@dataclass
class Folder:
    name: str | None
    messages: list[Message] = field(default_factory=list)
    folders: list[Folder] = field(default_factory=list)
    identifier: int = 0

    @property
    def number_of_sub_messages(self):
        return len(self.messages)

    def get_sub_message(self, index):
        return self.messages[index]

    @property
    def number_of_sub_folders(self):
        return len(self.folders)

    def get_sub_folder(self, index):
        return self.folders[index]


@dataclass
class Store:
    record_sets: list[RecordSet] = field(default_factory=list)


def store_naming(folder_number: int) -> Store:
    entry_id = bytes(4) + bytes(range(16)) + folder_number.to_bytes(4, "little")
    return Store(props(x35E0=(BINARY, entry_id)))


class Handle:
    def __init__(self, root: Folder, store: Store | None = None) -> None:
        self.root = root
        self.store = store or Store()

    def get_root_folder(self):
        return self.root

    def get_message_store(self):
        return self.store

    def close(self):
        pass


def pst(*top: Folder) -> Archive:
    root = Folder(
        None,
        folders=[
            Folder("SPAM Search Folder 2"),
            Folder("Top of Personal Folders", folders=list(top)),
            Folder("Search Root"),
        ],
    )
    return Archive(Handle(root))


def test_positions_run_depth_first_over_the_personal_tree_only():
    archive = pst(
        Folder("Posteingang", [Message("a"), Message("b")], [Folder("Behörde", [Message("c")])]),
        Folder("Gesendet", [Message("d")]),
    )

    page = archive.page(0, 10)
    assert archive.total == 4
    assert [(m.position, m.subject, m.folder_path) for m in page.messages] == [
        (0, "a", ("Posteingang",)),
        (1, "b", ("Posteingang",)),
        (2, "c", ("Posteingang", "Behörde")),
        (3, "d", ("Gesendet",)),
    ]
    assert page.next_position is None


def test_a_page_resumes_exactly_where_the_last_one_stopped():
    archive = pst(Folder("Posteingang", [Message(str(i)) for i in range(5)]), Folder("Gesendet", [Message("x")]))

    first = archive.page(0, 4)
    second = archive.page(first.next_position, 4)
    assert first.next_position == 4
    assert [m.subject for m in second.messages] == ["4", "x"]
    assert second.next_position is None


def test_the_mail_tree_is_the_folder_the_store_names_whatever_stands_beside_it():
    root = Folder(
        None,
        folders=[
            Folder("SPAM Search Folder 2", identifier=0x2223),
            Folder("Top of Personal Folders", folders=[Folder("Inbox", [Message("mail")])], identifier=0x8022),
            Folder("Search Root", identifier=0x8042),
            Folder("IPM_VIEWS", identifier=0x80E2),
            Folder("IPM_COMMON_VIEWS", identifier=0x8102),
            Folder(
                "Freebusy Data",
                [Message("frei", message_class="IPM.Microsoft.ScheduleData.FreeBusy")],
                identifier=0x8222,
            ),
            Folder("Reminders", identifier=0x80023),
        ],
    )

    page = Archive(Handle(root, store_naming(0x8022))).page(0, 10)
    assert [(m.subject, m.folder_path) for m in page.messages] == [("mail", ("Inbox",))]


def test_a_store_naming_no_folder_of_the_archive_falls_back_to_the_folder_names():
    root = Folder(
        None, folders=[Folder("Top of Personal Folders", folders=[Folder("Inbox", [Message("mail")])], identifier=7)]
    )

    page = Archive(Handle(root, store_naming(0x8022))).page(0, 10)
    assert [m.folder_path for m in page.messages] == [("Inbox",)]


def test_an_ost_walks_the_mailbox_ipm_subtree():
    inbox = Folder("Inbox", [Message("mail")])
    root = Folder(
        None,
        folders=[
            Folder("Root - Public", folders=[Folder("IPM_SUBTREE", [Message("public")])]),
            Folder(
                "Root - Mailbox", folders=[Folder("Finder", [Message("search")]), Folder("IPM_SUBTREE", [], [inbox])]
            ),
        ],
    )

    page = Archive(Handle(root)).page(0, 10)
    assert [(m.subject, m.folder_path) for m in page.messages] == [("mail", ("Inbox",))]


def test_an_appointment_is_counted_and_not_read():
    archive = pst(Folder("Kalender", [Message("Termin", message_class="IPM.Appointment"), Message("Mail")]))

    first, second = archive.page(0, 10).messages
    assert (first.kind, first.message_class, first.subject, first.body) == ("other", "IPM.Appointment", "", None)
    assert (second.kind, second.position) == ("mail", 1)


def test_a_mail_reads_its_headers_recipients_and_attachments():
    message = Message(
        "Brandschutzplan",
        html_body=b'<p>Siehe Plan</p><img src="cid:logo@x">',
        plain_text_body=None,
        recipients=Recipients(
            [
                *props(x3001=(UNICODE, "Bauamt"), x39FE=(UNICODE, "bauamt@wien.gv.at"), x0C15=(INT32, 1)),
                *props(x3001=(UNICODE, "Kollege"), x3003=(UNICODE, "/O=EXCHANGE/CN=K"), x0C15=(INT32, 2)),
            ]
        ),
        attachments=[
            Attachment("Plan.pdf", b"%PDF-1.7", props(x3705=(INT32, 1), x370E=(UNICODE, "application/pdf"))),
            Attachment("logo.png", b"\x89PNG", props(x3705=(INT32, 1), x3712=(UNICODE, "logo@x"))),
            Attachment("Weitergeleitet", b"", props(x3705=(INT32, 5))),
        ],
    )

    mail = pst(Folder("Posteingang", [message])).page(0, 1).messages[0]
    assert mail.sender == reader.Address(name="Anna Berger", address="anna@buero.at")
    assert mail.to == (reader.Address(name="Bauamt", address="bauamt@wien.gv.at"),)
    assert mail.cc == (reader.Address(name="Kollege", address=""),)
    assert mail.sent_at.isoformat() == "2026-09-30T08:15:00+00:00"
    assert (mail.body.source, mail.body.text) == ("html", "Siehe Plan")
    pdf, logo, forwarded = mail.attachments
    assert (pdf.filename, pdf.content_type, pdf.size, pdf.inline) == ("Plan.pdf", "application/pdf", 8, False)
    assert logo.inline is True
    assert forwarded.embedded_message is True


THREAD_INDEX = json.loads((Path(__file__).resolve().parents[3] / "contracts" / "thread-index.json").read_text())
CONVERSATION_INDEX = bytes.fromhex(THREAD_INDEX["bytesHex"])


def test_a_mail_reads_the_properties_a_thread_is_matched_on():
    message = Message(
        "AW: Stellplatznachweis",
        extra={
            "x1035": (UNICODE, "<b@buero.at>"),
            "x1042": (UNICODE, "<a@wien.gv.at>"),
            "x1039": (UNICODE, "<root@buero.at>\r\n <a@wien.gv.at>"),
            "x0071": (BINARY, CONVERSATION_INDEX),
        },
        recipients=Recipients(
            [
                *props(x3001=(UNICODE, "Bauamt"), x39FE=(UNICODE, "bauamt@wien.gv.at"), x0C15=(INT32, 1)),
                *props(x3001=(UNICODE, "Ablage"), x39FE=(UNICODE, "ablage@buero.at"), x0C15=(INT32, 3)),
            ]
        ),
    )

    mail = pst(Folder("Gesendete Elemente", [message])).page(0, 1).messages[0]
    assert (mail.message_id, mail.in_reply_to) == ("<b@buero.at>", "<a@wien.gv.at>")
    assert mail.references == "<root@buero.at>\r\n <a@wien.gv.at>"
    assert mail.conversation_index == THREAD_INDEX["conversationIndexBase64"]
    assert mail.to == (reader.Address(name="Bauamt", address="bauamt@wien.gv.at"),)
    assert mail.bcc == (reader.Address(name="Ablage", address="ablage@buero.at"),)


@pytest.mark.parametrize("index", [b"", "not bytes"])
def test_a_conversation_index_that_is_not_bytes_reads_as_none(index):
    message = Message("x", extra={"x0071": (BINARY, index)})

    assert pst(Folder("Posteingang", [message])).page(0, 1).messages[0].conversation_index is None


def test_a_mail_without_thread_properties_reads_them_as_empty():
    mail = pst(Folder("Posteingang", [Message("x")])).page(0, 1).messages[0]

    assert (mail.in_reply_to, mail.references, mail.conversation_index, mail.bcc) == (None, None, None, ())


def test_an_attachment_is_read_by_position_and_index_and_bounded():
    archive = pst(Folder("Posteingang", [Message("a"), Message("b", attachments=[Attachment(None, b"bytes!")])]))

    info, data = archive.attachment(1, 0, max_bytes=100)
    assert (info.filename, data) == ("Anhang 1", b"bytes!")
    with pytest.raises(AttachmentTooLargeError):
        archive.attachment(1, 0, max_bytes=3)
    with pytest.raises(ArchiveError):
        archive.attachment(0, 0, max_bytes=100)
    with pytest.raises(ArchiveError):
        archive.attachment(2, 0, max_bytes=100)


class Damaged(Message):
    @property
    def plain_text_body(self):  # noqa: D401 - a property libpff raises from
        raise OSError("libpff_message_get_plain_text_body: unable to read")

    @plain_text_body.setter
    def plain_text_body(self, _value):
        pass


def test_a_damaged_message_is_an_unreadable_item_and_the_page_goes_on():
    archive = pst(Folder("Posteingang", [Damaged("kaputt"), Message("gut")]))

    first, second = archive.page(0, 10).messages
    assert (first.kind, first.position) == ("unreadable", 0)
    assert "damaged" in first.message_class
    assert (second.kind, second.subject) == ("mail", "gut")


def test_a_store_failure_behind_the_damage_is_raised_as_itself():
    class Source:
        last_error = RemoteFileError("range 0-1 answered 503")

    root = Folder(None, folders=[Folder("Top of Personal Folders", [Damaged("x")])])
    archive = Archive(Handle(root), source=Source())
    with pytest.raises(RemoteFileError):
        archive.page(0, 10)


def test_a_store_failure_while_opening_is_not_called_a_bad_archive(monkeypatch):
    class Failing:
        def open_file_object(self, _file):
            raise OSError("libpff_file_open_file_io_handle: unable to open file")

    monkeypatch.setattr(reader.pypff, "file", Failing)

    class Source:
        last_error = RemoteFileError("range 0-1048575: ReadTimeout")

    with pytest.raises(RemoteFileError):
        reader.open_archive(Source())

    Source.last_error = None
    with pytest.raises(ArchiveError, match="not a readable Outlook archive"):
        reader.open_archive(Source())


class DamagedFolder(Folder):
    @property
    def number_of_sub_folders(self):
        raise OSError("libpff_folder_get_number_of_sub_folders: unable to read")


class Storage:
    def __init__(self) -> None:
        self.last_error: RemoteFileError | None = None

    def fail(self):
        self.last_error = RemoteFileError("range 0-1 answered 503")
        raise OSError("libpff: unable to read")


def opening(monkeypatch, handle: Handle) -> None:
    handle.open_file_object = lambda _file: None
    monkeypatch.setattr(reader.pypff, "file", lambda: handle)


def test_a_damaged_folder_table_is_an_archive_nobody_can_read(monkeypatch):
    opening(monkeypatch, Handle(Folder(None, folders=[DamagedFolder("Top of Personal Folders")])))

    with pytest.raises(ArchiveError, match="not a readable Outlook archive"):
        reader.open_archive(Storage())


def test_an_attachment_of_a_message_whose_table_is_damaged_is_an_unreadable_item():
    class DamagedTable(Message):
        @property
        def number_of_attachments(self):
            raise OSError("libpff_message_get_number_of_attachments: unable to read")

    with pytest.raises(UnreadableItemError):
        pst(Folder("Posteingang", [DamagedTable("a")])).attachment(0, 0, max_bytes=100)


def test_a_store_failure_while_the_mail_root_is_looked_up_opens_no_archive(monkeypatch):
    storage = Storage()
    handle = Handle(Folder(None, folders=[Folder("Top of Personal Folders")]))
    handle.get_message_store = storage.fail
    opening(monkeypatch, handle)

    with pytest.raises(RemoteFileError):
        reader.open_archive(storage)


def test_a_store_failure_while_a_body_is_read_gives_no_empty_mail():
    storage = Storage()

    class Unreached(Message):
        @property
        def rtf_body(self):
            return storage.fail()

        @rtf_body.setter
        def rtf_body(self, _value):
            pass

    root = Folder(None, folders=[Folder("Top of Personal Folders", [Unreached("x", plain_text_body=None)])])

    with pytest.raises(RemoteFileError):
        Archive(Handle(root), source=storage).page(0, 10)


def test_a_position_past_the_end_is_refused():
    with pytest.raises(ArchiveError):
        pst(Folder("Posteingang", [Message("a")])).page(2, 10)


FIXTURES = os.environ.get("PST_FIXTURE_DIR")


@pytest.mark.skipif(not FIXTURES, reason="PST_FIXTURE_DIR names no directory of real archives")
def test_real_archives_page_through_completely():
    for path in sorted(Path(FIXTURES).glob("*.[po]st")):
        with path.open("rb") as file:
            archive = reader.open_archive(file)
            position, seen = 0, 0
            threaded = 0
            while position is not None:
                page = archive.page(position, 50)
                seen += len(page.messages)
                threaded += sum(1 for message in page.messages if message.conversation_index or message.in_reply_to)
                position = page.next_position
            assert seen == archive.total, path.name
            print(f"{path.name}: {seen} items, {threaded} with thread properties")


@pytest.mark.skipif(not FIXTURES, reason="PST_FIXTURE_DIR names no directory of real archives")
def test_real_archives_give_the_conversation_the_thread_index_header_carries():
    import re

    compared = 0
    for path in sorted(Path(FIXTURES).glob("*.[po]st")):
        with path.open("rb") as file:
            archive = reader.open_archive(file)
            for position, entry, local in archive._from(0):
                message = entry.folder.get_sub_message(local)
                headers = getattr(message, "transport_headers", None) or ""
                match = re.search(r"^Thread-Index:\s*(\S+)", headers, re.MULTILINE | re.IGNORECASE)
                if not match:
                    continue
                from_header = base64.b64decode(match.group(1) + "==")[6:22]
                stored = archive.page(position, 1).messages[0].conversation_index
                assert base64.b64decode(stored)[6:22] == from_header, (path.name, position)
                compared += 1
    assert compared, "no fixture message kept a Thread-Index header"

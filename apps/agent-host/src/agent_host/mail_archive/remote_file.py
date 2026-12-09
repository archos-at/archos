from __future__ import annotations

import io
import threading
from collections import OrderedDict
from collections.abc import Iterator
from dataclasses import dataclass

from agent.common import file_service

BLOCK_SIZE = 1024 * 1024

CACHE_BLOCKS = 64

FETCH_TIMEOUT_SECONDS = 60.0


class RemoteFileError(OSError): ...


class MissingPartError(RemoteFileError): ...


@dataclass(frozen=True)
class ArchiveParts:
    organization_id: str
    parts: tuple[str, ...]
    part_size: int
    size: int

    def pieces(self, first: int, last: int) -> Iterator[tuple[str, int, int]]:
        for number in range(first // self.part_size, last // self.part_size + 1):
            start = number * self.part_size
            yield self.parts[number], max(first, start) - start, min(last, start + self.part_size - 1) - start


class RangeFile(io.RawIOBase):
    def __init__(self, archive: ArchiveParts) -> None:
        super().__init__()
        self._archive = archive
        self._size = archive.size
        self._position = 0
        self._blocks: OrderedDict[int, bytes] = OrderedDict()
        self._lock = threading.Lock()
        self.last_error: RemoteFileError | None = None

    def clear_error(self) -> None:
        self.last_error = None

    def readable(self) -> bool:
        return True

    def seekable(self) -> bool:
        return True

    def tell(self) -> int:
        return self._position

    def get_size(self) -> int:
        return self._size

    def seek(self, offset: int, whence: int = io.SEEK_SET) -> int:
        base = {io.SEEK_SET: 0, io.SEEK_CUR: self._position, io.SEEK_END: self._size}[whence]
        target = base + offset
        if target < 0:
            raise ValueError("negative seek position")
        self._position = target
        return target

    def read(self, size: int = -1) -> bytes:
        end = self._size if size < 0 else min(self._size, self._position + size)
        if self._position >= end:
            return b""
        parts = [self._slice(offset, end) for offset in _block_starts(self._position, end)]
        data = b"".join(parts)
        self._position += len(data)
        return data

    def readinto(self, buffer) -> int:  # noqa: ANN001 - the io protocol's own signature
        data = self.read(len(buffer))
        buffer[: len(data)] = data
        return len(data)

    def _slice(self, block_start: int, end: int) -> bytes:
        block = self._block(block_start)
        lo = max(self._position, block_start) - block_start
        hi = min(end, block_start + len(block)) - block_start
        return block[lo:hi]

    def _block(self, start: int) -> bytes:
        with self._lock:
            cached = self._blocks.get(start)
            if cached is not None:
                self._blocks.move_to_end(start)
                return cached
        block = self._fetch(start, min(self._size, start + BLOCK_SIZE) - 1)
        with self._lock:
            self._blocks[start] = block
            while len(self._blocks) > CACHE_BLOCKS:
                self._blocks.popitem(last=False)
        return block

    def _fetch(self, first: int, last: int) -> bytes:
        office = self._archive.organization_id
        try:
            return b"".join(
                file_service.file_range(office, part, lo, hi, timeout=FETCH_TIMEOUT_SECONDS)
                for part, lo, hi in self._archive.pieces(first, last)
            )
        except file_service.FileServiceRefusedError as error:
            missing = MissingPartError if error.no_such_file else RemoteFileError
            raise self._failed(missing(f"range {first}-{last}: {error}")) from error
        except file_service.FileServiceError as error:
            raise self._failed(RemoteFileError(f"range {first}-{last}: {error}")) from error

    def _failed(self, error: RemoteFileError) -> RemoteFileError:
        self.last_error = error
        return error


def _block_starts(start: int, end: int) -> range:
    first = start - start % BLOCK_SIZE
    return range(first, end, BLOCK_SIZE)

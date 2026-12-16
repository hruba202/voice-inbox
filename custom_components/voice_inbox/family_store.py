"""Family metadata; no HA dependency. Existing WAVs remain shared and unread."""
import json
import os
import re
import uuid
from datetime import datetime, timezone
from urllib.parse import quote

from .storage import Store, Rejected, valid_source

PROFILES = {"tata": "Táta", "monika": "Monika", "anni": "Anni", "roza": "Róza"}
RECIPIENTS = {"shared": "Společné", **PROFILES}
FILENAME = re.compile(r"[0-9]{8}T[0-9]{6}_[0-9]{6}Z_[0-9a-f]{32}\.wav")


class FamilyStore(Store):
    def _path(self, source, filename):
        if not valid_source(source) or not FILENAME.fullmatch(filename):
            raise Rejected(400, "invalid_filename")
        path = self.root / source / filename
        if any(p.is_symlink() for p in (self.root, path.parent, path, path.with_suffix(".json"))):
            raise Rejected(503, "unsafe_storage")
        return path

    def _metadata(self, path):
        meta = path.with_suffix(".json")
        if meta.is_symlink():
            raise Rejected(503, "unsafe_storage")
        if not meta.exists():
            return {"recipient": "shared", "read": False}
        try:
            with meta.open("r", encoding="utf-8") as stream:
                value = json.loads(stream.read(4097))
            if (not isinstance(value, dict) or value.get("recipient") not in RECIPIENTS
                    or type(value.get("read")) is not bool):
                raise ValueError()
            return value
        except (ValueError, OSError):
            raise Rejected(503, "message_metadata_unavailable") from None

    def _write_metadata(self, path, data):
        target = path.with_suffix(".json")
        if target.is_symlink():
            raise Rejected(503, "unsafe_storage")
        temporary = target.with_name("." + target.name + "." + uuid.uuid4().hex + ".part")
        try:
            with temporary.open("x", encoding="utf-8") as stream:
                json.dump(data, stream, ensure_ascii=False)
                stream.flush()
                os.fsync(stream.fileno())
            os.replace(temporary, target)
        finally:
            temporary.unlink(missing_ok=True)

    def _before_commit(self, path, recipient):
        self._write_metadata(path, {"recipient": recipient, "read": False})

    def catalogue(self):
        with self.lock:
            if self.root.is_symlink():
                raise Rejected(503, "unsafe_storage")
            result = []
            if not self.root.exists():
                return result
            for directory in self.root.iterdir():
                if directory.is_symlink() or not directory.is_dir() or not valid_source(directory.name):
                    continue
                for path in directory.glob("*.wav"):
                    if not FILENAME.fullmatch(path.name) or path.is_symlink() or not path.is_file():
                        continue
                    result.append({"source": directory.name, "file": path.name,
                        "time": datetime.fromtimestamp(path.stat().st_mtime, timezone.utc).isoformat(),
                        "media_content_id": f"media-source://media_source/{quote(self.media_id, safe='')}/vzkazy/{directory.name}/{path.name}",
                        **self._metadata(path)})
            return sorted(result, key=lambda item: (item["time"], item["file"]), reverse=True)

    def mark_read(self, source, filename, read):
        if type(read) is not bool:
            raise Rejected(400, "invalid_read_state")
        with self.lock:
            path = self._path(source, filename)
            if not path.is_file():
                raise Rejected(400, "unknown_message")
            data = self._metadata(path)
            data["read"] = read
            self._write_metadata(path, data)
            return {"source": source, "file": filename, **data}

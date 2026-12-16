"""Real filesystem regression tests; no HA installation required."""
import importlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from test_storage import s

f = importlib.import_module("voice_inbox_core.family_store")


class FamilyStorageTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.store = f.FamilyStore(Path(self.tmp.name)/"vzkazy")

    def save(self, recipient="shared", source="p4"):
        return self.store.save(source, b"\0\0"*160, 16000, "application/octet-stream", recipient)

    def test_all_recipients_and_old_firmware(self):
        for recipient in f.RECIPIENTS:
            saved = self.save(recipient)
            self.assertEqual(saved["recipient"], recipient)
        saved = self.save()
        self.assertEqual(saved["recipient"], "shared")
        self.assertEqual(len(self.store.catalogue()), 6)

    def test_old_wav_not_moved_or_modified(self):
        old = s.Store(self.store.root).save("p4", b"\0\0", 16000, "application/octet-stream")
        path = self.store.root/"p4"/old["file"]
        before = path.read_bytes()
        self.assertEqual(self.store.catalogue()[0]["recipient"], "shared")
        self.store.mark_read("p4", old["file"], True)
        self.assertEqual(before, path.read_bytes())

    def test_read_unread_survive_restart(self):
        item = self.save("anni")
        self.store.mark_read("p4", item["file"], True)
        restarted = f.FamilyStore(self.store.root)
        self.assertTrue(restarted.catalogue()[0]["read"])
        restarted.mark_read("p4", item["file"], False)
        self.assertFalse(self.store.catalogue()[0]["read"])

    def test_bad_recipient_creates_nothing(self):
        for recipient in ("../anni", "Anni", "", "../monika"):
            with self.assertRaises(s.Rejected): self.save(recipient)
        self.assertFalse(self.store.root.exists())

    def test_bad_read_requests(self):
        item = self.save()
        for source, name, read in (("../p4",item["file"],True), ("p4","../file.wav",True), ("p4",item["file"],"true")):
            with self.assertRaises(s.Rejected): self.store.mark_read(source,name,read)
        self.assertFalse(self.store.catalogue()[0]["read"])

    def test_metadata_failure_leaves_no_wav(self):
        with patch.object(self.store, "_write_metadata", side_effect=OSError(28,"full")):
            with self.assertRaises(s.Rejected) as caught: self.save("anni")
        self.assertEqual(caught.exception.status, 507)
        self.assertEqual(list(self.store.root.rglob("*.wav")), [])
        self.assertEqual(list(self.store.root.rglob("*.part")), [])

    def test_wav_commit_failure_cleans_metadata(self):
        original = s.os.replace
        def replace(src,dst):
            if str(dst).endswith(".wav"): raise OSError(5,"failure")
            return original(src,dst)
        with patch.object(s.os,"replace",side_effect=replace):
            with self.assertRaises(s.Rejected): self.save("roza")
        self.assertEqual(list((self.store.root/"p4").iterdir()), [])

    def test_corrupt_metadata_is_explicit_error(self):
        item = self.save("monika")
        (self.store.root/"p4"/item["file"]).with_suffix(".json").write_text("{}");
        with self.assertRaises(s.Rejected) as caught: self.store.catalogue()
        self.assertEqual(caught.exception.code,"message_metadata_unavailable")

    def test_quota_is_global_across_recipients(self):
        with patch.object(s,"MAX_FILES",1):
            self.save("anni")
            with self.assertRaises(s.Rejected) as caught: self.save("roza","pc")
        self.assertEqual(caught.exception.status,507)
        self.assertEqual(len(self.store.catalogue()),1)

    def test_sidecar_symlink_refused(self):
        item = self.save("tata")
        meta = (self.store.root/"p4"/item["file"]).with_suffix(".json")
        meta.unlink()
        target = self.store.root/"outside.json"
        target.write_text('{"recipient":"monika","read":true}')
        try: meta.symlink_to(target)
        except OSError: self.skipTest("Windows symlink privilege unavailable")
        with self.assertRaises(s.Rejected): self.store.catalogue()
        with self.assertRaises(s.Rejected): self.store.mark_read("p4",item["file"],False)

if __name__ == "__main__": unittest.main()

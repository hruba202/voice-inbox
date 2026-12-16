"""Independent contacts store validation and HTTP writes with HA doubles."""
import asyncio
from types import SimpleNamespace as NS
import unittest
from test_family_views import Request, View
from test_lifecycle_standalone import load_definitions

PROFILES = {k:k for k in ("tata", "monika", "anni", "roza")}

class Contacts(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.saved=[]
        async def save(data): self.saved.append(data)
        self.old={k:[] for k in PROFILES}
        self.runtime=NS(panel_contacts=self.old,panel_contacts_store=NS(async_save=save),family_settings_lock=asyncio.Lock())
        self.ns=dict(PROFILES=PROFILES,UploadView=View,web=NS(json_response=lambda x:x),error=lambda status,code:{"status":status,"error":code})
        load_definitions("family.py",{"validate_panel_contacts","FamilyContactsView"},self.ns)
        self.view=self.ns["FamilyContactsView"](None,self.runtime)
    async def test_admin_only(self):
        self.assertEqual((await self.view.post(Request(self.old)))["status"],401)
        self.assertEqual((await self.view.post(Request(self.old,signed_in=False)))["status"],401)
        self.assertFalse(self.saved)
    async def test_valid_contact_commits(self):
        data={**self.old,"anni":[{"label":" Kuchyň ","contact":"kitchen"}]}
        self.assertTrue((await self.view.post(Request(data,admin=True)))["saved"])
        self.assertEqual(self.runtime.panel_contacts["anni"][0]["label"],"Kuchyň")
    async def test_bad_rows_do_not_write(self):
        for rows in ([{"label":"","contact":"x"}], [{"label":"x","contact":"a\nb"}], [{"label":"x","contact":"a"}]*2, [{}]*7, "invalid"):
            self.assertEqual((await self.view.post(Request({**self.old,"anni":rows},admin=True)))["status"],400)
        self.assertFalse(self.saved)
    async def test_disk_failure_keeps_previous(self):
        async def fail(data): raise OSError("disk")
        self.runtime.panel_contacts_store.async_save=fail
        self.assertEqual((await self.view.post(Request(self.old,admin=True)))["status"],503)
        self.assertIs(self.runtime.panel_contacts,self.old)
    async def test_bounded_request(self):
        for size in (None,16385):
            r=Request(self.old,admin=True);r.content_length=size
            self.assertEqual((await self.view.post(r))["status"],413)

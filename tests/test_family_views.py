"""Execute real view methods with small HA/aiohttp doubles (not middleware)."""
import asyncio
from types import SimpleNamespace
import unittest
from test_lifecycle_standalone import load_definitions
from test_family_storage import f
from test_storage import s


class Request(dict):
    content_length = 200
    def __init__(self, body=None, admin=False, signed_in=True):
        super().__init__(hass_user=SimpleNamespace(is_admin=admin) if signed_in else None)
        self.body = body
    async def json(self): return self.body


class View:
    def __init__(self, hass, runtime): self.hass, self.runtime = hass, runtime


class FamilyViews(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.events=[]
        async def executor(fn,*args): return fn(*args)
        self.hass=SimpleNamespace(data={},async_add_executor_job=executor,
            bus=SimpleNamespace(async_fire=lambda *args:self.events.append(args)))
        self.settings={key:{"device_id":"", "contact":""} for key in f.PROFILES}
        self.saved=[]
        async def save(data): self.saved.append(data)
        self.runtime=SimpleNamespace(sources={"p4":{}}, family_settings=self.settings,
            family_settings_store=SimpleNamespace(async_save=save),family_settings_lock=asyncio.Lock(),
            store=SimpleNamespace(catalogue=lambda:[], mark_read=lambda *args:{"recipient":"anni","read":True}))
        ns=dict(UploadView=View,PROFILES=f.PROFILES,RECIPIENTS=f.RECIPIENTS,Rejected=s.Rejected,
            web=SimpleNamespace(json_response=lambda data,**kwargs:{"data":data,**kwargs}),
            error=lambda status,code:{"status":status,"error":code})
        load_definitions("family.py",{"validate_settings","FamilyView","FamilyReadView"},ns)
        self.view=ns["FamilyView"](self.hass,self.runtime)
        self.read=ns["FamilyReadView"](self.hass,self.runtime)

    async def test_settings_require_admin(self):
        self.assertEqual((await self.view.post(Request(self.settings)))["status"],401)
        self.assertFalse(self.saved)
        self.assertTrue((await self.view.post(Request(self.settings,admin=True)))["data"]["saved"])

    async def test_unknown_and_duplicate_profiles_rejected(self):
        self.assertEqual((await self.view.post(Request({},admin=True)))["status"],400)
        self.settings["anni"]["device_id"]="same"
        self.settings["roza"]["device_id"]="same"
        self.assertEqual((await self.view.post(Request(self.settings,admin=True)))["status"],400)

    async def test_no_settings_change_on_disk_failure(self):
        async def fail(data): raise OSError("disk")
        self.runtime.family_settings_store.async_save=fail
        self.assertEqual((await self.view.post(Request(self.settings,admin=True)))["status"],503)
        self.assertIs(self.runtime.family_settings,self.settings)

    async def test_catalogue_requires_login(self):
        self.assertEqual((await self.view.get(Request(signed_in=False)))["status"],401)
        result=await self.view.get(Request())
        self.assertEqual(result["data"]["profiles"],f.PROFILES)

    async def test_read_requires_login_and_known_source(self):
        data={"source":"p4","file":"test.wav","read":True}
        self.assertEqual((await self.read.post(Request(data,signed_in=False)))["status"],401)
        self.assertEqual((await self.read.post(Request({**data,"source":"other"})))["status"],400)
        self.assertFalse(self.events)
        await self.read.post(Request(data))
        self.assertEqual(self.events[0][0],"voice_inbox_message_updated")

    async def test_read_disk_failure_no_event(self):
        def fail(*args): raise OSError(28,"disk")
        self.runtime.store.mark_read=fail
        result=await self.read.post(Request({"source":"p4","file":"test.wav","read":True}))
        self.assertEqual(result["status"],507)
        self.assertFalse(self.events)

    async def test_bounded_json(self):
        req=Request(self.settings,admin=True); req.content_length=10000
        self.assertEqual((await self.view.post(req))["status"],413)
        self.assertEqual((await self.read.post(req))["status"],413)

if __name__ == "__main__": unittest.main()

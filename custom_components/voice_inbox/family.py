"""Authenticated family catalogue and admin-only phone mapping."""
import asyncio
import json

from aiohttp import web
from homeassistant.components import frontend, panel_custom
from homeassistant.helpers.storage import Store as HAStore

from .http import UploadView, error
from .family_store import PROFILES, RECIPIENTS
from .storage import Rejected


def validate_settings(data):
    if not isinstance(data, dict) or set(data) != set(PROFILES):
        raise ValueError("invalid_profiles")
    clean = {}
    for key, row in data.items():
        if not isinstance(row, dict) or set(row) != {"device_id", "contact"}:
            raise ValueError("invalid_profile")
        if any(not isinstance(v, str) or len(v) > 128 or any(ord(c) < 32 for c in v) for v in row.values()):
            raise ValueError("invalid_phone")
        clean[key] = {k: v.strip() for k, v in row.items()}
    ids = [row["device_id"] for row in clean.values() if row["device_id"]]
    contacts = [row["contact"] for row in clean.values() if row["contact"]]
    if len(set(ids)) != len(ids) or len(set(contacts)) != len(contacts):
        raise ValueError("duplicate_phone")
    return clean


def validate_panel_contacts(data):
    """Optional quick-dial contacts; separate storage leaves old mappings intact."""
    if not isinstance(data, dict) or set(data) != set(PROFILES):
        raise ValueError("invalid_profiles")
    result = {}
    for profile, rows in data.items():
        if not isinstance(rows, list) or len(rows) > 6:
            raise ValueError("invalid_contacts")
        result[profile] = []
        seen = set()
        for row in rows:
            if not isinstance(row, dict) or set(row) != {"label", "contact"}:
                raise ValueError("invalid_contact")
            if any(not isinstance(v, str) or not v.strip() or len(v) > 128
                   or any(ord(c) < 32 for c in v) for v in row.values()):
                raise ValueError("invalid_contact")
            clean = {k: v.strip() for k, v in row.items()}
            if clean["contact"] in seen:
                raise ValueError("duplicate_contact")
            seen.add(clean["contact"])
            result[profile].append(clean)
    return result


class FamilyView(UploadView):
    url = "/api/voice_inbox/browser/family"
    name = "api:voice_inbox:family"
    requires_auth = True

    async def get(self, request):
        if not request.get("hass_user"):
            return error(401, "authentication_required")
        try:
            messages = await self.hass.async_add_executor_job(self.runtime.store.catalogue)
            # Same authorization boundary as the existing browser audio endpoint.
            messages = [m for m in messages if m["source"] in self.runtime.sources]
            # Module discovery belongs to the authenticated frontend resource API.
            module_url = None
            return web.json_response({"profiles": PROFILES, "recipients": RECIPIENTS,
                "settings": self.runtime.family_settings, "messages": messages,
                "panel_contacts": getattr(self.runtime, "panel_contacts", {}),
                "module_url": module_url}, headers={"Cache-Control": "no-store"})
        except Rejected as exc:
            return error(exc.status, exc.code)
        except OSError:
            return error(503, "storage_unavailable")

    async def post(self, request):
        user = request.get("hass_user")
        if not user or not user.is_admin:
            return error(401, "administrator_required")
        if request.content_length is None or request.content_length > 4096:
            return error(413, "body_too_large")
        try:
            data = validate_settings(await request.json())
            async with self.runtime.family_settings_lock:
                await self.runtime.family_settings_store.async_save(data)
                self.runtime.family_settings = data
            return web.json_response({"saved": True})
        except (ValueError, TypeError):
            return error(400, "invalid_family_settings")
        except OSError:
            return error(503, "storage_unavailable")


class FamilyReadView(UploadView):
    url = "/api/voice_inbox/browser/read"
    name = "api:voice_inbox:family_read"
    requires_auth = True

    async def post(self, request):
        if not request.get("hass_user"):
            return error(401, "authentication_required")
        if request.content_length is None or request.content_length > 2048:
            return error(413, "body_too_large")
        try:
            data = await request.json()
            if not isinstance(data, dict) or data.get("source") not in self.runtime.sources:
                return error(400, "unknown_source")
            if not isinstance(data.get("file"), str):
                return error(400, "invalid_filename")
            result = await self.hass.async_add_executor_job(self.runtime.store.mark_read,
                data["source"], data["file"], data.get("read"))
            self.hass.bus.async_fire("voice_inbox_message_updated", result)
            return web.json_response(result)
        except Rejected as exc:
            return error(exc.status, exc.code)
        except (ValueError, TypeError):
            return error(400, "invalid_request")
        except OSError as exc:
            return error(507 if exc.errno in (28, 122) else 503, "storage_unavailable")


class FamilyContactsView(UploadView):
    url = "/api/voice_inbox/browser/panel_contacts"
    name = "api:voice_inbox:panel_contacts"
    requires_auth = True

    async def post(self, request):
        user = request.get("hass_user")
        if not user or not user.is_admin:
            return error(401, "administrator_required")
        if request.content_length is None or request.content_length > 16384:
            return error(413, "body_too_large")
        try:
            data = validate_panel_contacts(await request.json())
            async with self.runtime.family_settings_lock:
                await self.runtime.panel_contacts_store.async_save(data)
                self.runtime.panel_contacts = data
            return web.json_response({"saved": True})
        except (ValueError, TypeError):
            return error(400, "invalid_panel_contacts")
        except OSError:
            return error(503, "storage_unavailable")


async def register_family(hass, runtime):
    # Caller holds browser_lock. Load once; routes survive config-entry reloads.
    if not hasattr(runtime, "family_settings_store"):
        settings_store = HAStore(hass, 1, "voice_inbox.family")
        settings = await settings_store.async_load()
        if settings is None:
            settings = {key: {"device_id": "", "contact": ""} for key in PROFILES}
        settings = validate_settings(settings)
        runtime.family_settings_store = settings_store
        runtime.family_settings = settings
        runtime.family_settings_lock = asyncio.Lock()
        hass.http.register_view(FamilyView(hass, runtime))
        hass.http.register_view(FamilyReadView(hass, runtime))
    if not hasattr(runtime, "panel_contacts_store"):
        contacts_store = HAStore(hass, 1, "voice_inbox.panel_contacts")
        contacts = await contacts_store.async_load()
        contacts = validate_panel_contacts(contacts if contacts is not None else {key: [] for key in PROFILES})
        runtime.panel_contacts = contacts
        runtime.panel_contacts_store = contacts_store
        hass.http.register_view(FamilyContactsView(hass, runtime))
    for key, label in PROFILES.items():
        path = "voice-inbox-" + key
        if not frontend.async_panel_exists(hass, path):
            await panel_custom.async_register_panel(hass, frontend_url_path=path,
                webcomponent_name="voice-inbox-family-panel", sidebar_title=label + " – vzkazy",
                sidebar_icon="mdi:account-voice", module_url="/voice_inbox_static/family.js?v=0.4.3",
                config={"profile": key}, require_admin=False)


def remove_family(hass):
    for key in PROFILES:
        frontend.async_remove_panel(hass, "voice-inbox-" + key)

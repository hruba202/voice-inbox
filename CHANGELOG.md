# Voice Inbox 0.4.3

Přidává rodinné panely s hlasovými vzkazy a voláním přes již existující účty VoIP Stacku. Opravuje rozpoznání nových SIP účtů, kvůli kterému panel hlásil, že chybí telefon `endpoint_kind=browser`.

- Přehled vzkazů, přehrávání a označení poslechnutí.
- Přiřazení existujících telefonů rodinným profilům a další kontakty panelů.
- Tlačítko Yoga s informací o přítomnosti v obýváku.
- Podpora staršího typu browser i nového sip_account; načtení registrované VoIP karty se správnou verzí.
- Zachované upload zdroje, klíče, záznamy a původní nahrávání. Samostatný záznamník nevyžaduje VoIP.

Před aktualizací udělejte zálohu. Aktualizujte přes Marketplace/HACS, restartujte Home Assistant a obnovte stránky. Integraci ani účty neodstraňujte. Pokud migrace VoIP změnila ID zařízení, v nastavení panelu znovu vyberte existující účet.

Volání vyžaduje samostatně nainstalovaný VoIP Stack. Kompatibilita byla lokálně ověřována proti dev commitu `77cfcb52834b5d4b530ee69be742163e208e5528` (2026.12.1-dev); skutečné hovory na této kombinaci ještě vyžadují provozní test. Filtrace kontaktů v panelu není náhradou serverových oprávnění. Obsah a přístup ke vzkazům zachovávají stávající model integrace.

---

# Changelog

## 0.3.2 — Marketplace packaging candidate

- Add HACS metadata, documentation and issue links, code owner, English config-form translation, brand icon, validation workflows and publishing instructions.
- Preserve 0.3.1 runtime code, upload API, storage, configuration and entity identities.
- No firmware changes, migration, automatic deletion or deployment.

## 0.3.1

- Serialize shared HTTP/panel registration for multiple sources.
- Give the shared coordinator an independent lifecycle.

## 0.3.0

- Add an authenticated administrator browser recorder and playback panel.

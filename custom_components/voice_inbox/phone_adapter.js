/* Compatibility boundary with the installed VoIP card. No SIP/audio fork.
 * Supports legacy softphone hooks and the 2026.12 SIP account hooks.
 * Source snapshot and local checks are recorded alongside this release.
 * Private hooks are guarded; incompatible versions disable calls, not recording.
 */
export function allowedProfiles(profile) {
  return ["tata", "monika", "anni", "roza"].filter(key =>
    key !== profile && !( ["anni", "roza"].includes(profile) && key === "monika"));
}

export function contactChoices(profile, settings, extras = []) {
  const labels = {tata:"Táta", monika:"Monika", anni:"Anni", roza:"Róza"};
  const child = ["anni", "roza"].includes(profile);
  const blocked = new Set([settings[profile]?.contact, ...(child ? [settings.monika?.contact, "Monika"] : [])].filter(Boolean));
  const rows = allowedProfiles(profile).map(key=>({label:labels[key], contact:settings[key]?.contact || "", profile:key}));
  const seen = new Set();
  return [...rows, ...extras].filter(row=>{
    if (!row.contact || blocked.has(row.contact) || (child && row.label?.toLowerCase()==="monika") || seen.has(row.contact)) return false;
    seen.add(row.contact); return true;
  });
}

export function restrictPhone(card, allowedContacts, blockedDeviceIds = []) {
  const modern = ["_accountTargets", "_getAccountTargetDevice", "_setAccountTarget"]
    .every(key => typeof card[key] === "function");
  if (modern) {
    const targets = card._accountTargets.bind(card);
    const allowed = new Set(allowedContacts.filter(Boolean));
    card._accountTargets = () => targets().filter(item => allowed.has(item.name) && !blockedDeviceIds.includes(item.device_id));
    card._softphoneTargets = () => card._accountTargets();
    card._getSoftphoneTargetDevice = () => card._getAccountTargetDevice();
    card._setSoftphoneTarget = id => {
      const matches = card._accountTargets().filter(item => item.device_id === id);
      if (matches.length !== 1) throw new Error("Kontakt není jednoznačný.");
      card._setAccountTarget(matches[0].name);
    };
  }
  const hooks = ["_softphoneTargets", "_startCall", "_toggleKeypad", "_getSoftphoneTargetDevice"];
  if (hooks.some(key => typeof card[key] !== "function"))
    throw new Error("Tato verze VoIP karty není kompatibilní s rodinným filtrem. Volání nebylo zapnuto.");
  const targets = card._softphoneTargets.bind(card), start = card._startCall.bind(card);
  const allowed = new Set(allowedContacts.filter(Boolean));
  card._softphoneTargets = () => targets().filter(item => allowed.has(item.name) && !blockedDeviceIds.includes(item.device_id));
  card._toggleKeypad = () => {}; // No manual dialling in the family UI.
  card._startCall = async (destination = "", options = {}) => {
    if (destination) throw new Error("Vyber povolený kontakt v rodinném panelu.");
    card._softphoneKeypadOpen = false;
    card._softphoneManualTarget = "";
    if (modern) {
      card._accountKeypadOpen = false;
      card._accountManualTarget = "";
      if (card._transferDraft) throw new Error("Nejprve dokonči nebo zruš přepojení hovoru.");
    }
    if (!allowed.has(card._getSoftphoneTargetDevice()?.name)) return;
    return start("", options);
  };
  return card;
}

export async function dialContact(card, name) {
  if (!phoneIdle(card)) throw new Error("Telefon ještě není připravený nebo právě probíhá hovor.");
  if (typeof card._setSoftphoneTarget !== "function") throw new Error("Tato VoIP karta nepodporuje přímé volání z dlaždice.");
  const targets = card._softphoneTargets().filter(t=>t.name===name);
  if (targets.length !== 1 || !targets[0].device_id) throw new Error("Kontakt není jednoznačný nebo dostupný. Ověř telefonní kartu.");
  card._setSoftphoneTarget(targets[0].device_id);
  const selected = card._getSoftphoneTargetDevice();
  if (selected?.name !== name || selected?.device_id !== targets[0].device_id) throw new Error("Výběr kontaktu nebyl potvrzen. Hovor nebyl zahájen.");
  return card._startCall();
}

export function phoneIdle(card) {
  // Unknown is not idle: never tear down a possibly live browser call.
  const snapshot = typeof card?._accountTargets === "function" ? card._accountSnapshot : card?._softphoneSnapshot;
  return snapshot?.state === "idle" && !card._starting && !card._stopping;
}

export function phoneMode(card) {
  return typeof card._accountTargets === "function" ? "sip_account" : "ha_softphone";
}

export function discoverPhones(devices, entries, entities, states) {
  const owners = new Set(entries.filter(e => e.domain === "voip_stack").map(e => e.entry_id));
  const ids = new Set(entities.filter(e => !e.disabled_by && e.platform === "voip_stack" &&
    e.entity_id?.startsWith("sensor.") &&
    ["browser", "sip_account"].includes(states[e.entity_id]?.attributes?.endpoint_kind)).map(e => e.device_id));
  return devices.filter(d => ids.has(d.id) && d.config_entries?.some(id => owners.has(id)));
}

export async function resolveVoipModule(hass, fallback) {
  let items;
  try { items = await hass.callWS({type:"lovelace/resources"}); }
  catch (error) { if (fallback) return fallback; throw error; }
  const urls = [...new Set((Array.isArray(items) ? items : items?.resources || [])
    .filter(r => r.type === "module" && typeof r.url === "string" &&
      r.url.split("?")[0] === "/voip-stack/voip-stack-card.js").map(r => r.url))];
  if (urls.length !== 1) throw new Error("VoIP karta není jednoznačně registrovaná mezi prostředky dashboardu. Ověř původní VoIP kartu.");
  return urls[0];
}

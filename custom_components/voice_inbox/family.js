import {VoiceInboxPanel} from "./recorder.js?v=0.4.3";
import {allowedProfiles, restrictPhone, phoneIdle, contactChoices, dialContact, discoverPhones, phoneMode, resolveVoipModule} from "./phone_adapter.js?v=0.4.3";
import {arrangeFamily} from "./family_ui.js?v=0.4.3";


// Room occupancy is advisory; unavailable is never treated as empty.
function livingRoomPresence(states = {}) {
  const values = ["binary_sensor.radar5g_presence", "binary_sensor.pl_radar_target"]
    .map(id => states[id]?.state);
  if (values.includes("on")) return "occupied";
  if (values.every(value => value === "off")) return "empty";
  return "unknown";
}

const names = {tata:"Táta", monika:"Monika", anni:"Anni", roza:"Róza"};
const option = (value, label) => { const node = document.createElement("option"); node.value=value; node.textContent=label; return node; };

class FamilyPanel extends VoiceInboxPanel {
  set panel(value) {
    const old=this._panel?.config?.profile, next=value?.config?.profile;
    if(this.familyReady && old && next && old!==next) {
      if(this.busy || (this.phone && !phoneIdle(this.phone))) {
        this.message("Nejprve ukonči nahrávání nebo hovor, potom přepni osobní panel."); return;
      }
      this.cancel(); this.el.audio.pause(); this.phone?.remove(); this.phone=null;
      this.shadowRoot.replaceChildren(); this.el=null; this.familyReady=false; this.mappingReady=false; this.contactsKey=null;
    }
    this._panel=value; this.initialize();
  }
  get profile() { return this._panel?.config?.profile || location.pathname.split("/")[1]?.replace("voice-inbox-", ""); }
  set hass(value) {
    this._hass=value; this.initialize();
    if (this.phone) this.phone.hass=value;
    this.renderContacts();
  }
  connectedCallback() {
    super.connectedCallback();
    clearInterval(this.familyTimer);
    this.familyTimer=setInterval(()=>this.refreshCatalogue(),15000);
    clearInterval(this.phoneTimer);
    this.phoneTimer=setInterval(()=>this.renderContacts(),1000);
  }
  disconnectedCallback() {
    clearInterval(this.familyTimer);
    clearInterval(this.phoneTimer);
    this.el?.audio.pause();
    super.disconnectedCallback();
  }
  async refreshCatalogue() {
    if(!this.familyReady || this.busy || this.catalogueLoading) return;
    this.catalogueLoading=true;
    try {
      const state=await (await this.request("/api/voice_inbox/browser/family")).json();
      if(this.isConnected) { this.family=state; this.renderMessages(); this.renderContacts(); }
    } catch(e) { this.message("Obnovení seznamu vzkazů: "+e.message); }
    finally { this.catalogueLoading=false; }
  }
  initialize() {
    if (!names[this.profile]) return;
    super.initialize();
    if (!this.el || this.familyReady) return;
    this.familyReady=true;
    this.shadowRoot.querySelector("h1").textContent=names[this.profile]+" – vzkazy a volání";
    const label=document.createElement("label"); label.textContent="Komu nechat vzkaz";
    const recipient=document.createElement("select"); recipient.id="recipient";
    recipient.replaceChildren(...Object.entries(names).map(([id,name])=>option(id,name)));
    recipient.value=Object.keys(names).find(id=>id!==this.profile);
    this.el.source.after(label,recipient); this.el.recipient=recipient;
    const main=this.shadowRoot.querySelector("main");
    const section=document.createElement("section");
    section.innerHTML=`<h2>Moje schránka</h2><label>Schránka</label><select id="mailbox"></select><p id="unread"></p><div id="messages"></div>
      <p><small>Rodinné schránky jsou sdílené. Přečteno se označí až po doposlouchání nebo ručně.</small></p>`;
    main.append(section);
    const calls=document.createElement("section");
    calls.innerHTML=`<h2>Volání</h2><p id="callInfo"></p><button id="phoneToggle">Zapnout telefon</button><div id="phone"></div>
      <p><small>Při zapnutém telefonu je nahrávání i přehrávání vzkazů vypnuté. Pro vzkazy nejprve ukonči hovor a vypni telefon. Panel nech otevřený, aby přijímal hovory.</small></p>
      <details id="settings"><summary>Nastavení telefonů (správce)</summary><p>Pro každého vyber jeho existující HA telefon. Kontakt musí přesně odpovídat názvu v telefonním seznamu VoIP, nikoli názvu entity.</p><div id="mapping"></div><button id="saveSettings">Uložit telefony</button></details>`;
    main.append(calls);
    for (const node of main.querySelectorAll("[id]")) this.el[node.id]=node;
    this.el.mailbox.replaceChildren(...Object.entries({ ...names,shared:"Společné (včetně původních vzkazů)"}).map(([id,name])=>option(id,name)));
    this.el.mailbox.value=this.profile;
    this.el.mailbox.onchange=()=>this.renderMessages();
    this.el.phoneToggle.onclick=()=>this.togglePhone().catch(e=>this.message(e.message));
    this.el.saveSettings.onclick=()=>this.saveSettings().catch(e=>this.message(e.message));
    this.el.settings.hidden=!this._hass.user?.is_admin;
    this.el.audio.onended=()=> { if(this.playingItem) this.mark(this.playingItem,true); };
    this.el.audio.onplay=()=> { if(this.phone || this.busy) this.el.audio.pause(); };
    arrangeFamily(this,names);
    this.controls();
  }
  async refresh(initial=false) {
    await super.refresh(initial);
    try {
      this.family=await (await this.request("/api/voice_inbox/browser/family")).json();
      if (!this.isConnected || !this.familyReady) return;
      this.renderMessages();
      this.el.callInfo.textContent="Zapni telefon pro příjem hovorů a přímé volání z tlačítek.";
      if (!this.mappingReady && this._hass.user?.is_admin) await this.buildSettings();
      this.renderContacts();
    } catch(e) { this.message("Rodinné schránky: "+e.message); }
  }
  renderMessages() {
    if(!this.family || !this.el.mailbox) return;
    const items=this.family.messages.filter(m=>m.recipient===this.el.mailbox.value);
    this.el.unread.textContent=`${items.filter(m=>!m.read).length} nepřečtených / ${items.length} celkem`;
    this.el.messages.replaceChildren();
    if(!items.length) {
      const empty=document.createElement("p");empty.className="family-empty";empty.textContent="Zatím tu nemáš žádný vzkaz.";this.el.messages.append(empty);
    }
    for(const item of items) {
      const row=document.createElement("div"), text=document.createElement("div");row.className="family-message";text.className="family-message-info";
      const caption=document.createElement("span"),meta=document.createElement("small");
      caption.textContent=`${item.read ? "✓ Poslechnuto" : "● Nový vzkaz"} · ${new Date(item.time).toLocaleString()}`;
      meta.textContent=`Zdroj: ${item.source}${Number.isFinite(item.duration) ? " · "+Math.round(item.duration)+" s" : ""}`;text.append(caption,meta);
      const play=document.createElement("button"); play.textContent="Přehrát"; play.disabled=!!this.phone || !!this.busy;
      play.onclick=async()=>{ try { if(this.phone||this.busy)return; await this.showLatest(item); if(this.phone||this.busy||!this.isConnected)return; await this.el.audio.play(); } catch(e) { this.message(e.message); } };
      const read=document.createElement("button"); read.textContent=item.read ? "Nepřečteno" : "Označit přečtené";
      read.className="family-read";
      read.onclick=()=>this.mark(item,!item.read);
      const actions=document.createElement("details"),more=document.createElement("summary");more.textContent="Stav";actions.append(more,read);
      row.append(play,text,actions); this.el.messages.append(row);
    }
  }
  async mark(item,read) {
    try {
      await this.request("/api/voice_inbox/browser/read",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({source:item.source,file:item.file,read})});
      const found=this.family?.messages.find(m=>m.source===item.source && m.file===item.file);
      if(found) found.read=read;
      this.renderMessages();
    } catch(e) { this.message("Stav přečtení nebyl uložen: "+e.message); }
  }
  async showLatest(item) {
    if (this.phone) return;
    const request=this.familyPlayRequest=(this.familyPlayRequest||0)+1;
    this.playingItem=null;
    await super.showLatest(item);
    if(request===this.familyPlayRequest) this.playingItem=item || null;
  }
  controls() {
    super.controls();
    if (!this.el?.recipient) return;
    this.el.recipient.disabled=!!this.busy;
    this.el.start.disabled=!!this.phone || !!this.busy || !this.el.source.value;
    if(this.el.phoneToggle) this.el.phoneToggle.disabled=!!this.busy;
    this.renderMessages();
    this.renderContacts();
  }
  async start() {
    if(this.phone) { this.message("Nejprve vypni telefon v části Volání."); return; }
    this.el.audio.pause();
    this.recordRecipient=this.el.recipient.value;
    this.el.timer.textContent="0:00 / 1:00";
    return super.start();
  }
  choices() {
    return this.family ? contactChoices(this.profile,this.family.settings,[{label:"Yoga panel",contact:"TouchKio Yoga-panel"}, ...(this.family.panel_contacts?.[this.profile] || [])]) : [];
  }
  renderContacts() {
    if(!this.el?.contactTiles || !this.family) return;
    const choices=this.choices(), targets=this.phone?._softphoneTargets?.() || [];
    const rows=choices.map(row=>{
      const matches=targets.filter(t=>t.name===row.contact);
      return {...row, roomPresence: row.contact === "TouchKio Yoga-panel" ? livingRoomPresence(this._hass?.states) : null, ready:!!this.phone && phoneIdle(this.phone) && matches.length===1 && !!matches[0].device_id && !this.busy};
    });
    const key=JSON.stringify(rows);
    if(this.contactsKey===key)return;this.contactsKey=key;
    this.el.contactTiles.replaceChildren();
    if(!rows.length){const p=document.createElement("p");p.textContent="Správce zatím nepřiřadil kontakty pro volání.";this.el.contactTiles.append(p);return;}
    for(const row of rows){
      const b=document.createElement("button");b.type="button";b.className="family-contact";b.disabled=!row.ready;
      const icon=document.createElement("span");icon.className="phone-mark";icon.textContent="☎";icon.setAttribute("aria-hidden","true");
      const label=document.createElement("strong");label.textContent=row.label;
      const status=document.createElement("small");status.textContent=!this.phone?"Nejprve zapni telefon":row.ready?"Zavolat":!phoneIdle(this.phone)?"Telefon není v klidu":"Kontakt není dostupný";
      b.append(icon,label);
      if(row.roomPresence) {
        const room=document.createElement("small");room.textContent="obývák";
        const presence=document.createElement("small");
        presence.textContent={occupied:"Někdo je v pokoji",empty:"Nikdo není v pokoji",unknown:"Přítomnost neznámá"}[row.roomPresence];
        b.append(room,presence);
        b.dataset.roomPresence=row.roomPresence;
        if(row.roomPresence==="empty") {b.style.filter="saturate(.25)";b.style.opacity=".72";}
      }
      b.append(status);b.setAttribute("aria-label",`Zavolat: ${row.label}`);
      b.onclick=async()=>{try{if(this.busy||!this.phone)return;await dialContact(this.phone,row.contact);this.renderContacts();}catch(e){this.message(e.message);}};
      this.el.contactTiles.append(b);
    }
  }
  async buildSettings() {
    const devices=await this._hass.callWS({type:"config/device_registry/list"});
    const entries=await this._hass.callWS({type:"config_entries/get"});
    const entities=await this._hass.callWS({type:"config/entity_registry/list"});
    const phones=discoverPhones(devices,entries,entities,this._hass.states);
    if(!phones.length) throw new Error("Nenalezen účet VoIP. Ověř povolené senzory stavu již vytvořených telefonů a obnov stránku.");
    const parsed=JSON.parse(this._hass.states["sensor.voip_phonebook"]?.attributes?.roster_json || "[]");
    const roster=Array.isArray(parsed) ? parsed : parsed.contacts || [];
    const contactNames=[...new Set(roster.filter(e=>e && e.enabled!==false).map(e=>String(e.name||e.id||"").trim()).filter(Boolean))];
    this.mapping={};
    for(const [key,name] of Object.entries(names)) {
      const label=document.createElement("p"); label.textContent=name;
      const select=document.createElement("select"); select.replaceChildren(option("","Nepřiřazeno"),...phones.map(d=>option(d.id,d.name_by_user||d.name||d.id)));
      select.value=this.family.settings[key].device_id;
      const contact=document.createElement("select"); contact.replaceChildren(option("","Kontakt pro příjem hovoru"),...contactNames.map(n=>option(n,n))); contact.value=this.family.settings[key].contact;
      this.el.mapping.append(label,select,contact); this.mapping[key]={select,contact};
    }
    this.mappingReady=true;
    this.buildPanelContacts(contactNames);
  }
  buildPanelContacts(contactNames) {
    const details=document.createElement("details"), summary=document.createElement("summary");summary.textContent="Přímé volání na další panely (správce)";details.append(summary);
    const help=document.createElement("p");help.textContent="Vyber existující kontakt VoIP a vlastní popisek, například Kuchyň. Až 6 dalších kontaktů pro každý profil. Žádné telefony se tím nepřiřazují ani nepřesouvají.";details.append(help);
    this.extraRows={};
    for(const [profile,label] of Object.entries(names)){
      const heading=document.createElement("h3");heading.textContent=label;details.append(heading);const list=document.createElement("div");details.append(list);this.extraRows[profile]=[];
      const addRow=(row={})=>{
        if(this.extraRows[profile].length>=6)return;
        const wrapper=document.createElement("div");wrapper.className="family-extra-row";
        const input=document.createElement("input");input.placeholder="Název tlačítka";input.maxLength=128;input.value=row.label||"";input.setAttribute("aria-label",`${label}: název tlačítka`);
        const select=document.createElement("select");select.setAttribute("aria-label",`${label}: kontakt VoIP`);select.replaceChildren(option("","Vyber kontakt"),...contactNames.map(n=>option(n,n)));select.value=row.contact||"";
        const remove=document.createElement("button");remove.textContent="Odebrat";remove.type="button";
        const entry={input,select};this.extraRows[profile].push(entry);remove.onclick=()=>{wrapper.remove();this.extraRows[profile]=this.extraRows[profile].filter(x=>x!==entry);};wrapper.append(input,select,remove);list.append(wrapper);
      };
      for(const row of this.family.panel_contacts?.[profile]||[])addRow(row);
      const add=document.createElement("button");add.type="button";add.textContent="Přidat tlačítko";add.onclick=()=>addRow();details.append(add);
    }
    const save=document.createElement("button");save.textContent="Uložit přímé kontakty";save.type="button";save.onclick=async()=>{
      try{
        if(this.phone||this.busy)throw new Error("Před změnou kontaktů vypni telefon a ukonči nahrávání.");
        const data=Object.fromEntries(Object.entries(this.extraRows).map(([k,rows])=>[k,rows.map(r=>({label:r.input.value.trim(),contact:r.select.value}))]));
        if(Object.values(data).some(rows=>rows.some(r=>!r.label||!r.contact)))throw new Error("Doplň název a kontakt každého tlačítka, nebo prázdný řádek odeber.");
        await this.request("/api/voice_inbox/browser/panel_contacts",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
        this.family.panel_contacts=data;this.renderContacts();this.message("Přímé kontakty uloženy.");
      }catch(e){this.message(e.message);}
    };details.append(save);this.el.adminSection.append(details);
  }
  async saveSettings() {
    if(this.phone) throw new Error("Před změnou nastavení vypni telefon.");
    if(!this.mappingReady) throw new Error("Seznam telefonů ještě není načtený.");
    const settings=Object.fromEntries(Object.entries(this.mapping).map(([k,v])=>[k,{device_id:v.select.value,contact:v.contact.value}]));
    await this.request("/api/voice_inbox/browser/family",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(settings)});
    this.family.settings=settings; this.renderContacts(); this.message("Přiřazení telefonů uloženo.");
  }
  async togglePhone() {
    if(this.busy) return;
    if(this.phone) {
      if(!phoneIdle(this.phone)) throw new Error("Nejprve ukonči hovor. Pokud stav telefonu není známý, ověř spojení s VoIP.");
      this.phone.remove(); this.phone=null; this.el.phoneToggle.textContent="Zapnout telefon"; this.controls(); return;
    }
    if(this.phoneLoading) return;
    this.phoneLoading=true;
    try {
      if(!this.family) throw new Error("Nejdřív obnov schránku.");
      const device=this.family.settings[this.profile].device_id;
      if(!device) throw new Error("Správce musí nejprve přiřadit tomuto panelu HA telefon.");
      if(!customElements.get("voip-stack-card")) {
        await import(await resolveVoipModule(this._hass,this.family.module_url));
      }
      if(!this.isConnected || this.busy) return;
      const blocked=[this.family.settings[this.profile]?.device_id,...(["anni","roza"].includes(this.profile)?[this.family.settings.monika?.device_id]:[])].filter(Boolean);
      const card=restrictPhone(document.createElement("voip-stack-card"),this.choices().map(row=>row.contact),blocked);
      card.setConfig({type:"custom:voip-stack-card",mode:phoneMode(card),device_id:device});
      card.hass=this._hass;
      this.el.audio.pause(); this.phone=card; this.el.phone.replaceChildren(card);
      this.el.phoneToggle.textContent="Vypnout telefon a používat vzkazy";
      this.controls();
    } finally { this.phoneLoading=false; }
  }
}
if(!customElements.get("voice-inbox-family-panel")) customElements.define("voice-inbox-family-panel",FamilyPanel);

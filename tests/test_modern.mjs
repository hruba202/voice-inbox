import assert from 'node:assert/strict';
import {discoverPhones,restrictPhone,phoneMode,phoneIdle,dialContact,resolveVoipModule} from '../custom_components/voice_inbox/phone_adapter.js';
const entries=[{domain:'voip_stack',entry_id:'voip'}];
const devices=['old','new','foreign','disabled'].map(id=>({id,config_entries:[id==='foreign'?'other':'voip']}));
const entities=devices.map(d=>({entity_id:`sensor.${d.id}`,device_id:d.id,platform:'voip_stack',disabled_by:d.id==='disabled'?'user':null}));
const states=Object.fromEntries(devices.map(d=>[`sensor.${d.id}`,{state:'offline',attributes:{endpoint_kind:d.id==='old'?'browser':'sip_account'}}]));
assert.deepEqual(discoverPhones(devices,entries,entities,states).map(d=>d.id),['old','new']);
assert.deepEqual(discoverPhones(devices,entries,entities,{}),[]);
assert.deepEqual(discoverPhones(devices,entries,entities.map(e=>({...e,platform:'other'})),states),[]);
let calls=[];
const card={_accountSnapshot:{state:'idle'},_accountTargets:()=>[{device_id:'dad',name:'Dad'},{device_id:'mom',name:'Mom'}],
  _getAccountTargetDevice(){return this._accountTargets().find(t=>t.name===this.target)},
  _setAccountTarget(name){this.target=name},_toggleKeypad(){},async _startCall(...args){calls.push(args)}};
restrictPhone(card,['Dad','Mom'],['mom']);
assert.equal(phoneMode(card),'sip_account');
assert.deepEqual(card._accountTargets().map(t=>t.name),['Dad']);
await dialContact(card,'Dad'); assert.equal(calls.length,1);
card._accountKeypadOpen=true;card._accountManualTarget='Mom';
await card._startCall('',{sendVideo:false});assert.deepEqual(calls[1],['',{sendVideo:false}]);
assert.equal(card._accountManualTarget,'');assert.equal(card._accountKeypadOpen,false);
await assert.rejects(()=>card._startCall('*97'));await assert.rejects(()=>dialContact(card,'Mom'));
card._accountSnapshot={state:'in_call'};assert.equal(phoneIdle(card),false);
await assert.rejects(()=>dialContact(card,'Dad'));assert.equal(calls.length,2);
card._accountSnapshot=null;assert.equal(phoneIdle(card),false);
assert.equal(await resolveVoipModule({callWS:async()=>[{type:'module',url:'/voip-stack/voip-stack-card.js?v=2026.12.0'}]},null),'/voip-stack/voip-stack-card.js?v=2026.12.0');
await assert.rejects(()=>resolveVoipModule({callWS:async()=>[]},null));
await assert.rejects(()=>resolveVoipModule({callWS:async()=>[{type:'module',url:'/voip-stack/voip-stack-card.js?v=1'},{type:'module',url:'/voip-stack/voip-stack-card.js?v=2'}]},null));
console.log('PASS modern discovery, exact target, filtering, options, busy guard, resource version and ambiguity');

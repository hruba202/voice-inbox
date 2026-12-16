import assert from 'node:assert/strict';
import {allowedProfiles, restrictPhone, phoneIdle} from '../custom_components/voice_inbox/phone_adapter.js';
assert.deepEqual(allowedProfiles('tata'),['monika','anni','roza']);
assert.deepEqual(allowedProfiles('monika'),['tata','anni','roza']);
assert.deepEqual(allowedProfiles('anni'),['tata','roza']);
assert.deepEqual(allowedProfiles('roza'),['tata','anni']);
let calls=0;
const card={
  _softphoneTargets:()=>[{name:'Dad'},{name:'Mom'},{name:'Rose'}],
  _startCall:async()=>calls++, _toggleKeypad:()=>{throw Error('manual dial');},
  _getSoftphoneTargetDevice(){return this._softphoneTargets()[0];}
};
restrictPhone(card,['Dad','Rose']);
assert.deepEqual(card._softphoneTargets().map(t=>t.name),['Dad','Rose']);
card._toggleKeypad();
card._softphoneManualTarget='Mom'; card._softphoneKeypadOpen=true;
await card._startCall();
assert.equal(calls,1); assert.equal(card._softphoneManualTarget,'');
card._getSoftphoneTargetDevice=()=>({name:'Mom'});
await card._startCall(); assert.equal(calls,1);
assert.throws(()=>restrictPhone({},[]),/kompatibilní/);
assert.equal(phoneIdle(card),false);
card._softphoneSnapshot={state:'in_call'}; assert.equal(phoneIdle(card),false);
card._softphoneSnapshot={state:'idle'}; assert.equal(phoneIdle(card),true);
console.log('Phone adapter: 13 assertions passed (mock card; no live VoIP call).');

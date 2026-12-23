const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");

const source = fs.readFileSync(process.env.GAS_TEST_SOURCE || path.join(__dirname, "../gas-readwrite (5).js"), "utf8");
const props = new Map();
const users = [{id:"U1",name:"保護者",role:"member",email:"member@example.test",password:"password1"}, {id:"U2",name:"=危険",role:"viewer",email:"viewer@example.test",password:"password2"}];
const sheetRows = [["名前","通知状態","最終確認日時（日本時間）","ユーザーID","端末ID"]];
const sheet = {
  getLastColumn:()=>sheetRows[0].length,
  getLastRow:()=>sheetRows.length,
  getRange:(row,col,height=1,width=1)=>({
    getValues:()=>sheetRows.slice(row-1,row-1+height).map(r=>r.slice(col-1,col-1+width)),
    setValues:values=>{sheetRows[row-1]=Array.from(values[0]);}
  }),
  appendRow:row=>sheetRows.push(Array.from(row))
};
let clock=Date.now(), locks=0;
class Clock extends Date { static now(){return clock;} }
const ctx=vm.createContext({Date:Clock,Utilities:{Charset:{UTF_8:"UTF-8"},getUuid:()=>crypto.randomUUID(),
  base64EncodeWebSafe:data=>Buffer.from(data).toString("base64url"),
  base64DecodeWebSafe:data=>Array.from(Buffer.from(data,"base64url")),
  newBlob:data=>({getDataAsString:()=>Buffer.from(data).toString("utf8")}),
  computeHmacSha256Signature:(data,key)=>Array.from(crypto.createHmac("sha256",key).update(data).digest()),
  formatDate:(_date,tz)=>{assert.equal(tz,"Asia/Tokyo");return "2026/12/23 21:00:00";}
},PropertiesService:{getScriptProperties:()=>({getProperty:key=>props.get(key)||null,setProperty:(key,val)=>props.set(key,val)})},
LockService:{getScriptLock:()=>({waitLock:()=>{locks++;},releaseLock:()=>{locks--;}})}});
vm.runInContext(source,ctx);
ctx.sheetToObjects=name=>name==="ユーザー"?users:[];
ctx.ensureSheetWithMap=name=>{assert.equal(name,"ライブ配信通知");return sheet;};
const token=ctx.issueLiveNotificationSession(users[0]);
const loggedIn=ctx.dispatch({action:"login",email:"member@example.test",password:"password1"});
assert.equal(ctx.requireLiveNotificationUser({liveStatusToken:loggedIn.user.liveStatusToken}).id,"U1");
assert.equal(loggedIn.user.coachAuthToken,"");
const device="a".repeat(32);
const request={action:"recordLiveNotificationStatus",liveStatusToken:token,deviceId:device,status:"ON",userId:"U2",userName:"偽名"};
assert.equal(ctx.dispatch(request).recorded,true);
assert.deepEqual(sheetRows[1],["保護者","ON","2026/12/23 21:00:00","U1",device]);
ctx.dispatch({...request,status:"OFF"});
assert.equal(sheetRows.length,2);
assert.equal(sheetRows[1][1],"OFF");
ctx.dispatch({...request,deviceId:"b".repeat(32)});
assert.equal(sheetRows.length,3);
const token2=ctx.issueLiveNotificationSession(users[1]);
ctx.dispatch({...request,deviceId:"c".repeat(32),liveStatusToken:token2});
assert.equal(sheetRows[3][0],"'=危険");
for(const bad of [{liveStatusToken:""},{liveStatusToken:token+"bad"},{deviceId:"not-an-id"},{status:"UNKNOWN"}]) {
  assert.throws(()=>ctx.dispatch({...request,...bad}));
}
assert.throws(()=>ctx.requireCoachVoiceAdmin({coachAuthToken:token}),/COACH_AUTH_REQUIRED/);
users[0].password="changed";
assert.throws(()=>ctx.dispatch(request),/LIVE_AUTH_REQUIRED/);
users[0].password="password1";
clock+=181*24*60*60*1000;
assert.throws(()=>ctx.dispatch(request),/LIVE_AUTH_REQUIRED/);
assert.equal(locks,0);
console.log("Live notification status: authenticated device updates and stale session checks passed");

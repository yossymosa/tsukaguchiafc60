const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');
const clientSource = fs.readFileSync(path.join(root, 'live-notifications.js'), 'utf8');
const apiSource = fs.readFileSync(path.join(root, 'api/live-notifications.js'), 'utf8');
const workerSource = fs.readFileSync(path.join(root, 'live-push/sw.js'), 'utf8');
const appSource = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const clean = value => JSON.parse(JSON.stringify(value));
const bytes = new Uint8Array(65).fill(1);
const key = Buffer.from(bytes).toString('base64url');
const endpoint = 'https://web.push.apple.com/test-live-endpoint';
const jsonSub = {endpoint, keys:{p256dh:key, auth:Buffer.alloc(16, 2).toString('base64url')}};
function client({permission='granted', apple=false, installed=true, fail='', staleKey=false, swFails=false, stopFails=false, stopKeepsSubscription=false, onReport}={}) {
  const calls=[], alerts=[], storage=new Map(), hooks=[], effects=[];let cursor=0, tree, current=null;
  const old={endpoint:'https://fcm.googleapis.com/root-notices',unsubscribe:async()=>{throw new Error('Root notifications must not be removed');}};
  const rootReg={scope:'https://afc.example/',pushManager:{getSubscription:async()=>old}};
  const makeSub=()=>({endpoint,options:{applicationServerKey:staleKey?new Uint8Array(65).fill(9).buffer:bytes.buffer},
    toJSON:()=>jsonSub, unsubscribe:async()=>{calls.push('unsubscribe-browser');if(stopFails)throw new Error('device stop failed');if(!stopKeepsSubscription)current=null;return !stopKeepsSubscription;}});
  const liveReg={scope:'https://afc.example/live-push/',active:{},pushManager:{
    getSubscription:async()=>current,
    subscribe:async options=>{calls.push('subscribe-browser');assert.equal(options.userVisibleOnly,true);current=makeSub();return current;}
  }};
  const regs=[rootReg];
  const navigator={userAgent:apple?'iPad':'Chrome',platform:apple?'MacIntel':'Win32',maxTouchPoints:apple?5:0,standalone:installed,
    serviceWorker:{getRegistrations:async()=>{calls.push('registrations');return regs;},
      register:async(script,options)=>{calls.push('register');assert.equal(script,'/live-push/sw.js?v=1');assert.equal(options.scope,'/live-push/');if(swFails)throw new Error('SW failed');regs.push(liveReg);return liveReg;}}};
  const Notification={permission,requestPermission:async()=>{calls.push('permission');Notification.permission=permission==='default'?'granted':permission;return Notification.permission;}};
  const window={isSecureContext:true,location:{origin:'https://afc.example'},Notification,PushManager:function(){},alert:text=>alerts.push(text),
    localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},matchMedia:()=>({matches:installed}),
    fetch:async(_url,options)=>{const body=options.body?JSON.parse(options.body):null;calls.push(body?.action||'key');
      const failed=body?.action===fail;return {ok:!failed,json:async()=>body?(failed?{error:'server failed'}:{ok:true}):{key}};},
    preact:{h:(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity).filter(v=>v!==false&&v!=null)})},
    preactHooks:{useState:init=>{const i=cursor++;if(!(i in hooks))hooks[i]=typeof init==='function'?init():init;return [hooks[i],next=>hooks[i]=typeof next==='function'?next(hooks[i]):next];},
      useRef:init=>{const i=cursor++;return hooks[i]||(hooks[i]={current:init});},
      useEffect:(fn,deps)=>{const i=cursor++;if(!hooks[i]){hooks[i]=deps;effects.push(fn);}}}};
  const ctx={window,navigator,Notification,URL,Uint8Array,atob:x=>Buffer.from(x,'base64').toString('binary'),AbortSignal,setTimeout,clearTimeout};
  vm.runInNewContext(clientSource,ctx);
  function render(){cursor=0;tree=window.LiveNotificationsButton({onReport});while(effects.length)effects.shift()();return tree;}
  const nodes=(node=tree)=>node&&typeof node==='object'?[node,...node.children.flatMap(n=>nodes(n))]:[];
  const text=(node=tree)=>node&&typeof node==='object'?node.children.map(n=>text(n)).join(''):String(node??'');
  const settle=async()=>{for(let i=0;i<25;i++)await Promise.resolve();render();};
  const button=()=>nodes().find(n=>n.props.className==='header-action header-live-notifications');
  render();
  return {api:window.AFCLiveNotifications,calls,alerts,storage,regs,liveReg,rootReg,render,settle,button,text,nodes,
    fail:value=>fail=value,seed(){current=makeSub();if(!regs.includes(liveReg))regs.push(liveReg);},notification:Notification};
}
async function apiCall({method='POST',body={action:'subscribe',subscription:jsonSub},upstreamFail=false,badKey=false,headers={}}={}) {
  const calls=[],module={exports:{}};
  vm.runInNewContext(apiSource,{module,URL,Buffer,AbortSignal,fetch:async(url,options)=>{calls.push({url,options});return {ok:!upstreamFail,json:async()=>method==='GET'?{key:badKey?'invalid':key}:{ok:true}};}});
  const result={headers:{},setHeader(k,v){this.headers[k]=v;},status(code){this.code=code;return this;},json(value){this.body=clean(value);return this;}};
  await module.exports({method,headers,body},result);return {calls,result};
}
let count=0;
async function test(name,fn){await fn();console.log('OK '+name);count++;}
(async()=>{
  await test('表示だけでは購読を作らず、配信通知ONをサーバー登録後だけ表示する',async()=>{
    const f=client();await f.settle();assert.deepEqual(f.calls,['registrations']);assert.equal(f.button().props['aria-pressed'],false);
    assert.ok(f.text().includes('Live配信通知'));assert.ok(f.text().includes('OFF'));assert.ok(f.button().props.style.minHeight>=44);
    await f.button().props.onClick();f.render();assert.equal(f.button().props['aria-pressed'],true);assert.ok(f.text().includes('Live配信通知ON'));
    assert.deepEqual(f.calls.slice(-4),['registrations','register','subscribe-browser','subscribe']);assert.equal(await f.api.status(),true);
  });
  await test('iOSの許可要求を非同期の通信より先に行う',async()=>{
    const f=client({apple:true,permission:'default'});await f.settle();await f.button().props.onClick();
    assert.equal(f.calls[0],'permission');assert.equal(f.calls[1],'key');assert.equal(await f.api.status(),true);
  });
  await test('iPad通常タブではホーム画面への追加方法を表示して登録しない',async()=>{
    const f=client({apple:true,installed:false});await f.settle();await f.button().props.onClick();f.render();
    assert.ok(f.text().includes('ホーム画面に追加'));assert.deepEqual(f.calls,[]);assert.equal(f.button().props['aria-pressed'],false);
  });
  await test('通知拒否・サーバー失敗・SW失敗ではON表示にしない',async()=>{
    for(const options of [{permission:'denied'},{fail:'subscribe'},{swFails:true}]){
      const f=client(options);await f.settle();await f.button().props.onClick();f.render();assert.equal(f.button().props['aria-pressed'],false);
      assert.equal(await f.api.status(),false);
    }
  });
  await test('OFFでも既存の日程・チャット通知の登録を解除しない',async()=>{
    const f=client();await f.api.subscribe();assert.equal(await f.api.status(),true);await f.api.unsubscribe();
    assert.equal(await f.api.status(),false);assert.ok(f.regs.includes(f.rootReg));assert.ok(f.calls.includes('unsubscribe-browser'));
  });
  await test('解除APIが通信エラーでも端末の受信停止を確認してOFFにする',async()=>{
    const f=client();await f.settle();await f.button().props.onClick();f.render();f.fail('unsubscribe');
    await f.button().props.onClick();f.render();assert.equal(f.button().props['aria-pressed'],false);assert.equal(f.button().props.disabled,false);
    assert.ok(f.calls.includes('unsubscribe-browser'));assert.equal(await f.api.status(),false);assert.equal(f.alerts.length,0);
    assert.ok(f.calls.indexOf('unsubscribe-browser')<f.calls.indexOf('unsubscribe'));
  });
  await test('確認・ON・OFFを順番に記録し、記録失敗でも通知操作を維持する',async()=>{
    const values=[];let finishFirst;
    const first=new Promise(resolve=>finishFirst=resolve);
    const f=client({onReport:async value=>{values.push(value);if(values.length===1)await first;else throw new Error('sheet unavailable');}});
    await f.settle();assert.deepEqual(values,[false]);
    await f.button().props.onClick();f.render();assert.equal(f.button().props['aria-pressed'],true);
    assert.deepEqual(values,[false]);finishFirst();await f.settle();assert.deepEqual(values,[false,true]);
    await f.button().props.onClick();f.render();await f.settle();
    assert.deepEqual(values,[false,true,false]);assert.equal(f.button().props['aria-pressed'],false);
  });
  await test('端末側の受信停止に失敗したらONのままエラーを表示する',async()=>{
    for(const options of [{stopFails:true},{stopKeepsSubscription:true}]){
      const f=client(options);await f.settle();await f.button().props.onClick();f.render();
      await f.button().props.onClick();f.render();assert.equal(f.button().props['aria-pressed'],true);
      assert.equal(f.alerts.length,1);assert.equal(await f.api.status(),true);
    }
  });
  await test('ONとOFFの成功メッセージがメインタブを覆う白い帯にならない',async()=>{
    const f=client();await f.settle();
    for(let i=0;i<2;i++){
      await f.button().props.onClick();f.render();const note=f.nodes().find(n=>n.props.role==='status');
      assert.ok(note);assert.equal(note.props.style.width,1);assert.equal(note.props.style.height,1);
      assert.equal(note.props.style.overflow,'hidden');assert.equal(note.props.style.background,undefined);
    }
    assert.equal(f.button().props['aria-pressed'],false);assert.equal(f.alerts.length,0);
  });
  await test('連打でも同じ登録を重複させない',async()=>{
    const f=client();await f.settle();const action=f.button().props.onClick;await Promise.all([action(),action()]);
    assert.equal(f.calls.filter(x=>x==='subscribe').length,1);
  });
  await test('公開鍵の変更時に配信通知の購読だけ更新する',async()=>{
    const f=client({staleKey:true});f.seed();await f.api.subscribe();assert.ok(f.calls.includes('unsubscribe-browser'));
    assert.equal(f.calls.filter(x=>x==='unsubscribe').length,1);assert.ok(f.regs.includes(f.rootReg));
  });
  await test('サーバー確認がない購読をONと誤表示しない',async()=>{
    const f=client();f.seed();assert.equal(await f.api.status(),false);await f.api.subscribe();assert.equal(await f.api.status(),true);
    f.storage.set('afc_live_notification_subscription_v1','off');assert.equal(await f.api.status(),false);
  });
  await test('購読はスコアカメラと同じ本番チャンネルへ中継する',async()=>{
    const f=await apiCall();assert.equal(f.result.code,200);
    assert.equal(f.calls[0].url,'https://afc-live-notify.vercel.app/api/channels/live-azlskgqwl41ovhei/subscribe');
    assert.deepEqual(JSON.parse(f.calls[0].options.body),{endpoint,keys:jsonSub.keys,expirationTime:null});
    assert.equal(f.calls[0].options.headers.Authorization,undefined);assert.equal(f.result.headers['Cache-Control'],'no-store');
  });
  await test('解除と公開鍵APIが成功し、上流エラーは成功として返さない',async()=>{
    const off=await apiCall({body:{action:'unsubscribe',subscription:jsonSub}});assert.equal(off.result.code,200);assert.ok(off.calls[0].url.endsWith('/unsubscribe'));
    assert.deepEqual(JSON.parse(off.calls[0].options.body),{endpoint,keys:jsonSub.keys,expirationTime:null});
    const get=await apiCall({method:'GET'});assert.deepEqual(get.result.body,{key});assert.equal(get.calls[0].url,'https://afc-live-notify.vercel.app/api/key');
    assert.equal((await apiCall({upstreamFail:true})).result.code,502);assert.equal((await apiCall({method:'GET',badKey:true})).result.code,502);
  });
  await test('通知送信・外部接続先・不正な鍵・大きすぎるデータを拒否する',async()=>{
    for(const body of [{action:'notify',subscription:jsonSub},{action:'subscribe',subscription:{...jsonSub,endpoint:'https://evil.example/push'}},
      {action:'subscribe',subscription:{...jsonSub,endpoint:'http://web.push.apple.com/x'}},
      {action:'subscribe',subscription:{...jsonSub,keys:{p256dh:'x',auth:'y'}}},
      {action:'unsubscribe',subscription:{endpoint}},
      {action:'unsubscribe',subscription:jsonSub,extra:'x'.repeat(9000)},'broken']){
      const f=await apiCall({body});assert.equal(f.result.code,400);assert.equal(f.calls.length,0);
    }
    assert.equal((await apiCall({method:'DELETE'})).result.code,405);
    assert.equal((await apiCall({headers:{'sec-fetch-site':'cross-site'}})).result.code,403);
  });
  await test('通知を押すと試合のYouTube URLへ移動し、不正URLは開かない',async()=>{
    const handlers={},shown=[],opened=[];
    const self={location:{origin:'https://afc.example'},addEventListener:(event,fn)=>handlers[event]=fn,
      registration:{showNotification:async(title,options)=>shown.push({title,options})},clients:{openWindow:async url=>opened.push(url)}};
    vm.runInNewContext(workerSource,{self,URL});
    const url='https://www.youtube.com/watch?v=gHMRMtkJwCM';let job;
    handlers.push({data:{json:()=>({title:'塚口 vs テスト',body:'前半',url})},waitUntil:p=>job=p});await job;
    assert.equal(shown[0].options.data.url,url);assert.equal(shown[0].options.icon,'/icon-512.png');
    handlers.notificationclick({notification:{data:shown[0].options.data,close(){}},waitUntil:p=>job=p});await job;assert.equal(opened[0],url);
    handlers.notificationclick({notification:{data:{url:'javascript:alert(1)'},close(){}},waitUntil:p=>job=p});await job;assert.equal(opened[1],'https://afc.example/');
    handlers.push({data:{json:()=>{throw new Error('bad');}},waitUntil:p=>job=p});await job;assert.ok(shown[1].title.includes('塚口'));
  });
  await test('ホーム右上にだけボタンを描画し、一般メンバーにも表示する',()=>{
    const src=appSource.slice(appSource.indexOf('function AppHeader('),appSource.indexOf('function TacticalBoardModal('));
    const h=(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity).filter(v=>v!==false&&v!=null)});
    const button=()=>{},ctx={h,HOME_LINKS:[{label:'チームHP',url:'https://example.test/hp'},{label:'インスタグラム',url:'https://example.test/instagram'},{label:'試合動画26年度',url:'https://example.test/26'},{label:'試合動画25年度',url:'https://example.test/25'}],AppIcon:()=>{},window:{LiveNotificationsButton:button}};vm.runInNewContext(src,ctx);
    const nodes=tree=>tree&&typeof tree==='object'?[tree,...tree.children.flatMap(nodes)]:[];
    for(const role of ['member','viewer','admin','super_admin']){
      const tree=ctx.AppHeader({user:{name:'会員',role},showLiveNotifications:true});
      const row=nodes(tree).find(n=>n.props.className==='header-utilities');
      assert.ok(row);assert.equal(row.props.style.display,'grid');assert.ok(row.children.some(n=>n.type===button));
      assert.ok(!nodes(tree).some(n=>n.props.className==='header-live-notice-row'));
      assert.equal(nodes(row).filter(n=>n.type==='a').length,4);
      assert.ok(!nodes(nodes(tree).find(n=>n.props.className==='header-user')).some(n=>n.type===button));
      assert.ok(!nodes(ctx.AppHeader({user:{name:'会員',role},showLiveNotifications:false})).some(n=>n.type===button));
    }
    assert.ok(appSource.includes('showLiveNotifications:tab==="home"'));
    const routes=JSON.parse(fs.readFileSync(path.join(root,'vercel.json'),'utf8')).rewrites;
    for(const name of ['/live-notifications.js','/live-push/sw.js'])assert.ok(routes.findIndex(r=>r.source===name)<routes.findIndex(r=>r.source==='/(.*)'));
  });
  console.log(count+' live-notification tests passed (no real subscriptions or notifications sent)');
})().catch(error=>{console.error(error);process.exitCode=1;});

const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const start=source.indexOf('function getCalendarRowHeight('),end=source.indexOf('function ChatTab(');
const calendarSource=source.slice(start,end);
const h=(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity).filter(v=>v!==false&&v!=null)});
const nodes=tree=>tree&&typeof tree==='object'?[tree,...tree.children.flatMap(nodes)]:[];
const text=tree=>tree&&typeof tree==='object'?tree.children.map(text).join(''):String(tree??'');
function fixture({admin=true,date='2026-08-01',height=667}={}){
  let cursor=0,tree,scrollResets=0,nextFrame=0;
  const state=[],effects=[],cleanups=[],frames=new Map(),styles={},listeners=new Map(),viewListeners=new Map();
  const dims={'.calendar-heading':44,'.calendar-weekdays':21,'.calendar-legend':30};
  const frame={style:{setProperty:(key,value)=>styles[key]=value},getBoundingClientRect:()=>({top:216}),
    querySelector:selector=>({getBoundingClientRect:()=>({height:dims[selector]})})};
  const window={innerHeight:height,scrollY:0,visualViewport:{height,addEventListener:(k,fn)=>viewListeners.set(k,fn),removeEventListener:k=>viewListeners.delete(k)},
    addEventListener:(k,fn)=>listeners.set(k,fn),removeEventListener:k=>listeners.delete(k)};
  const observers=[];
  class ResizeObserver{constructor(fn){this.fn=fn;this.disconnected=false;observers.push(this);}observe(){}disconnect(){this.disconnected=true;}}
  class FixedDate extends Date{constructor(...args){super(...(args.length?args:[date+'T12:00:00']));}}
  const context={h,Fragment:'fragment',Date:FixedDate,window,document:{querySelector:()=>({})},ResizeObserver,
    requestAnimationFrame:fn=>{const id=++nextFrame;frames.set(id,fn);return id;},cancelAnimationFrame:id=>frames.delete(id),
    scrollAppTop:()=>scrollResets++,todayLocal:()=>date,nd:value=>String(value).slice(0,10),
    sessionStorage:{getItem:()=>JSON.stringify({'2026-08-11':'山の日'})},
    useState:init=>{const i=cursor++;if(!(i in state))state[i]=typeof init==='function'?init():init;return [state[i],value=>state[i]=typeof value==='function'?value(state[i]):value];},
    useRef:init=>{const i=cursor++;return state[i]||(state[i]={current:init});},
    useEffect:(fn,deps)=>{const i=cursor++;if(!state[i]||deps.some((v,j)=>v!==state[i][j])){state[i]=deps;effects.push(()=>{cleanups[i]?.();cleanups[i]=fn();});}},
    getTC:type=>({lb:type==='practice'?'練習':'公式戦',bg:'#1D4E89'}),getScheduleResults:()=>[],
    fmt:value=>({m:Number(value.slice(5,7)),d:Number(value.slice(8,10)),dw:'日',full:value}),
    Bdg:()=>{},AppIcon:()=>{},Modal:()=>{},EmptyState:()=>{},activateCardOnKeyDown:()=>{},
    TC:{official:{lb:'公式戦',bg:'#1D4E89'},practice:{lb:'練習',bg:'#456C5B'}},css:{bG:{},bO:{},bS:{},inp:{}}};
  vm.createContext(context);vm.runInContext(calendarSource,context);
  const schedules=[{id:'A',date:'2026-08-02',type:'official',title:'大会A'},{id:'B',date:'2026-08-02',type:'practice',title:'練習B'}];
  const visits=[];
  function render(){cursor=0;tree=context.CalTab({schedules,results:[],isAdmin:admin,onGoToDay:e=>visits.push(e.id)});
    nodes(tree).find(n=>n.props.className==='motion-surface calendar-frame').props.ref.current=frame;
    while(effects.length)effects.shift()();while(frames.size){const queued=[...frames.values()];frames.clear();queued.forEach(fn=>fn());}return tree;}
  render();
  return {context,render,styles,visits,nodes:()=>nodes(tree),text:()=>text(tree),window,observers,
    scrollResets:()=>scrollResets,resize:value=>{window.visualViewport.height=value;viewListeners.get('resize')();render();},
    unmount(){cleanups.forEach(fn=>fn?.());return {listeners,viewListeners,frames};}};
}
let count=0;function test(name,run){run();console.log('OK '+name);count++;}
test('4〜6週の月を画面高に合わせ、46pxの押せる高さを維持する',()=>{
  const f=fixture();
  for(const viewportHeight of [600,667,768,844,1024])for(const weekCount of [4,5,6]){
    const config={viewportHeight,calendarTop:216,headingHeight:44,weekdayHeight:21,legendHeight:30,weekCount};
    const row=f.context.getCalendarRowHeight(config);assert.ok(row>=46&&row<=68);
    assert.ok(config.calendarTop+44+21+30+row*weekCount+12<=viewportHeight);
  }
  assert.equal(f.context.getCalendarRowHeight({viewportHeight:350,calendarTop:216,weekCount:6}),46);
});
test('6週ある月の全日付を残して高さを調整し、開いた時に先頭へ戻す',()=>{
  const f=fixture();assert.equal(f.nodes().filter(n=>n.props.className==='calendar-week').length,6);
  assert.equal(f.nodes().filter(n=>n.props.className==='calendar-day').length,31);
  assert.equal(f.nodes().filter(n=>String(n.props.className||'').startsWith('calendar-day')).length,42);
  assert.equal(f.scrollResets(),1);assert.equal(f.styles['--calendar-row-height'],'57px');
});
test('端末回転・Safari表示領域の変化で高さを再計算し、リスナーを破棄する',()=>{
  const f=fixture();f.resize(768);assert.equal(f.styles['--calendar-row-height'],'68px');
  f.resize(600);assert.equal(f.styles['--calendar-row-height'],'46px');
  const disposed=f.unmount();assert.equal(disposed.listeners.size,0);assert.equal(disposed.viewListeners.size,0);
  assert.equal(disposed.frames.size,0);assert.ok(f.observers.every(o=>o.disconnected));
});
test('日付を押して複数予定を選ぶ操作、祝日と予定表示を維持する',()=>{
  const f=fixture();const day=f.nodes().find(n=>n.props.className==='calendar-day'&&n.props.title.startsWith('2026-08-02'));
  assert.ok(text(day).includes('+1'));day.props.onClick();f.render();
  const modal=f.nodes().find(n=>n.type===f.context.Modal);assert.equal(modal.props.title,'2026-08-02');
  assert.ok(text(modal).includes('大会A'));assert.ok(text(modal).includes('練習B'));
  const choice=nodes(modal).find(n=>n.props.key==='B');choice.props.onClick();assert.deepEqual(f.visits,['B']);
  assert.ok(f.nodes().some(n=>n.props.className==='calendar-holiday'&&text(n)==='山の日'));
});
test('月移動と年越しを維持する',()=>{
  const f=fixture({date:'2026-12-01'});
  f.nodes().find(n=>n.props['aria-label']==='次の月').props.onClick();f.render();assert.ok(f.text().includes('2027. 01'));
  f.nodes().find(n=>n.props['aria-label']==='前の月').props.onClick();f.render();assert.ok(f.text().includes('2026. 12'));
});
test('管理者の追加・練習取込・試合取込をカレンダー外に残す',()=>{
  const f=fixture(),card=f.nodes().find(n=>n.props.className==='motion-surface calendar-frame');
  assert.ok(!nodes(card).some(n=>n.props.className==='calendar-admin-actions'));
  assert.equal(f.nodes().find(n=>n.props.className==='calendar-admin-actions').children.length,3);
  for(const label of ['練習日程インポート','試合インポート']){
    f.nodes().find(n=>n.props['aria-label']===label).props.onClick();f.render();
    const modal=f.nodes().find(n=>n.type===f.context.Modal);assert.ok(modal.props.title.includes(label.startsWith('練習')?'練習':'試合'));
    modal.props.onClose();f.render();
  }
  assert.ok(!fixture({admin:false}).nodes().some(n=>n.props.className==='calendar-admin-actions'));
  assert.ok(source.includes('tabMeta[tab] && tab!=="cal"'));
});
console.log(count+' calendar fit tests passed');

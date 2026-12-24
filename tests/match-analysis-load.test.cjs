const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const gas = fs.readFileSync(process.env.GAS_TEST_SOURCE || path.join(__dirname,"../gas-readwrite (5).js"),"utf8");
const html = fs.readFileSync(path.join(__dirname,"../index.html"),"utf8").replace(/\r\n/g,"\n");
const source = vm.createContext({});
vm.runInContext(gas,source);
let authorized=false;
source.requireCoachVoiceAdmin=()=>{if(!authorized)throw Error("COACH_AUTH_REQUIRED");};
source.sheetToObjects=name=>name==="試合結果"?[
  {id:"one",matchAnalysis:"# 試合分析\n保存済み",memo:"普通のメモ"},
  {id:"two",matchAnalysis:"",memo:"# AI分析\n過去の分析"},
]:[];
assert.throws(()=>source.dispatch({action:"getMatchAnalysis",resultId:"one"}),/COACH_AUTH_REQUIRED/);
authorized=true;
assert.equal(source.dispatch({action:"getMatchAnalysis",resultId:"one"}).matchAnalysis,"# 試合分析\n保存済み");
assert.equal(source.dispatch({action:"getMatchAnalysis",resultId:"two"}).legacyAnalysis,"# AI分析\n過去の分析");
assert.throws(()=>source.dispatch({action:"getMatchAnalysis",resultId:"missing"}),/見つかりません/);

const start=html.indexOf("  useEffect(()=>{\n    if(!isAdmin || !analysisAccessGranted) return;");
const end=html.indexOf("  const saveMatchAnalysis=async()=>",start);
assert(start>=0&&end>start,"fresh analysis effect exists");
const effect=html.slice(start,end);
async function runEffect({isAdmin=true,analysisAccessGranted=true,response,request}={}) {
  const state={},calls=[];let cleanup;
  const context=vm.createContext({isAdmin,analysisAccessGranted,match:{id:"one"},user:{coachAuthToken:"admin-token"},analysisRetry:0,
    useEffect:fn=>{cleanup=fn();},
    api:(action,args)=>{calls.push({action,args});return request ? request() : Promise.resolve(response);},
    setAnalysisLoading:v=>state.loading=v,setAnalysisError:v=>state.error=v,
    setAnalysisLegacy:v=>state.legacy=v,setAnalysisSaved:v=>state.saved=v,setAnalysisDraft:v=>state.draft=v});
  vm.runInContext(effect,context);
  await new Promise(resolve=>setImmediate(resolve));
  return {state,calls,cleanup};
}
(async()=>{
  let result=await runEffect({response:{matchAnalysis:"保存済みの分析",legacyAnalysis:""}});
  assert.equal(result.calls[0].action,"getMatchAnalysis");
  assert.equal(result.calls[0].args.coachAuthToken,"admin-token");
  assert.equal(result.state.saved,"保存済みの分析");
  assert.equal(result.state.loading,false);
  result=await runEffect({isAdmin:false,response:{matchAnalysis:"見せない"}});
  assert.equal(result.calls.length,0);
  result=await runEffect({request:()=>Promise.reject(Error("読み込み失敗"))});
  assert.equal(result.state.error,"読み込み失敗");
  assert.equal(result.state.loading,false);
  let resolveRequest;
  const pending=new Promise(resolve=>resolveRequest=resolve);
  result=await runEffect({request:()=>pending});
  result.cleanup();resolveRequest({matchAnalysis:"別の画面の古い結果"});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(result.state.saved,undefined);
  const page=html.slice(html.indexOf("function GoalPage("),html.indexOf("// ── ホームタブ"));
  assert(!page.includes('"VIDEO CAPTURE"'));
  assert(!page.includes('"試合タイマー"'));
  assert(!page.includes("現在時刻-20秒を反映"));
  assert(page.includes('"試合前"')&&page.includes('"試合終了"'));
  console.log("Match analysis reload, access control and simplified detail controls passed");
})().catch(error=>{console.error(error);process.exitCode=1;});

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const gas = fs.readFileSync(process.env.GAS_TEST_SOURCE || path.join(__dirname, "../gas-readwrite (5).js"), "utf8");
const app = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const context = vm.createContext({});
vm.runInContext(gas, context);

const analysis = "# 試合分析\n非公開の分析";
const rows = [
  {id:"one", date:"2026-12-20", memo:"普通のメモ", matchAnalysis:analysis},
  {id:"two", date:"2026-12-19", memo:analysis, matchAnalysis:""},
];
context.ensureSheetColumnsByMap = () => {};
context.sheetToObjects = name => name === "試合結果" ? rows.map(row => ({...row})) : [];
context.requireCoachVoiceAdmin = req => {
  if (req.coachAuthToken !== "valid-admin-token") throw Error("COACH_AUTH_REQUIRED");
  return {id:"admin",role:"admin"};
};
context.calcScores = () => ({});
context.buildPendingResponseMap = () => ({});
context.getJstDate = () => "2026-12-23";

for (const request of [{}, {userId:"admin"}, {coachAuthToken:"invalid"}]) {
  const result = context.dispatch({action:"getAll",...request});
  assert.equal(result.analysisAccessGranted, false);
  assert.equal(Object.hasOwn(result.results[0], "matchAnalysis"), false);
  assert.equal(result.results[0].memo, "普通のメモ");
  assert.equal(result.results[1].memo, "");
  assert.equal(result.results[1].memoPrivate, true);
}
const admin = context.dispatch({action:"getAll", coachAuthToken:"valid-admin-token"});
assert.equal(admin.analysisAccessGranted, true);
assert.equal(admin.results[0].matchAnalysis, analysis);
assert.equal(admin.results[1].memo, analysis);
assert.equal(admin.results[1].memoPrivate, undefined);

assert.match(app, /isAdmin&&analysisAccessGranted&&\(displayedAnalysis \|\| canWrite\)/);
assert.match(app, /coachAuthToken:isAdmin\?\(user\?\.coachAuthToken\|\|""\):""/);
assert.match(app, /\.\.\.\(match\.memoPrivate\?\{\}:\{memo:matchMemo\}\)/);
console.log("Match analysis is returned only for authenticated administrators");

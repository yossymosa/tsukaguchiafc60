const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const source = fs.readFileSync(process.env.GAS_TEST_SOURCE || path.join(__dirname, "../gas-readwrite (5).js"), "utf8");

const context = vm.createContext({});
vm.runInContext(source, context);
const markdown = "# 試合分析\n\n## 良かった点\n集中して守れた";
const dataSheet = {
  getLastRow: () => 3,
  getLastColumn: () => 3,
  getRange: (row) => ({getValues: () => row === 1
    ? [["メモ", "AI試合分析", "備考"]]
    : [["# 前の分析\n本文", markdown, "#N/A"], ["", "#REF!", "# チームメモ"]]})
};
context.getSheet = () => dataSheet;
context.getSpreadsheetTimeZone = () => "Asia/Tokyo";
const parsedRows = context.sheetToObjects("試合結果", {"メモ":"memo", "AI試合分析":"matchAnalysis", "備考":"note"});
assert.equal(parsedRows[0].memo, "# 前の分析\n本文");
assert.equal(parsedRows[0].matchAnalysis, markdown);
assert.equal(parsedRows[0].note, "");
assert.equal(parsedRows[1].matchAnalysis, "");
assert.equal(parsedRows[1].note, "# チームメモ");
for (const grade of ["1.2.4.5年", "４．５年", "ぷる、1.4年", "1-6年（自由参加）", "U-10"]) {
  assert.equal(context.includesFourthGrade(grade), true, grade);
}
for (const grade of ["1.2.5年", "5.6年", "14.5年", "2024年度", "U-9"]) {
  assert.equal(context.includesFourthGrade(grade), false, grade);
}

const row = (month, day, content, grade) => `<tr><td>${month}</td><td>${day}</td><td>土</td><td>${content}</td><td>塚口小</td><td>${grade}</td><td></td></tr>`;
const html = `<h2>2026年12月活動スケジュール表</h2><table>${row("12", "5", "練習（14:00-16:30）", "ぷる、1.2.4.5年")}${row("", "12", "交流試合", "４．５年")}${row("", "19", "練習", "1.2.5年")}</table>`+
  `<h2>2025年12月活動スケジュール表</h2><table>${row("12", "5", "練習", "4年")}</table>`;
const found = context.extractFc2Rows(html, 2026, 12, "http://afcjr.web.fc2.com/")
  .filter(r => context.isFc2RequestedMonth(r, 2026, 12) && context.includesFourthGrade(r.grade));
assert.deepEqual(Array.from(found, r => [r.date, r.type]), [["2026-12-05", "practice"], ["2026-12-12", "training"]]);
const yearBoundaryHtml = `<h2>2026年12月活動スケジュール表</h2><table>${row("12", "19", "県大会", "4年")}${row("1", "8", "ナイター練習", "4年")}${row("", "9", "カップ戦", "4年")}</table>`+
  `<h2>2026年1月活動スケジュール表</h2><table>${row("1", "9", "前年のカップ戦", "4年")}</table>`;
const boundary = context.extractFc2Rows(yearBoundaryHtml, 2027, 1, "http://afcjr.web.fc2.com/");
assert.deepEqual(Array.from(boundary, r => r.date), ["2026-12-19", "2027-01-08", "2027-01-09", "2026-01-09"]);
assert.deepEqual(Array.from(boundary.filter(r => context.isFc2RequestedMonth(r, 2027, 1)), r => r.date), ["2027-01-08", "2027-01-09"]);
const unknownGradeHtml = `<h2>2027年1月活動スケジュール表</h2><table>${row("1", "8", "ナイター練習", "")}${row("", "9", "練習", "5年")}${row("", "10", "練習", "4年")}${row("", "16", "カップ戦", "")}</table>`;
context.UrlFetchApp = {fetch: () => ({getResponseCode: () => 200})};
context.decodeFc2Html = () => unknownGradeHtml;
const uncertain = context.previewFc2Schedule("http://afcjr.web.fc2.com/", 2027, 1, "practice");
assert.deepEqual(Array.from(uncertain.items, r => r.date), ["2027-01-08", "2027-01-10"]);
assert.equal(uncertain.items[0].grade, "");
assert.equal(context.previewFc2Schedule("http://afcjr.web.fc2.com/", 2027, 1, "match").items.length, 0);
if (process.env.FC2_TEST_HTML) {
  const bytes = fs.readFileSync(process.env.FC2_TEST_HTML);
  const actual = bytes.toString("utf8");
  const wrongCharset = new TextDecoder("shift_jis").decode(bytes);
  assert(context.scoreFc2DecodedHtml(actual) > context.scoreFc2DecodedHtml(wrongCharset), "real FC2 character encoding");
  const realRows = context.extractFc2Rows(actual, 2026, 12, "http://afcjr.web.fc2.com/")
    .filter(r => context.isFc2RequestedMonth(r, 2026, 12) && context.includesFourthGrade(r.grade));
  assert(realRows.some(r => r.date === "2026-12-05" && r.type === "practice" && /1\.2\.4\.5/.test(r.grade)), "real FC2 dotted grade row");
  console.log("Real FC2 December 2026: " + realRows.filter(r=>r.type==="practice").length + " practices, " + realRows.filter(r=>context.matchesFc2ImportMode(r,"match")).length + " matches");
  context.decodeFc2Html = () => actual;
  const january = context.previewFc2Schedule("http://afcjr.web.fc2.com/", 2027, 1, "match").items;
  assert(january.some(r => r.date === "2027-01-09" && /BONOS/.test(r.title)), "real FC2 January 9");
  assert(january.some(r => r.date === "2027-01-16" && /有岡/.test(r.title)), "real FC2 January 16");
  const practices = context.previewFc2Schedule("http://afcjr.web.fc2.com/", 2027, 1, "practice").items;
  assert(practices.some(r => r.date === "2027-01-08" && !r.grade), "real FC2 January 8 missing grade");
  console.log("Real FC2 January 2027: " + practices.length + " practices (including unspecified grade), " + january.length + " matches");
}

let value = "以前の分析", writes = 0, releases = 0, authorized = false;
const sheet = {
  getLastRow: () => 2,
  getLastColumn: () => 2,
  getRange(row, col, height) {
    if (row === 1) return {getValues: () => [["ID", "AI試合分析"]]};
    if (col === 1 && height === 1) return {getValues: () => [["match1"]]};
    return {getValue: () => value, setValue: v => { value = v; writes++; }};
  }
};
context.requireCoachVoiceAdmin = () => { if (!authorized) throw new Error("COACH_AUTH_REQUIRED"); };
context.ensureSheetColumnsByMap = () => {};
context.getSheet = () => sheet;
context.LockService = {getScriptLock: () => ({waitLock() {}, releaseLock() { releases++; }})};
context.SpreadsheetApp = {flush() {}};
const request = {action:"saveMatchAnalysis", resultId:"match1", matchAnalysis:"新しい分析", expectedAnalysis:"以前の分析"};
assert.throws(() => context.dispatch(request), /COACH_AUTH_REQUIRED/);
assert.equal(writes, 0);
authorized = true;
assert.throws(() => context.dispatch({...request, expectedAnalysis:"古い内容"}), /別の画面/);
assert.equal(writes, 0);
assert.equal(context.dispatch(request).matchAnalysis, "新しい分析");
assert.equal(value, "新しい分析");
assert.equal(writes, 1);
assert.throws(() => context.dispatch({...request, matchAnalysis:"=1+1", expectedAnalysis:value}), /先頭/);
assert.throws(() => context.dispatch({...request, resultId:"missing", expectedAnalysis:value}), /見つかりません/);
assert.equal(writes, 1);
assert.equal(releases, 3);

const htmlSource = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const appScript = htmlSource.match(/<script>\s*([\s\S]*?)<\/script>/);
assert(appScript, "application script exists");
new vm.Script(appScript[1], {filename:"index.html"});
const selectStart=htmlSource.indexOf("  const getImportRowUiKey=");
const selectEnd=htmlSource.indexOf("  const fetchImportPreview=", selectStart);
assert(selectStart >= 0 && selectEnd > selectStart);
const selection = vm.createContext({importMode:"practice"});
vm.runInContext(htmlSource.slice(selectStart,selectEnd)+"\nthis.buildMap=buildImportCheckMap;",selection);
const checkMap=selection.buildMap([{importKey:"known",grade:"4年"},{importKey:"unknown",grade:""}],true);
assert.equal(checkMap["known#0"],true);
assert.equal(checkMap["unknown#1"],false);
const start = htmlSource.indexOf("function renderMatchAnalysis(");
const end = htmlSource.indexOf("function GoalPage(", start);
assert(start >= 0 && end > start);
const ui = vm.createContext({h:(type,props,...children)=>({type,props,children})});
vm.runInContext(htmlSource.slice(start, end), ui);
const prompt = ui.makeMuseAnalysisPrompt({id:"match1",date:"2026-12-19",opponent:"相手"},{first:"https://youtu.be/abc"});
assert.equal(ui.isLegacyMatchAnalysis("# 塚口AFC U-10 vs アミザージ神野SC 試合分析メモ\n本文"), true);
assert.equal(ui.isLegacyMatchAnalysis("通常のメモ"), false);
assert.match(prompt, /試合ID：match1/);
assert.match(prompt, /前半：https:\/\/youtu\.be\/abc/);
const rendered = ui.renderMatchAnalysis("## 良かった点\n[場面](https://youtu.be/abc?t=2)\n[危険](javascript:alert(1))");
assert.equal(rendered[1].children[1].type, "a");
assert.equal(rendered[1].children[1].props.rel, "noopener noreferrer");
assert.equal(rendered[2].children.length, 1);
console.log("FC2 grade import and match analysis checks passed");

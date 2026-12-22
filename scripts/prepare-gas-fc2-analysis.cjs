// Prepare a reviewable Apps Script snapshot without changing the remote project.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const run = process.argv[2];
if (!run) throw new Error("Provide the inspected snapshot directory");
const snapshot = JSON.parse(fs.readFileSync(path.join(run, "before-content.json"), "utf8"));
const local = fs.readFileSync(path.join(__dirname, "../gas-readwrite (5).js"), "utf8").replace(/\r\n/g, "\n");
const file = snapshot.files.find(f => f.name === "コード" && f.type === "SERVER_JS");
if (!file) throw new Error("GAS main source not found");
let remote = file.source.replace(/\r\n/g, "\n");
const replaceOnce = (oldText, newText) => {
  const first = remote.indexOf(oldText);
  if (first < 0 || remote.indexOf(oldText, first + oldText.length) >= 0) throw new Error("Expected unique source block not found");
  remote = remote.slice(0, first) + newText + remote.slice(first + oldText.length);
};
const originalMap = '"試合形式":"formatLabel", "第○試合":"gameNumber", "メモ":"memo",';
replaceOnce(originalMap, originalMap + ' "AI試合分析":"matchAnalysis",');
const slice = (source, start, end) => {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  if (a < 0 || b < 0) throw new Error("Source block not found: " + start);
  return source.slice(a, b);
};
const newGrade = slice(local, "function includesFourthGrade(", "function inferFc2Type(");
const oldGrade = newGrade
  .replace('  // 公式HPでは「1.2.4.5年」「４．５年」のようにドットでも学年を列挙する。\n', "")
  .replace('/([0-9０-９,，.．・\\s、]+)\\s*年/g', '/([0-9０-９,\\s、]+)年/g')
  .replace('.split(/[,，.．・、\\s]+/)', '.split(/[,、\\s]+/)');
if (oldGrade === newGrade) throw new Error("Grade parser patch was not constructed");
replaceOnce(oldGrade, newGrade);
const action = slice(local, "    // 分析だけを更新", "    // 非公開の TimeTree 予定");
replaceOnce("    // 非公開の TimeTree 予定", action + "    // 非公開の TimeTree 予定");
file.source = remote;
const combined = snapshot.files.filter(f => f.type === "SERVER_JS").map(f => f.source).join("\n");
new vm.Script(combined);
fs.writeFileSync(path.join(run, "prepared-content.json"), JSON.stringify(snapshot, null, 2));
fs.writeFileSync(path.join(run, "prepared-combined.js"), combined);
console.log(JSON.stringify({prepared:path.join(run,"prepared-content.json"), changed:["コード"], syntax:"ok"}));

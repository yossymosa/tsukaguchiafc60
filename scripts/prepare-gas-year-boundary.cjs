// Prepare only the FC2 year-boundary and unknown-grade fixes in an inspected snapshot.
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const run = process.argv[2];
if (!run) throw new Error("Provide the inspected snapshot directory");
const snapshot = JSON.parse(fs.readFileSync(path.join(run,"before-content.json"),"utf8"));
const file = snapshot.files.find(f => f.name === "コード" && f.type === "SERVER_JS");
if (!file) throw new Error("GAS main source not found");
const local = fs.readFileSync(path.join(__dirname,"../gas-readwrite (5).js"),"utf8").replace(/\r\n/g,"\n");
let remote = file.source.replace(/\r\n/g,"\n");
function block(text,start,end) {
  const a=text.indexOf(start), b=text.indexOf(end,a);
  if(a<0||b<0) throw new Error("Source block not found: "+start);
  return text.slice(a,b);
}
function replaceOnce(oldText,newText) {
  const a=remote.indexOf(oldText);
  if(a<0||remote.indexOf(oldText,a+oldText.length)>=0) throw new Error("Remote source differs from expected version");
  remote=remote.slice(0,a)+newText+remote.slice(a+oldText.length);
}
const newPreview=block(local,"function previewFc2Schedule(","function matchesFc2ImportMode(");
const oldPreview=newPreview.replace('    // 学年未記載の練習も候補には出すが、管理者が確認して個別に選択する。\n    .filter(r => includesFourthGrade(r.grade) || (mode !== "match" && !String(r.grade || "").trim()))', '    .filter(r => includesFourthGrade(r.grade))');
if(oldPreview===newPreview) throw new Error("Preview patch not found");
replaceOnce(oldPreview,newPreview);
const newRows=block(local,"function extractFc2Rows(","function hasFc2YearMarker(");
const marker='    const monthVal = explicit.month || extractFc2Month(dateCells[0]);\n    const dayVal = explicit.day || extractFc2Day(dateCells[1]);\n';
const extra=block(newRows,'    const explicitYear = explicit.year', '    const weekday = vals[2]');
const oldRows=newRows.replace(marker+extra,'    const rowYear = explicit.year || extractFc2LatestYear(dateCells.join(" ")) || currentYear || (hasYearMarkers ? 0 : fallbackYear);\n'+marker);
if(oldRows===newRows) throw new Error("Year boundary patch not found");
replaceOnce(oldRows,newRows);
file.source=remote;
const combined=snapshot.files.filter(f=>f.type==="SERVER_JS").map(f=>f.source).join("\n");
new vm.Script(combined);
fs.writeFileSync(path.join(run,"prepared-content.json"),JSON.stringify(snapshot,null,2));
fs.writeFileSync(path.join(run,"prepared-combined.js"),combined);
console.log(JSON.stringify({prepared:path.join(run,"prepared-content.json"),changes:["previewFc2Schedule","extractFc2Rows"],syntax:"ok"}));

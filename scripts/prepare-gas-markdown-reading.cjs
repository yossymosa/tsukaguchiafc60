// Prepare only the sheet-value parsing fix in an inspected GAS snapshot.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const run = process.argv[2];
if (!run) throw new Error("Provide the inspected snapshot directory");
const snapshot = JSON.parse(fs.readFileSync(path.join(run, "before-content.json"), "utf8"));
const file = snapshot.files.find(f => f.name === "コード" && f.type === "SERVER_JS");
if (!file) throw new Error("GAS main source not found");
const local = fs.readFileSync(path.join(__dirname, "../gas-readwrite (5).js"), "utf8").replace(/\r\n/g, "\n");
const between = text => {
  const a = text.indexOf("function sheetToObjects("), b = text.indexOf("// オブジェクトをシートに1行追加", a);
  if (a < 0 || b < 0) throw new Error("Sheet reader not found");
  return text.slice(a, b);
};
const remote = file.source.replace(/\r\n/g, "\n");
const oldBlock = between(remote), newBlock = between(local);
const expected = newBlock
  .replace('          // セルのエラー値だけを除く。Markdownの見出し「# 試合分析」は文章として残す。', '          // エラー値（#N/A, #REF! 等）は空文字に')
  .replace("(typeof v === 'string' && /^#(?:N\\/A|REF!|VALUE!|DIV\\/0!|NAME\\?|NUM!|NULL!|ERROR!|SPILL!|CALC!|LOADING!)\\s*$/i.test(v.trim()))", "(typeof v === 'string' && v.startsWith('#'))");
if (oldBlock !== expected) throw new Error("Remote sheet reader differs from the expected version; review required");
file.source = remote.replace(oldBlock, newBlock);
const combined = snapshot.files.filter(f => f.type === "SERVER_JS").map(f => f.source).join("\n");
new vm.Script(combined);
fs.writeFileSync(path.join(run, "prepared-content.json"), JSON.stringify(snapshot, null, 2));
fs.writeFileSync(path.join(run, "prepared-combined.js"), combined);
console.log(JSON.stringify({prepared:path.join(run, "prepared-content.json"), changes:["sheetToObjects"], syntax:"ok"}));

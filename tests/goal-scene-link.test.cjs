const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
const source = html.slice(html.indexOf("function goalSceneYoutubeUrl("), html.indexOf("function parseKeeperSaves("));
const context = vm.createContext({URL, DEFAULT_FORMAT_TIME:15,
  normalizeHalfLabel: h => /^(2nd|後半|second|2)$/i.test(h) ? "2nd" : /^(3rd|third|3|3本目|三本目)$/i.test(h) ? "3rd" : "1st",
  parseFormatSelection: label => ({time:Number((label.match(/(\d+)\s*分/) || [])[1]) || 15})});
vm.runInContext(source, context);
const link = context.goalSceneYoutubeUrl;
const id = "abcdefghijk";
const video = `https://youtu.be/${id}?t=9`;
assert.equal(link({half:"後半",minute:"5",second:"07"},{second:video,full:"https://youtu.be/12345678901"},"15分 ハーフ"),`https://www.youtube.com/watch?v=${id}&t=307s`);
assert.equal(link({half:"2nd",minute:5,second:7},{full:video},"15分 ハーフ"),`https://www.youtube.com/watch?v=${id}&t=1207s`);
assert.equal(link({half:"3rd",minute:1,second:0},{full:video},"10分 3本"),`https://www.youtube.com/watch?v=${id}&t=1260s`);
assert.equal(link({half:"1st",minute:0,second:0},{first:`https://www.youtube.com/live/${id}?feature=share`},""),`https://www.youtube.com/watch?v=${id}&t=0s`);
for (const goal of [{half:"1st",minute:""},{half:"不明",minute:5},{half:"1st",minute:5,second:60}]) assert.equal(link(goal,{full:video},""),"");
for (const url of ["javascript:alert(1)","https://example.com/watch?v=abcdefghijk","https://youtube.com/playlist?list=abc"]) assert.equal(link({half:"1st",minute:1},{first:url},""),"");
assert.equal(link({half:"2nd",minute:1},{first:video},""),"");
assert.match(html,/sceneUrl&&h\("a",\{href:sceneUrl,target:"_blank",rel:"noopener noreferrer"/);
console.log("Goal scene video links passed");

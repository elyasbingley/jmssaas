const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { DatabaseSync } = require("node:sqlite");
const { initialise, addNote, allNotes, filename } = require("./store");
test("beta identity and offline boundaries", () => {
  const app = require("../app.config.js").expo;
  assert.equal(app.android.package,"au.bingley.jmssaas.beta");
  assert.equal(app.name,"JMS Beta");
  assert.equal(app.updates.enabled,false);
  assert.ok(app.android.blockedPermissions.includes("android.permission.INTERNET"));
  assert.equal(require("../package.json").main,"beta/index.js");
  assert.deepEqual(Object.keys(require("../eas.json").build),["pixel-beta"]);
  assert.equal(filename,"pixel-trial-v1.sqlite");
  for (const file of ["index.js","store.js"]) {
    const code=fs.readFileSync(path.join(__dirname,file),"utf8");
    assert.doesNotMatch(code,/supabase|https?:|\.connect\(|\.\.\/|process\.env|fetch\(|Linking\.|expo-router/i);
  }
});
test("isolated SQLite, relaunch, upgrade seed and job boundaries", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"jms-beta-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const open = ()=>new DatabaseSync(path.join(dir,filename));
  let conn = open();
  const db = { execute:(sql,params=[])=>conn.prepare(sql).run(...params), getAll:sql=>conn.prepare(sql).all() };
  const rows = await initialise(db);
  assert.equal(rows.length,3);
  await addNote(db,"B02","Field trial 'one'");
  await assert.rejects(addNote(db,"B02","  "));
  await assert.rejects(addNote(db,"live","invalid"));
  conn.close();
  conn=open();
  assert.equal((await initialise(db)).length,3);
  const notes=await allNotes(db);
  assert.equal(notes.length,1);
  assert.equal(notes[0].job,"B02");
  assert.equal(notes[0].body,"Field trial 'one'");
  conn.close();
});

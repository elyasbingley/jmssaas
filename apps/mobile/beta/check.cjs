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
  assert.equal(app.android.versionCode,4);
  assert.ok(!app.android.blockedPermissions.includes("android.permission.CAMERA"));
  assert.ok(app.android.blockedPermissions.includes("android.permission.RECORD_AUDIO"));
  assert.equal(app.plugins.find(([p])=>p==="expo-camera")[1].recordAudioAndroid,false);
  const ui=fs.readFileSync(path.join(__dirname,"index.js"),"utf8");
  assert.equal((ui.match(/Linking\.openURL\(/g)||[]).length,2);
  assert.ok(ui.includes("Linking.openURL(call ? info.dial : info.directions)"));
  assert.ok(ui.includes("Linking.openURL(info.map)"));
  assert.equal(app.name,"JMS Beta");
  assert.equal(app.updates.enabled,false);
  assert.ok(app.android.blockedPermissions.includes("android.permission.INTERNET"));
  assert.equal(require("../package.json").main,"beta/index.js");
  assert.deepEqual(Object.keys(require("../eas.json").build),["pixel-beta"]);
  assert.equal(filename,"pixel-trial-v1.sqlite");
  for (const file of ["index.js","store.js","Capture.js","photos.js","db.js"]) {
    const code=fs.readFileSync(path.join(__dirname,file),"utf8");
    assert.doesNotMatch(code,/supabase|https?:|\.connect\(|\.\.\/|process\.env|fetch\(|expo-router/i);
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
  const { contact, addPhoto, allPhotos } = require("./store");
  assert.equal(contact(rows[1]).dial,"tel:0491570156");
  for(const row of rows) {
    const c = contact(row);
    assert.ok(c.address.includes(row.suburb));
    assert.equal(decodeURIComponent(c.directions),"google.navigation:q="+c.address);
    assert.equal(decodeURIComponent(c.map),"geo:0,0?q="+c.address);
  }
  await addPhoto(db,"B03","file:///test.jpg");
  await assert.rejects(addPhoto(db,"B01","https://example.org/photo"));
  conn.close();
  conn=open();
  assert.equal((await initialise(db)).length,3);
  assert.deepEqual((await allPhotos(db)).map(p=>[p.job,p.uri]),[["B03","file:///test.jpg"]]);
  const notes=await allNotes(db);
  assert.equal(notes.length,1);
  assert.equal(notes[0].job,"B02");
  assert.equal(notes[0].body,"Field trial 'one'");
  conn.close();
});

test("beta pins the root compiler to the Kotlin version used for KSP without Stripe", () => {
  const plugins = require("../app.config.js").expo.plugins;
  const [path, { kotlinVersion }] = plugins.find(([name]) => name.endsWith("withBetaKotlin.js"));
  assert.equal(kotlinVersion, "2.2.0");
  assert.equal(plugins.find(([name]) => name === "expo-build-properties")[1].android.kotlinVersion, kotlinVersion);
  assert.ok(!plugins.some(([name]) => /stripe|tapToPay/i.test(name)));
  assert.ok(!require("../package.json").dependencies["@stripe/stripe-terminal-react-native"]);
  const { pinCompiler } = require("../" + path);
  const original = "    classpath('org.jetbrains.kotlin:kotlin-gradle-plugin')";
  const pinned = '    classpath("org.jetbrains.kotlin:kotlin-gradle-plugin:2.2.0")';
  for (const line of [original, pinned, pinned.replace("2.2.0", "2.1.20")]) {
    assert.equal(pinCompiler(line, kotlinVersion), pinned);
  }
  assert.throws(() => pinCompiler("", kotlinVersion));
  assert.throws(() => pinCompiler(original + "\n" + original, kotlinVersion));
});

test("review survives restart, rejects incomplete batches and isolates jobs",async t=>{
  const {queuePhoto,decide,pending,finish,allPhotos,addPhoto}=require("./store");
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jms-upgrade-"));
  const open=()=>new DatabaseSync(path.join(dir,filename));
  let conn=open();
  t.after(()=>{conn.close();fs.rmSync(dir,{recursive:true,force:true});});
  const db={execute:(sql,p=[])=>conn.prepare(sql).run(...p),getAll:s=>conn.prepare(s).all()};
  await initialise(db);
  await addPhoto(db,"B02","file:///old.jpg");
  for(let i=0;i<40;i++)await queuePhoto(db,"B02","file:///capture-B02-"+i+".jpg");
  await queuePhoto(db,"B01","file:///capture-B01-last.jpg");
  const batch=async()=>(await pending(db)).filter(x=>x.job==="B02");
  await assert.rejects(decide(db,"B01",1,"delete"));
  await assert.rejects(finish(db,"B02",await batch()));
  await decide(db,"B02",1,"delete");
  conn.close();conn=open();await initialise(db);
  assert.equal((await batch())[0].decision,"delete");
  for(const p of await batch())await decide(db,"B02",p.id,p.id%2?"keep":"delete");
  const stale=await batch();
  await decide(db,"B02",2,"keep");
  await assert.rejects(finish(db,"B02",stale));
  conn.exec("CREATE TEMP TRIGGER fail_save BEFORE INSERT ON beta_photos WHEN NEW.uri LIKE '%-4.jpg' BEGIN SELECT RAISE(ABORT,'test'); END");
  await assert.rejects(finish(db,"B02",await batch()));
  assert.equal((await allPhotos(db)).length,1);
  assert.equal((await batch()).length,40);
  conn.exec("DROP TRIGGER fail_save");
  const deleted=await finish(db,"B02",await batch());
  assert.equal(deleted.length,19);
  assert.ok(!deleted.includes("file:///old.jpg"));
  assert.equal((await allPhotos(db)).length,22);
  assert.deepEqual((await pending(db)).map(p=>p.job),["B01"]);
});

test("shutter reads pressed only inside its Pressable callback",()=>{
  const capture=fs.readFileSync(path.join(__dirname,"Capture.js"),"utf8");
  assert.match(capture,/\{\(\{pressed\}\)=>\s*<View style=\{\[s\.disc,pressed/);
  assert.doesNotMatch(capture,/useCameraPermissions/);
});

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
  assert.equal(app.android.versionCode,15);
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
  for (const file of ["index.js","store.js","Capture.js","photos.js","db.js","Gallery.js","Markup.js","drawing.js","Diary.js","versions.js","completion.js","CompletionPanel.js","Navigation.js","routes.js","homeLayout.js","Dashboard.js","JobList.js","jobListModel.js","schedule.js","Calendar.js","Settings.js","preferences.js","billing.js","JobDocuments.js"]) {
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

test("one URI retains editable marks from review to album and across folder changes",async t=>{
  const {queuePhoto,decide,pending,finish,allPhotos,writeMarks,readMarks,folders,folderName,move,swap}=require("./store");
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"markup-"));
  const open=()=>new DatabaseSync(path.join(dir,filename));
  let conn=open();
  t.after(()=>{conn.close();fs.rmSync(dir,{recursive:true,force:true});});
  const db={execute:(s,p=[])=>conn.prepare(s).run(...p),getAll:(s,p=[])=>conn.prepare(s).all(...p)};
  await initialise(db);
  const uri="file:///capture-B01-1.jpg",other="file:///capture-B01-2.jpg",gone="file:///capture-B01-3.jpg";
  const marks=[{tool:"Arrow",points:[[.1,.2],[.6,.7]],color:"#fff",size:5}];
  for(const u of [uri,other,gone])await queuePhoto(db,"B01",u);
  await writeMarks(db,"B01",uri,marks);
  await writeMarks(db,"B01",gone,marks);
  await assert.rejects(writeMarks(db,"B02",uri,marks));
  for(const p of await pending(db))await decide(db,p.job,p.id,p.uri===gone?"delete":"keep");
  await finish(db,"B01",await pending(db));
  conn.close();conn=open();await initialise(db);
  assert.deepEqual(await readMarks(db,"B01",uri),marks);
  assert.deepEqual(await readMarks(db,"B01",gone),[]);
  assert.deepEqual(await readMarks(db,"B01",other),[]);
  assert.deepEqual((await allPhotos(db)).map(p=>p.marked),[0,1]);
  await folderName(db,"B01",null,"Roof tiles");await folderName(db,"B01",null,"Gutters");
  const [a,b]=await folders(db,"B01");
  await folderName(db,"B01",b.id,"Sarking");await swap(db,"B01",a.id,b.id);
  assert.deepEqual((await folders(db,"B01")).map(g=>g.name),["Sarking","Roof tiles"]);
  await assert.rejects(move(db,"B02",[uri],a.id));
  await assert.rejects(move(db,"B01",[uri,"bad"],b.id));
  assert.ok((await allPhotos(db)).every(p=>p.folder===null));
  await move(db,"B01",[uri,other],b.id);
  assert.ok((await allPhotos(db)).every(p=>p.folder===b.id));
  await writeMarks(db,"B01",uri,[{...marks[0],size:16}]);
  assert.equal((await readMarks(db,"B01",uri))[0].size,16);
  await writeMarks(db,"B01",uri,[]);
  assert.deepEqual((await allPhotos(db)).map(p=>p.uri),[other,uri]);
});
test("page limits and markup coordinates on letterboxed and zoomed images",()=>{
 const {frame,point,shift,page}=require("./drawing");
 const box={width:400,height:800};
 assert.deepEqual(point(frame(box,2),200,400),[.5,.5]);
 assert.deepEqual(point(frame(box,2,3,100,0),300,400),[.5,.5]);
 assert.deepEqual(shift([[0,.25],[.5,.75]],1,-1),[[.5,0],[1,.5]]);
 assert.deepEqual([-10,0,410,798,1300].map(x=>page(x,400,3)),[0,0,1,2,2]);
});
test("legacy notes gain one undated original and edits and restores survive reopening",async t=>{
  const {revise,noteHistory,matchingNotes}=require("./versions");
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"jms-history-"));
  const open=()=>new DatabaseSync(path.join(dir,filename));
  let conn=open();
  t.after(()=>{conn.close();fs.rmSync(dir,{recursive:true,force:true});});
  const db={execute:(s,p=[])=>conn.prepare(s).run(...p),getAll:(s,p=[])=>conn.prepare(s).all(...p)};
  conn.exec("CREATE TABLE beta_notes (id INTEGER PRIMARY KEY,job TEXT NOT NULL,body TEXT NOT NULL); INSERT INTO beta_notes VALUES(1,'B01','Practice lockbox 1234')");
  await initialise(db);await initialise(db);
  const history=()=>noteHistory(db,"B01",1);
  assert.equal((await history()).length,1);
  assert.equal((await history())[0].saved_at,null);
  await addNote(db,"B02","A different job");
  assert.ok(Date.parse((await noteHistory(db,"B02",2))[0].saved_at));
  await revise(db,"B01",1,1,{body:"Check the roof"});
  await assert.rejects(revise(db,"B01",1,1,{body:"stale edit"}));
  await assert.rejects(revise(db,"B02",1,2,{restore:1}));
  await assert.rejects(revise(db,"B01",1,2,{body:"  "}));
  await assert.rejects(revise(db,"B01",1,2,{body:" Check the roof "}));
  assert.equal((await matchingNotes(db,"B01","LOCKBOX")).length,1);
  assert.equal((await matchingNotes(db,"B02","lockbox")).length,0);
  assert.equal((await noteHistory(db,"B02",1)).length,0);
  await revise(db,"B01",1,2,{restore:1});
  conn.close();conn=open();await initialise(db);
  assert.deepEqual((await history()).map(v=>[v.revision,v.body,v.restored_from]),[
    [3,"Practice lockbox 1234",1],[2,"Check the roof",null],[1,"Practice lockbox 1234",null]]);
  assert.equal((await allNotes(db)).find(n=>n.id===1).body,"Practice lockbox 1234");
  await revise(db,"B01",1,3,{restore:2});
  assert.equal((await history())[0].body,"Check the roof");
  assert.equal((await history()).length,4);
});
test("failed note writes cannot separate the diary from version history",async t=>{
  const {revise,noteHistory}=require("./versions");
  const conn=new DatabaseSync(":memory:");
  t.after(()=>conn.close());
  const db={execute:(s,p=[])=>conn.prepare(s).run(...p),getAll:(s,p=[])=>conn.prepare(s).all(...p)};
  await initialise(db);await addNote(db,"B03","Before");
  conn.exec("CREATE TEMP TRIGGER fail_edit BEFORE UPDATE ON beta_notes BEGIN SELECT RAISE(ABORT,'test'); END");
  await assert.rejects(revise(db,"B03",1,1,{body:"After"}));
  assert.equal((await noteHistory(db,"B03",1)).length,1);
  assert.equal((await allNotes(db))[0].body,"Before");
  conn.exec("CREATE TEMP TRIGGER fail_version BEFORE INSERT ON beta_note_versions BEGIN SELECT RAISE(ABORT,'test'); END");
  await assert.rejects(addNote(db,"B02","Missing history"));
  assert.equal(conn.prepare("SELECT count(*) AS n FROM beta_notes").get().n,1);
});

const {finish,reopen,saveRules,rulesForJobs,completed,assess,modes}=require("./completion");
test("completion matrix, isolation, reopen and persistence", async t=>{
 const conn=new DatabaseSync(":memory:");
 t.after(()=>conn.close());
 const db={execute:(q,p=[])=>conn.prepare(q).run(...p),getAll:(q,p=[])=>conn.prepare(q).all(...p)};
 await initialise(db);
 assert.deepEqual({...await rulesForJobs(db)},{photos:"Remind",notes:"Remind"});
 await addNote(db,"B02","Other job");
 conn.exec("INSERT INTO beta_photos(job,uri) VALUES ('B02','other'); INSERT INTO beta_review(job,uri,decision) VALUES ('B01','pending','keep')");
 for(const photos of modes)for(const notes of modes){
 const rules={photos,notes};
 await saveRules(db,rules);
 for(const p of [0,1])for(const n of [0,1]){
 conn.exec("SAVEPOINT scenario");
 if(p)conn.exec("INSERT INTO beta_photos(job,uri) VALUES ('B01','saved')");
 if(n)await addNote(db,"B01","Saved note");
 const blocked=(!p&&photos==="Required")||(!n&&notes==="Required");
 const warn=(!p&&photos==="Remind")||(!n&&notes==="Remind");
 assert.deepEqual(assess(rules,{photos:p,notes:n}),{blocked,warn});
 for(const skip of [false,true]){
 if(blocked||(warn&&!skip))await assert.rejects(finish(db,"B01",skip));
 else{
 await finish(db,"B01",skip);
 assert.deepEqual(await completed(db),["B01"]);
 await reopen(db,"B01");
 }
 assert.deepEqual(await completed(db),[]);
 }
 conn.exec("ROLLBACK TO scenario; RELEASE scenario");
 }}
 await finish(db,"B02");
 await saveRules(db,{photos:"Required",notes:"Optional"});
 await initialise(db);
 assert.deepEqual(await completed(db),["B02"]);
 assert.deepEqual({...await rulesForJobs(db)},{photos:"Required",notes:"Optional"});
 await reopen(db,"B02");
 assert.equal((await allNotes(db))[0].body,"Other job");
 await finish(db,"B02");
 await assert.rejects(finish(db,"B99",true));
});

test("quick actions retain the active section and Back returns home",()=>{
 const {tabs,destination,practiceAgenda}=require("./routes");
 assert.deepEqual(tabs,["Home","Jobs","Add","Calendar","More"]);
 for(const tab of tabs.filter(t=>t!=="Add")){
   assert.deepEqual(destination(tab,"Add"),{tab,quick:true});
   assert.deepEqual(destination(tab,"back"),{tab:"Home",quick:false});
   assert.deepEqual(destination(tab,"Jobs"),{tab:"Jobs",quick:false});
 }
 const jobs=["B01","B02","B03"];
 const days=practiceAgenda(new Date(2026,11,31),jobs);
 assert.deepEqual(days.map(d=>d.date),[31,1,2]);
 assert.deepEqual(days.flatMap(d=>d.jobs),jobs);
});

test("More after loading settings never requires a job or renders a hidden checklist",()=>{
  const {panelState}=require("./completion");
  const rules={photos:"Required",notes:"Remind"};
  for(const page of [null,"settings",null,"settings",null]){
    const state=panelState(true,page,rules);
    assert.equal(state.visible,page==="settings");
    assert.equal(state.settings,page==="settings");
  }
  assert.equal(panelState(true,"check",rules).visible,false);
  assert.equal(panelState(false,"check",rules,{photos:0,notes:1}).blocked,true);
});

test("Home restores independent role layouts, prevents empty layouts and excludes technician finances",async t=>{
 const {loadHome,saveHome,adjust,normalise,defaults}=require("./homeLayout");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"beta-home-"));
 const open=()=>new DatabaseSync(path.join(dir,filename));
 let conn=open();
 t.after(()=>{conn.close();fs.rmSync(dir,{recursive:true,force:true})});
 const db={execute:(q,p=[])=>conn.prepare(q).run(...p),getAll:(q,p=[])=>conn.prepare(q).all(...p)};
 await initialise(db);
 await addNote(db,"B01","Existing");
 const {layout}=await loadHome(db);
 assert.deepEqual(layout.Owner,defaults.Owner);
 const order=adjust(adjust(layout.Owner,"today",-1),"next",0);
 assert.deepEqual(order,["today","business","pending","jobs"]);
 assert.deepEqual(adjust(["next"],"next",0),["next"]);
 assert.deepEqual(adjust(["jobs"],"pending",0),["jobs","pending"]);
 await saveHome(db,{Owner:order,Technician:["jobs","business","jobs","unknown"],role:"Technician"});
 conn.close();conn=open();
 const saved=await loadHome(db);
 assert.deepEqual(saved.layout,{Owner:order,Technician:["jobs"],role:"Technician"});
 assert.equal((await allNotes(db))[0].body,"Existing");
 assert.deepEqual(normalise({Technician:["business"]}).Technician,defaults.Technician);
 conn.exec("UPDATE beta_home SET layout='bad'");
 assert.deepEqual((await loadHome(db)).layout.Owner,defaults.Owner);
});
test("dashboard progress follows the calendar and reopens the first outstanding visit",()=>{
 const {visits}=require("./homeLayout");
 const jobs=["B01","B02","B03"].map(id=>({id}));
 const plan=(...ids)=>visits(new Date(),jobs,ids);
 assert.equal(plan().next.job.id,"B01");
 assert.equal(plan("B01").next.job.id,"B02");
 assert.equal(plan("B01","B02").next.when,"Tomorrow");
 assert.equal(plan("B01","B02").finished,2);
 assert.equal(plan("B01","B02","B03").next,undefined);
 assert.equal(plan("B02","B03").next.job.id,"B01");
 assert.equal(visits(new Date(),[],[]).next,undefined);
});
test("Jobs searches contacts and work, combines filters and reflects completed jobs",async t=>{
 const {listRows,initial}=require("./jobListModel");
 const conn=new DatabaseSync(":memory:");t.after(()=>conn.close());
 const jobs=await initialise({execute:(q,p=[])=>conn.prepare(q).run(...p),getAll:(q,p=[])=>conn.prepare(q).all(...p)});
 const ids=(query="",change={},done=[])=>listRows(jobs,done,{...initial,...change,query}).map(r=>r.job.id);
 assert.deepEqual(ids(),["B01","B02","B03"]);
 for(const q of [" b02 ","tile SAM","Mount Druitt","Ayres Grove","2770","+61 491 570 156","0491570156"])assert.deepEqual(ids(q),["B02"]);
 assert.deepEqual(ids("casey",{category:"Inspections",stage:"Inspection"}),["B03"]);
 assert.deepEqual(ids("casey",{stage:"Accepted"}),[]);
 assert.deepEqual(ids("",{stage:"Completed"},["B01"]),["B01"]);
 assert.deepEqual(ids("",{stage:"Quote request"},["B01"]),[]);
 assert.deepEqual(ids("",{sort:"Job number"}),["B03","B02","B01"]);
 assert.deepEqual(ids("",{sort:"Stage"}),["B02","B03","B01"]);
 assert.deepEqual(ids("",{sort:"Category"}),["B03","B01","B02"]);
});
test("Jobs tab always opens list, detail and quick actions return correctly",()=>{
 const {jobRoute}=require("./jobListModel");
 const list=jobRoute({tab:"Home"},"Jobs");
 assert.deepEqual(list,{tab:"Jobs",detail:false,quick:false});
 const detail=jobRoute(list,"detail");
 assert.ok(detail.detail);
 assert.deepEqual(jobRoute(detail,"back"),list);
 assert.deepEqual(jobRoute(detail,"Jobs"),list);
 assert.deepEqual(jobRoute(jobRoute(detail,"Add"),"dismiss"),detail);
 assert.equal(jobRoute(list,"back").tab,"Home");
});
test("calendar ranges, leap years, local dates and back navigation",()=>{
 const {shift,month,range,clock}=require("./schedule");
 assert.equal(month("2028-01-31",1),"2028-02-29");
 assert.equal(month("2028-02-29",12),"2029-02-28");
 assert.equal(shift("2026-10-04",1),"2026-10-05");
 assert.deepEqual(range("2027-01-01","Week").slice(-3),["2027-01-01","2027-01-02","2027-01-03"]);
 assert.equal(range("2026-12-31","Month").length,42);
 assert.equal(clock(720),"12:00 pm");assert.equal(clock(1440),"12:00 am");
 const {jobRoute}=require("./jobListModel");
 assert.equal(jobRoute(jobRoute({tab:"Calendar"},"detail"),"back").tab,"Calendar");
});
test("calendar upgrade, overlap, multiple visits, move, persistence and removal", async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"schedule-"));
 const open=()=>new DatabaseSync(path.join(dir,filename));
 let conn=open();
 t.after(()=>{conn.close();fs.rmSync(dir,{recursive:true,force:true})});
 const db={execute:(q,p=[])=>conn.prepare(q).run(...p),getAll:(q,p=[])=>conn.prepare(q).all(...p)};
 const {key,shift,local,attach,conflicts,writeVisit,loadSchedule,timeline}=require("./schedule");
 const {visits}=require("./homeLayout"),{listRows,initial}=require("./jobListModel");
 const jobs=await initialise(db),today=key(),tomorrow=shift(today,1);
 await addNote(db,"B01","Retain");
 const first=await loadSchedule(db,today);
 assert.equal(first.length,3);
 const extra={job:"B03",day:today,start:465,duration:30};
 assert.equal(conflicts(first,extra).length,1);
 assert.equal(conflicts(first,{...extra,duration:15}).length,0);
 assert.equal(conflicts(first,first[0]).length,0);
 const id=await writeVisit(db,extra);
 let saved=attach(jobs,await loadSchedule(db));
 assert.equal(saved[2].visits.length,2);
 assert.equal(visits(local(today),saved,[]).next.job.id,"B03");
 assert.equal(listRows(saved,[],initial)[0].job.id,"B03");
 await assert.rejects(writeVisit(db,{...extra,id,job:"B01"}));
 await assert.rejects(writeVisit(db,{...extra,start:1425}));
 await assert.rejects(writeVisit(db,{...extra,day:"2027-02-29"}));
 await writeVisit(db,{...extra,id,day:tomorrow,start:600});
 conn.close();conn=open();
 await initialise(db);
 const reopened=await loadSchedule(db,tomorrow);
 assert.equal(reopened.length,4);
 assert.equal(reopened.find(v=>v.id===id).start,600);
 assert.equal(visits(local(today),attach(jobs,reopened),[]).rows.length,2);
 for(const v of reopened)await writeVisit(db,v,true);
 const empty=await loadSchedule(db,tomorrow);
 assert.equal(empty.length,0);
 saved=attach(jobs,empty);
 assert.equal(timeline(saved,today).length,0);
 assert.equal(visits(local(today),saved,[]).next,undefined);
 assert.equal(listRows(saved,[],initial).length,3);
 assert.equal(listRows(saved,[],initial)[0].visit,"Unscheduled");
 assert.equal((await allNotes(db))[0].body,"Retain");
});
test("Personal settings persist and reset without changing practice data or completion rules",async t=>{
 const {loadPreferences,savePreferences,standard,visitDefaults,listDefaults}=require("./preferences");
 const {loadSchedule}=require("./schedule");
 const {loadHome,saveHome}=require("./homeLayout");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"prefs-"));
 const open=()=>new DatabaseSync(path.join(dir,filename));
 let conn=open();
 t.after(()=>{conn.close();fs.rmSync(dir,{recursive:true,force:true})});
 const db={execute:(q,p=[])=>conn.prepare(q).run(...p),getAll:(q,p=[])=>conn.prepare(q).all(...p)};
 await initialise(db);
 const records=await loadSchedule(db);
 await addNote(db,"B03","Existing");
 await saveRules(db,{photos:"Required",notes:"Optional"});
 const {layout}=await loadHome(db);
 const preview=await saveHome(db,{...layout,role:"Technician",Technician:["today"]});
 assert.deepEqual(await loadPreferences(db),standard);
 const chosen={launch:"Calendar",mode:"Month",sort:"Stage",start:450,duration:90,motion:"Reduced",vibrate:"Off"};
 await savePreferences(db,chosen);
 conn.close();conn=open();
 const saved=await loadPreferences(db);
 assert.deepEqual(saved,chosen);
 assert.deepEqual(visitDefaults("2026-12-25","B01",saved),{job:"B01",day:"2026-12-25",start:450,duration:90});
 assert.equal(listDefaults(saved).sort,"Stage");
 await assert.rejects(savePreferences(db,{...chosen,start:1020,duration:480}));
 assert.deepEqual(await loadPreferences(db),chosen);
 await savePreferences(db,standard);
 assert.deepEqual(await loadPreferences(db),standard);
 assert.deepEqual(await loadSchedule(db),records);
 assert.equal((await allNotes(db))[0].body,"Existing");
 assert.deepEqual((await loadHome(db)).layout,preview);
 assert.equal((await rulesForJobs(db)).photos,"Required");
 conn.exec("UPDATE beta_preferences SET settings='bad'");
 assert.deepEqual(await loadPreferences(db),standard);
});
test("Personal preferences reject invalid screens and never contain access rights",()=>{
 const {clean,standard}=require("./preferences");
 assert.deepEqual(clean({launch:"Add",sort:"unknown",mode:"Invalid",role:"Owner",start:-1,duration:0}),standard);
});
test("Draft amounts use cents, fractional quantities and GST rounded on each taxable line",()=>{
 const {money,totals,draft,validate}=require("./billing");
 const d=draft("B01","quote");
 const item={description:"Flashing",qty:"1.25",price:"80.04",gst:true};
 d.lines=[item,{...item,qty:"2",price:"5.25",gst:false}];
 assert.deepEqual(validate(d),{subtotal:11055,gst:1001,total:12056,amounts:[10005,1050]});
 assert.equal(money(1234567),"$12,345.67");
 for(const qty of ["","0","1.555","-1","1e3"])assert.throws(()=>totals([{...item,qty}]));
 for(const price of ["","-1","a","1.001"])assert.throws(()=>totals([{...item,price}]));
 assert.throws(()=>validate({...d,date:"2026-02-29"}));
 assert.throws(()=>validate({...d,lines:[{...item,description:" "}]}));
});
test("Practice billing links jobs, isolates clients, converts once and survives restart",async t=>{
 const {initBilling,draft,saveDocument,documents,convert}=require("./billing");
 const {loadHome,saveHome}=require("./homeLayout");
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"beta-bills-"));
 const open=()=>new DatabaseSync(path.join(dir,filename));
 let conn=open();
 t.after(()=>{conn.close();fs.rmSync(dir,{recursive:true,force:true})});
 const db={execute:(q,p=[])=>conn.prepare(q).run(...p),getAll:(q,p=[])=>conn.prepare(q).all(...p)};
 await initialise(db);
 await addNote(db,"B01","existing");
 await initBilling(db);
 const d=draft("B01","quote");
 d.lines[0].description="Repair";d.lines[0].price="125";d.date="2027-01-31";
 await assert.rejects(saveDocument(db,"B02",d));
 const id=await saveDocument(db,"B01",d);
 const [first]=await documents(db,"B01");
 assert.equal(first.id,id);
 await saveDocument(db,"B01",{...first,notes:"Scope"});
 await assert.rejects(saveDocument(db,"B01",first));
 await assert.rejects(convert(db,"B01",first));
 const [updated]=await documents(db,"B01");
 await assert.rejects(convert(db,"B02",updated));
 const attempts=await Promise.allSettled([convert(db,"B01",updated),convert(db,"B01",updated)]);
 assert.equal(attempts.filter(a=>a.status==="fulfilled").length,1);
 const [inv,source]=await documents(db,"B01");
 assert.equal(inv.source,id);assert.equal(source.invoice,inv.id);
 assert.equal(inv.date,"");assert.equal(inv.notes,"Scope");assert.deepEqual(inv.lines,d.lines);
 await assert.rejects(saveDocument(db,"B01",source));
 await assert.rejects(convert(db,"B01",inv));
 await saveDocument(db,"B01",{...inv,notes:"New terms",date:"2027-02-14"});
 assert.deepEqual(await documents(db,"B02"),[]);
 await saveDocument(db,"B02",{...d,kind:"invoice",job:"B02"});
 conn.close();conn=open();await initialise(db);
 const result=await documents(db,"B01");
 assert.equal(result.length,2);assert.equal(result[0].notes,"New terms");assert.equal(result[1].notes,"Scope");
 assert.equal((await documents(db,"B02"))[0].source,null);
 assert.equal((await allNotes(db))[0].body,"existing");
 const {layout}=await loadHome(db);await saveHome(db,{...layout,role:"Technician"});
 await assert.rejects(documents(db,"B01"));await assert.rejects(saveDocument(db,"B01",d));await assert.rejects(convert(db,"B01",updated));
});
test("JMS pricing and breakdown survive quote save, conversion and reopening",async t=>{
 const {computeItemizedLinePricing,calculateDocumentTotals,scaleItemizedLineForQuantity}=require("./shared");
 const {saveDocument,documents,convert,totals,asLine}=require("./billing");
 const conn=new DatabaseSync(":memory:");t.after(()=>conn.close());
 const db={execute:(q,p=[])=>conn.prepare(q).run(...p),getAll:(q,p=[])=>conn.prepare(q).all(...p)};
 await initialise(db);
 const item={...asLine({description:"Ridge",qty:"10",price:"0",gst:true},0),pricing_model:"itemized",unit:"lm",material_margin_percent:20,waste_percent:10,contingency_percent:5,tip_fees_cents:1500,travel_cost_cents:2000,equipment_hire_cents:5000,subcontractor_cost_cents:5500,is_subcontracted:true,subcontractor_margin_percent:10,crew:[{worker_name:"A",cost_rate_cents:5500,charge_out_rate_cents:11000,hours:3},{worker_name:"B",cost_rate_cents:2400,charge_out_rate_cents:5500,hours:2}],materials:[{description:"Compound",quantity:2,unit_cost_cents:5000}],internal_notes:"Private",warranty_text:"Sample"};
 item.unit_price_cents=computeItemizedLinePricing(item).unitPriceCents;
 const optional={...item,sort_order:1,is_optional:true,is_included:false};
 const lines=[item,optional];
 assert.equal(totals(lines).total,calculateDocumentTotals([item]).total_cents);
 assert.equal(scaleItemizedLineForQuantity(item,20).crew[0].hours,6);
 await saveDocument(db,"B03",{kind:"quote",job:"B03",date:"",notes:"",lines});
 const [quote]=await documents(db,"B03");
 assert.deepEqual(quote.lines,lines);
 await convert(db,"B03",quote);
 const [invoice]=await documents(db,"B03");
 assert.deepEqual(invoice.lines,lines);
 assert.equal(totals(invoice.lines).total,calculateDocumentTotals(lines).total_cents);
});
test("production editor uses practice-only catalogue sources in this build",async()=>{
 const bindings=require("./bindings");
 const {supabase:practice}=require("./catalogue");
 assert.equal(bindings["../lib/supabase"],"catalogue.js");
 const {data}=await practice.from("price_book_items").select("*").ilike("description","%ridge%").order("description").limit(20);
 assert.equal(data[0].pricing_model,"itemized");
 assert.equal((await practice.from("price_book_item_crew").select("*").eq("price_book_item_id",data[0].id)).data.length,1);
 assert.equal((await practice.from("price_book_item_variations").select("*").eq("price_book_item_id","tile")).data.length,1);
});
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { DatabaseSync } = require("node:sqlite");
const { initialise, addNote, allNotes, filename } = require("./store");
test("connected beta identity and isolation of legacy practice fixtures", () => {
  const app = require("../app.config.js").expo;
  assert.equal(app.android.package,"au.bingley.jmssaas.beta");
  assert.equal(app.android.versionCode,27);
  assert.ok(!app.android.blockedPermissions.includes("android.permission.CAMERA"));
  assert.ok(app.android.blockedPermissions.includes("android.permission.RECORD_AUDIO"));
  assert.equal(app.plugins.find(([p])=>p==="expo-camera")[1].recordAudioAndroid,false);
  assert.equal(app.version,"1.23.0");
  assert.equal(app.scheme,"jmssaas-beta");
  assert.equal(app.android.allowBackup,false);
  assert.equal(app.android.blockedPermissions.includes("android.permission.INTERNET"),false);
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname,"../metro.config.js"),"utf8"),/bindings|catalogue|resolveRequest/);
  const ui=fs.readFileSync(path.join(__dirname,"index.js"),"utf8");
  assert.equal((ui.match(/Linking\.openURL\(/g)||[]).length,2);
  assert.ok(ui.includes("Linking.openURL(call ? info.dial : info.directions)"));
  assert.ok(ui.includes("Linking.openURL(info.map)"));
  assert.equal(app.name,"JMS Beta");
  assert.equal(app.updates.enabled,false);
  assert.ok(app.android.permissions.includes("android.permission.INTERNET"));
  assert.equal(require("../package.json").main,"expo-router/entry");
  assert.deepEqual(Object.keys(require("../eas.json").build),["pixel-beta"]);
  assert.equal(filename,"pixel-trial-v1.sqlite");
  for (const file of ["CommsDesk.js","MessageEditors.js","communications.js","../lib/triggerCatalog.ts","SiteDesk.js","SiteFields.js","site.js","TradeDesk.js","commerce.js","TimeScreen.js","workweek.js","../components/Daybook.tsx","records.js","RecordBook.js","../components/FieldUI.tsx","../components/FieldBar.tsx","../lib/fieldModel.ts","Desk.js","field.js","index.js","store.js","Capture.js","photos.js","db.js","Gallery.js","Markup.js","drawing.js","Diary.js","versions.js","completion.js","CompletionPanel.js","Navigation.js","routes.js","homeLayout.js","Dashboard.js","JobList.js","jobListModel.js","schedule.js","Calendar.js","Settings.js","preferences.js","billing.js","JobDocuments.js"]) {
    let code=fs.readFileSync(path.join(__dirname,file),"utf8");
    if (["../components/Daybook.tsx","../components/FieldBar.tsx","../components/FieldUI.tsx"].includes(file)) {
      code=code.replaceAll('"../lib/use-themed-styles"','""');
    }
    assert.doesNotMatch(code.replaceAll('"../lib/triggerCatalog.ts"','""').replaceAll('"../../../packages/shared/src/reports.ts"','""').replaceAll('"../components/PoLineItemEditor"','""').replaceAll('"../components/CostBreakdown"','""').replaceAll('"../components/UnitPicker"','""').replaceAll('"../components/PriceBookItemizedFields"','""').replaceAll('"../../../packages/shared/src/timesheets"','""').replaceAll('"../components/Daybook"','""').replaceAll('"../components/FieldUI"','""').replaceAll('"../components/FieldBar"','""').replaceAll('"../lib/fieldModel"','""'),/supabase|https?:|\.connect\(|\.\.\/|process\.env|fetch\(|expo-router/i);
  }
});
test("isolated SQLite, relaunch, upgrade seed and job boundaries", async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"jms-beta-"));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const open = ()=>new DatabaseSync(path.join(dir,filename));
  let conn = open();
  const db = { execute:(sql,params=[])=>conn.prepare(sql).run(...params), getAll:(sql,p=[])=>conn.prepare(sql).all(...p) };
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

test("connected beta restores Tap to Pay and matches the Kotlin version used for KSP", () => {
  const plugins = require("../app.config.js").expo.plugins;
  const [, { kotlinVersion }] = plugins.find(([name]) => name.endsWith("withTapToPay.js"));
  assert.equal(kotlinVersion, "2.2.0");
  assert.equal(plugins.find(([name]) => name === "expo-build-properties")[1].android.kotlinVersion, kotlinVersion);
  assert.ok(!plugins.some(([name]) => name.endsWith("withBetaKotlin.js")));
  assert.ok(require("../package.json").dependencies["@stripe/stripe-terminal-react-native"]);
  const { pinCompiler } = require("../plugins/withBetaKotlin.js");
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
  const db={execute:(sql,p=[])=>conn.prepare(sql).run(...p),getAll:(s,p=[])=>conn.prepare(s).all(...p)};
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
test("Field jobs, separate Notes, assigned visits, stages and shifts",async t=>{
 const {createJob,rows,record,snapshot,punch,groups,put}=require("./field");
 const conn=new DatabaseSync(":memory:");
 t.after(()=>conn.close());
 const db={execute:(q,p=[])=>conn.prepare(q).run(...p),getAll:(q,p=[])=>conn.prepare(q).all(...p)};
 await initialise(db);
 const j=await createJob(db,{client:"Trial",phone:"",title:"Gutter clean",suburb:"Test",summary:"",stage:"Accepted",worker:"Owner"});
 assert.equal(j,"B04");
 await record(db,"Note","Personal");
 assert.equal((await allNotes(db)).length,0);
 await addNote(db,j,"Job only");
 assert.equal((await allNotes(db))[0].job,j);
 const {attach}=require("./schedule");
 const jobs=attach(await rows(db),[750,790].map(start=>({job:j,day:"2026-12-17",start,duration:30})));
 const at=new Date(2026,11,17,12);
 const g=groups(jobs,[],"Owner",at);
 assert.equal(g.today.length,1);
 assert.equal(g.mine.length,1);
 assert.equal(g.Accepted.length,2);
 assert.equal(groups(jobs,[j],"Technician",at).mine.length,0);
 assert.equal(groups(jobs,[j],"Technician",at).Completed.length,1);
 await punch(db,"Owner");await initialise(db);
 assert.ok((await snapshot(db)).local.clockOwner);
 await punch(db,"Owner");
 await put(db,"quickOwner",["Note","Task","Job","Client"]);
 const state=await snapshot(db);
 assert.equal(state.local.quickOwner[0],"Note");
 assert.equal(state.entries[0].kind,"Timesheet");
 assert.equal(state.entries[1].body,"Personal");
 assert.equal(state.local.clockOwner,null);
});
test("Live job filters count distinct bookings, midnight overlap, natural numbers and unique slots",()=>{
 const {four,replaceSlot,numberDesc,bookings}=require("../lib/fieldModel.ts");
 const a=four(["Task","Task","invalid"]);
 assert.deepEqual(a,["Task","Job","Note","Client"]);
 assert.deepEqual(replaceSlot(a,0,"Note"),["Note","Job","Task","Client"]);
 assert.deepEqual(["J2","J100","J10",null].sort(numberDesc),["J100","J10","J2",null]);
 const event=(job_card_id,start_at,end_at)=>({job_card_id,start_at,end_at});
 const {today,upcoming}=bookings([event("1","2026-12-16T22:00","2026-12-17T01:00"),event("1","2026-12-17T14:00","2026-12-17T15:00"),event("2","2026-12-18T00:00","2026-12-18T01:00"),event("3","2026-12-17T07:00","2026-12-17T08:00")],new Date(2026,11,17,12));
 assert.deepEqual([...today],["1","3"]);
 assert.deepEqual([...upcoming],["1","2"]);
});

test("Activity transitions and non-job calendar events stay separate from visits",async t=>{
 const {punch,snapshot}=require("./field");
 const {events,writeEvent,loadSchedule}=require("./schedule");
 const conn=new DatabaseSync(":memory:");
 t.after(()=>conn.close());
 const db={execute:(q,p=[])=>conn.prepare(q).run(...p),getAll:(q,p=[])=>conn.prepare(q).all(...p)};
 await initialise(db);
 await assert.rejects(punch(db,"Owner","Break"));
 await punch(db,"Owner");await punch(db,"Owner","Travel");await punch(db,"Owner","Admin");
 assert.equal((await snapshot(db)).local.activityOwner.name,"Admin");
 await punch(db,"Owner");
 assert.equal((await snapshot(db)).entries.length,3);
 assert.equal((await snapshot(db)).local.activityOwner,null);
 const visits=await loadSchedule(db);
 const v={title:"Site training",day:"2026-12-18",start:0,duration:1440,allDay:true,task:2,location:"Office"};
 const id=await writeEvent(db,v);
 assert.ok(id<0);
 assert.equal((await events(db))[0].location,"Office");
 await writeEvent(db,{...v,id,day:"2026-12-19"});
 assert.equal((await events(db))[0].day,"2026-12-19");
 await writeEvent(db,{...v,id},true);
 assert.equal((await events(db)).length,0);
 assert.deepEqual(await loadSchedule(db),visits);
});

test("1.14 preserves old entries, links clients, updates jobs and keeps personal notes separate",async t=>{
 const {record,snapshot,rows}=require("./field"),{clients,saveEntry,editJob,validate,links,tags,margin}=require("./records"),{contact}=require("./store");
 const conn=new DatabaseSync(":memory:");
 t.after(()=>conn.close());
 const db={execute:(q,p=[])=>conn.prepare(q).run(...p),getAll:(q,p=[])=>conn.prepare(q).all(...p)};
 const jobs=await initialise(db);
 await record(db,"Note","Original personal note");
 await record(db,"Task","Old task","B01");
 await record(db,"Client","Customer");
 await addNote(db,"B01","Job only");
 await initialise(db);
 const [c,task,note]=(await snapshot(db)).entries;
 assert.equal(clients(jobs,[c],contact).length,4);
 const owner=clients(jobs,[c],contact).find(x=>x.body===jobs[0].client);
 await saveEntry(db,{...owner,body:"Updated",phone:"0400000000",contacts:[{Name:"A",primary:true}]},owner.body);
 const j=(await rows(db))[0];
 assert.equal(j.client,"Updated");
 assert.equal(contact(j).phone,"0400000000");
 await editJob(db,{...j,title:"New title",extra:{agencyJob:true,charged:"200.20",labour:"90",materials:"10.10"}});
 assert.equal(contact((await rows(db))[0]).title,"New title");
 assert.equal(margin((await snapshot(db)).local["job:B01"]),100.1);
 await saveEntry(db,{...task,status:"Done",quadrant:"Do",subtasks:[{body:"Photo",done:true}]});
 await saveEntry(db,{...note,text:"#Leak #leak [[Daily]]",notebook:"Office"});
 await initialise(db);
 const latest=(await snapshot(db)).entries;
 assert.equal(latest.find(e=>e.id===task.id).done,1);
 assert.equal(latest.find(e=>e.id===task.id).job,"B01");
 const saved=latest.find(e=>e.id===note.id);
 assert.equal(saved.notebook,"Office");
 assert.deepEqual(tags(saved.text),["leak"]);
 assert.deepEqual(links(saved.text),["Daily"]);
 assert.ok(validate({...task,due:"2026-02-30"}));
 await saveEntry(db,{...saved,archived:true});
 assert.ok(!(await snapshot(db)).entries.some(e=>e.id===saved.id));
 assert.equal((await allNotes(db))[0].body,"Job only");
});

test("Practice tools calculate dimensions, waste and counted runs",()=>{
 const {measure}=require("./records");
 assert.equal(measure({kind:"Concrete",Length:"5",Width:"2",Depth:"0.1",Waste:"10"}),"1.100 m³  ·  119 bags");
 assert.equal(measure({kind:"Roof area",Length:5,Width:2,Pitch:60}),"20.00 m²");
 assert.equal(measure({kind:"Linear runs",items:[{qty:2.5},{qty:4}]}),"6.50 m");
});

test("Weekly totals use shared JMS shift math, keep manual records isolated and exclude loose time",async t=>{
 const {registerHooks}=require("node:module");
 const hook=registerHooks({resolve(spec,ctx,next){
  return next(spec==="./analytics"&&ctx.parentURL?.endsWith("/timesheets.ts")?"./analytics.ts":spec,ctx);
 }});
 let math;
 try{math=require("../../../packages/shared/src/timesheets.ts")}finally{hook.deregister()}
 const {weekData,inputTime,stamp}=require("./workweek");
 const {manualTime,snapshot,record}=require("./field");
 const conn=new DatabaseSync(":memory:");
 t.after(()=>conn.close());
 const db={execute:(q,p=[])=>conn.prepare(q).run(...p),getAll:(q,p=[])=>conn.prepare(q).all(...p)};
 await initialise(db);
 await record(db,"Timesheet","Owner · previous beta");
 const start=inputTime("2024-05-06 08:00");
 assert.equal(stamp(start),"2024-05-06 08:00");
 assert.ok(Number.isNaN(inputTime("2024-02-30 09:00")));
 const save=(type,a,b,job)=>manualTime(db,"Owner",{type,start:start+a*60000,end:start+b*60000,job});
 await save("Shift",0,480);
 await save("Job",0,150,"B02");
 await save("Break",150,180);
 await save("Admin",600,625);
 await assert.rejects(save("Job",5,10,"bad"));
 await assert.rejects(save("Travel",10,5));
 const week=async(role="Owner")=>weekData({...await snapshot(db),role},"2024-05-06",new Date().toISOString(),math);
 const data=await week();
 assert.equal(data.days[0],450);assert.equal(data.paid,450);assert.equal(data.jobs,150);
 assert.equal(data.breaks,30);assert.equal(data.loose.length,1);
 assert.equal((await week("Technician")).paid,0);
 const shift=data.summaries[0].shift;
 await assert.rejects(manualTime(db,"Technician",{...shift,archived:true}));
 await manualTime(db,"Owner",{...shift,end:start+420*60000});
 assert.equal((await week()).paid,390);
 await manualTime(db,"Owner",{...shift,archived:true});
 assert.equal((await week()).paid,0);
 assert.equal((await snapshot(db)).entries.length,4);
});
test("Job timers start a shift, switch jobs and preserve open timers across reload",async t=>{
 const {punch,snapshot}=require("./field");
 const conn=new DatabaseSync(":memory:");
 t.after(()=>conn.close());
 const db={execute:(q,p=[])=>conn.prepare(q).run(...p),getAll:(q,p=[])=>conn.prepare(q).all(...p)};
 await initialise(db);
 await punch(db,"Owner","Job","B02");await initialise(db);
 assert.equal((await snapshot(db)).local.activityOwner.job,"B02");
 await punch(db,"Owner","Job","B01");
 await punch(db,"Owner","Job","B01");
 const state=await snapshot(db);
 assert.equal(state.local.activityOwner,null);assert.ok(state.local.clockOwner);
 assert.deepEqual(state.entries.map(e=>e.job),["B01","B02"]);
 await punch(db,"Owner");assert.equal((await snapshot(db)).entries[0].type,"Shift");
});
test("Reading alerts keeps previous read IDs and deduplicates new ones",()=>{
 const {seenIds}=require("./workweek");
 assert.deepEqual(seenIds(["t1"],["p2","t1"]),["t1","p2"]);
});

test("Price book edits reach the practice picker, variation children and bundles",async t=>{
 const {seedBook,loadBook,supabase}=require("./catalogue");
 const {unitPrice,updateBook}=require("./commerce");
 t.after(()=>loadBook());
 let book=seedBook();
 const item={...book.items[0],description:"Roof repair premium"};
 assert.equal(unitPrice(item),4238);
 book=updateBook(book,item);
 const variation={...item,id:"steep",price_book_item_id:item.id,name:"Steep pitch"};
 book=updateBook(book,variation);
 loadBook(book);
 const find=async(table,k,v)=>(await supabase.from(table).select("*").eq(k,v)).data;
 assert.equal((await find("price_book_items","description",item.description)).length,1);
 assert.equal((await find("price_book_item_variation_crew","price_book_item_variation_id","steep"))[0].worker_name,"Sample roofer");
 assert.equal((await find("line_item_bundle_items","price_book_item_id",item.id))[0].price_book_items.description,item.description);
 assert.throws(()=>updateBook(book,{...variation,name:""}));
 assert.ok(!updateBook(book,item,true).variants.some(x=>x.id==="steep"));
});
test("Stock by location, supplier and reorder boundary persists in SQLite",async t=>{
 const {adjust,lowStock,stockSeed,saveStock}=require("./commerce");
 const {snapshot}=require("./field");
 const conn=new DatabaseSync(":memory:");
 t.after(()=>conn.close());
 const db={execute:(q,p=[])=>conn.prepare(q).run(...p),getAll:(q,p=[])=>conn.prepare(q).all(...p)};
 await initialise(db);
 const stock=adjust(adjust(stockSeed(),"Ute 1","tile",-5),"Warehouse","tile",-7);
 assert.equal(lowStock(stock,"Other").length,0);
 assert.deepEqual(lowStock(stock,"Sample supplier").filter(x=>x.id==="tile").map(x=>x.order),[20,15]);
 await saveStock(db,stock);
 assert.deepEqual((await snapshot(db)).local.inventory16,stock);
});
test("Job costing uses ex GST revenue, actual labour cost and counts converted work once",()=>{
 const {costing}=require("./commerce");
 const line={quantity:2,labour_rate_cents:10000,labour_hours:1,material_cost_cents:2000,unit_price_cents:12000,gst_applicable:true,markup_percent:0};
 const quote={id:1,kind:"quote",lines:[line]},invoice={...quote,id:2,source:1,kind:"invoice"};
 assert.deepEqual(costing([quote,invoice,{...invoice,id:3,status:"void"}],4000),{counted:[2],charged:26400,net:24000,labour:8000,materials:4000,margin:12000,percent:50});
 assert.equal(costing([quote],15000).margin,-10000);
 assert.equal(costing([{...quote,invoice:2}]).net,0);
});

test("Practice reports preserve template snapshots, require signatures, allow linking once and lock on completion",async t=>{
 const {seedSite,begin,validate,persist}=require("./site");
 const {snapshot}=require("./field");
 const conn=new DatabaseSync(":memory:");t.after(()=>conn.close());
 const db={execute:(q,p=[])=>conn.prepare(q).run(...p),getAll:(q,p=[])=>conn.prepare(q).all(...p)};
 await initialise(db);
 const data=seedSite(),r=begin(data.templates[1]);
 const [text,signature]=r.template.sections[0].fields;
 await persist(db,data,"reports",r);
 const next=(await snapshot(db)).local.site17;
 assert.equal(next.reports[0].status,"Draft");
 r.status="Completed";
 r.answers[text.id]={type:"text",value:"Work"};
 assert.match(validate("reports",r,next),/Client acceptance/);
 r.answers[signature.id]={type:"signature",svgData:"M1 1 L5 2",signerName:"Sam"};
 await persist(db,next,"reports",r);
 const saved=(await snapshot(db)).local.site17;
 saved.templates[1].title="New title";
 assert.equal(saved.reports[0].template.title,"Completion certificate");
 assert.match(validate("reports",{...r,answers:{}},saved),/locked/);
 await persist(db,saved,"reports",{...r,job:"B01",client:"Sample"});
 const linked=(await snapshot(db)).local.site17;
 assert.equal(linked.reports[0].job,"B01");
 assert.match(validate("reports",{...r,job:"B02"},linked),/locked/);
});
test("SWMS hazards, worker roster and failed inspections",()=>{
 const {seedSite,begin,validate,calculateRiskRating,move}=require("./site");
 const data=seedSite(),r=begin(data.templates[2],"B02");
 assert.equal(calculateRiskRating(5,5),"extreme");
 assert.deepEqual(move([1,2],1,-1),[2,1]);
 r.status="Completed";
 const id=r.template.sections[0].fields[0].id;
 r.answers[id]={type:"risk_matrix",rows:[{hazard:"Edge",controlMeasures:""}]};
 assert.match(validate("reports",r,data),/controls/);
 r.answers[id].rows[0].controlMeasures="Sample";
 assert.match(validate("reports",r,data),/worker/);
 r.workers=[{name:"Sam",path:"M1 1 L5 2"}];
 assert.equal(validate("reports",r,data),"");
 const f=begin(data.templates[0]);
 f.status="Completed";
 f.answers[f.template.sections[0].fields[0].id]={type:"pass_fail",value:"fail"};
 assert.match(validate("reports",f,data),/action/);
});
test("Practice order totals, document dates and holds",()=>{
 const {seedSite,expiry,validate,total}=require("./site");
 assert.equal(expiry("2027-02-29"),"Invalid");
 assert.equal(expiry("2026-12-31","2026-12-01"),"Expiring soon");
 assert.equal(expiry("2027-01-01","2026-12-01"),"Current");
 const data=seedSite(),c=data.companies[0],r={company:c.id,items:[{description:"Test",quantity:1.5,unit_cost_cents:101}],job:"B01"};
 assert.equal(total(r.items),152);
 assert.equal(validate("orders",r,data),"");
 assert.match(validate("orders",{...r,job:""},data),/job/);
 c.docs=[{date:"2000-01-01"}];
 assert.match(validate("orders",r,data),/hold/);
 c.docs=[];c.hold=true;
 assert.match(validate("orders",r,data),/hold/);
});

test("1.18 role access, channels, read state and job scoping",()=>{
 const {seed,canOpen,threads,markRead,linked}=require("./communications");
 const d=seed();
 for(const page of ["Automation & Messaging","Inbox","Google Posts","Blog Posts"]){
  assert.ok(canOpen("Owner",page));assert.ok(!canOpen("Technician",page));
 }
 assert.ok(canOpen("Technician","Channels"));
 assert.equal(threads(d.messages,{filter:"Email"}).length,2);
 const t=threads(d.messages,{query:"side gate"})[0];
 assert.equal(t.channel,"SMS");
 assert.equal(threads(markRead(d,t).messages,{unread:true}).length,d.messages.length-1);
 const updated=linked(d,t.items[0],"B03");
 assert.equal(threads(updated.messages,{job:"B03"}).length,1);
 assert.equal(threads(updated.messages,{job:"B01"}).length,0);
});
test("1.18 inbox conversion commits both changes or rolls back together",async t=>{
 const {seed,convert,save}=require("./communications");
 const {rows,snapshot}=require("./field");
 const conn=new DatabaseSync(":memory:");t.after(()=>conn.close());
 const db={execute:(q,p=[])=>conn.prepare(q).run(...p),getAll:(q,p=[])=>conn.prepare(q).all(...p)};
 await initialise(db);
 const data=seed(),m=data.messages[0],form={client:m.name,title:m.subject,summary:m.body,suburb:m.suburb,phone:""};
 await save(db,data);
 const count=(await rows(db)).length;
 conn.exec("CREATE TRIGGER fail_link BEFORE INSERT ON beta_local BEGIN SELECT RAISE(ABORT,'test failure'); END");
 await assert.rejects(convert(db,data,m,form,"Owner"),/test failure/);
 assert.equal((await rows(db)).length,count);
 conn.exec("DROP TRIGGER fail_link");
 const job=await convert(db,data,m,form,"Owner");
 const reopened=(await snapshot(db)).local.comms18;
 assert.equal(reopened.messages[0].job,job);
 assert.equal(reopened.messages[0].status,"Attached");
 await assert.rejects(convert(db,data,m,form,"Owner"),/already linked/);
 await assert.rejects(convert(db,reopened,m,form,"Owner"),/already linked/);
 assert.equal((await rows(db)).length,count+1);
});
test("1.18 trigger catalogue, timing validation and broadcast personalisation",()=>{
 const {seed,validateRule,broadcast,fill}=require("./communications");
 const rules=seed().rules;
 assert.equal(new Set(rules.map(r=>r.id)).size,18);
 assert.ok(rules.every(r=>validateRule(r)===""));
 assert.ok(validateRule({...rules[0],end:"24:01"}));
 assert.ok(validateRule({...rules[0],delay:"-1"}));
 assert.equal(fill("{suburb} {unknown}",{suburb:"Kellyville"}),"Kellyville {unknown}");
 assert.deepEqual(broadcast(["Alex","Alex","Sam"],"Hi {client_name} · {detail}","Friday").map(r=>r.body),["Hi Alex · Friday","Hi Sam · Friday"]);
});
test("1.18 Google and blog drafts respect live input limits",()=>{
 const {seed,validatePost}=require("./communications");
 const [google,blog]=seed().posts;
 assert.equal(validatePost({...google,body:"x".repeat(1500)}),"");
 assert.ok(validatePost({...google,body:"x".repeat(1501)}));
 assert.equal(validatePost(blog),"");
 assert.ok(validatePost({...blog,title:"x".repeat(141)}));
 assert.ok(validatePost({...blog,description:"x".repeat(321)}));
});

test("Connected menu keeps all modules and restricts administration by role",()=>{
 const {MODULES,OTHER}=require("../lib/menu.ts");
 const {filterAccess}=require("../lib/mobileDirectory.ts");
 const all=[...MODULES,...OTHER];
 assert.equal(new Set(all.map(m=>m.href)).size,21);
 assert.equal(filterAccess(all,true).length,all.length);
 const tech=filterAccess(all,false);
 for(const href of ["/team","/schedule","/inbox","/automation-settings","/reports","/subcontractors","/real-estate","/b2b-referrals","/marketing/blog-posts","/marketing/google-posts"]){
   assert.ok(all.some(x=>x.href===href));
   assert.ok(!tech.some(x=>x.href===href));
 }
 assert.equal(filterAccess(all,false,"  KnOWledge ")[0].href,"/knowledge");
 assert.equal(filterAccess(all,false,"team").length,0);
 assert.equal(filterAccess(all,true,"STRATA")[0].href,"/real-estate");
});
test("Connected job card retains tenant pickers and account sync gating",()=>{
 const read=file=>fs.readFileSync(path.join(__dirname,"..",file),"utf8");
 const job=read("app/(tabs)/jobs/[id].tsx");
 for(const marker of ["service_categories","job_lifecycle_stages","lead_sources","onSelect={handleCategoryChange}","onSelect={handleStageChange}","onSelect={handleSelectLeadSource}"])assert.ok(job.includes(marker),marker);
 assert.match(read("app/_layout.tsx"),/session && !profile/);
 assert.match(read("lib/connector.ts"),/EXPO_PUBLIC_POWERSYNC_URL/);
 assert.match(read("lib/supabase.ts"),/EXPO_PUBLIC_SUPABASE_URL/);
 for(const file of ["app/_layout.tsx","lib/connector.ts","lib/supabase.ts","app/login.tsx"])assert.doesNotMatch(read(file),/pixel-trial-v1|beta\/catalogue|beta\/field/);
});

test("editing a stage name or colour without touching the completion switch preserves both flags", () => {
  const {readJobStage} = require("../lib/jobStage.ts");
  const db = new DatabaseSync(":memory:");
  try {
    const select = db.prepare("SELECT 'Enquiry' AS name, '#FFFFFF' AS color, ? AS is_closed, ? AS is_system_default");
    for (const closed of [0, 1]) {
      for (const defaultFlag of [0, 1]) {
        const row = select.get(closed, defaultFlag);
        const stage = readJobStage(row);
        assert.equal(stage.is_closed, closed === 1);
        assert.equal(stage.is_system_default, defaultFlag === 1);
        assert.equal(stage.name, "Enquiry");
        assert.equal(stage.color, "#FFFFFF");
        assert.deepEqual(readJobStage(stage), stage);
        assert.equal(stage.is_closed ? 1 : 0, closed);
      }
    }
  } finally { db.close(); }
});

test("one status control in Job Details and keyboard-safe picker and navigation taps", () => {
  const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  const job = read("app/(tabs)/jobs/[id].tsx");
  assert.equal(job.split("setStagePickerVisible(true)").length - 1, 1);
  assert.ok(job.indexOf(">Job Details<") >= 0 && job.indexOf(">Job Details<") < job.indexOf("setStagePickerVisible(true)"));
  assert.match(job, /selectedKey=\{stage\?\.id\}/);
  assert.match(job, /<BackButton onPress=\{backToJobList\}/);
  const sheet = read("components/theme/ThemedPickerModal.tsx");
  assert.match(sheet, /keyboardShouldPersistTaps="always"/);
  assert.match(sheet, /onRequestClose=\{onClose\}/);
  for (const name of ["UnitPicker","LineItemEditor","PriceBookItemizedFields","AddLineItemBar","LeakCheckTool","FieldUI"]) {
    assert.ok(read("components/"+name+".tsx").includes("<ThemedPickerModal"), name);
  }
  for (const dir of ["app", "components"]) {
    const root = path.join(__dirname, "..", dir);
    for (const file of fs.readdirSync(root, {recursive:true}).filter(f => f.endsWith(".tsx"))) {
      const src = read(path.join(dir,file));
      for (const [tag] of src.matchAll(/<(?:ScrollView|FlatList|SectionList)\b(?:<[^>]+>)?(?:=>|[^>])*?>/g)) {
        assert.match(tag, /keyboardShouldPersistTaps="(?:always|handled)"|scrollEnabled=\{false\}/, file);
      }
    }
  }
});

import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';
import {DatabaseSync} from 'node:sqlite';
import {createRequire} from 'node:module';
const realRequire=createRequire(import.meta.url);
const sqlite=new DatabaseSync(':memory:');
for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')&&!f.includes('_starter_')).sort().map(f=>'drizzle/'+f))sqlite.exec(readFileSync(file,'utf8'));
const DB={prepare(sql){let args=[];return {_sql:sql,bind(...v){args=v;return this},async first(){return sqlite.prepare(sql).get(...args)??null},async run(){return sqlite.prepare(sql).run(...args)},async all(){return {results:sqlite.prepare(sql).all(...args)}},_execute(){const stmt=sqlite.prepare(sql);return {results:stmt.columns().length?stmt.all(...args):[],...(!stmt.columns().length?{meta:stmt.run(...args)}:{})}}}},async batch(statements){sqlite.exec('BEGIN');try{const results=statements.map(s=>s._execute());sqlite.exec('COMMIT');return results}catch(e){sqlite.exec('ROLLBACK');throw e}}};
const users={owner:{id:'owner-uuid',email:'savagewrestlingclub@gmail.com',email_confirmed_at:'2026-10-15'},alice:{id:'alice-uuid',email:'alice@example.test',email_confirmed_at:'2026-10-15'},bob:{id:'bob-uuid',email:'bob@example.test',email_confirmed_at:'2026-10-15'},unverified:{id:'unverified-uuid',email:'savagewrestlingclub@gmail.com'}};
const b64url=s=>Buffer.from(s).toString('base64url'),tokenFor=session=>users[session]?[b64url('{"alg":"HS256"}'),b64url(JSON.stringify({sub:users[session].id,aal:'aal1'})),b64url('sig')].join('.'):null;
let chatgpt=null,lastSignup=null,resetTo=null,changeCount=0,emailError=null;
const modules=new Map();
function load(file){if(modules.has(file))return modules.get(file);const module={exports:{}};modules.set(file,module.exports);const compiled=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;vm.runInNewContext(compiled,{module,exports:module.exports,Response,Request,Headers,URL,Date,TextEncoder,Uint8Array,crypto,Set,console,require(name){if(name==='cloudflare:workers')return {env:{DB,SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',APP_ORIGIN:'https://register.savagewrestling.example'}};if(name.endsWith('/chatgpt-auth'))return {getChatGPTUser:async()=>chatgpt};if(name==='@supabase/ssr')return {parseCookieHeader(raw){return raw?raw.split(';').map(v=>({name:v.trim().split('=')[0],value:v.trim().split('=')[1]})):[]},serializeCookieHeader(name,value,options){return `${name}=${value}; Path=/; ${options.httpOnly?'HttpOnly; ':''}${options.secure?'Secure; ':''}SameSite=${options.sameSite}`},createServerClient(url,key,options){const session=options.cookies.getAll().find(c=>c.name==='test-session')?.value;return {auth:{async getSession(){return {data:{session:users[session]?{access_token:tokenFor(session)}:null},error:null}},async getUser(){return {data:{user:users[session]??null},error:users[session]?null:{code:'unauthorized'}}},async signInWithPassword(input){if(input.password!=='valid-password')return {data:{user:null},error:{code:'invalid_credentials'}};const entry=Object.entries(users).find(([id,u])=>u.email===input.email&&u.email_confirmed_at);options.cookies.setAll([{name:'test-session',value:entry?.[0]??'',options:{}}],{});return {data:{user:entry?.[1]??null},error:null}},async signUp(input){lastSignup=input;return {data:{user:null},error:null}},async resetPasswordForEmail(email,options){resetTo=options.redirectTo;return {error:emailError}},async resend(){return {error:emailError}},async updateUser(){changeCount++;return {error:null}},async signOut(){options.cookies.setAll([{name:'test-session',value:'',options:{}}],{});return {error:null}}}}}};if(name.startsWith('.')){const path=new URL(name+'.ts',new URL(file,'file://'+process.cwd()+'/')).pathname;return load(path)}return realRequire(name)}});return module.exports}

const curricula=load('app/api/practice-curricula/route.ts'),plans=load('app/api/practice-plans/route.ts');
const req=(path='/api/practice-curricula',method='GET',body,session='owner',origin='https://academy.test')=>new Request('https://academy.test'+path,{method,headers:{cookie:'test-session='+session,origin,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
const data={title:'Neutral attacks',objective:'Clean finishes',sections:[{id:'warmup',kind:'warmup',title:'Warm-up',minutes:10,notes:'Movement'},{id:'live',kind:'live',title:'Live',minutes:20,notes:'Go live right after warm-up'}],notes:'Bands'};
const groupBody={action:'saveGroup',name:'Season curriculum',program:'Elementary',revision:0};
assert.equal((await curricula.GET(req('/api/practice-curricula','GET',null,'alice'))).status,403);assert.equal((await curricula.POST(req('/api/practice-curricula','POST',groupBody,'alice'))).status,403);
const created=await curricula.POST(req('/api/practice-curricula','POST',groupBody));assert.equal(created.status,200);const {id:groupId}=await created.json();
const adv=await curricula.POST(req('/api/practice-curricula','POST',{...groupBody,program:'Advanced'}));assert.equal(adv.status,200);const {id:advancedGroup}=await adv.json();
assert.equal((await curricula.POST(req('/api/practice-curricula','POST',{...groupBody,name:'SEASON CURRICULUM'}))).status,409);
const lesson={action:'save',curriculumId:groupId,name:'Lesson 1',lessonOrder:1,revision:0,data};const savedLesson=await curricula.POST(req('/api/practice-curricula','POST',lesson));assert.equal(savedLesson.status,200);const {id}=await savedLesson.json();
assert.equal((await curricula.POST(req('/api/practice-curricula','POST',{...lesson,curriculumId:advancedGroup}))).status,200);
assert.equal((await curricula.POST(req('/api/practice-curricula','POST',{...lesson,name:'Lesson 2',lessonOrder:2}))).status,200);
assert.equal((await curricula.POST(req('/api/practice-curricula','POST',lesson))).status,409);
const overview=await (await curricula.GET(req())).json();assert.equal(overview.groups.length,2);assert.equal(overview.curricula.filter(c=>c.curriculum_id===groupId).length,2);assert.equal(overview.curricula[0].payload,undefined);
const saved=await (await curricula.GET(req('/api/practice-curricula?id='+id))).json();assert.equal(saved.curriculum.curriculumId,groupId);assert.equal(saved.curriculum.data.sections[1].kind,'live');
const state={programs:[{id:'Elementary',name:'Youth',priceCents:20000}],seasons:[{program:'Elementary',start:'2026-12-01',end:'2026-12-31',weekly:[{day:'Monday',start:'18:00',end:'19:30'}],excludedDates:[]}]};sqlite.prepare('INSERT INTO academy_state VALUES (?,?,?,?,?)').run('academy',JSON.stringify(state),1,'owner','2026-10-16');
assert.equal((await plans.POST(req('/api/practice-plans','POST',{action:'save',program:'Elementary',date:'2026-12-07',revision:0,published:true,data:saved.curriculum.data}))).status,200);
assert.equal((await curricula.POST(req('/api/practice-curricula','POST',{...lesson,id,revision:1,data:{...data,title:'Updated lesson',sections:[...data.sections].reverse()}}))).status,200);
assert.equal(JSON.parse(sqlite.prepare('SELECT payload FROM practice_plans').get().payload).sections[0].kind,'warmup');
assert.equal((await curricula.POST(req('/api/practice-curricula','POST',{...lesson,id,revision:1}))).status,409);
assert.equal((await curricula.POST(req('/api/practice-curricula','POST',{...lesson,id,revision:2,curriculumId:advancedGroup}))).status,409);
assert.equal((await curricula.POST(req('/api/practice-curricula','POST',{...groupBody,id:groupId,revision:1,program:'Advanced',name:'Move program'}))).status,409);
assert.equal((await curricula.POST(req('/api/practice-curricula','POST',{...lesson,name:'Bad',data:{...data,sections:[]}}))).status,400);
assert.equal((await curricula.POST(req('/api/practice-curricula','POST',groupBody,'owner','https://evil.test'))).status,403);
// Old saved plans remain available as unfiled lessons for explicit copying.
sqlite.prepare('INSERT INTO practice_curricula(id,name,name_key,payload,revision,updated_by,updated_at) VALUES (?,?,?,?,?,?,?)').run('legacy','Earlier plan','earlier plan',JSON.stringify(data),1,'owner','2026-10-16');
const retained=await (await curricula.GET(req())).json();assert.equal(retained.curricula.find(c=>c.id==='legacy').curriculum_id,null);
console.log('Passed: per-program curricula, multiple numbered lessons, duplicate names scoped to curriculum/program, independent class copies, retained earlier plans, stale writes, immutable program association, owner-only access and CSRF.');

// Rearranging (issue #560): the owner sets the order of a program's curricula and of a curriculum's lessons; the library
// lists them in that order. Lessons are renumbered 1, 2, 3…. Only the owner, only from the site, and only the full set.
{
  const post=(body,session='owner',origin)=>curricula.POST(req('/api/practice-curricula','POST',body,session,origin));
  const z=await (await post({...groupBody,name:'Zebra drills'})).json(),a=await (await post({...groupBody,name:'Alpha basics'})).json();
  let lib=await (await curricula.GET(req())).json(),names=()=>lib.groups.filter(g=>g.program==='Elementary').map(g=>g.name);
  assert.deepEqual(names(),['Season curriculum','Zebra drills','Alpha basics'],'until rearranged: A to Z for curricula from before, then new ones at the end');
  assert.equal((await post({action:'orderGroups',program:'Elementary',ids:[a.id,groupId,z.id]},'alice')).status,403);
  assert.equal((await post({action:'orderGroups',program:'Elementary',ids:[a.id,groupId,z.id]},'owner','https://evil.test')).status,403);
  assert.equal((await post({action:'orderGroups',program:'Elementary',ids:[a.id,groupId]})).status,409,'a partial list is refused');
  assert.equal((await post({action:'orderGroups',program:'Elementary',ids:[a.id,groupId,advancedGroup]})).status,409,'another program’s curriculum is refused');
  assert.equal((await post({action:'orderGroups',program:'Elementary',ids:[a.id,a.id,z.id]})).status,400);
  assert.equal((await post({action:'orderGroups',program:'Elementary',ids:[a.id,groupId,z.id]})).status,200);
  lib=await (await curricula.GET(req())).json();assert.deepEqual(names(),['Alpha basics','Season curriculum','Zebra drills']);
  const later=await (await post({...groupBody,name:'Beta'})).json();lib=await (await curricula.GET(req())).json();assert.equal(names().at(-1),'Beta','a new curriculum goes to the end');
  // Lessons: the full list in the new order, renumbered.
  const lessons=()=>lib.curricula.filter(c=>c.curriculum_id===groupId).map(c=>[c.lesson_order,c.name]);
  assert.deepEqual(lessons(),[[1,'Lesson 1'],[2,'Lesson 2']]);
  const ids=lib.curricula.filter(c=>c.curriculum_id===groupId).map(c=>c.id),rev=lib.curricula.find(c=>c.id===ids[0]).revision;
  assert.equal((await post({action:'orderLessons',curriculumId:groupId,ids:[ids[1]]})).status,409);
  assert.equal((await post({action:'orderLessons',curriculumId:groupId,ids:[ids[1],ids[0]]})).status,200);
  lib=await (await curricula.GET(req())).json();assert.deepEqual(lessons(),[[1,'Lesson 2'],[2,'Lesson 1']]);
  assert.equal(lib.curricula.find(c=>c.id===ids[0]).revision,rev+1,'an open editor sees the change before saving over it');
  assert.ok(sqlite.prepare("SELECT 1 FROM security_events WHERE action='curriculum_lessons_reordered'").get());assert.ok(sqlite.prepare("SELECT 1 FROM security_events WHERE action='curricula_reordered'").get());
  assert.ok(later.id);
}
// Deleting a lesson (issue #561): owner only, the current version only; the rest are renumbered; a practice keeps its copy.
{
  const post=(body,session='owner',origin)=>curricula.POST(req('/api/practice-curricula','POST',body,session,origin));
  await post({...lesson,name:'Lesson 3',lessonOrder:3});
  let lib=await (await curricula.GET(req())).json();const mine=()=>lib.curricula.filter(c=>c.curriculum_id===groupId).map(c=>[c.lesson_order,c.name]);
  assert.deepEqual(mine(),[[1,'Lesson 2'],[2,'Lesson 1'],[3,'Lesson 3']]);
  const first=lib.curricula.find(c=>c.curriculum_id===groupId&&c.name==='Lesson 2');
  assert.equal((await post({action:'deleteLesson',id:first.id,revision:first.revision},'alice')).status,403);
  assert.equal((await post({action:'deleteLesson',id:first.id,revision:first.revision},'owner','https://evil.test')).status,403);
  assert.equal((await post({action:'deleteLesson',id:first.id,revision:first.revision-1})).status,409,'an older version is not deleted');
  assert.equal((await post({action:'deleteLesson',id:'legacy',revision:1})).status,409,'earlier unfiled plans are kept');
  const plansBefore=sqlite.prepare('SELECT count(*) n FROM practice_plans').get().n;
  assert.equal((await post({action:'deleteLesson',id:first.id,revision:first.revision})).status,200);
  lib=await (await curricula.GET(req())).json();assert.deepEqual(mine(),[[1,'Lesson 1'],[2,'Lesson 3']],'renumbered');
  assert.equal(sqlite.prepare('SELECT count(*) n FROM practice_plans').get().n,plansBefore,'practice plans keep their copies');
  assert.equal((await post({action:'deleteLesson',id:first.id,revision:first.revision})).status,409,'already gone');
  assert.equal(sqlite.prepare("SELECT target FROM security_events WHERE action='curriculum_lesson_deleted'").get().target,'Lesson 2');
}
console.log('Passed: the owner rearranges curricula and lessons; new curricula go to the end; partial or foreign lists are refused (#560); the owner deletes a lesson and the rest are renumbered (#561).');

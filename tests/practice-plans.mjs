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

const plans=load('app/api/practice-plans/route.ts');
let n=0;
function req(method='GET',body,session='owner',origin='https://academy.test',month='2026-12'){return new Request('https://academy.test/api/practice-plans?month='+month,{method,headers:{'content-type':'application/json',origin,cookie:'test-session='+session,'cf-connecting-ip':'192.0.2.'+(++n)},...(body?{body:JSON.stringify(body)}:{})})}
users.coachA={id:'coach-a',email:'a@coach.test',email_confirmed_at:'2026-10-15'};users.coachB={...users.coachA,id:'coach-b',email:'b@coach.test'};
sqlite.prepare('INSERT INTO staff_access VALUES (?,?,?,?,?)').run('a@coach.test','Coach A','["Elementary"]',1,'2026-10-16');sqlite.prepare('INSERT INTO staff_access VALUES (?,?,?,?,?)').run('b@coach.test','Coach B','["Advanced"]',1,'2026-10-16');
const state={programs:[{id:'Elementary',name:'Youth',priceCents:20000},{id:'Advanced',name:'Competition',priceCents:20000}],seasons:[{program:'Elementary',start:'2026-12-01',end:'2026-12-31',weekly:[{day:'Monday',start:'18:00',end:'19:30'}],excludedDates:['2026-12-28']},{program:'Advanced',start:'2026-12-01',end:'2026-12-31',weekly:[{day:'Monday',start:'19:30',end:'21:00'}],excludedDates:[]}]};
sqlite.prepare('INSERT INTO academy_state VALUES (?,?,?,?,?)').run('academy',JSON.stringify(state),1,'owner','2026-10-16');
const plan={title:'Leg attacks',objective:'Finish cleanly',sections:[{id:'warmup',kind:'warmup',title:'Warm-up',minutes:10,notes:'Movement'},{id:'live',kind:'live',title:'Live',minutes:20,notes:'Situational goes'},{id:'drill',kind:'drill',title:'Drill',minutes:10,notes:'Partner drilling'}],notes:'Bring bands'};
const body={action:'save',date:'2026-12-07',program:'Elementary',revision:0,published:false,data:plan};
assert.equal((await plans.GET(new Request('https://academy.test/api/practice-plans',{headers:{cookie:'test-session=owner'}}))).status,200);assert.equal((await plans.GET(req('GET',null,'alice'))).status,403);assert.equal((await plans.POST(req('POST',body,'coachA'))).status,403);assert.equal((await plans.POST(req('POST',body,'alice'))).status,403);
assert.equal((await plans.POST(req('POST',body,'owner','https://evil.test'))).status,403);
assert.equal((await plans.POST(req('POST',{...body,date:'2026-12-28'}))).status,409);assert.equal((await plans.POST(req('POST',{...body,date:'2026-12-08'}))).status,409);assert.equal((await plans.POST(req('POST',{...body,date:'2026-02-30'}))).status,400);
assert.equal((await plans.POST(req('POST',body))).status,200);
assert.equal((await (await plans.GET(req('GET',null,'coachA'))).json()).plans.length,0);assert.equal((await (await plans.GET(req())).json()).plans[0].data.notes,'Bring bands');
assert.equal((await plans.POST(req('POST',body))).status,409);
assert.equal((await plans.POST(req('POST',{...body,revision:1,published:true,data:{...plan,userId:'forged',secret:'should not persist'}}))).status,200);
let a=await (await plans.GET(req('GET',null,'coachA'))).json();assert.equal(a.owner,false);assert.equal(a.plans.length,1);assert.equal(a.plans[0].data.title,'Leg attacks');assert.equal(a.plans[0].data.secret,undefined);assert.equal(a.programs.length,1);assert.equal(a.programs[0].id,'Elementary');assert.equal(a.practices.every(p=>p.program==='Elementary'),true);
assert.equal((await (await plans.GET(req('GET',null,'coachB'))).json()).plans.length,0);
const hidden={action:'unpublish',program:'Elementary',date:'2026-12-07',revision:2};assert.equal((await plans.POST(req('POST',hidden))).status,200);assert.equal((await (await plans.GET(req('GET',null,'coachA'))).json()).plans.length,0);
assert.equal((await plans.POST(req('POST',{...body,revision:3,published:true}))).status,200);
// Removing a practice hides its plan from coaches, but leaves the owner history intact.
state.seasons[0].excludedDates.push('2026-12-07');sqlite.prepare('UPDATE academy_state SET payload=?').run(JSON.stringify(state));assert.equal((await (await plans.GET(req('GET',null,'coachA'))).json()).plans.length,0);const retained=await (await plans.GET(req())).json();assert.equal(retained.plans.length,1);assert.equal(retained.plans[0].scheduled,false);
assert.equal((await plans.POST(req('POST',{...body,revision:4,published:true}))).status,409);
sqlite.prepare('UPDATE staff_access SET active=0 WHERE email=?').run('a@coach.test');assert.equal((await plans.GET(req('GET',null,'coachA'))).status,403);
assert.equal((await plans.GET(req('GET',null,'owner','https://academy.test','not-a-month'))).status,400);
console.log('Passed: owner-only editing, assigned-coach read scope, drafts, share/unshare, live role revocation, CSRF, stale saves, scheduled dates/holidays, retained owner history and sanitized plan payloads.');

const otherDay={...body,date:'2026-12-14',published:true,data:{...plan,sections:[plan.sections[0],plan.sections[2],plan.sections[1]]}};assert.equal((await plans.POST(req('POST',otherDay))).status,200);const stored=await (await plans.GET(req())).json();assert.equal(stored.plans.length,2);assert.equal(stored.plans.find(p=>p.date==='2026-12-07').data.sections[1].kind,'live');assert.equal(stored.plans.find(p=>p.date==='2026-12-14').data.sections[1].kind,'drill');
assert.equal((await plans.POST(req('POST',{...otherDay,revision:1,data:{...plan,sections:[{...plan.sections[0],minutes:-1}]}}))).status,400);
assert.equal((await plans.POST(req('POST',{...otherDay,revision:1,data:{...plan,sections:[plan.sections[0],plan.sections[0]]}}))).status,400);
// The coach's talk before practice and the breakdown after it (#556) are sections like any other; an unknown kind is refused.
{const {validPracticePlan}=load('lib/practice-plans.ts');const talks={...plan,sections:[{id:'pre',kind:'pretalk',title:'Pre-Practice Talk',minutes:5,notes:'Today: leg attacks'},...plan.sections,{id:'post',kind:'posttalk',title:'Post-Practice Breakdown',minutes:5,notes:'What went well'}]};
assert.equal(validPracticePlan(talks),true);
// Section coach notes (#571): accepted, kept when cleaned, optional for older plans, capped at 5,000.
{const {cleanPracticePlan}=load('lib/practice-plans.ts');const sit={...plan,sections:[{id:'sit',kind:'live',title:'Live',minutes:10,notes:'Short goes',coachNotes:' Watch the corners '}]};assert.equal(validPracticePlan({...plan,sections:[{...plan.sections[0],kind:'situational'}]}),false,'no Situational Live kind');
 assert.equal(validPracticePlan(sit),true);assert.equal(cleanPracticePlan(sit).sections[0].coachNotes,'Watch the corners');assert.equal(cleanPracticePlan(plan).sections[0].coachNotes,'');
 assert.equal(validPracticePlan({...sit,sections:[{...sit.sections[0],coachNotes:'x'.repeat(5001)}]}),false);assert.equal(validPracticePlan({...sit,sections:[{...sit.sections[0],coachNotes:7}]}),false);}assert.equal(validPracticePlan({...plan,sections:[{...plan.sections[0],kind:'speech'}]}),false);}
console.log('Passed: independent saved section order per practice date and invalid duration/duplicate-section rejection.');
const summaryRequest=new Request('https://academy.test/api/practice-plans?month=2026-12&summary=1',{headers:{cookie:'test-session=owner'}});const summaries=await (await plans.GET(summaryRequest)).json();assert.equal(summaries.plans.length,2);assert.equal(summaries.plans[0].data,undefined);assert.equal(summaries.plans[0].title,'Leg attacks');console.log('Passed: calendar summaries include plan state without section content.');

const capped={...otherDay,revision:1,data:{...plan,sections:[{...plan.sections[0],minutes:90}]}};
assert.equal((await plans.POST(req('POST',{...capped,data:{...capped.data,sections:[{...plan.sections[0],minutes:45},{...plan.sections[1],minutes:46}]}}))).status,400);
assert.equal((await plans.POST(req('POST',{...capped,data:{...capped.data,sections:[{...plan.sections[0],minutes:null}]}}))).status,400);
assert.equal((await plans.POST(req('POST',{...capped,data:{...capped.data,sections:[{...plan.sections[0],minutes:1.5}]}}))).status,400);
assert.equal((await plans.POST(req('POST',capped))).status,200);
const after=await (await plans.GET(req())).json();assert.equal(after.plans.find(p=>p.date==='2026-12-14').revision,2);assert.equal(after.plans.find(p=>p.date==='2026-12-14').data.sections[0].minutes,90);
console.log('Passed: server rejects total above 90, missing and fractional minutes without saving; accepts exactly 90.');
// A practice linked to a lesson (#572): only this program's lessons; the server keeps and serves the lesson's content;
// a later change to the lesson shows on the practice; a deleted lesson leaves the copy, unlinked.
{const at='2026-12-01T00:00:00Z',lessonPlan={title:'Stance and motion',objective:'Good stance',notes:'Cones',sections:[{id:'s1',kind:'technique',title:'Technique',minutes:40,notes:'Stance'}]};
 sqlite.prepare('INSERT INTO practice_curriculum_groups(id,program,name,name_key,revision,updated_by,updated_at) VALUES (?,?,?,?,1,?,?)').run('g-el','Elementary','Foundations','foundations','owner',at);
 sqlite.prepare('INSERT INTO practice_curriculum_groups(id,program,name,name_key,revision,updated_by,updated_at) VALUES (?,?,?,?,1,?,?)').run('g-adv','Advanced','Comp','comp','owner',at);
 const lesson=(id,group,data)=>sqlite.prepare('INSERT INTO practice_curricula(id,curriculum_id,lesson_order,name,name_key,payload,revision,updated_by,updated_at) VALUES (?,?,1,?,?,?,1,?,?)').run(id,group,data.title,data.title.toLowerCase(),JSON.stringify(data),'owner',at);
 lesson('les-el','g-el',lessonPlan);lesson('les-adv','g-adv',{...lessonPlan,title:'Mat returns'});
 const day=(await (await plans.GET(req())).json()).plans.find(p=>p.date==='2026-12-14');
 assert.equal((await plans.POST(req('POST',{...otherDay,revision:day.revision,data:{...plan,lessonId:'les-adv'}}))).status,409,'another program’s lesson is refused');
 assert.equal((await plans.POST(req('POST',{...otherDay,revision:day.revision,data:{...plan,title:'Changed on the practice',lessonId:'les-el'}}))).status,200);
 let got=(await (await plans.GET(req())).json()).plans.find(p=>p.date==='2026-12-14').data;
 assert.equal(got.title,'Stance and motion','the lesson’s content, not what the practice page sent');assert.equal(got.lessonId,'les-el');assert.equal(got.lessonName,'Stance and motion');
 sqlite.prepare('UPDATE practice_curricula SET payload=? WHERE id=?').run(JSON.stringify({...lessonPlan,objective:'Better stance'}),'les-el');
 got=(await (await plans.GET(req())).json()).plans.find(p=>p.date==='2026-12-14').data;assert.equal(got.objective,'Better stance','an edit in Curricula shows on the practice');
 const summary=(await (await plans.GET(new Request('https://academy.test/api/practice-plans?month=2026-12&summary=1',{headers:{cookie:'test-session=owner'}}))).json()).plans.find(p=>p.date==='2026-12-14');assert.equal(summary.title,'Stance and motion');
 sqlite.prepare('DELETE FROM practice_curricula WHERE id=?').run('les-el');
 got=(await (await plans.GET(req())).json()).plans.find(p=>p.date==='2026-12-14').data;assert.equal(got.lessonId,undefined,'no longer linked');assert.equal(got.title,'Stance and motion','keeps the copy it last showed');}
// Remove (#574): owner only, from the site, the current version only; the plan is gone for coaches too, and lessons stay.
{const day=(await (await plans.GET(req())).json()).plans.find(p=>p.date==='2026-12-14'),rm={action:'remove',program:day.program,date:day.date,revision:day.revision};
 assert.equal((await plans.POST(req('POST',rm,'coachA'))).status,403);assert.equal((await plans.POST(req('POST',rm,'owner','https://evil.test'))).status,403);
 assert.equal((await plans.POST(req('POST',{...rm,revision:day.revision-1}))).status,409,'an older version is not removed');
 assert.equal((await plans.POST(req('POST',rm))).status,200);assert.equal((await (await plans.GET(req())).json()).plans.some(p=>p.date==='2026-12-14'),false);
 assert.equal(sqlite.prepare("SELECT count(*) n FROM practice_plans WHERE date='2026-12-14'").get().n,0,'gone for everyone, coaches included');
 assert.equal((await plans.POST(req('POST',rm))).status,409,'already removed');assert.ok(sqlite.prepare("SELECT 1 FROM security_events WHERE action='practice_plan_removed' AND target=?").get(day.program+':2026-12-14'));
 assert.ok(sqlite.prepare("SELECT 1 FROM practice_curricula WHERE id='les-adv'").get(),'lessons are not touched');}
console.log('Passed: a practice linked to a lesson shows the lesson’s current content; other programs’ lessons are refused; a deleted lesson leaves the copy (#572); the owner removes a practice’s plan (#574).');

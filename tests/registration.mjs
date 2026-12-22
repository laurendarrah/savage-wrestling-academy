import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
function compile(file,deps={}){const module={exports:{}};vm.runInNewContext(ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{module,exports:module.exports,Request,Response,URL,Intl,Date,require:name=>{if(name in deps)return deps[name];if(name==='./friday-live')return compile('lib/friday-live.ts');if(name==='./event-schedule')return compile('lib/event-schedule.ts');if(name==='./program-names')return compile('lib/program-names.ts');if(name==='../../../lib/holidays')return compile('lib/holidays.ts');if(name==='./holidays')return compile('lib/holidays.ts');if(name==='./datetime')return compile('lib/datetime.ts');if(name==='./membership-renewal')return compile('lib/membership-renewal.ts');if(name==='./membership-term')return compile('lib/membership-term.ts');if(name==='../../../lib/public-schedule')return compile('lib/public-schedule.ts');if(name==='./registration-catalog')return compile('lib/registration-catalog.ts');if(name==='./checkout-config')return {annualSales:()=>'closed'};if(name==='./annual-agreement')return compile('lib/annual-agreement.ts');throw Error(name)}});return module.exports}
const {registrationCatalog}=compile('lib/registration-catalog.ts',{'./program-names':compile('lib/program-names.ts')});
const state={programs:[{id:'Elementary',name:'Elementary',description:'Train',grades:'K–5',priceCents:20000,walkInPriceCents:4000,secret:'PRIVATE'}],kids:[{name:'PRIVATE'}],seasons:[{program:'Elementary',start:'2026-12-01',end:'2026-12-31',weekly:[{day:'Friday',start:'18:00',end:'19:30'}],excludedDates:['2026-12-25']}]};
const catalog=registrationCatalog(state,'2026-12','2026-12-05');assert.deepEqual(Array.from(catalog.practices,s=>s.date),['2026-12-11','2026-12-18']);assert.equal(catalog.programs[0].monthlyCents,20000);assert.equal(catalog.programs[0].walkInCents,4000);assert.equal(JSON.stringify(catalog).includes('PRIVATE'),false);assert.equal(catalog.paymentsEnabled,false);
assert.equal(registrationCatalog(state,'2027-01','2026-12-05').practices.length,0);
assert.equal(registrationCatalog({programNamingVersion:2,programs:[{id:'Elementary',name:'Elementary',priceCents:-1}]},'2026-12','2026-12-05').programs[0].walkInCents,null);
let auth={user:null,headers:new Headers()};
const route=compile('app/api/registration/route.ts',{'../../../lib/api':{withApi:h=>h},'cloudflare:workers':{env:{DB:{prepare:()=>({first:async()=>({payload:JSON.stringify(state)})})}}},'../../../lib/account-auth':{verifiedAccount:async()=>auth,accountReply:(body,status=200,headers)=>Response.json(body,{status,headers})},'../../../lib/program-approval':{familyProfile:async()=>null,checkCompetitionAccess:async()=>null,requiresApproval:()=>false},'../../../lib/scholarships':{hasScholarship:async()=>false},'../../../lib/registration-catalog':{registrationCatalog},'../../../lib/academy-validation':compile('lib/academy-validation.ts'),'../../../lib/quotes':compile('lib/quotes.ts',{'cloudflare:workers':{env:{DB:{prepare:()=>({bind(){return this},first:async()=>({payload:JSON.stringify(state)})})}}},'./academy-validation':compile('lib/academy-validation.ts'),'./program-approval':{familyProfile:async()=>null,checkCompetitionAccess:async()=>null,requiresApproval:()=>false},'./scholarships':{hasScholarship:async()=>false},'./registration-catalog':{registrationCatalog},'./capacity':{eventSlots:()=>null,seatsLeft:async()=>null},'./usaw':{cardProblem:async()=>null},'./waivers':{waiverProblem:async()=>null},'./waitlist':{settleOffers:async()=>{},activeOffer:async()=>null},'./transfers':{PROGRAM_ON:'program'},'./freeze-dates':{NOT_FROZEN:()=>'1'},'./lessons':{lessonOpening:async()=>null,lessonSettings:async()=>({prices:{},splits:{},defaultSplit:null})},'./public-schedule':{publicSchedule:()=>({events:[],privateFormats:[]}),academyToday:()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())}}),'../../../lib/checkout-config':{checkoutKinds:()=>new Set(),annualSales:()=>'closed',paymentOpen:()=>false}});
assert.equal((await route.GET(new Request('https://academy.test/api/registration'))).status,401);
// Something left on the account in Supabase from before Nov 14 changes nothing (issue #347).
auth.user={email_confirmed_at:'yes',factors:[{status:'verified',factor_type:'totp'}]};assert.equal((await route.GET(new Request('https://academy.test/api/registration?month=wrong'))).status,400);const res=await route.GET(new Request('https://academy.test/api/registration?month=2026-12'));assert.equal(res.status,200);
// The month's U.S. federal holidays come with the catalog, for the calendar's labels (issue #365).
{const nov=await (await route.GET(new Request('https://academy.test/api/registration?month=2026-11'))).json();assert.deepEqual(JSON.parse(JSON.stringify(nov.holidays)),[{date:'2026-11-11',name:'Veterans Day'},{date:'2026-11-26',name:'Thanksgiving Day'}]);assert.deepEqual(JSON.parse(JSON.stringify((await (await route.GET(new Request('https://academy.test/api/registration?month=2027-08'))).json()).holidays)),[])}
// extras (#595): the month's camps, clinics, events and extra practices, from today on, for the Drop-In calendar.
{const saved=state.events;state.events=[{id:'jan-camp',type:'Camp',name:'January camp',dates:['2099-01-09','2099-01-10'],schedule:[{date:'2099-01-09',start:'09:00',end:'12:00'}],price:120,slots:10}];
 const jan=await (await route.GET(new Request('https://academy.test/api/registration?month=2099-01'))).json();state.events=saved;
 assert.equal(JSON.stringify(jan.extras.map(x=>[x.kind,x.id,x.type,x.date,x.start,x.cents])),JSON.stringify([['event','jan-camp','Camp','2099-01-09','09:00',12000],['event','jan-camp','Camp','2099-01-10',null,12000]]));
 assert.equal(JSON.stringify(Object.keys(jan.extras[0]).sort()),JSON.stringify(['cents','date','dayCents','end','full','gradeRange','id','kind','membersOnly','name','start','type']),'public schedule details only');}
assert.equal((await res.json()).programs[0].monthlyCents,20000);
// Exercise customer plan switching and review without a real payment call.
const nodes=new Map();const el=id=>{if(!nodes.has(id))nodes.set(id,{value:id==='plan'?'monthly':'',hidden:false,innerHTML:'',textContent:'',replaceChildren(...items){this.value=items[0]?.value??''},focus(){},scrollIntoView(){}});return nodes.get(id)};
const script=readFileSync('app/register/screen.html','utf8').match(/<script>([\s\S]*)<\/script>/)[1];let slotButtons=[];
const ctx=vm.createContext({Intl,Date,URL,URLSearchParams,location:{search:''},document:{getElementById:el,createElement:()=>({}),querySelectorAll:()=>slotButtons},ApprovalChat:{open(){},close(){}},fetch:async (url,options)=>({ok:true,status:200,json:async()=>options?.method==='POST'?{review:{wrestlerName:'Test Wrestler',grade:'5',programName:'Elementary',programId:'Elementary',plan:JSON.parse(options.body).plan,cents:JSON.parse(options.body).plan==='walkin'?4000:20000,practice:catalog.practices[0]}}:url==='/api/program-approvals'?{approvals:[]}:url==='/api/family'?{data:{wrestlers:[{id:'kid',name:'Test Wrestler',grade:'5', usawNumber: 'TEST-1234', usawExpires: '2099-12-31'}]}}:catalog})});
vm.runInContext(script,ctx);await new Promise(resolve=>setImmediate(resolve));assert.equal(el('wrestler').value,'kid');assert.equal(el('program').value,'Elementary');await el('selection').onsubmit({preventDefault(){}});assert.match(el('reviewDetails').innerHTML,/Month-to-month membership/);assert.match(el('reviewDetails').innerHTML,/\$200.00/);vm.runInContext('back()',ctx);el('plan').value='walkin';el('plan').onchange();assert.equal(el('reviewButton').disabled,true);vm.runInContext("selected='Elementary:2026-12-11:18:00';update()",ctx);assert.equal(el('reviewButton').disabled,false);await el('selection').onsubmit({preventDefault(){}});assert.match(el('reviewDetails').innerHTML,/Single-practice walk-in/);assert.match(el('reviewDetails').innerHTML,/6:00 PM–7:30 PM/);assert.match(el('reviewDetails').innerHTML,/\$40.00/);
vm.runInContext(`catalog.programs.push({id:'Advanced',name:'Competition Training',description:'Competition',grades:'7–12',monthlyCents:20000,walkInCents:4000});family.data.wrestlers[0].grade='7';document.getElementById('program').value='Advanced';document.getElementById('plan').value='monthly';back();update()`,ctx);
// SWA Advanced (#527): no approval before registering. Review selection is ready and the request box stays hidden,
// whatever an earlier request says. The program's own description says the rest (#529): no separate note.
assert.equal(el('reviewButton').disabled,false);assert.equal(el('approvalGate').hidden,true);assert.equal(el('description').textContent,'Competition');
vm.runInContext(`approvals=[{id:'approval-test',wrestlerId:'kid',status:'pending'}];update()`,ctx);assert.equal(el('reviewButton').disabled,false);assert.equal(el('approvalGate').hidden,true);
vm.runInContext(`approvals[0].status='declined';update()`,ctx);assert.equal(el('reviewButton').disabled,false);
// One step at a time (issue #532): the open step, Next with the following step's name, finished steps folded with a summary.
vm.runInContext(`goToStep(1)`,ctx);
assert.equal(el('body1').hidden,false);assert.equal(el('body2').hidden,true);assert.equal(el('done1').hidden,true);assert.equal(el('done2').hidden,true);
assert.equal(el('step3').hidden,true,'no practice step for month-to-month');
assert.equal(el('nextButton').hidden,true,'no Next button (#591)');assert.equal(el('reviewButton').hidden,true,'Review selection only on the last step');
assert.equal(el('stepCount').textContent,'Step 1 of 3');
vm.runInContext(`nextStep()`,ctx);
assert.equal(el('body1').hidden,true);assert.equal(el('done1').hidden,false);assert.match(el('summary1').textContent,/ · Competition Training$/);
assert.equal(el('body2').hidden,false);assert.equal(el('nextButton').hidden,true);assert.equal(el('reviewButton').hidden,false);
assert.equal(el('stepCount').textContent,'Step 2 of 3 · then review and pay');
// A walk-in adds the practice step; Review selection waits there until a practice is chosen.
el('plan').value='walkin';el('plan').onchange();
assert.equal(el('step3').hidden,false);assert.equal(el('nextButton').hidden,true);assert.equal(el('stepCount').textContent,'Step 2 of 4');
vm.runInContext(`nextStep()`,ctx);
assert.equal(el('body3').hidden,false);assert.equal(el('done2').hidden,false);assert.equal(el('summary2').textContent,'Savage Drop-In Training: one practice');
assert.equal(el('reviewButton').hidden,false);assert.equal(el('reviewButton').disabled,true,'no practice chosen yet');
// Change opens an earlier step again; Next on a program that doesn't fit the grade says why and stays.
vm.runInContext(`family.data.wrestlers[0].grade='3';goToStep(1);nextStep()`,ctx);
assert.equal(el('body1').hidden,false,'stays on step 1');assert.equal(el('nextNote').hidden,false);assert.match(el('nextNote').textContent,/SWA Advanced is for grades 7–12\./);
vm.runInContext(`family.data.wrestlers[0].grade='7';update()`,ctx);assert.equal(el('nextNote').hidden,true,'the reason goes once the step is fine');
// Each choice moves on by itself (#589, #591): the programs are tappable buttons (the one in use is marked); choosing a
// program opens How would you like to train?, and one that doesn't fit stays on step 1 with the reason.
vm.runInContext(`goToStep(1)`,ctx);assert.match(el('programChips').innerHTML,/<button type="button" class="swa-chip" data-pick-program="Advanced" aria-pressed="true">/);
// Program buttons wear their program's color (#596, public/program-color.js): the class follows the program id.
vm.runInContext(readFileSync(new URL('../public/program-color.js',import.meta.url),'utf8'),ctx);vm.runInContext(`renderProgramChips()`,ctx);
assert.match(el('programChips').innerHTML,/<button type="button" class="swa-chip prog prog-advance" data-pick-program="Advanced" aria-pressed="true">/);
assert.match(el('programChips').innerHTML,/class="swa-chip prog prog-development" data-pick-program="Elementary" aria-pressed="false"/);
el('program').onchange();assert.equal(el('body2').hidden,false,'choosing a program opens step 2');assert.equal(el('done1').hidden,false);
vm.runInContext(`family.data.wrestlers[0].grade='3';goToStep(1)`,ctx);el('program').onchange();assert.equal(el('body1').hidden,false,'a program that doesn’t fit stays');assert.equal(el('nextNote').hidden,false);assert.match(el('nextNote').textContent,/grades 7–12/);
vm.runInContext(`family.data.wrestlers[0].grade='7';update();goToStep(1)`,ctx);
// Back from the review returns to the last step.
el('plan').value='monthly';vm.runInContext(`back()`,ctx);assert.equal(el('body2').hidden,false);assert.equal(el('reviewButton').hidden,false);
console.log('Passed: catalog privacy, prices, scheduled practices, holiday exclusions, no sample fallback, sign-in, monthly and walk-in review, one step at a time.');

const {upgradeProgramNames}=compile('lib/program-names.ts');
const original={programNamingVersion:1,programs:['Elementary','Intermediate','Advanced'].map((id,i)=>({id,name:'Old '+id,grades:'Old grades',description:'Old description',priceCents:12345+i,walkInPriceCents:4567+i})),seasons:[{program:'Intermediate',start:'2026-12-01'}],custom:'retained'};
const upgraded=upgradeProgramNames(original);assert.equal(upgraded.programNamingVersion,2);assert.equal(upgraded.programs.map(p=>p.name).join('|'),'SWA Development|SWA Intermediate|SWA Advanced');assert.equal(upgraded.programs[2].grades,'Grades 7–12');assert.match(upgraded.programs[1].description,/beginners, intermediate and junior varsity/);
for(let i=0;i<3;i++){assert.equal(upgraded.programs[i].id,original.programs[i].id);assert.equal(upgraded.programs[i].priceCents,20000);assert.equal(upgraded.programs[i].walkInPriceCents,4000)}assert.equal(upgraded.seasons,original.seasons);assert.equal(original.programs[1].name,'Old Intermediate');upgraded.programs[1].name='Owner edited development';upgraded.programs[1].priceCents=22500;assert.equal(upgradeProgramNames(upgraded).programs[1].name,'SWA Intermediate','the name is always the one in lib/program-names.ts (issue #355)');assert.equal(upgradeProgramNames(upgraded).programs[1].priceCents,22500);
assert.equal(registrationCatalog(original,'2026-12','2026-12-05').programs[1].name,'SWA Intermediate');console.log('Passed: existing program names, grade guidance and descriptions upgrade once; IDs and schedules preserved; requested prices applied once and later owner edits preserved.');

vm.runInContext(`family.data.wrestlers[0].grade='7';document.getElementById('program').value='Elementary';document.getElementById('plan').value='monthly';update()`,ctx);assert.equal(el('reviewButton').disabled,true);assert.match(el('approvalText').textContent,/grades K–6/);assert.equal(el('requestApproval').hidden,true);
vm.runInContext(`catalog.programs.push({id:'Intermediate',name:'Development Wrestling',grades:'Grades 6–12',description:'For beginners and intermediate wrestlers',monthlyCents:20000,walkInCents:4000});family.data.wrestlers[0].grade='5';document.getElementById('program').value='Intermediate';update()`,ctx);assert.equal(el('reviewButton').disabled,true);assert.match(el('approvalText').textContent,/grades 7–12/);vm.runInContext(`family.data.wrestlers[0].grade='7';update()`,ctx);assert.equal(el('reviewButton').disabled,false);assert.equal(el('description').textContent,'For beginners and intermediate wrestlers');console.log('Passed: customer grade messages block wrong program selections and show editable program descriptions.');

el('teamCode').value='school15';let sent;ctx.fetch=async(url,options)=>{sent=JSON.parse(options.body);return {ok:true,json:async()=>({review:{wrestlerName:'Test Wrestler',grade:'6',programName:'Development Wrestling',programId:'Intermediate',plan:'monthly',baseCents:20000,cents:17000,discount:{code:'SCHOOL15',name:'School team',percent:15,cents:3000},practice:null}})}};await el('selection').onsubmit({preventDefault(){}});assert.equal(sent.teamCode,'school15');assert.match(el('reviewDetails').innerHTML,/SCHOOL15/);assert.match(el('reviewDetails').innerHTML,/15% off/);assert.match(el('reviewDetails').innerHTML,/\$170.00/);assert.match(el('reviewDetails').innerHTML,/\$30.00/);console.log('Passed: customer team code submission and server-confirmed discount breakdown in registration review.');
// Calendar selection uses real catalog slots and keeps walk-in review tied to a date and time.
vm.runInContext(`family.data.wrestlers[0].grade='5';document.getElementById('program').value='Elementary';document.getElementById('plan').value='walkin';selected='';selectedDate='';update()`,ctx);
assert.match(el('practiceCalendar').innerHTML,/id="day-2026-12-11"/);assert.match(el('practiceCalendar').innerHTML,/id="day-2026-12-25"[^>]*disabled/);assert.match(el('practiceCalendar').innerHTML,/id="day-2026-12-04"[^>]*disabled/);assert.equal(el('reviewButton').disabled,true);
vm.runInContext(`selectPracticeDay('2026-12-11')`,ctx);assert.match(el('practices').innerHTML,/6:00 PM–7:30 PM/);
// The day's only practice is chosen with the day (issue #548): no second tap.
assert.equal(el('reviewButton').disabled,false);assert.match(el('practices').innerHTML,/The only practice this day, chosen for you:[\s\S]*aria-pressed="true"[\s\S]*Selected — /);assert.match(el('selectedPractice').textContent,/Fri, Dec 11, 2026 · 6:00 PM–7:30 PM/);
vm.runInContext(`selectPracticeTime('Elementary:2026-12-11:18:00')`,ctx);assert.equal(el('reviewButton').disabled,false);assert.match(el('selectedPractice').textContent,/Fri, Dec 11, 2026/);assert.match(el('selectedPractice').textContent,/6:00 PM–7:30 PM/);
vm.runInContext(`selectPracticeDay('2026-12-25')`,ctx);assert.match(el('selectedPractice').textContent,/Fri, Dec 11, 2026/);
vm.runInContext(`selectPracticeDay('2026-12-18')`,ctx);assert.match(el('selectedPractice').textContent,/Fri, Dec 18, 2026/,'the new day’s only practice replaces the old choice');
// A day with two practices asks for the time; a membership never has one chosen for it.
vm.runInContext(`catalog.practices.push({...catalog.practices.find(x=>x.id==='Elementary:2026-12-18:18:00'),id:'Elementary:2026-12-18:19:45',start:'19:45',end:'21:00'});selectPracticeDay('2026-12-18')`,ctx);assert.equal(el('reviewButton').disabled,true);assert.equal(el('selectedPractice').hidden,true);assert.match(el('practices').innerHTML,/Choose a practice time:/);
vm.runInContext(`document.getElementById('plan').value='monthly';selectPracticeDay('2026-12-11')`,ctx);assert.equal(vm.runInContext('selected',ctx),'');assert.equal(el('plan').value,'monthly');
vm.runInContext(`document.getElementById('plan').value='walkin';selectPracticeDay('2026-12-18')`,ctx);
vm.runInContext(`document.getElementById('plan').value='monthly';update()`,ctx);assert.equal(el('reviewButton').disabled,false);assert.match(el('calendarHelp').textContent,/no individual reservation/);
vm.runInContext(`selectPracticeTime('Elementary:2026-12-18:18:00')`,ctx);assert.equal(el('plan').value,'walkin');assert.match(el('selectedPractice').textContent,/Fri, Dec 18, 2026/);
// Camps, events and extra practices on the Drop-In calendar (#595): a day with only Friday Night Live can be chosen and
// lists it with its time and price; a practice day lists them after the practice times; each links to its booking page.
vm.runInContext(`catalog.extras=[{kind:'live',id:'fnl',name:'Friday Night Live',type:'Extra practice',date:'2026-12-25',start:'19:00',end:'20:30',memberCents:0,nonMemberCents:2000,gradeRange:'Grades 3–12'},{kind:'event',id:'winter-camp',name:'Winter camp',type:'Camp',date:'2026-12-18',start:'09:00',end:'12:00',cents:16000,dayCents:5000,full:false,gradeRange:'',membersOnly:false}];update()`,ctx);
assert.match(el('practiceCalendar').innerHTML,/id="day-2026-12-25"[^>]*aria-label="[^"]*Extra practice: Friday Night Live"[^>]*>[\s\S]*?<small>Extra<\/small>/,'a Friday Night Live day is marked and can be chosen');
assert.doesNotMatch(el('practiceCalendar').innerHTML,/id="day-2026-12-25"[^>]*disabled/);assert.match(el('calendarAvailability').textContent,/Camps, events and extra practices are on the calendar too/);
vm.runInContext(`selectPracticeDay('2026-12-25')`,ctx);assert.match(el('practices').innerHTML,/No regular [^<]+ practice this day\.[\s\S]*<a class="practice extra" href="\/booking\?type=live&amp;id=fnl&amp;date=2026-12-25"><strong>7:00 PM–8:30 PM<\/strong><br>Extra practice · Friday Night Live<br><small>\$20\.00 · free for annual members · Grades 3–12 · Book →<\/small><\/a>/);
vm.runInContext(`selectPracticeDay('2026-12-18')`,ctx);assert.match(el('practices').innerHTML,/data-slot="Elementary:2026-12-18:18:00"[\s\S]*Also this day[\s\S]*href="\/booking\?type=event&amp;id=winter-camp"><strong>9:00 AM–12:00 PM<\/strong><br>Camp · Winter camp<br><small>\$160\.00 · \$50\.00 a day · Book →/);
vm.runInContext(`catalog.extras=[];update()`,ctx);
vm.runInContext(`loading=true;update()`,ctx);assert.equal(el('practiceCalendar').innerHTML,'');assert.equal(el('reviewButton').disabled,true);
vm.runInContext(`loading=false;document.getElementById('program').value='Intermediate';document.getElementById('program').onchange()`,ctx);assert.equal(el('reviewButton').disabled,true);
// Camps, events and extra practices on the Drop-In calendar (#595): their days are choosable and labelled; the chosen day
// lists them after the practice times, each linking to its own booking page with its price; a full one says Full.
vm.runInContext(`catalog.extras=[{kind:'live',id:'fnl',name:'Friday Night Live',type:'Extra practice',date:'2026-12-04',start:'16:00',end:'17:00',memberCents:0,nonMemberCents:2000,gradeRange:'Grades 3–12'},{kind:'event',id:'camp',name:'Winter camp',type:'Camp',date:'2026-12-11',start:'09:00',end:'12:00',cents:16000,dayCents:4000,full:false,gradeRange:''},{kind:'event',id:'clinic',name:'Single-leg clinic',type:'Clinic',date:'2026-12-11',start:null,end:null,cents:5000,dayCents:null,full:true,gradeRange:''}];document.getElementById('plan').value='walkin';document.getElementById('program').value='Elementary';selected='';selectedDate='';update()`,ctx);
assert.match(el('practiceCalendar').innerHTML,/class="calendar-day  has-extra" data-day="2026-12-04"[^>]*aria-label="4 Extra practice, Fri, Dec 4, 2026, Extra practice: Friday Night Live"[^>]*>4 <small>Extra<\/small>/,'a Friday Night Live day is choosable and labelled');
assert.match(el('practiceCalendar').innerHTML,/class="calendar-day has-practice[^"]* has-extra" data-day="2026-12-11"[^>]*> ?11 <small>Practice<\/small>/);
assert.match(el('calendarAvailability').textContent,/Camps, events and extra practices are on the calendar too\./);
vm.runInContext(`selectPracticeDay('2026-12-04')`,ctx);
assert.match(el('practices').innerHTML,/No regular SWA Development practice this day\.[\s\S]*Also this day \(booked on its own page\):[\s\S]*<a class="practice extra" href="\/booking\?type=live&amp;id=fnl&amp;date=2026-12-04"><strong>4:00 PM–5:00 PM<\/strong><br>Extra practice · Friday Night Live<br><small>\$20\.00 · free for annual members · Grades 3–12 · Book →<\/small><\/a>/);
assert.equal(vm.runInContext('selected',ctx),'','no walk-in is chosen on a day without a practice');
vm.runInContext(`selectPracticeDay('2026-12-11')`,ctx);
assert.match(el('practices').innerHTML,/data-slot="Elementary:2026-12-11:18:00"[\s\S]*Also this day[\s\S]*href="\/booking\?type=event&amp;id=camp"><strong>9:00 AM–12:00 PM<\/strong><br>Camp · Winter camp<br><small>\$160\.00 · \$40\.00 a day · Book →[\s\S]*<span class="practice extra is-full"><strong>Time to be announced<\/strong><br>Clinic · Single-leg clinic<br><small>Full<\/small><\/span>/);
vm.runInContext(`catalog.extras=[];selected='';selectedDate='';document.getElementById('program').value='Intermediate';update()`,ctx);
// A program with no practice that month says so in one sentence where the grid would be (issue #340), not as 31 faded days.
assert.match(el('noPractices').innerHTML,/<p>No practices (?:left )?in December for [^<]+\.<\/p>/);assert.equal(el('noPractices').hidden,false);assert.equal(el('calendarGrid').hidden,true);assert.equal(el('calendarAvailability').textContent,'');assert.equal(el('selectedPractice').hidden,true);
// With no regular practice but a Friday Night Live that month (#595), the sentence shows and the calendar stays for it.
vm.runInContext(`catalog.extras=[{kind:'live',id:'fnl',name:'Friday Night Live',type:'Extra practice',date:catalog.month+'-25',start:'16:00',end:'17:00',memberCents:0,nonMemberCents:2000,gradeRange:''}];update()`,ctx);
assert.equal(el('noPractices').hidden,false);assert.equal(el('calendarGrid').hidden,false);assert.match(el('practiceCalendar').innerHTML,/has-extra/);
vm.runInContext(`catalog.extras=[];update()`,ctx);
console.log('Passed: calendar days, unavailable/past/holiday dates, explicit time selection, selection clearing, monthly schedule browsing, walk-in switch, loading state and unpublished schedule empty state.');

// Only the monthly membership and walk-ins are offered (decision Q9 in #197, issue #210). Since Nov 13 (#2, issue #314) a
// membership is month to month: no 12-payment total anywhere, the team code sent along, and the automatic-renewal terms
// from the server shown right beside the consent box.
assert.doesNotMatch(readFileSync('app/register/screen.html','utf8'),/paid upfront|upfront|data-plan="annual"/,'no upfront plan on the page, and the annual membership (#488) can\'t be chosen until it opens');
assert.match(readFileSync('app/register/screen.html','utf8'),/if\(\['monthly','walkin'\]\.includes\(params\.get\('plan'\)\)\|\|\(params\.get\('plan'\)==='annual'&&annualChoosable\(\)\)\)/,'a ?plan=annual link picks annual only while it can be chosen; otherwise it falls back to the monthly plan');
vm.runInContext("family.data.wrestlers[0].grade='5';document.getElementById('program').value='Elementary';document.getElementById('plan').value='monthly';document.getElementById('teamCode').value='TEAM10';catalog.programs[0].monthlyCents=20000;back();update()",ctx);
assert.equal(el('teamCodeField').hidden,false);
assert.equal(el('monthly').hidden,false);
assert.equal(el('price').textContent,'$200.00 per wrestler, per month · month to month');
assert.match(el('membershipBilling').textContent,/^Month to month with no contract: you pay when you sign up, then on the same day every month until you cancel\./);
ctx.fetch=async(url,options)=>{sent=JSON.parse(options.body);return {ok:true,json:async()=>({review:{wrestlerName:'Test Wrestler',programName:'SWA Development',programId:'Elementary',plan:'monthly',cents:20000,billingStart:'2026-12-05',renewal:'monthly',renewalTerms:'Test Wrestler’s SWA Development membership includes every regular scheduled practice. It costs $200.00 a month. <b>'},paymentsEnabled:true})}};
await el('selection').onsubmit({preventDefault(){}});
assert.equal(sent.plan,'monthly');
assert.equal(sent.teamCode,'TEAM10');
assert.match(el('reviewDetails').innerHTML,/Month-to-month membership/);
// The receipt (#282): the billing day as a line, the monthly price as the total, and no 12-payment total.
assert.match(el('reviewDetails').innerHTML,/<span class="k">Billing<\/span><span class="v">Every month on the 5th<small>Starts today · renews until you cancel<\/small>/);
assert.match(el('reviewDetails').innerHTML,/<div class="swa-receipt__total"><span class="k">Each month<\/span><span class="v">\$200\.00<small>Renews monthly<\/small>/);
assert.doesNotMatch(el('reviewDetails').innerHTML,/12|anniversary|in all/);
// The renewal terms sit next to the consent box, as text (escaped), and the box's own words name the renewal.
assert.equal(el('renewalTerms').hidden,false);
assert.equal(el('renewalText').textContent,'Test Wrestler’s SWA Development membership includes every regular scheduled practice. It costs $200.00 a month. <b>');
assert.match(el('termsLabel').innerHTML,/automatic monthly renewal described above: my card is charged every month until I cancel/);
assert.equal(el('acceptTerms').checked,false,'never ticked for the family');
assert.doesNotMatch(el('reviewDetails').innerHTML,/upfront/);
console.log('Passed: monthly membership selection, month to month with no 12-payment total, renewal terms beside the consent box, team code sent, and no upfront year.');

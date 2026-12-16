import {readFileSync} from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const script=readFileSync('app/practice-plans/screen.html','utf8').match(/<script>([\s\S]*)<\/script>/)[1];
const unescape=s=>s.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
async function harness(libraryMode=false){
 const data={owner:true,month:'2026-12',programs:[{id:'Elementary',name:'Youth'},{id:'Advanced',name:'Competition'}],practices:libraryMode?[]:[{program:'Elementary',date:'2026-12-07',start:'18:00',end:'19:30'},{program:'Elementary',date:'2026-12-14',start:'18:00',end:'19:30'},{program:'Advanced',date:'2026-12-08',start:'19:30',end:'21:00'}],plans:[]};
 const groups=libraryMode?[]:[{id:'elementary-group',program:'Elementary',name:'Foundations',revision:1},{id:'advanced-group',program:'Advanced',name:'Competition cycle',revision:1}],lessons=[];
 const posts=[];
 const nodes=new Map(),controls=new Proxy({},{get(target,name){return target[name]??={value:'',checked:false,focus(){}}}});
 function el(id){if(!nodes.has(id)){let html='';nodes.set(id,{value:'',hidden:false,textContent:'',style:{},disabled:false,focus(){},scrollIntoView(){},replaceChildren(...options){this.options=options;this.value=options[0]?.value||''},set innerHTML(v){html=v;if(id==='sections'){for(const m of v.matchAll(/<input name="([^"]+)"[^>]*value="([^"]*)"/g))controls[m[1]].value=unescape(m[2]);for(const m of v.matchAll(/<textarea name="([^"]+)"[^>]*>([\s\S]*?)<\/textarea>/g))controls[m[1]].value=unescape(m[2]);}},get innerHTML(){return html}})}return nodes.get(id)}el('planForm').elements=controls;el('planForm').reportValidity=()=>true;
 const ctx=vm.createContext({URL,URLSearchParams,Intl,Date,console,crypto,structuredClone,location:{search:libraryMode?'':'?program=Elementary&date=2026-12-07',pathname:libraryMode?'/curricula':'/practice-plans'},confirm:()=>true,window:{addEventListener(){},print(){}},requestAnimationFrame:()=>1,cancelAnimationFrame(){},document:{getElementById:el,createElement:()=>({}),querySelectorAll:()=>[],querySelector:s=>s==='h1'?el('heading'):null},fetch:async(url,options)=>{const response=d=>({ok:true,json:async()=>structuredClone(d)});if(url.startsWith('/api/practice-curricula')){if(options?.method==='POST'){const b=JSON.parse(options.body);if(b.action==='deleteLesson'){posts.push(b);const i=lessons.findIndex(l=>l.id===b.id);lessons.splice(i,1);lessons.forEach((l,n)=>l.lesson_order=n+1);return response({ok:true})}if(b.action==='orderGroups'){posts.push(b);groups.sort((x,y)=>b.ids.indexOf(x.id)-b.ids.indexOf(y.id));return response({ok:true})}if(b.action==='orderLessons'){posts.push(b);b.ids.forEach((id,i)=>{const l=lessons.find(l=>l.id===id);l.lesson_order=i+1;l.revision++});lessons.sort((x,y)=>x.lesson_order-y.lesson_order);return response({ok:true})}const id=b.id||crypto.randomUUID(),list=b.action==='saveGroup'?groups:lessons;const record=b.action==='saveGroup'?{id,program:b.program,name:b.name,revision:b.revision+1}:{id,curriculum_id:b.curriculumId,lesson_order:b.lessonOrder,name:b.name,data:structuredClone(b.data),revision:b.revision+1};const index=list.findIndex(c=>c.id===id);if(index>=0)list[index]=record;else list.push(record);return response({id,revision:record.revision})}const id=new URL('https://test'+url).searchParams.get('id');const lesson=lessons.find(c=>c.id===id);return response(id?{curriculum:{...lesson,curriculumId:lesson.curriculum_id,lessonOrder:lesson.lesson_order}}:{groups,curricula:lessons.map(({data,...c})=>c)})}if(options?.method==='POST'&&JSON.parse(options.body).action==='remove'){const b=JSON.parse(options.body);posts.push(b);data.plans=data.plans.filter(p=>!(p.program===b.program&&p.date===b.date));return response({removed:true})}if(options?.method==='POST'){const b=JSON.parse(options.body),record={program:b.program,date:b.date,data:b.data,published:b.published,revision:1,scheduled:true,updatedAt:'2026-10-16T15:35:00Z'},index=data.plans.findIndex(p=>p.program===b.program&&p.date===b.date);if(index>=0)data.plans[index]=record;else data.plans.push(record);return response({revision:1})}return response(data)}});vm.runInContext(script,ctx);await new Promise(resolve=>setImmediate(resolve));return {el,run:s=>vm.runInContext(s,ctx),ctx,data,groups,lessons,controls,posts};
}
const h=await harness();const {el,run,data,controls}=h;
assert.equal(el('ownerEditor').hidden,false);assert.equal(el('practice').value,'Elementary|2026-12-07',el('status').textContent);assert.equal(run('blocks.map(b=>b.kind).join()'),'pretalk,warmup,drill,technique,live,conditioning,posttalk');
// The coach's talk before practice and the breakdown after it (#556), and the template still fills the 90 minutes.
assert.equal(run('blocks.map(b=>b.minutes).join()'),'5,10,10,25,25,10,5','no Cool-down; Conditioning takes its minutes (#576)');assert.equal(run('blocks.reduce((t,b)=>t+b.minutes,0)'),90);assert.equal(run('blocks[0].title'),'Pre-Practice Talk');assert.equal(run('blocks[6].title'),'Post-Practice Breakdown');
const warmupId=run('blocks[1].id');controls['blockNotes'+warmupId].value='Movement drills';controls['blockMinutes'+warmupId].value='10';run('moveBlock(4,-1);moveBlock(3,-1)');assert.equal(run('blocks.map(b=>b.kind).join()'),'pretalk,warmup,live,drill,technique,conditioning,posttalk');assert.equal(run('blocks[1].notes'),'Movement drills');
controls.title.value='Attack plan';controls.notes.value='<script>do not execute</script>';await el('planForm').onsubmit({preventDefault(){}});assert.match(el('status').textContent,/Saved and shared/);run('showPlan(state.plans[0])');assert.match(el('detail').innerHTML,/&lt;script&gt;/);assert.match(el('detail').innerHTML,/3\. Live/);assert.match(el('detail').innerHTML,/7\. Post-Practice Breakdown/);
assert.equal(el('curriculumTools').hidden,false,'the owner can load a lesson into the practice (#558)');assert.equal(el('loadCurriculum').hidden,false);assert.equal(el('groupEditor').hidden,true,'curricula are named on the Curricula page');assert.equal(el('monthTools').hidden,true);assert.equal(el('practiceLabel').hidden,true);assert.equal(el('plans').hidden,true);assert.match(el('editorHeading').textContent,/Mon, Dec 7, 2026/);
data.owner=false;await run("load('2026-12')");assert.equal(el('ownerEditor').hidden,true);assert.equal(el('fields').disabled,true);assert.doesNotMatch(el('plans').innerHTML,/data-edit|data-hide/);
const b=await harness(true);assert.equal(b.el('monthTools').hidden,true);assert.equal(b.el('noPractices').hidden,true);assert.equal(b.el('fields').disabled,true);b.el('groupName').value='Youth fundamentals';await b.el('saveGroup').onclick();assert.equal(b.groups.length,1);assert.equal(b.el('fields').disabled,false);b.controls.title.value='Stance and motion';b.el('curriculumName').value='Stance and motion';b.el('lessonOrder').value='1';await b.el('planForm').onsubmit({preventDefault(){}});assert.equal(b.lessons.length,1);
b.el('curriculum').value='';await b.el('curriculum').onchange();b.controls.title.value='Finishing single legs';b.el('curriculumName').value='Single-leg finishes';await b.el('planForm').onsubmit({preventDefault(){}});assert.equal(b.lessons.length,2);assert.equal(b.lessons[1].lesson_order,2);assert.equal(b.data.plans.length,0);
// Rearranging on the Curricula page (#560, #565): drag only, with the ⠿ handle on the right; the handle also takes the up and
// down arrow keys. A move saves the full order.
assert.equal(b.el('orderTools').hidden,false);assert.match(b.el('lessonOrderList').innerHTML,/1\. Stance and motion[\s\S]*2\. Single-leg finishes/);
assert.doesNotMatch(b.el('lessonOrderList').innerHTML,/data-move|↑|↓/,'no up and down buttons');
assert.match(b.el('lessonOrderList').innerHTML,/<button type="button" class="link order-name" data-open="lesson" data-id="[^"]+"[^>]*>1\. Stance and motion<\/button><button type="button" class="order-delete" data-delete-lesson="[^"]+" title="Delete lesson" aria-label="Delete Stance and motion"><svg[\s\S]*?<\/svg><\/button><button type="button" class="order-handle" data-order-drag="lesson"[^>]*aria-label="Move Stance and motion\. Drag, or use the up and down arrow keys\.">⠿<\/button><\/li>/,'the handle is on the right');
{const handle={dataset:{orderDrag:'lesson',id:b.lessons[0].id}};let prevented=false;b.el('orderTools').onkeydown({key:'ArrowDown',target:{closest:()=>handle},preventDefault(){prevented=true}});await new Promise(r=>setTimeout(r,0));assert.equal(prevented,true);
 b.el('orderTools').onkeydown({key:'ArrowUp',target:{closest:()=>({dataset:{orderDrag:'lesson',id:b.lessons.find(l=>l.lesson_order===1).id}})},preventDefault(){}});await new Promise(r=>setTimeout(r,0));}
assert.equal(b.posts.length,1,'Arrow Up on the first one changes nothing');
assert.equal(b.posts.at(-1).action,'orderLessons');assert.match(b.el('lessonOrderList').innerHTML,/1\. Single-leg finishes[\s\S]*2\. Stance and motion/);assert.match(b.el('curriculumStatus').textContent,/Lesson order saved/);
assert.match(b.el('groupOrder').innerHTML,/data-open="group"[^>]*>Youth fundamentals<\/button>/,'a lone curriculum still shows its row');
// Editing a lesson (#566): click its name in the Order list; it opens, is marked, and the save buttons say so. Renaming is
// the Lesson name box; saving updates that lesson instead of adding one.
{const target=b.lessons.find(l=>l.name==='Single-leg finishes'),count=b.lessons.length;
 b.el('curriculum').value='';await b.el('curriculum').onchange();assert.equal(b.el('saveCurriculum').textContent,'Save as a new lesson');assert.equal(b.el('save').textContent,'Save as a new lesson');
 await b.el('orderTools').onclick({target:{closest:s=>s==='[data-open]'?{dataset:{open:'lesson',id:target.id}}:null}});
 assert.equal(b.el('curriculum').value,target.id);assert.equal(b.el('saveCurriculum').disabled,false,'the save button works as soon as the lesson opens');assert.match(b.el('curriculumStatus').textContent,/Editing “Single-leg finishes”/);assert.equal(b.el('saveCurriculum').textContent,'Save changes to this lesson');
 assert.match(b.el('lessonOrderList').innerHTML,new RegExp('data-id="'+target.id+'" aria-current="true"'));
 b.el('curriculumName').value='Single legs: finishes';b.controls.title.value='Single legs';await b.el('saveCurriculum').onclick();
 assert.equal(b.lessons.length,count,'no new lesson');assert.equal(b.lessons.find(l=>l.id===target.id).name,'Single legs: finishes');assert.match(b.el('lessonOrderList').innerHTML,/Single legs: finishes/);}

// Dragging (#563): each row has a handle; drag a lesson onto another row's place and let go, and the new order saves.
assert.match(b.el('lessonOrderList').innerHTML,/<li data-row="lesson" data-id="[^"]+"><button type="button" class="link order-name"[^>]*>[^<]+<\/button><button type="button" class="order-delete"[\s\S]*?<\/button><button type="button" class="order-handle" data-order-drag="lesson"/);
{const first=b.lessons.find(l=>l.lesson_order===1),second=b.lessons.find(l=>l.lesson_order===2),cls=()=>({add(){},remove(){}}),listeners=new Map(),list={querySelectorAll:()=>[]};
 const row={classList:cls(),parentElement:list},target={dataset:{id:second.id},parentElement:list,classList:cls()};
 const handle={dataset:{orderDrag:'lesson',id:first.id},closest:()=>row,setPointerCapture(){},hasPointerCapture(){return false},releasePointerCapture(){},addEventListener(n,f){listeners.set(n,f)},removeEventListener(n){listeners.delete(n)}};
 b.ctx.document.elementFromPoint=()=>({closest:()=>target});
 b.el('orderTools').onpointerdown({button:0,isPrimary:true,pointerId:3,clientX:10,clientY:300,target:{closest:()=>handle},preventDefault(){}});
 listeners.get('pointermove')({pointerId:3,clientX:10,clientY:330});listeners.get('pointerup')({pointerId:3,type:'pointerup'});await new Promise(r=>setTimeout(r,0));
 assert.equal(listeners.size,0,'the drag cleans up after itself');assert.equal(b.posts.at(-1).action,'orderLessons');assert.equal(JSON.stringify(b.posts.at(-1).ids),JSON.stringify([second.id,first.id]));
 assert.match(b.el('lessonOrderList').innerHTML,new RegExp('1\\. '+second.name+'[\\s\\S]*2\\. '+first.name));
 // A drag let go where it started, or cancelled, saves nothing.
 const before=b.posts.length;b.ctx.document.elementFromPoint=()=>null;b.el('orderTools').onpointerdown({button:0,isPrimary:true,pointerId:4,clientX:10,clientY:300,target:{closest:()=>({...handle,dataset:{orderDrag:'lesson',id:second.id}})},preventDefault(){}});listeners.get('pointerup')({pointerId:4,type:'pointerup'});await new Promise(r=>setTimeout(r,0));assert.equal(b.posts.length,before);}

// Deleting a lesson (#561, #567): its trash can in the Order list, then confirm; the list renumbers and, if it was open, the
// editor is cleared.
const victim=b.lessons.find(l=>l.name==='Stance and motion');b.el('curriculum').value=victim.id;await b.el('curriculum').onchange();assert.doesNotMatch(b.el('libraryButtons')?.innerHTML||'',/Delete lesson/);
await b.el('orderTools').onclick({target:{closest:s=>s==='[data-delete-lesson]'?{dataset:{deleteLesson:victim.id}}:null}});assert.equal(b.posts.at(-1).action,'deleteLesson');assert.equal(b.posts.at(-1).id,victim.id);assert.match(b.el('curriculumStatus').textContent,/Lesson “Stance and motion” deleted/);assert.equal(b.el('curriculum').value,'','the open lesson was cleared');
assert.doesNotMatch(b.el('lessonOrderList').innerHTML,/Stance and motion/);assert.equal(b.lessons.length,1);assert.match(b.el('lessonOrderList').innerHTML,/class="order-delete"/,'the last lesson left still has its trash can');

b.el('curriculumProgram').value='Advanced';b.el('curriculumProgram').onchange();assert.equal(b.el('curriculum').options.length,1);assert.equal(b.el('fields').disabled,true);b.el('groupName').value='Competition cycle';await b.el('saveGroup').onclick();assert.equal(b.groups[1].program,'Advanced');
// A lesson saved on the Curricula page loads into the practice opened from the calendar (#558): a copy for that day, saved
// with the practice plan.
{const L=await harness();L.lessons.push({id:'lesson-1',curriculum_id:'elementary-group',lesson_order:1,name:'Stance and motion',revision:1,data:{title:'Stance and motion',objective:'A good stance',notes:'Cones',sections:[{id:'p1',kind:'pretalk',title:'Pre-Practice Talk',minutes:5,notes:'Why stance matters'},{id:'t1',kind:'technique',title:'Technique',minutes:40,notes:'Stance and motion'},{id:'q1',kind:'posttalk',title:'Post-Practice Breakdown',minutes:5,notes:'Wins'}]}});
L.lessons.push({id:'lesson-2',curriculum_id:'advanced-group',lesson_order:1,name:'Mat returns',revision:1,data:{title:'Mat returns',objective:'',notes:'',sections:[{id:'x',kind:'live',title:'Live',minutes:30,notes:''}]}});
await L.run('loadCurricula()');
// One dropdown: this program's lessons only, by number; no curriculum box, lesson box or load button to work through.
assert.equal(L.el('quickLessonLabel').hidden,false);for(const id of ['groupLabel','lessonLabel','lessonMetadata','libraryButtons'])assert.equal(L.el(id).hidden,true,id);
assert.deepEqual(L.el('lessonPick').options.map(o=>o.textContent),['Choose a lesson','1. Stance and motion'],'only SWA Development’s lessons');
L.el('lessonPick').value='lesson-1';await L.el('lessonPick').onchange();
// View-only (#578): choosing the lesson saved the practice right away, and there is no Save button.
assert.equal(L.data.plans.length,1,'saved without pressing Save');assert.equal(L.data.plans[0].data.lessonId,'lesson-1');assert.equal(L.el('save').hidden,true);assert.match(L.el('status').textContent,/“Stance and motion” is now this practice’s plan and is shared with its coaches/);
assert.equal(L.controls.title.value,'Stance and motion');assert.equal(L.run('blocks.map(b=>b.kind).join()'),'pretalk,technique,posttalk');assert.match(L.el('curriculumStatus').textContent,/Lesson “Stance and motion” is now this practice’s plan/);
// Linked (#572): the plan's content is read-only here, with the lesson's name and Edit in Curricula; the save carries the link.
assert.equal(L.el('planContent').disabled,true);assert.equal(L.el('lessonLink').hidden,false);assert.match(L.el('lessonLinkText').textContent,/uses the lesson “Stance and motion”/);assert.equal(L.el('lessonEdit').href,'/curricula?lesson=lesson-1');
await L.el('planForm').onsubmit({preventDefault(){}});assert.equal(L.data.plans.length,1);assert.equal(L.data.plans[0].date,'2026-12-07');assert.equal(L.data.plans[0].data.title,'Stance and motion');assert.equal(L.lessons[0].data.sections.length,3,'the lesson itself is unchanged');
 // Choosing another lesson replaces it, saved right away.
 L.lessons.push({id:'lesson-3',curriculum_id:'elementary-group',lesson_order:2,name:'Hand fighting',revision:1,data:{title:'Hand fighting',objective:'',notes:'',sections:[{id:'h',kind:'technique',title:'Technique',minutes:30,notes:''}]}});await L.run('loadCurricula()');
 L.el('lessonPick').value='lesson-3';await L.el('lessonPick').onchange();assert.equal(L.data.plans[0].data.lessonId,'lesson-3');assert.equal(L.data.plans[0].data.title,'Hand fighting');assert.match(L.el('lessonLinkText').textContent,/“Hand fighting”/);
 L.el('lessonPick').value='lesson-1';await L.el('lessonPick').onchange();assert.equal(L.data.plans[0].data.lessonId,'lesson-1','the practice is linked to the lesson');
 // Reopened, it is still locked. Remove lesson (#574) takes the lesson off: the practice's plan is removed and it starts
 // again from the standard template, editable; the lesson in Curricula is unchanged.
 L.run('editSelected()');assert.equal(L.el('planContent').disabled,true);assert.equal(L.el('removePlan').hidden,false);
 await L.el('lessonUnlink').onclick();assert.equal(L.posts.at(-1).action,'remove');assert.equal(L.data.plans.length,0,'the practice has no plan');
 assert.equal(L.el('planContent').disabled,false);assert.equal(L.el('lessonLink').hidden,true);assert.equal(L.controls.title.value,'Practice plan');assert.equal(L.run('blocks[0].kind'),'pretalk','the standard template again');assert.equal(L.el('removePlan').hidden,true);
 assert.equal(L.lessons[0].name,'Stance and motion');assert.match(L.el('status').textContent,/Plan removed/);
 // Remove plan on a plan of the practice's own works the same way.
 L.controls.title.value='Own plan';await L.el('planForm').onsubmit({preventDefault(){}});assert.equal(L.data.plans.length,1);assert.equal(L.el('removePlan').hidden,false);
 await L.el('removePlan').onclick();assert.equal(L.data.plans.length,0);}
console.log('Passed: reorder and daily copy independence, calendar-selected daily editing with a saved lesson loaded into the practice (#558), retained curriculum building without scheduled classes, multiple lessons, owner save/share, safe text and read-only coach view.');

// The same pointer path handles touch and mouse; moving sections preserves all editable fields.
const d=await harness();assert.equal(d.run('blocks.reduce((s,b)=>s+b.minutes,0)'),90);assert.equal(d.el('save').disabled,false);
const id=d.run('blocks[3].id');d.controls['blockTitle'+id].value='Technique — Single-leg offense';d.controls['blockNotes'+id].value='Finish on both sides';
const classes=()=>({add(){},remove(){}}),listeners=new Map(),card={classList:classes()},target={id:'block-'+d.run('blocks[0].id'),parentElement:d.el('sections'),classList:classes()};
let captured=false;const handle={dataset:{drag:'3'},closest:()=>card,setPointerCapture(){captured=true},hasPointerCapture(){return captured},releasePointerCapture(){captured=false},addEventListener(n,f){listeners.set(n,f)},removeEventListener(n){listeners.delete(n)}};
d.ctx.document.elementFromPoint=()=>({closest:()=>target});d.ctx.dragEvent={button:0,isPrimary:true,pointerId:7,pointerType:'touch',clientX:30,clientY:200,currentTarget:handle,preventDefault(){}};
d.run('dragStart(dragEvent)');listeners.get('pointermove')({pointerId:7,clientX:30,clientY:200});listeners.get('pointerup')({pointerId:7,type:'pointerup'});
assert.equal(d.run('blocks[0].title'),'Technique — Single-leg offense');assert.equal(d.run('blocks[0].notes'),'Finish on both sides');assert.equal(d.run('blocks[0].minutes'),25);assert.equal(listeners.size,0);assert.equal(captured,false);
const before=d.run('blocks.map(b=>b.id).join()');handle.dataset.drag='1';d.run('dragStart(dragEvent)');listeners.get('pointermove')({pointerId:7,clientX:30,clientY:200});listeners.get('pointercancel')({pointerId:7,type:'pointercancel'});assert.equal(d.run('blocks.map(b=>b.id).join()'),before);assert.equal(listeners.size,0);
d.controls['blockMinutes'+id].value='26';d.run('readBlocks();timing()');assert.equal(d.el('save').disabled,true);assert.match(d.el('timingSummary').textContent,/1 minute.*over/);await d.el('planForm').onsubmit({preventDefault(){}});assert.equal(d.data.plans.length,0);
d.controls['blockMinutes'+id].value='';await d.el('planForm').onsubmit({preventDefault(){}});assert.equal(d.data.plans.length,0);assert.match(d.el('status').textContent,/every section/);
d.controls['blockMinutes'+id].value='25';await d.el('planForm').onsubmit({preventDefault(){}});assert.equal(d.data.plans.length,1);assert.equal(d.data.plans[0].data.sections[0].title,'Technique — Single-leg offense');assert.equal(d.data.plans[0].data.sections.reduce((s,b)=>s+b.minutes,0),90);
// No Add a section (#568): the plan keeps its standard sections; Reset to standard order and the coach notes stay.
{const page=(await import('node:fs')).readFileSync('app/practice-plans/screen.html','utf8');assert.doesNotMatch(page,/id="addSection"|id="newKind"|>Add a section</);assert.match(page,/id="resetOrder"/);assert.match(page,/<label id="lblNotes" for="planNotes">Overall coach notes \/ equipment<\/label><div class="fmt"[^]*?<textarea name="notes" id="planNotes"/);}
// Formatting (#569): bold, italic, bullets and numbers, stored as plain text and shown safely.
{const h=await harness();const f=src=>h.run('fmtText('+JSON.stringify(src)+')');
 assert.equal(f('Stance and **motion** with _level changes_'),'<p>Stance and <strong>motion</strong> with <em>level changes</em></p>');
 assert.equal(f('Warm-up:\n- Jog\n- **Sprawls**\n\n1. Single\n2. Double'),'<p>Warm-up:</p><ul><li>Jog</li><li><strong>Sprawls</strong></li></ul><ol><li>Single</li><li>Double</li></ol>');
 assert.equal(f('Line one\nLine two'),'<p>Line one<br>Line two</p>','plain text saved before shows as it did');
 assert.equal(f('<img src=x onerror=alert(1)> **<b>x</b>**'),'<p>&lt;img src=x onerror=alert(1)&gt; <strong>&lt;b&gt;x&lt;/b&gt;</strong></p>','nothing typed becomes HTML');
 assert.equal(f('snake_case_name and 2*3*4'),'<p>snake_case_name and 2*3*4</p>','underscores inside words and lone stars stay as typed');
 // The editor shows the formatting; toMarks reads it back into the plain text that is saved (a tiny stand-in DOM here;
 // the walkthrough types in a real browser).
 const T=v=>({nodeType:3,nodeValue:v,nodeName:'#text',childNodes:[]}),E=(name,kids=[],style='')=>({nodeType:1,nodeName:name,childNodes:kids,getAttribute:k=>k==='style'?style:null});
 const marks=root=>{h.ctx.__r=root;return h.run('toMarks(__r)')};
 assert.equal(marks(E('DIV',[T('Hand '),E('B',[T('fight')]),T(' and '),E('I',[T('angles')])])),'Hand **fight** and _angles_');
 assert.equal(marks(E('DIV',[T('Warm-up'),E('DIV',[T('Jog')]),E('DIV',[E('BR')]),E('DIV',[T('Stretch')])])),'Warm-up\nJog\n\nStretch','lines and a blank line as typed');
 assert.equal(marks(E('DIV',[E('UL',[E('LI',[T('Bands')]),E('LI',[E('STRONG',[T('Cones')])])]),E('OL',[E('LI',[T('Single')]),E('LI',[T('Double'),E('BR')])])])),'- Bands\n- **Cones**\n\n1. Single\n2. Double');
 assert.equal(marks(E('DIV',[E('B',[T(' ')]),T('plain'),E('SPAN',[T(' bold')],'font-weight: 700')])),' plain **bold**','empty bold is dropped; bold by style counts; spaces stay outside the marks');
 // Round trip: what is saved draws the same in the editor (fmtText) and reads back the same.
 const back=src=>{const html=h.run('fmtText('+JSON.stringify(src)+')');return html};
 assert.equal(back('- Bands\n- **Cones**'),'<ul><li>Bands</li><li><strong>Cones</strong></li></ul>');
 h.controls.notes.value='Bring:\n- Bands\n- **Cones**';h.run('readBlocks()');await h.el('planForm').onsubmit({preventDefault(){}});h.run('showPlan(state.plans[0])');
 assert.match(h.el('detail').innerHTML,/<h3>Coach notes \/ equipment<\/h3><div class="plan-content"><p>Bring:<\/p><ul><li>Bands<\/li><li><strong>Cones<\/strong><\/li><\/ul><\/div>/);
 assert.equal(h.data.plans[0].data.notes,'Bring:\n- Bands\n- **Cones**','saved as plain text');
 const page=(await import('node:fs')).readFileSync('app/practice-plans/screen.html','utf8');assert.equal((page.match(/role="toolbar" aria-label="Formatting for/g)||[]).length,4,'goals, each section’s instructions and coach notes, and the overall notes');assert.equal((page.match(/class="rte" contenteditable="true" role="textbox" aria-multiline="true"/g)||[]).length,4,'each box shows formatting as you type');}
// Coach notes in every section (#571; Situational Live was taken out again): saved with the section, shown under its instructions, absent on older plans.
{const h=await harness();const id=h.run('blocks[4].id');assert.equal(h.run('blocks[4].kind'),'live');
 assert.match(h.el('sections').innerHTML,new RegExp('<label id="lblc-'+id+'" for="coach-'+id+'">Coach notes</label>'));
 h.controls['blockCoach'+id].value='Start from **top** position';h.controls['blockNotes'+id].value='Short goes';await h.el('planForm').onsubmit({preventDefault(){}});
 const saved=h.data.plans[0].data.sections[4];assert.equal(saved.coachNotes,'Start from **top** position');assert.equal(saved.notes,'Short goes');
 h.run('showPlan(state.plans[0])');assert.match(h.el('detail').innerHTML,/5\. Live · 25 min<\/h3><div class="plan-content"><p>Short goes<\/p><\/div><p class="coach-notes-label">Coach notes<\/p><div class="plan-content coach-notes"><p>Start from <strong>top<\/strong> position<\/p><\/div>/);
 h.run("state.plans[0].data.sections.forEach(b=>delete b.coachNotes);showPlan(state.plans[0])");assert.doesNotMatch(h.el('detail').innerHTML,/coach-notes-label/,'older plans show no empty Coach notes');}
// An older plan with a Cool-down (#576): still shown, and Reset to standard order keeps it after Conditioning.
{const h=await harness();h.run("blocks=[{id:'c',kind:'cooldown',title:'Cool-down',minutes:5,notes:''},{id:'p',kind:'posttalk',title:'Post-Practice Breakdown',minutes:5,notes:''},{id:'w',kind:'warmup',title:'Warm-up',minutes:10,notes:''},{id:'k',kind:'conditioning',title:'Conditioning',minutes:5,notes:''}];renderBlocks()");
 await h.el('resetOrder').onclick();assert.equal(h.run('blocks.map(b=>b.kind).join()'),'warmup,conditioning,cooldown,posttalk');}
// No Overall coach notes / equipment (#579): hidden on new plans; shown while a plan still has some, so they can be cleared.
{const h=await harness();assert.equal(h.el('notesField').hidden,true,'not on a new plan');h.controls.notes.value='Old: bring bands';h.run('renderBlocks()');assert.equal(h.el('notesField').hidden,false,'shown while it has notes');
 h.controls.notes.value='';h.run('renderBlocks()');assert.equal(h.el('notesField').hidden,true);}
// Each section's text boxes take the full width, Coach notes under Instructions / drills (#581).
{const page=(await import('node:fs')).readFileSync('app/practice-plans/screen.html','utf8');assert.match(page,/#sections \.block>\.fmt-field\{grid-column:1\/-1\}/);
 const h=await harness(),html=h.el('sections').innerHTML,id=h.run('blocks[0].id');assert.ok(html.indexOf('for="notes-'+id+'"')<html.indexOf('for="coach-'+id+'"'),'Coach notes comes after Instructions / drills');}
// No blank plan form on a practice without a plan (#585): a short note and Write a plan for this day; a saved plan opens.
{const h=await harness();assert.equal(h.el('planForm').hidden,true,'no blank form');assert.equal(h.el('noPlan').hidden,false);
 h.el('writePlan').onclick();assert.equal(h.el('planForm').hidden,false);assert.equal(h.el('noPlan').hidden,true);
 // Hide (#587): the form folds away and what was typed stays; the note says a plan was started.
 assert.equal(h.el('hidePlanBar').hidden,false);h.controls.title.value='Half-written';h.run('dirty=true');h.el('hidePlanForm').onclick();
 assert.equal(h.el('planForm').hidden,true);assert.equal(h.el('noPlan').hidden,false);assert.match(h.el('noPlanText').innerHTML,/You started a plan for this day/);assert.equal(h.el('writePlan').textContent,'Show the plan');
 h.el('writePlan').onclick();assert.equal(h.controls.title.value,'Half-written','still there');
 h.controls.title.value='Day plan';await h.el('planForm').onsubmit({preventDefault(){}});h.run('editSelected()');assert.equal(h.el('planForm').hidden,false,'a practice with a plan opens it');assert.equal(h.el('hidePlanBar').hidden,true,'no Hide on a saved plan');assert.equal(h.el('writePlan').textContent,'Write a plan for this day');
 await h.el('removePlan').onclick();assert.equal(h.el('planForm').hidden,true,'removed: back to the note');assert.equal(h.el('noPlan').hidden,false);
 const lib=await harness(true);assert.equal(lib.el('planForm').hidden,false,'the Curricula page always shows the form');assert.equal(lib.el('noPlan').hidden,true);}
console.log('Passed: 90-minute default, touch pointer reorder and cancel, custom names/notes/durations preserved, and client blocks over-budget or missing minutes.');

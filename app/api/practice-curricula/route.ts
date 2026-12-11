import {env} from 'cloudflare:workers';
import {ownerIdentity,accountReply,sameOrigin} from '../../../lib/account-auth';
import {validPracticePlan,cleanPracticePlan} from '../../../lib/practice-plans';
import {securityEvent} from '../../../lib/security-events';
import {withApi} from '../../../lib/api';
export const dynamic='force-dynamic';
const identifier=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9-]{1,80}$/.test(v);
export const GET = withApi(GET_); async function GET_(request:Request){
 const auth=await ownerIdentity(request),reply=(b:unknown,s=200)=>accountReply(b,s,auth.headers);if(!auth.owner)return reply({error:'Owner sign-in required.'},403);
 const id=new URL(request.url).searchParams.get('id');
 if(id!==null){if(!identifier(id))return reply({error:'Choose a saved lesson.'},400);const row=await env.DB!.prepare('SELECT id,curriculum_id,lesson_order,name,payload,revision,updated_at FROM practice_curricula WHERE id=?').bind(id).first<{id:string;curriculum_id:string|null;lesson_order:number;name:string;payload:string;revision:number;updated_at:string}>();if(!row)return reply({error:'Lesson not found. Refresh the library.'},404);return reply({curriculum:{id:row.id,curriculumId:row.curriculum_id,lessonOrder:row.lesson_order,name:row.name,data:JSON.parse(row.payload),revision:row.revision,updatedAt:row.updated_at}})}
 const groups=await env.DB!.prepare('SELECT id,program,name,revision,updated_at,sort_order FROM practice_curriculum_groups ORDER BY program,sort_order,name_key').all();
 const lessons=await env.DB!.prepare('SELECT id,curriculum_id,lesson_order,name,revision,updated_at FROM practice_curricula ORDER BY curriculum_id,lesson_order,name_key').all();
 return reply({groups:groups.results,curricula:lessons.results});
}
export const POST = withApi(POST_); async function POST_(request:Request){
 const auth=await ownerIdentity(request),reply=(b:unknown,s=200)=>accountReply(b,s,auth.headers);if(!auth.owner)return reply({error:'Only the owner can edit program curricula.'},403);
 if(!sameOrigin(request))return reply({error:'Invalid request origin.'},403);
 if(!request.headers.get('content-type')?.includes('application/json'))return reply({error:'JSON required.'},415);
 const raw=await request.text();if(raw.length>40000)return reply({error:'Lesson is too long.'},413);let input;try{input=JSON.parse(raw)}catch{return reply({error:'Invalid request.'},400)}
 // Deleting a lesson (issue #561): the version the owner chose, only from a curriculum. The rest of that curriculum's
 // lessons are renumbered 1, 2, 3…. Practice plans that used it keep their own copy.
 if(input?.action==='deleteLesson'){
  if(!identifier(input.id)||!Number.isInteger(input.revision)||input.revision<1)return reply({error:'Choose a saved lesson.'},400);
  const gone=await env.DB!.prepare('DELETE FROM practice_curricula WHERE id=? AND revision=? AND curriculum_id IS NOT NULL RETURNING curriculum_id,name').bind(input.id,input.revision).first<{curriculum_id:string;name:string}>();
  if(!gone)return reply({error:'That lesson changed or is already gone. Refresh the library.'},409);
  const now=new Date().toISOString(),rest=(await env.DB!.prepare('SELECT id,lesson_order FROM practice_curricula WHERE curriculum_id=? ORDER BY lesson_order,name_key').bind(gone.curriculum_id).all<{id:string;lesson_order:number}>()).results;
  const moves=rest.map((r,i)=>({...r,to:i+1})).filter(r=>r.lesson_order!==r.to);
  if(moves.length)await env.DB!.batch(moves.map(r=>env.DB!.prepare('UPDATE practice_curricula SET lesson_order=?,revision=revision+1,updated_by=?,updated_at=? WHERE id=?').bind(r.to,auth.user!.id,now,r.id)));
  await securityEvent(auth.user!.id,'curriculum_lesson_deleted',gone.name);return reply({ok:true});
 }
 // Rearranging (issue #560): the owner's full order of one program's curricula, or of one curriculum's lessons, top to
 // bottom. Curricula keep it in sort_order; lessons are renumbered 1, 2, 3… The list must be exactly the current set.
 if(input&&(input.action==='orderGroups'||input.action==='orderLessons')){
  const ids=input.ids;if(!Array.isArray(ids)||!ids.length||ids.length>500||!ids.every(identifier)||new Set(ids).size!==ids.length)return reply({error:'Refresh the library, then try again.'},400);
  const now=new Date().toISOString(),groups=input.action==='orderGroups';
  if(groups&&!['Elementary','Intermediate','Advanced','Womens'].includes(input.program))return reply({error:'Choose a valid program.'},400);
  if(!groups&&!identifier(input.curriculumId))return reply({error:'Choose a curriculum.'},400);
  const current=(groups?await env.DB!.prepare('SELECT id FROM practice_curriculum_groups WHERE program=?').bind(input.program).all<{id:string}>():await env.DB!.prepare('SELECT id FROM practice_curricula WHERE curriculum_id=?').bind(input.curriculumId).all<{id:string}>()).results.map(r=>r.id);
  if(current.length!==ids.length||!ids.every((id:string)=>current.includes(id)))return reply({error:'The library changed. Refresh it, then rearrange again.'},409);
  await env.DB!.batch(ids.map((id:string,i:number)=>groups
   ?env.DB!.prepare('UPDATE practice_curriculum_groups SET sort_order=?,updated_by=?,updated_at=? WHERE id=? AND program=?').bind(i+1,auth.user!.id,now,id,input.program)
   :env.DB!.prepare('UPDATE practice_curricula SET lesson_order=?,revision=revision+1,updated_by=?,updated_at=? WHERE id=? AND curriculum_id=?').bind(i+1,auth.user!.id,now,id,input.curriculumId)));
  await securityEvent(auth.user!.id,groups?'curricula_reordered':'curriculum_lessons_reordered',groups?input.program:input.curriculumId);return reply({ok:true});
 }
 if(!input||typeof input.name!=='string'||!input.name.trim()||input.name.length>120||!Number.isInteger(input.revision)||input.revision<0||(input.id!==undefined&&!identifier(input.id)))return reply({error:'Enter a name and reload the current version before editing.'},400);
 if((input.id&&input.revision===0)||(!input.id&&input.revision!==0))return reply({error:'Reload the current version before updating.'},400);
 const id=input.id||crypto.randomUUID(),name=input.name.trim(),nameKey=name.toLocaleLowerCase('en-US'),now=new Date().toISOString();
 if(input.action==='saveGroup'){
 if(!['Elementary','Intermediate','Advanced','Womens'].includes(input.program))return reply({error:'Choose a valid program.'},400);
 const row=input.id?await env.DB!.prepare('UPDATE practice_curriculum_groups SET name=?,name_key=?,revision=revision+1,updated_by=?,updated_at=? WHERE id=? AND program=? AND revision=? AND NOT EXISTS (SELECT 1 FROM practice_curriculum_groups WHERE program=? AND name_key=? AND id!=?) RETURNING revision').bind(name,nameKey,auth.user!.id,now,id,input.program,input.revision,input.program,nameKey,id).first<{revision:number}>():await env.DB!.prepare('INSERT INTO practice_curriculum_groups(id,program,name,name_key,revision,updated_by,updated_at,sort_order) VALUES (?,?,?,?,1,?,?,(SELECT COALESCE(MAX(sort_order),0)+1 FROM practice_curriculum_groups WHERE program=?)) ON CONFLICT(program,name_key) DO NOTHING RETURNING revision').bind(id,input.program,name,nameKey,auth.user!.id,now,input.program).first<{revision:number}>();
 if(!row)return reply({error:'That curriculum name is in use for this program, or the curriculum changed. Refresh before editing.'},409);await securityEvent(auth.user!.id,'program_curriculum_saved',id);return reply({id,revision:row.revision,updatedAt:now});
 }
 if(input.action!=='save'||!identifier(input.curriculumId)||!Number.isInteger(input.lessonOrder)||input.lessonOrder<1||input.lessonOrder>10000||!validPracticePlan(input.data))return reply({error:'Choose a program curriculum, lesson number, and valid lesson plan.'},400);
 const group=await env.DB!.prepare('SELECT id FROM practice_curriculum_groups WHERE id=?').bind(input.curriculumId).first<{id:string}>();if(!group)return reply({error:'Curriculum not found. Create or select a program curriculum first.'},404);
 const payload=JSON.stringify(cleanPracticePlan(input.data));
 const row=input.id?await env.DB!.prepare('UPDATE practice_curricula SET name=?,name_key=?,lesson_order=?,payload=?,revision=revision+1,updated_by=?,updated_at=? WHERE id=? AND curriculum_id=? AND revision=? AND NOT EXISTS (SELECT 1 FROM practice_curricula WHERE curriculum_id=? AND name_key=? AND id!=?) RETURNING revision').bind(name,nameKey,input.lessonOrder,payload,auth.user!.id,now,id,input.curriculumId,input.revision,input.curriculumId,nameKey,id).first<{revision:number}>():await env.DB!.prepare('INSERT INTO practice_curricula(id,curriculum_id,lesson_order,name,name_key,payload,revision,updated_by,updated_at) VALUES (?,?,?,?,?,?,1,?,?) ON CONFLICT(curriculum_id,name_key) DO NOTHING RETURNING revision').bind(id,input.curriculumId,input.lessonOrder,name,nameKey,payload,auth.user!.id,now).first<{revision:number}>();
 if(!row)return reply({error:'That lesson name is already in this curriculum, or the lesson changed. Refresh the library before saving.'},409);
 await securityEvent(auth.user!.id,input.id?'curriculum_lesson_updated':'curriculum_lesson_created',id);return reply({id,revision:row.revision,updatedAt:now});
}

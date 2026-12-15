export const MAX_PRACTICE_MINUTES=90;
// Pre-Practice Talk and Post-Practice Breakdown (issue #556): the coach's talk before practice and the breakdown after it.
// Situational Live (issue #571).
export const planKinds=['warmup','drill','technique','live','conditioning','cooldown','pretalk','posttalk','situational','custom'] as const;
// coachNotes (issue #571): the coach's own notes for the section, beside its instructions. Optional: older plans have none.
export type PlanBlock={id:string;kind:typeof planKinds[number];title:string;minutes:number|null;notes:string;coachNotes?:string};
// lessonId (issue #572): a practice started from a curriculum lesson stays linked to it; the lesson is edited on the
// Curricula tab and the practice shows its current content.
export type PracticePlan={title:string;objective:string;sections:PlanBlock[];notes:string;lessonId?:string};
export function validPracticePlan(value:unknown):value is PracticePlan{
 if(!value||typeof value!=='object'||Array.isArray(value))return false;
 const p=value as PracticePlan;
 return (p.lessonId===undefined||typeof p.lessonId==='string'&&/^[A-Za-z0-9-]{1,80}$/.test(p.lessonId))&&typeof p.title==='string'&&p.title.trim().length>0&&p.title.length<=120&&typeof p.objective==='string'&&p.objective.length<=5000&&typeof p.notes==='string'&&p.notes.length<=5000&&Array.isArray(p.sections)&&p.sections.length>=1&&p.sections.length<=30&&new Set(p.sections.map(b=>b?.id)).size===p.sections.length&&p.sections.every(b=>b&&typeof b.id==='string'&&/^[A-Za-z0-9-]{1,80}$/.test(b.id)&&planKinds.includes(b.kind)&&typeof b.title==='string'&&b.title.trim().length>0&&b.title.length<=80&&typeof b.notes==='string'&&b.notes.length<=5000&&(b.coachNotes===undefined||(typeof b.coachNotes==='string'&&b.coachNotes.length<=5000))&&(Number.isInteger(b.minutes)&&Number(b.minutes)>=1&&Number(b.minutes)<=MAX_PRACTICE_MINUTES))&&p.sections.reduce((total,b)=>total+Number(b.minutes),0)<=MAX_PRACTICE_MINUTES&&JSON.stringify(p).length<=30000;
}
export function cleanPracticePlan(p:PracticePlan):PracticePlan{return {...(p.lessonId?{lessonId:p.lessonId}:{}),title:p.title.trim(),objective:p.objective.trim(),notes:p.notes.trim(),sections:p.sections.map(b=>({id:b.id,kind:b.kind,title:b.title.trim(),minutes:b.minutes,notes:b.notes.trim(),coachNotes:(b.coachNotes??'').trim()}))}}

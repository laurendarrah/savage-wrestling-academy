(()=>{
 // Where a family was going before sign-in (a program, plan, practice, event or lesson on /register, /booking or
 // /lesson). Kept in this browser for 14 days across tabs (issue #534), so the confirmation email opened in a new tab,
 // and the family setup steps that come before training, still lead back to it. Only same-site paths on those three
 // pages are kept. The page a family is sent to clears it once they can go on from there.
 const key='savage-registration-return',DAYS=14;
 function safe(value){if(typeof value!=='string'||value.length>1500||!value.startsWith('/')||value.startsWith('//')||/[\\\r\n]/.test(value))return '';try{const u=new URL(value,location.origin);return u.origin===location.origin&&['/register','/booking','/lesson'].includes(u.pathname)?u.pathname+u.search:''}catch{return ''}}
 const stores=()=>{const list=[];try{if(globalThis.localStorage)list.push(localStorage)}catch{}try{if(globalThis.sessionStorage)list.push(sessionStorage)}catch{}return list};
 function read(store){try{const raw=store.getItem(key);if(!raw)return '';if(raw.startsWith('/'))return safe(raw);const v=JSON.parse(raw);return v&&typeof v.at==='number'&&Date.now()-v.at<DAYS*864e5?safe(v.path):''}catch{return ''}}
 function peek(){for(const s of stores()){const v=read(s);if(v)return v}return ''}
 function clear(){for(const s of stores())try{s.removeItem(key)}catch{}}
 function keep(value){const path=safe(value);if(!path)return '';const stored=JSON.stringify({path,at:Date.now()});for(const s of stores()){try{s.setItem(key,stored);break}catch{}}return path}
 function remember(){keep(new URLSearchParams(location.search).get('next'))}
 function take(){const value=peek();clear();return value}
 // Done here: this page is the remembered one, so forget it.
 function arrived(){const v=peek();if(v&&v===location.pathname+location.search)clear()}
 globalThis.SavageReturn={peek,clear,keep,remember,take,arrived};remember();
})();

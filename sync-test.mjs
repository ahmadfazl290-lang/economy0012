// Run: node tests/sync-test.mjs   (Node 22+). Tests real API code with local SQLite D1 adapter,
// and real client logic in a simulated DOM/IndexedDB. Does not test a real browser or Cloudflare.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {spawn} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const origin='http://localhost:8787';
const server=spawn(process.execPath,[fileURLToPath(new URL('./local-server.mjs',import.meta.url))],{stdio:['ignore','pipe','inherit']});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const html=readFileSync(new URL('../public/index.html',import.meta.url),'utf8');
let code=html.slice(html.indexOf('/* Economy012 Cloud Sync V2'),html.lastIndexOf('</script>'));
code=code.replace(/\}\)\(\);\s*$/,`globalThis.test={createAccount,signIn,runSync,resolveConflict,signOut,live,mergeStates,blank,getMeta,api,get status(){return status},get secret(){return secret},get pending(){return pending},get initialized(){return initialized}};})();`);
const defaultFlash=()=>({schema:2,settings:{retention:.9,newLimit:25,sessionLimit:50,typed:false,shuffle:false},records:{},log:[],flags:{}});
const empty=()=>({answers:{},studied:{},flash:{},sessions:[],flashV2:defaultFlash()});
function client(initial=empty()){
 const els=new Map();const by=id=>{if(!els.has(id))els.set(id,{dataset:{},textContent:'',hidden:false,disabled:false,value:'',addEventListener(){},focus(){},click(){},showModal(){this.open=true},close(){this.open=false}});return els.get(id)};
 const disk=new Map([['economics12-book-audit-v1',JSON.stringify(initial)]]),storage=new Map();let cookie='';
 const transaction=()=>{const t={objectStore(){return {get(k){const r={};queueMicrotask(()=>{r.result=storage.has(k)?structuredClone(storage.get(k)):undefined;r.onsuccess?.()});return r},put(v,k){storage.set(k,structuredClone(v));queueMicrotask(()=>t.oncomplete?.())},delete(k){storage.delete(k);queueMicrotask(()=>t.oncomplete?.())}}}};return t};
 const indexedDB={open(){const r={result:{transaction,createObjectStore(){}}};queueMicrotask(()=>{r.onupgradeneeded?.();r.onsuccess?.()});return r}};
 const document={getElementById:by,querySelectorAll:()=>[],addEventListener(){},visibilityState:'visible'};
 const navigator={onLine:true,storage:{persist:async()=>true}};
 const context={document,navigator,indexedDB,saved:structuredClone(initial),fc2Default:defaultFlash,FC2:{},current:'home',quiz:null,render(){},go(){},crypto,btoa,AbortController,Blob,URL,confirm:()=>true,console,structuredClone,TextEncoder,localStorage:{getItem:k=>disk.get(k)??null,setItem:(k,v)=>disk.set(k,String(v)),removeItem:k=>disk.delete(k)},setInterval:()=>0,setTimeout:(f,t)=>{const h=setTimeout(f,t);h.unref();return h},clearTimeout,addEventListener(){},fetch:async(path,opt)=>{if(!navigator.onLine)throw Error('offline');const headers={...opt.headers,...(opt.method==='POST'?{Origin:origin}:{}),...(cookie?{Cookie:cookie}:{})};const res=await fetch(origin+path.slice(1),{...opt,headers});const c=res.headers.get('set-cookie');if(c)cookie=c.split(';')[0];return res;}};
 context.window=context;vm.createContext(context);vm.runInContext(code,context);
 return {context,els,by,navigator,test:context.test,edit(fn){fn(context.saved);context.localStorage.setItem('economics12-book-audit-v1',JSON.stringify(context.saved));context.EcoCloud.changed(true);},async ready(){for(let i=0;i<100;i++){if(context.test?.initialized&&context.test.status!=='loading'&&context.test.status!=='syncing')return;await sleep(10);}throw Error('not ready')},get cookie(){return cookie}};
}
function record(g,n=Date.now()){return {s:1.2,d:5,state:'review',step:0,last:n,due:n+86400000,rating:g,reps:1,lapses:0,first:n}}
function review(c,id,g){c.edit(s=>{const r=record(g);s.flashV2.records[id]=r;s.flashV2.log.push({id,at:r.last,g,new:true,state:r.state,due:r.due})});}
try{
 for(let i=0;i<100;i++){try{const r=await fetch(origin+'/api/health');if(r.ok)break}catch{}await sleep(40)}
 const a=client(),b=client();await Promise.all([a.ready(),b.ready()]);
 review(a,'1.1-0',3);const original=JSON.stringify(a.test.live());await a.test.createAccount();assert.equal(a.test.status,'synced');const secret=a.test.secret;assert.equal(secret.length,49);assert.equal(JSON.stringify(a.test.live()),original);console.log('PASS existing progress -> new cloud account');
 b.by('ecoCloudCode').value=secret;await b.test.signIn();assert.equal(b.test.status,'synced');assert.equal(JSON.stringify(b.test.live()),original);console.log('PASS second device restores exact progress');
 a.navigator.onLine=false;review(a,'1.1-0-a0',4);await a.test.runSync();assert.equal(a.test.status,'offline');review(b,'1.1-0-a1',2);await b.test.runSync();assert.equal(b.test.status,'synced');a.navigator.onLine=true;await a.test.runSync();assert.equal(a.test.status,'synced');assert.equal(Object.keys(a.test.live().flashV2.records).length,3);await b.test.runSync();assert.equal(Object.keys(b.test.live().flashV2.records).length,3);assert.equal(b.test.live().flashV2.log.length,3);console.log('PASS offline queue and independent edits merge on reconnect');
 a.navigator.onLine=false;review(a,'1.1-0',1);review(b,'1.1-0',4);await b.test.runSync();a.navigator.onLine=true;await a.test.runSync();assert.equal(a.test.status,'conflict');assert.equal(a.test.live().flashV2.records['1.1-0'].rating,1);await a.test.resolveConflict('cloud');await a.test.runSync();assert.equal(a.test.status,'synced');assert.equal(a.test.live().flashV2.records['1.1-0'].rating,4);assert.equal(a.test.live().flashV2.log.length,5);console.log('PASS same-card conflict detected; explicit choice preserves both review events');
 await a.test.signOut();assert.equal(a.test.status,'guest');assert.equal(Object.keys(a.test.live().flashV2.records).length,0);a.by('ecoCloudCode').value=secret;await a.test.signIn();assert.equal(a.test.status,'synced');assert.equal(Object.keys(a.test.live().flashV2.records).length,3);console.log('PASS sign-out and recovery with code');
 const c=client();await c.ready();await c.test.createAccount();const isolated=await c.test.api('state');assert.equal(Object.keys(isolated.state.flashV2.records).length,0);const prev=await b.test.api('state');let r=await fetch(origin+'/api/sync',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:c.cookie},body:JSON.stringify({account:prev.account,revision:prev.revision,state:prev.state})});assert.equal(r.status,409);r=await fetch(origin+'/api/state');assert.equal(r.status,401);r=await fetch(origin+'/api/logout',{method:'POST',headers:{Origin:'https://other.example','Content-Type':'application/json',Cookie:c.cookie},body:'{}'});assert.equal(r.status,403);assert.equal((await c.test.api('state')).account,isolated.account);console.log('PASS account isolation, unauthorized access and cross-origin write rejection');
 // CAS race: two writes share a revision; the second must never silently overwrite the first.
 const state=await b.test.api('state'),one=structuredClone(state.state),two=structuredClone(state.state);one.studied['test1']=true;two.studied['test2']=true;
 const first=await b.test.api('sync',{account:state.account,revision:state.revision,state:one});const second=await b.test.api('sync',{account:state.account,revision:state.revision,state:two});assert.equal(second.error,'conflict');assert.equal(second.state.studied.test1,true);assert.equal(first.revision,state.revision+1);console.log('PASS optimistic revision check');
 console.log('ALL SIMULATED INTEGRATION TESTS PASSED');
}finally{server.kill();}

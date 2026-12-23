// Economy012 Cloud Sync — same-origin API, opaque recovery code and revocable session.
const LIMIT = 1700000;
const AGE = 180 * 86400;
const COOKIE = 'eco12_session';
const encoder = new TextEncoder();
const keyPattern = /^ECO12-[A-Za-z0-9_-]{43}$/;
const tokenPattern = /^[a-f0-9]{64}$/;
const schema = [
  'CREATE TABLE IF NOT EXISTS eco_accounts (id TEXT PRIMARY KEY, key_hash TEXT NOT NULL UNIQUE, state TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 1, updated_at INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS eco_sessions (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES eco_accounts(id) ON DELETE CASCADE, expires INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS eco_sessions_account ON eco_sessions(account_id)'
];
let initialization;
function ready(db) {
  if (!initialization) initialization = db.batch(schema.map(q => db.prepare(q))).catch(e => { initialization = null; throw e; });
  return initialization;
}
const json = (data, status=200, extra={}) => new Response(JSON.stringify(data), {status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff',...extra}});
const fail = (status, code) => json({error:code},status);
const randomHex = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x=>x.toString(16).padStart(2,'0')).join('');
const hash = async s => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
function cookie(token, age=AGE) { return `${COOKIE}=${token}; Path=/api/; Max-Age=${age}; Secure; HttpOnly; SameSite=Strict`; }
function getToken(request) { return (request.headers.get('Cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(COOKIE+'='))?.slice(COOKIE.length+1)||''; }
const plain = x => !!x && typeof x==='object' && !Array.isArray(x);
function validState(x) {
  if (!plain(x)||!plain(x.answers)||!plain(x.studied)||!plain(x.flash)||!Array.isArray(x.sessions)) return false;
  const f=x.flashV2;
  return f===undefined || (plain(f)&&f.schema===2&&plain(f.settings)&&plain(f.records)&&plain(f.flags)&&Array.isArray(f.log));
}
function snapshot(row) { return {account:row.id,revision:row.revision,updatedAt:row.updated_at,state:JSON.parse(row.state)}; }
async function readBody(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers.get('content-type')||'')) throw {status:415,code:'content_type'};
  if (Number(req.headers.get('content-length'))>LIMIT+2000) throw {status:413,code:'too_large'};
  const reader=req.body?.getReader(); if(!reader)throw {status:400,code:'bad_json'};
  let size=0; const chunks=[];
  try { while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>LIMIT+2000){await reader.cancel();throw {status:413,code:'too_large'};}chunks.push(value);} } finally {reader.releaseLock();}
  const bytes=new Uint8Array(size);let at=0;for(const c of chunks){bytes.set(c,at);at+=c.length;}
  try { const b=JSON.parse(new TextDecoder().decode(bytes));if(!plain(b))throw Error();return b; } catch { throw {status:400,code:'bad_json'}; }
}
function encodeState(state) {
  if (!validState(state)) throw {status:400,code:'bad_state'};
  const text=JSON.stringify(state); if(encoder.encode(text).length>LIMIT)throw {status:413,code:'too_large'}; return text;
}
async function newSession(db,id) {
  const token=randomHex(32); await db.prepare('INSERT INTO eco_sessions (token_hash,account_id,expires) VALUES (?,?,?)').bind(await hash(token),id,Date.now()+AGE*1000).run(); return cookie(token);
}
async function auth(db,request) {
  const token=getToken(request);if(!tokenPattern.test(token))return null;
  return db.prepare('SELECT a.* FROM eco_accounts a JOIN eco_sessions s ON s.account_id=a.id WHERE s.token_hash=? AND s.expires>?').bind(await hash(token),Date.now()).first();
}
async function api(request,env,path) {
  const post=request.method==='POST';
  if(post && request.headers.get('Origin')!==new URL(request.url).origin)return fail(403,'origin');
  if(request.headers.get('Sec-Fetch-Site')==='cross-site')return fail(403,'origin');
  if(!env.DB)return fail(503,'database_unavailable');
  const db=env.DB;
  if(!['/api/create','/api/login','/api/logout','/api/state','/api/sync','/api/health'].includes(path))return fail(404,'not_found');
  if((['/api/state','/api/health'].includes(path)&&request.method!=='GET')||(!['/api/state','/api/health'].includes(path)&&!post))return fail(405,'method');
  await ready(db);
  if(path==='/api/health')return json({ok:true,version:2});
  if(path==='/api/create'||path==='/api/login') {
    const body=await readBody(request),code=body.code;
    if(typeof code!=='string'||!keyPattern.test(code))return fail(400,'invalid_code');
    // The raw recovery code is never stored or returned by the API.
    const keyHash=await hash(code);let row;
    if(path==='/api/create') {
      if(await auth(db,request))return fail(409,'already_signed_in');
      const state=encodeState(body.state),id=randomHex(16),now=Date.now();
      const r=await db.prepare('INSERT OR IGNORE INTO eco_accounts(id,key_hash,state,revision,updated_at) VALUES(?,?,?,1,?)').bind(id,keyHash,state,now).run();
      if(!r.meta?.changes)return fail(409,'code_exists');
      row={id,state,revision:1,updated_at:now};
    }else{
      row=await db.prepare('SELECT * FROM eco_accounts WHERE key_hash=?').bind(keyHash).first();
      if(!row)return fail(401,'invalid_code');
      const old=await auth(db,request);if(old&&old.id!==row.id)return fail(409,'already_signed_in');
    }
    // Revoke an older session for this browser before issuing another.
    const oldToken=getToken(request);if(tokenPattern.test(oldToken))await db.prepare('DELETE FROM eco_sessions WHERE token_hash=?').bind(await hash(oldToken)).run();
    const session=await newSession(db,row.id);
    return json(snapshot(row),200,{'Set-Cookie':session});
  }
  if(path==='/api/logout') {
    const token=getToken(request);if(tokenPattern.test(token))await db.prepare('DELETE FROM eco_sessions WHERE token_hash=?').bind(await hash(token)).run();
    return json({ok:true},200,{'Set-Cookie':cookie('',0)});
  }
  const row=await auth(db,request);if(!row)return fail(401,'sign_in');
  if(path==='/api/state')return json(snapshot(row));
  const body=await readBody(request);
  // Prevent a tab with a previous student's state from writing to the current cookie account.
  if(body.account!==row.id)return fail(409,'account_changed');
  if(!Number.isSafeInteger(body.revision)||body.revision<1)return fail(400,'bad_revision');
  const state=encodeState(body.state);
  if(body.revision!==row.revision)return json({...snapshot(row),error:'conflict'},409);
  if(state===row.state)return json(snapshot(row));
  const updated=Date.now();
  const result=await db.prepare('UPDATE eco_accounts SET state=?,revision=revision+1,updated_at=? WHERE id=? AND revision=?').bind(state,updated,row.id,body.revision).run();
  const fresh=await db.prepare('SELECT * FROM eco_accounts WHERE id=?').bind(row.id).first();
  if(!result.meta?.changes)return json({...snapshot(fresh),error:'conflict'},409);
  return json(snapshot(fresh));
}
export default {async fetch(request,env) {
  const path=new URL(request.url).pathname;
  if(!path.startsWith('/api/'))return env.ASSETS.fetch(request);
  try {return await api(request,env,path);} catch(e) {if(e?.status)return fail(e.status,e.code);return fail(503,'server_unavailable');}
}};

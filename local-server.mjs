// Local integration harness: Node 22+ with node:sqlite. Not used in production.
import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../src/worker.js';
const port=8787,root=fileURLToPath(new URL('../public/',import.meta.url));
const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
const make=(query,args=[])=>({bind(...args){return make(query,args)},async first(){return sql.prepare(query).get(...args)||null},async run(){return {meta:{changes:Number(sql.prepare(query).run(...args).changes)}}}});
const DB={prepare:q=>make(q),async batch(q){return Promise.all(q.map(x=>x.run()))}};
const types={'.html':'text/html; charset=utf-8','.png':'image/png','.js':'text/javascript; charset=utf-8','.webmanifest':'application/manifest+json'};
const ASSETS={async fetch(req){const pathname=new URL(req.url).pathname,rel=pathname==='/'?'index.html':pathname.slice(1),file=resolve(root,rel);if(!file.startsWith(root))return new Response('not found',{status:404});try{if(!(await stat(file)).isFile())return new Response('not found',{status:404});return new Response(await readFile(file),{headers:{'Content-Type':types[extname(file)]||'text/plain'}});}catch{return new Response('not found',{status:404});}}};
createServer(async(req,res)=>{try{const chunks=[];for await(const chunk of req)chunks.push(chunk);const body=Buffer.concat(chunks);const r=new Request('http://localhost:'+port+req.url,{method:req.method,headers:req.headers,...(body.length?{body}:{})});const out=await worker.fetch(r,{DB,ASSETS});res.writeHead(out.status,Object.fromEntries(out.headers));res.end(Buffer.from(await out.arrayBuffer()));}catch(e){console.error(e);res.writeHead(500);res.end('test server failure');}}).listen(port,'127.0.0.1',()=>console.log('LOCAL TEST SERVER: '+port));

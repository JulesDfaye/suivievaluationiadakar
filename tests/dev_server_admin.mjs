// Serveur de test local : exécute le Worker + sert /public, avec SQLite à la place de D1 (voir bridge.py)
import worker from "../src/worker.js";import {D1} from "./d1-bridge.mjs";
import http from "node:http";import fs from "node:fs";import path from "node:path";import {fileURLToPath} from "node:url";
const PUB=path.join(path.dirname(fileURLToPath(import.meta.url)),"..","public");
const env={DB:D1,SESSION_SECRET:"s".repeat(48),SETUP_TOKEN:"tok-setup-123",ADMIN_EMAIL:"sdftechnologie@gmail.com",ADMIN_PASSWORD:"Sdf@@3004",INSECURE_COOKIES:"1",ASSETS:{fetch:async(req)=>{let p=new URL(req.url).pathname;if(p=="/")p="/index.html";const f=path.join(PUB,p);if(!f.startsWith(PUB)||!fs.existsSync(f)||fs.statSync(f).isDirectory())return new Response("nf",{status:404});const ct={".html":"text/html; charset=utf-8",".js":"text/javascript; charset=utf-8",".css":"text/css; charset=utf-8",".png":"image/png"}[path.extname(f)]||"application/octet-stream";return new Response(fs.readFileSync(f),{headers:{"Content-Type":ct}})}}};
http.createServer(async(rq,rs)=>{const chunks=[];for await(const c of rq)chunks.push(c);const body=Buffer.concat(chunks);
 const req=new Request("http://localhost:8788"+rq.url,{method:rq.method,headers:rq.headers,body:["GET","HEAD"].includes(rq.method)?undefined:body});
 const r=await worker.fetch(req,env);const h={};r.headers.forEach((v,k)=>h[k]=v);const sc=r.headers.get("set-cookie");if(sc)h["set-cookie"]=[sc];rs.writeHead(r.status,h);rs.end(Buffer.from(await r.arrayBuffer()))}).listen(8788,()=>console.log("http://localhost:8788"));


import worker from "../src/worker.js";import {D1} from "./d1-bridge.mjs";
const env={DB:D1,ASSETS:{fetch:()=>new Response("a")},SESSION_SECRET:"x".repeat(48),ADMIN_EMAIL:"sdftechnologie@gmail.com",ADMIN_PASSWORD:"Sdf@@3004",INSECURE_COOKIES:"1"};
const R=[];const ok=(n,c,d="")=>R.push([n,!!c,String(d).slice(0,150)]);
async function api(m,p,b,ck){const h={"Content-Type":"application/json","X-Requested-With":"synthese"};if(ck)h.Cookie=ck;const r=await worker.fetch(new Request("https://s.test"+p,{method:m,headers:h,body:b?JSON.stringify(b):undefined}),env);let j={};try{j=await r.json()}catch{}const sc=r.headers.get("Set-Cookie");return{s:r.status,j,ck:sc?sc.split(";")[0]:null}}
let r=await api("POST","/api/login",{username:"sdftechnologie@gmail.com",password:"mauvais"});ok("A1 premier appel : admin créé automatiquement, mauvais mot de passe refusé",r.s==401);
r=await api("POST","/api/login",{username:"sdftechnologie@gmail.com",password:"Sdf@@3004"});ok("A2 connexion avec l'e-mail et Sdf@@3004",r.s==200&&r.j.me.role=="admin"&&r.j.me.u=="sdftechnologie@gmail.com"&&r.j.me.must===false,JSON.stringify(r.j));const A=r.ck;
r=await api("POST","/api/login",{username:"SDFTechnologie@Gmail.com",password:"Sdf@@3004"});ok("A3 e-mail insensible à la casse",r.s==200);
r=await api("GET","/api/bootstrap",null,A);ok("A4 accès direct sans écran de changement, 1 seul compte admin",r.s==200&&r.j.users.length==1&&r.j.users[0].role=="admin");
ok("A5 mot de passe jamais exposé",!JSON.stringify(r.j).includes("Sdf@@3004"));
r=await api("GET","/api/bootstrap",null,A);ok("A6 journal : création automatique tracée",r.j.log.some(x=>x.m.includes("Administrateur créé automatiquement")));
r=await api("POST","/api/users",{username:"ief1@education.sn",password:"Ief1Dakar2026",role:"ief",ief:"Dakar-Plateau",must:false},A);ok("A7 création d'un compte IEF avec un e-mail comme identifiant",r.s==201,r.j.error);
r=await api("POST","/api/login",{username:"ief1@education.sn",password:"Ief1Dakar2026"});ok("A8 connexion IEF par e-mail",r.s==200&&r.j.me.ief=="Dakar-Plateau");
r=await api("POST","/api/users",{username:"a b@x",password:"Abcdef12",role:"admin"},A);ok("A9 identifiant avec espace refusé",r.s==400);
r=await api("POST","/api/users",{username:"SDFTECHNOLOGIE@gmail.com",password:"Abcdef12",role:"admin"},A);ok("A10 doublon refusé",r.s==409);
r=await api("POST","/api/setup",{token:"x"});ok("A11 /api/setup désactivé sans SETUP_TOKEN",r.s==404);
r=await api("POST","/api/password",{current:"Sdf@@3004",password:"Nouveau@2026"},A);ok("A12 l'admin peut changer son mot de passe",r.s==200);
r=await api("POST","/api/login",{username:"sdftechnologie@gmail.com",password:"Sdf@@3004"});ok("A13 le mot de passe initial n'est PAS recréé au redémarrage",r.s==401);
console.log(JSON.stringify({ok:R.filter(x=>x[1]).length,total:R.length,fails:R.filter(x=>!x[1])}));

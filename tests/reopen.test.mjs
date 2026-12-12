
import worker from "../src/worker.js";import {D1} from "./d1-bridge.mjs";
const env={DB:D1,ASSETS:{fetch:()=>new Response("a")},SESSION_SECRET:"x".repeat(48),ADMIN_EMAIL:"admin@test.sn",ADMIN_PASSWORD:"Admin2026sn",INSECURE_COOKIES:"1"};
const R=[];const ok=(n,c,d="")=>R.push([n,!!c,String(d).slice(0,160)]);
async function api(m,p,b,ck){const h={"Content-Type":"application/json","X-Requested-With":"synthese"};if(ck)h.Cookie=ck;const r=await worker.fetch(new Request("https://s.test"+p,{method:m,headers:h,body:b?JSON.stringify(b):undefined}),env);let j={};try{j=await r.json()}catch{}const sc=r.headers.get("Set-Cookie");return{s:r.status,j,ck:sc?sc.split(";")[0]:null}}
const A=(await api("POST","/api/login",{username:"admin@test.sn",password:"Admin2026sn"})).ck;
for(const [u,i] of [["ief1","Dakar-Plateau"],["ief2","Grand Dakar"]])await api("POST","/api/users",{username:u,password:"Ief"+u+"Dakar2026",role:"ief",ief:i,must:false},A);
const I1=(await api("POST","/api/login",{username:"ief1",password:"Iefief1Dakar2026"})).ck,I2=(await api("POST","/api/login",{username:"ief2",password:"Iefief2Dakar2026"})).ck;
const P="2026-2027 T1",F="Dakar-Plateau";const V={"CI|Public|cl":2,"CI|Public|ins_f":20,"CI|Public|ins_g":22,"CI|Public|ev_f":18,"CI|Public|ev_g":20,"CI|Public|moy_f":9,"CI|Public|moy_g":10};
const put=(v,ck=I1)=>api("PUT","/api/data",{ief:F,period:P,disc:0,values:v},ck),st=(a,ck,mo)=>api("POST","/api/status",{ief:F,period:P,action:a,motif:mo},ck);
let r=await st("reopen",I1);ok("R1 rouvrir un brouillon refusé (409)",r.s==409);
await put(V);await st("submit",I1);
r=await put({...V,"CI|Public|moy_f":8});ok("R2 saisie verrouillée après soumission (409)",r.s==409);
r=await st("reopen",I2);ok("R3 un autre IEF ne peut pas rouvrir (403)",r.s==403);
r=await st("reopen",A);ok("R4 l'administrateur ne rouvre pas à la place de l'IEF (403)",r.s==403);
r=await st("reopen",I1);ok("R5 IEF rouvre une saisie soumise sans motif → brouillon",r.s==200&&r.j.state=="brouillon");
r=await put({...V,"CI|Public|moy_f":8});ok("R6 correction possible après réouverture",r.s==200);
r=await api("GET","/api/bootstrap",null,A);ok("R7 l'administrateur voit la valeur corrigée et le statut brouillon",r.j.data[F+"|"+P+"|0"]["CI|Public|moy_f"]==8&&r.j.status[F+"|"+P]=="brouillon");
await st("submit",I1);r=await st("validate",A);ok("R8 revalidation par l'admin",r.s==200&&r.j.state=="validé");
r=await put(V);ok("R9 saisie validée verrouillée (409)",r.s==409);
r=await st("reopen",I1);ok("R10 réouverture d'une saisie VALIDÉE sans motif refusée (400)",r.s==400&&r.j.error.includes("motif"));
r=await st("reopen",I1,"abc");ok("R11 motif trop court refusé",r.s==400);
r=await st("reopen",I1,"Erreur de saisie en CM1 – LC");ok("R12 réouverture d'une saisie validée avec motif → brouillon",r.s==200&&r.j.state=="brouillon");
r=await put({...V,"CI|Public|moy_g":9});ok("R13 correction après validation possible",r.s==200);
r=await api("GET","/api/bootstrap",null,A);const lg=r.j.log.map(x=>x.m).join("|");
ok("R14 journal : motif et statut d'origine tracés",lg.includes("Saisie rouverte (était validé)")&&lg.includes("Erreur de saisie en CM1 – LC")&&lg.includes("Saisie rouverte (était soumis)"));
r=await st("submit",I1);ok("R15 nouvelle soumission puis re-validation exigées",r.j.state=="soumis"&&(await st("validate",A)).j.state=="validé");
console.log(JSON.stringify({ok:R.filter(x=>x[1]).length,total:R.length,fails:R.filter(x=>!x[1])}));

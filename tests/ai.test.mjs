
import worker from "../src/worker.js";import {D1} from "./d1-bridge.mjs";
let calls=[],mode="ok";
const AI={run:async(model,args)=>{calls.push({model,args});if(mode=="fail")throw new Error("boom");if(mode=="empty")return{response:""};if(mode=="openai")return{choices:[{message:{content:"CONSTATS GÉNÉRAUX\nLe taux global est de 52,3 % pour la période. "+"Texte complémentaire. ".repeat(3)}}]};
 const u=args.messages[1].content;return{response:"**CONSTATS GÉNÉRAUX**\n# Titre\nLe taux global est de 52,3 % sur la période. "+(mode=="invent"?"Le taux atteint 99 % en CM2. ":"")+"Les résultats sont satisfaisants dans l'ensemble des niveaux évalués."}}};
const env={DB:D1,ASSETS:{fetch:()=>new Response("a")},SESSION_SECRET:"x".repeat(48),ADMIN_EMAIL:"admin@test.sn",ADMIN_PASSWORD:"Admin2026sn",INSECURE_COOKIES:"1",AI};
const R=[];const ok=(n,c,d="")=>R.push([n,!!c,String(d).slice(0,160)]);
async function api(m,p,b,ck,e=env){const h={"Content-Type":"application/json","X-Requested-With":"synthese"};if(ck)h.Cookie=ck;const r=await worker.fetch(new Request("https://s.test"+p,{method:m,headers:h,body:b?JSON.stringify(b):undefined}),e);let j={};try{j=await r.json()}catch{}const sc=r.headers.get("Set-Cookie");return{s:r.status,j,ck:sc?sc.split(";")[0]:null}}
const payload={periode:"2026-2027 T1",periode_precedente:null,portee:"Inspection d'Académie de Dakar (4 IEF)",seuils:{bon:65,acceptable:50,fragile:40},global:{evalues:380,inscrits:420,taux:52.3,taux_filles:53.1,taux_garcons:51.4,participation:90.5},disciplines:[{code:"LC",libelle:"Langue et communication",taux:48.2}],constats_automatiques:{points_forts:["Bon taux en CM2"],points_de_vigilance:[],recommandations:[]}};
let r=await api("POST","/api/login",{username:"admin@test.sn",password:"Admin2026sn"});const A=r.ck;
await api("POST","/api/users",{username:"ief1",password:"Ief1Dakar2026",role:"ief",ief:"Dakar-Plateau",must:false},A);const I=(await api("POST","/api/login",{username:"ief1",password:"Ief1Dakar2026"})).ck;
r=await api("POST","/api/ai/synthese",payload,A);ok("I1 refusée tant que l'IA est désactivée (409)",r.s==409);
await api("PUT","/api/settings/ai",{value:{enabled:true}},A);
r=await api("POST","/api/ai/synthese",payload,I);ok("I2 réservée à l'administrateur (403)",r.s==403);
r=await api("GET","/api/ai/health",null,I);ok("I3 /ai/health réservé à l'admin",r.s==403);
r=await api("GET","/api/ai/health",null,A);ok("I4 health : configuré + modèle par défaut",r.j.configuree===true&&r.j.modele=="@cf/meta/llama-3.1-8b-instruct");
r=await api("GET","/api/bootstrap",null,A);ok("I5 bootstrap admin : enabled+available",r.j.ai.enabled&&r.j.ai.available);
r=await api("POST","/api/ai/synthese",payload,A);ok("I6 génération réussie",r.s==200&&r.j.texte.includes("52,3 %")&&r.j.modele==calls[0].model,JSON.stringify(r.j).slice(0,120));
ok("I7 markdown nettoyé (pas de ** ni #)",!r.j.texte.includes("**")&&!/^#/m.test(r.j.texte));
ok("I8 aucun avertissement quand les chiffres correspondent",r.j.avertissements.length==0,r.j.avertissements);
ok("I9 prompt : règles strictes + données JSON transmises",calls[0].args.messages[0].content.includes("n'invente aucune donnée")&&calls[0].args.messages[1].content.includes('"taux":52.3')&&calls[0].args.temperature==0.2);
mode="invent";r=await api("POST","/api/ai/synthese",payload,A);ok("I10 pourcentage inventé (99 %) signalé",r.s==200&&r.j.avertissements.some(x=>x.includes("99")),r.j.avertissements);
mode="openai";r=await api("POST","/api/ai/synthese",payload,A);ok("I11 format de réponse alternatif (choices) géré",r.s==200&&r.j.texte.includes("52,3 %"));
mode="fail";r=await api("POST","/api/ai/synthese",payload,A);ok("I12 panne de l'IA → 502 propre (sans détail interne)",r.s==502&&!JSON.stringify(r.j).includes("boom"));
mode="empty";r=await api("POST","/api/ai/synthese",payload,A);ok("I13 réponse vide → 502",r.s==502);
mode="ok";
r=await api("POST","/api/ai/synthese",{...payload,secret:"x"},A);ok("I14 champ non autorisé refusé (400)",r.s==400);
r=await api("POST","/api/ai/synthese",{...payload,periode:"n'importe quoi"},A);ok("I15 période invalide refusée",r.s==400);
r=await api("POST","/api/ai/synthese",{...payload,portee:"x".repeat(300)},A);ok("I16 portée trop longue refusée",r.s==400);
r=await api("POST","/api/ai/synthese",{...payload,constats_automatiques:{points_forts:["y".repeat(500)]}},A);ok("I17 texte trop long refusé (anti-injection de masse)",r.s==400);
const big={...payload,croisement:Array.from({length:100},(_, i)=>({a:i}))};r=await api("POST","/api/ai/synthese",big,A);ok("I18 liste excessive refusée",r.s==400);
const before=calls.length;await api("POST","/api/ai/synthese",payload,A,{...env,AI:undefined}).then(x=>ok("I19 binding AI absent → 503",x.s==503));
// limite 10/heure : déjà 4 générations réussies (I6,I10,I11 + ...)
let last;for(let i=0;i<10;i++){mode="ok";last=await api("POST","/api/ai/synthese",payload,A);if(last.s==429)break}
ok("I20 limite de 10 générations par heure (429)",last.s==429,last.s);
const e2={...env,AI_MODEL:"@cf/test/autre-modele"};
r=await api("GET","/api/ai/health",null,A,e2);ok("I21 modèle configurable via AI_MODEL",r.j.modele=="@cf/test/autre-modele");
r=await api("POST","/api/ai/synthese",payload,null);ok("I22 sans session : 401",r.s==401);
r=await api("GET","/api/bootstrap",null,A);ok("I23 journal : générations tracées sans contenu du texte",r.j.log.some(x=>x.m.startsWith("Synthèse IA générée"))&&!JSON.stringify(r.j.log).includes("satisfaisants"));
console.log(JSON.stringify({ok:R.filter(x=>x[1]).length,total:R.length,fails:R.filter(x=>!x[1])}));

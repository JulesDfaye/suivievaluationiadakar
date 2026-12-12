
import worker from "../src/worker.js";import {D1} from "./d1-bridge.mjs";
const env={DB:D1,ASSETS:{fetch:()=>new Response("asset")},SESSION_SECRET:"x".repeat(48),SETUP_TOKEN:"tok-setup-123",INSECURE_COOKIES:"1"};
const R=[];const ok=(n,c,d="")=>R.push([n,!!c,String(d).slice(0,150)]);
async function api(method,path,body,cookie,hdr={}){const h={"Content-Type":"application/json","X-Requested-With":"synthese",...hdr};if(cookie)h.Cookie=cookie;
 const r=await worker.fetch(new Request("https://synthese.test"+path,{method,headers:h,body:body?JSON.stringify(body):undefined}),env);
 let j={};try{j=await r.json()}catch{}const sc=r.headers.get("Set-Cookie");return{s:r.status,j,ck:sc?sc.split(";")[0]:null,h:r.headers}}
const login=async(u,p)=>api("POST","/api/login",{username:u,password:p});
// --- initialisation
let r=await api("GET","/api/bootstrap");ok("T01 API protégée sans session (401)",r.s==401);
r=await api("POST","/api/setup",{token:"mauvais"});ok("T02 setup refusé avec mauvais jeton (403)",r.s==403);
r=await api("POST","/api/setup",{token:"tok-setup-123"});ok("T03 setup crée 5 comptes avec mots de passe aléatoires",r.s==201&&r.j.created.length==5&&new Set(r.j.created.map(x=>x.password)).size==5&&r.j.created.every(x=>/\d/.test(x.password)&&x.password.length==12),r.s);
const P={};r.j.created.forEach(x=>P[x.username]=x.password);
r=await api("POST","/api/setup",{token:"tok-setup-123"});ok("T04 setup impossible une 2e fois (409)",r.s==409);
// --- login
r=await login("admin","faux");ok("T05 mauvais mot de passe → 401",r.s==401&&r.j.error.includes("incorrects"),r.j.error);
r=await login("inconnu","x");ok("T06 identifiant inconnu → 401 sans fuite",r.s==401&&r.j.error=="Identifiants incorrects");
r=await login("admin",P.admin);ok("T07 connexion admin OK + cookie HttpOnly",r.s==200&&r.ck&&r.ck.startsWith("sid=")&&r.j.me.must===true);
let A=r.ck;
r=await api("GET","/api/bootstrap",null,A);ok("T08 mot de passe temporaire : accès bloqué avant changement (403)",r.s==403);
r=await api("POST","/api/password/force",{password:"court"},A);ok("T09 politique : trop court refusé",r.s==400&&r.j.error.includes("8 caractères"),r.j.error);
r=await api("POST","/api/password/force",{password:"Motdepasse"},A);ok("T10 politique : sans chiffre refusé",r.s==400&&r.j.error.includes("chiffre"));
r=await api("POST","/api/password/force",{password:"Admin2026sn"},A);ok("T11 changement forcé accepté + nouveau cookie",r.s==200&&r.ck);A=r.ck;
r=await api("GET","/api/bootstrap",null,A);ok("T12 bootstrap admin : users(5), log, ai, 4 IEF vides",r.s==200&&r.j.users.length==5&&Array.isArray(r.j.log)&&r.j.ai&&Object.keys(r.j.data).length==0&&r.j.years[0]=="2026-2027",JSON.stringify(Object.keys(r.j)));
r=await login("ief1",P.ief1);let I1=r.ck;await api("POST","/api/password/force",{password:"Ief1Dakar2026"},I1).then(x=>I1=x.ck);
r=await login("ief2",P.ief2);let I2=r.ck;await api("POST","/api/password/force",{password:"Ief2Dakar2026"},I2).then(x=>I2=x.ck);
// --- sécurité transport
r=await api("PUT","/api/data",{ief:"Dakar-Plateau",period:"2026-2027 T1",disc:0,values:{}},I1,{"X-Requested-With":""});ok("T13 CSRF : en-tête manquant → 403",r.s==403);
r=await api("PUT","/api/data",{ief:"Dakar-Plateau",period:"2026-2027 T1",disc:0,values:{}},I1,{Origin:"https://evil.example"});ok("T14 CSRF : Origin étranger → 403",r.s==403);
let tampered=I1.slice(0,-3)+"AAA";r=await api("GET","/api/me",null,tampered);ok("T15 cookie falsifié refusé (401)",r.s==401);
// --- saisie
const V={"CI|Public|cl":2,"CI|Public|ins_f":20,"CI|Public|ins_g":22,"CI|Public|ev_f":18,"CI|Public|ev_g":20,"CI|Public|moy_f":9,"CI|Public|moy_g":10};
r=await api("PUT","/api/data",{ief:"Dakar-Plateau",period:"2026-2027 T1",disc:0,values:V},I1);ok("T16 IEF enregistre sa saisie",r.s==200);
r=await api("PUT","/api/data",{ief:"Grand Dakar",period:"2026-2027 T1",disc:0,values:V},I1);ok("T17 IEF ne peut pas écrire pour un autre IEF (403)",r.s==403);
r=await api("PUT","/api/data",{ief:"Dakar-Plateau",period:"2026-2027 T1",disc:0,values:V},A);ok("T18 admin ne saisit pas (403)",r.s==403);
r=await api("PUT","/api/data",{ief:"Dakar-Plateau",period:"2026-2027 T1",disc:0,values:{"XX|Public|cl":3}},I1);ok("T19 champ inconnu refusé (400)",r.s==400);
r=await api("PUT","/api/data",{ief:"Dakar-Plateau",period:"2026-2027 T1",disc:0,values:{"CI|Public|cl":-4}},I1);ok("T20 valeur négative refusée (400)",r.s==400);
r=await api("PUT","/api/data",{ief:"Dakar-Plateau",period:"T1",disc:0,values:{}},I1);ok("T21 période invalide refusée (400)",r.s==400);
r=await api("PUT","/api/data",{ief:"Dakar-Plateau",period:"2026-2027 T1",disc:7,values:{}},I1);ok("T22 discipline invalide refusée",r.s==400);
r=await api("GET","/api/bootstrap",null,A);ok("T23 l'admin voit immédiatement la saisie de l'IEF (fin du problème localStorage)",r.j.data["Dakar-Plateau|2026-2027 T1|0"]["CI|Public|ins_f"]==20);
r=await api("GET","/api/bootstrap",null,I2);ok("T24 bootstrap IEF : pas de users/log, ai désactivée sans jeton",r.s==200&&r.j.users.length==0&&r.j.log.length==0&&r.j.ai.enabled===false&&r.j.ai.token=="");
// --- statut
r=await api("POST","/api/status",{ief:"Dakar-Plateau",period:"2026-2027 T1",action:"submit"},I2);ok("T25 un autre IEF ne peut pas soumettre (403)",r.s==403);
await api("PUT","/api/data",{ief:"Dakar-Plateau",period:"2026-2027 T1",disc:0,values:{...V,"CI|Public|ev_f":25}},I1);
r=await api("POST","/api/status",{ief:"Dakar-Plateau",period:"2026-2027 T1",action:"submit"},I1);ok("T26 soumission bloquée si incohérence (422 + liste)",r.s==422&&r.j.errors[0].includes("évalués filles > inscrits"),JSON.stringify(r.j).slice(0,100));
await api("PUT","/api/data",{ief:"Dakar-Plateau",period:"2026-2027 T1",disc:0,values:V},I1);
r=await api("POST","/api/status",{ief:"Dakar-Plateau",period:"2026-2027 T1",action:"submit"},I1);ok("T27 soumission valide acceptée",r.s==200&&r.j.state=="soumis");
r=await api("PUT","/api/data",{ief:"Dakar-Plateau",period:"2026-2027 T1",disc:0,values:V},I1);ok("T28 saisie verrouillée après soumission (409)",r.s==409);
r=await api("POST","/api/status",{ief:"Dakar-Plateau",period:"2026-2027 T1",action:"validate"},I1);ok("T29 un IEF ne peut pas valider (403)",r.s==403);
r=await api("POST","/api/status",{ief:"Dakar-Plateau",period:"2026-2027 T1",action:"reject"},A);ok("T30 admin renvoie en brouillon",r.s==200&&r.j.state=="brouillon");
r=await api("PUT","/api/data",{ief:"Dakar-Plateau",period:"2026-2027 T1",disc:0,values:V},I1);ok("T31 saisie à nouveau possible",r.s==200);
await api("POST","/api/status",{ief:"Dakar-Plateau",period:"2026-2027 T1",action:"submit"},I1);
r=await api("POST","/api/status",{ief:"Dakar-Plateau",period:"2026-2027 T1",action:"validate"},A);ok("T32 admin valide",r.s==200&&r.j.state=="validé");
r=await api("POST","/api/status",{ief:"Dakar-Plateau",period:"2026-2027 T1",action:"validate"},A);ok("T33 double validation refusée (409)",r.s==409);
r=await api("POST","/api/status",{ief:"Dakar-Plateau",period:"2026-2027 T2",action:"submit"},I1);ok("T34 trimestres indépendants (T2 soumissible vide)",r.s==200);
// --- révision
r=await api("GET","/api/rev",null,A);const rev1=r.j.rev;await api("PUT","/api/data",{ief:"Grand Dakar",period:"2026-2027 T1",disc:1,values:V},(await login("ief2","Ief2Dakar2026")).ck);r=await api("GET","/api/rev",null,A);ok("T35 /rev change après une écriture",r.j.rev!=rev1);
// --- années & paramètres
r=await api("POST","/api/years",{year:"2027-2029"},I1);ok("T36 année non consécutive refusée",r.s==400);
r=await api("POST","/api/years",{year:"2027-2028"},I1);ok("T37 ajout d'une année",r.s==200&&r.j.years.includes("2027-2028"));
r=await api("PUT","/api/settings/colors",{value:{"Almadies":"#123456"}},I1);ok("T38 paramètres réservés à l'admin (403)",r.s==403);
r=await api("PUT","/api/settings/colors",{value:{"Almadies":"rouge"}},A);ok("T39 couleur invalide refusée",r.s==400);
r=await api("PUT","/api/settings/colors",{value:{"Almadies":"#123456"}},A);ok("T40 couleur enregistrée",r.s==200);
r=await api("PUT","/api/settings/cfg",{value:{min:3,digit:true,maxFails:5}},A);ok("T41 politique mdp : minimum borné (400)",r.s==400);
r=await api("PUT","/api/settings/saved",{value:[{name:"Plateau vs Almadies",ids:["Almadies","Dakar-Plateau"],disc:0}]},A);ok("T42 comparaison sauvegardée",r.s==200);
r=await api("PUT","/api/settings/notes",{value:{"2026-2027 T1|ALL":"Synthèse rédigée"}},A);ok("T43 synthèse enregistrée",r.s==200);
r=await api("PUT","/api/settings/ai",{value:{enabled:true,url:"javascript:alert(1)",token:"t",timeout:60}},A);ok("T44 URL IA non http(s) refusée",r.s==400);
r=await api("PUT","/api/settings/ai",{value:{enabled:true,url:"https://ia.exemple.sn",token:"secret-token",timeout:60}},A);ok("T45 config IA enregistrée",r.s==200);
r=await api("GET","/api/bootstrap",null,I1);ok("T46 le jeton IA n'est jamais envoyé aux IEF",!JSON.stringify(r.j).includes("secret-token")&&r.j.colors.Almadies=="#123456"&&r.j.notes["2026-2027 T1|ALL"]);
r=await api("GET","/api/bootstrap",null,A);ok("T47 l'admin reçoit la config IA",r.j.ai.token=="secret-token");
// --- comptes
r=await api("GET","/api/users",null,I1);ok("T48 liste des comptes interdite aux IEF",r.s==403);
r=await api("POST","/api/users",{username:"x y",password:"Abcdef12",role:"admin"},A);ok("T49 identifiant invalide refusé",r.s==400);
r=await api("POST","/api/users",{username:"ief1",password:"Abcdef12",role:"admin"},A);ok("T50 doublon (insensible à la casse) refusé",r.s==409);
r=await api("POST","/api/users",{username:"IEF1",password:"Abcdef12",role:"admin"},A);ok("T51 doublon casse différente refusé",r.s==409);
r=await api("POST","/api/users",{username:"insp2",password:"Abcdef12",role:"admin"},A);ok("T52 création d'un 2e admin",r.s==201);
r=await api("POST","/api/users",{username:"insp3",password:"Abcdef12",role:"ief",ief:"Inconnu"},A);ok("T53 IEF inconnu refusé",r.s==400);
r=await api("PATCH","/api/users/admin",{active:false},A);ok("T54 l'admin ne peut pas se désactiver",r.s==400);
r=await api("DELETE","/api/users/admin",null,A);ok("T55 l'admin ne peut pas se supprimer",r.s==400);
r=await api("PATCH","/api/users/admin",{role:"ief",ief:"Almadies"},A);ok("T56 l'admin ne peut pas changer son rôle",r.s==400);
r=await login("insp2","Abcdef12");let B=r.ck;await api("POST","/api/password/force",{password:"Insp2Dakar2026"},B).then(x=>B=x.ck);
r=await api("PATCH","/api/users/insp2",{active:false},A);ok("T57 désactivation d'un autre admin",r.s==200);
r=await api("GET","/api/me",null,B);ok("T58 session d'un compte désactivé révoquée immédiatement (401)",r.s==401);
r=await login("insp2","Insp2Dakar2026");ok("T59 connexion refusée si désactivé (403)",r.s==403);
await api("PATCH","/api/users/insp2",{active:true},A);
r=await api("PATCH","/api/users/admin",{},B);ok("T60 un IEF/ancienne session n'administre rien (401)",r.s==401);
// dernier admin
r=await login("insp2","Insp2Dakar2026");B=r.ck;
r=await api("PATCH","/api/users/admin",{active:false},B);ok("T61 on peut désactiver un admin s'il en reste un autre",r.s==200);
r=await api("PATCH","/api/users/insp2",{active:false},B);ok("T62 le dernier admin actif est protégé (400)",r.s==400,r.j.error);
r=await api("DELETE","/api/users/insp2",null,B);ok("T63 suppression du dernier admin interdite",r.s==400);
await api("PATCH","/api/users/admin",{active:true},B);
// verrouillage
for(let i=0;i<5;i++)await login("ief3","faux");
r=await login("ief3",P.ief3);ok("T64 verrouillage après 5 échecs même avec le bon mot de passe (423)",r.s==423);
r=await api("POST","/api/users/ief3/unlock",null,B);ok("T65 déverrouillage par admin",r.s==200);
r=await login("ief3",P.ief3);ok("T66 connexion à nouveau possible",r.s==200);
// reset mdp & révocation
r=await login("ief2","Ief2Dakar2026");let I2b=r.ck;
r=await api("POST","/api/users/ief2/password",{password:"Reset2026ok",must:true},B);ok("T67 réinitialisation du mot de passe par admin",r.s==200);
r=await api("GET","/api/me",null,I2b);ok("T68 anciennes sessions révoquées après réinitialisation",r.s==401);
r=await login("ief2","Reset2026ok");ok("T69 connexion avec le nouveau mot de passe, changement imposé",r.s==200&&r.j.me.must===true);
// changement personnel
r=await api("POST","/api/password",{current:"mauvais",password:"Nouveau2026x"},I1);ok("T70 mot de passe actuel incorrect refusé",r.s==400);
r=await api("POST","/api/password",{current:"Ief1Dakar2026",password:"Nouveau2026x"},I1);ok("T71 changement de son mot de passe",r.s==200&&r.ck);
r=await api("GET","/api/me",null,I1);ok("T72 ancien cookie invalide après changement",r.s==401);
// suppression
r=await api("DELETE","/api/users/insp2",null,B).then(()=>api("DELETE","/api/users/ief4",null,B));ok("T73 suppression d'un compte IEF",r.s==200);
r=await api("GET","/api/users",null,B);ok("T74 journal d'audit alimenté (>=15 lignes) et sans mot de passe",r.s==200&&r.j.log.length>=15&&!JSON.stringify(r.j.log).match(/Abcdef12|Insp2Dakar|Reset2026|secret-token/),r.j.log.length);
r=await api("GET","/api/inexistant",null,B);ok("T75 route inconnue → 404 JSON",r.s==404);
const raw=await worker.fetch(new Request("https://synthese.test/index.html"),env);ok("T76 hors /api : fichiers statiques servis par ASSETS",(await raw.text())=="asset");
r=await api("GET","/api/health");ok("T77 /api/health public",r.s==200&&r.j.ok);ok("T78 en-têtes de sécurité API",r.h.get("Cache-Control")=="no-store"&&r.h.get("X-Content-Type-Options")=="nosniff");
const bad=await worker.fetch(new Request("https://synthese.test/api/login",{method:"POST",headers:{"X-Requested-With":"synthese"},body:"{pas json"}),{...env});ok("T79 JSON invalide → 400",bad.status==400);
const nos=await worker.fetch(new Request("https://synthese.test/api/health"),{...env,SESSION_SECRET:"court"});ok("T80 secret de session absent/faible → 500 explicite",nos.status==500);
console.log(JSON.stringify({ok:R.filter(x=>x[1]).length,total:R.length,fails:R.filter(x=>!x[1])}));

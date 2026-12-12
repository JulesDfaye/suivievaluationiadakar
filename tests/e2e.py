import sys,re,json
from playwright.sync_api import sync_playwright
R=[]
def rec(n,c,d=""): R.append((n,bool(c),str(d)[:200]))
U="http://localhost:8787/"
with sync_playwright() as p:
    b=p.chromium.launch()
    def mk(w=1400,h=900):
        ctx=b.new_context(viewport={"width":w,"height":h});pg=ctx.new_page();pg.errs=[];pg.set_default_timeout(4000)
        pg.on("pageerror",lambda e:pg.errs.append("PAGEERROR "+str(e)))
        pg.on("console",lambda m:pg.errs.append("CONSOLE "+m.text) if m.type=="error" and "Failed to load resource" not in m.text else None)
        pg.on("dialog",lambda d:(pg.errs.append("NATIVE DIALOG"),d.accept()));return pg
    pi=mk();pa=mk()
    r=pi.request.post(U+"api/setup",data={"token":"tok-setup-123"},headers={"X-Requested-With":"synthese"});P={x["username"]:x["password"] for x in r.json()["created"]}
    rec("W01 initialisation serveur : 5 comptes",len(P)==5)
    def login(pg,u,pw):
        pg.fill("#u",u);pg.fill("#p",pw);pg.press("#p","Enter");pg.wait_for_timeout(500)
    pi.goto(U);pi.wait_for_selector("#u")
    rec("W02 index.html + app.js + styles.css chargés, logo servi en fichier",pi.locator(".lg-card").count()==1 and pi.evaluate("document.querySelector('.lg-logo img').naturalWidth")>0 and pi.evaluate("document.querySelectorAll('link[rel=stylesheet]').length")==1)
    rec("W03 plus de comptes de démonstration ni de mention localStorage","Comptes de démonstration" not in pi.inner_text("body") and "localement" not in pi.inner_text("body"))
    login(pi,"ief1","faux");rec("W04 mauvais mot de passe : message du serveur","incorrects" in pi.locator("#e").inner_text(),pi.locator("#e").inner_text())
    login(pi,"ief1",P["ief1"]);rec("W05 mot de passe temporaire : écran de changement obligatoire","Définissez votre mot de passe" in pi.inner_text("body"))
    pi.fill("#np1","court");pi.fill("#np2","court");pi.click("text=Enregistrer et continuer");rec("W06 politique mdp contrôlée","8 caractères" in pi.locator("#pe").inner_text())
    pi.fill("#np1","Plateau2026sn");pi.fill("#np2","Plateau2026sn");pi.click("text=Enregistrer et continuer");pi.wait_for_timeout(700)
    rec("W07 après changement : espace de saisie IEF","Saisie" in pi.locator("#sub h3").first.inner_text() and pi.locator(".nv").count()>3)
    inp=lambda pg,j:pg.locator("table input[type=number]").nth(j)
    for j,v in enumerate([2,20,22,25,20,9,10]): inp(pi,j).fill(str(v))
    pi.wait_for_timeout(900);rec("W08 enregistrement automatique : « Enregistré sur le serveur »","Enregistré sur le serveur" in pi.locator("#savst").inner_text(),pi.locator("#savst").inner_text())
    rec("W09 contrôle en direct : évalués > inscrits","évalués filles > inscrits" in pi.locator("#msg").inner_text())
    pi.click("button:text-is(\"Soumettre à l'IA\")");pi.wait_for_timeout(400);rec("W10 soumission refusée tant que anomalies (toast)",pi.locator(".toast.bad").count()>=1)
    inp(pi,3).fill("18");pi.wait_for_timeout(800)
    pi.reload();pi.wait_for_selector("table input[type=number]")
    rec("W11 session conservée après rechargement (cookie) + données relues du serveur",[inp(pi,j).input_value() for j in range(7)]==["2","20","22","18","20","9","10"],[inp(pi,j).input_value() for j in range(7)])
    # dernier champ sans blur
    inp(pi,6).fill("11");pi.reload();pi.wait_for_selector("table input[type=number]");rec("W12 dernier champ saisi non perdu au rechargement immédiat",inp(pi,6).input_value()=="11",inp(pi,6).input_value());inp(pi,6).fill("10");pi.wait_for_timeout(800)
    # Admin
    pa.goto(U);login(pa,"admin",P["admin"]);pa.fill("#np1","Admin2026sn");pa.fill("#np2","Admin2026sn");pa.click("text=Enregistrer et continuer");pa.wait_for_timeout(700)
    pa.click(".nv[data-k=dtab]");pa.wait_for_timeout(500)
    rec("W13 ADMIN VOIT LA SAISIE DE L'IEF (autre navigateur/poste)","Dakar-Plateau" in pa.locator("#sub").inner_text() and re.search(r"\b22\b",pa.locator("#sub").inner_text()) is not None)
    pa.click(".nv[data-k=follow]");pa.wait_for_timeout(300)
    rec("W14 suivi : Dakar-Plateau en brouillon",re.search(r"Dakar-Plateau\s+brouillon",pa.locator("table").first.inner_text().replace("\t"," ")) is not None)
    pi.click("button:text-is(\"Soumettre à l'IA\")");pi.wait_for_timeout(700)
    rec("W15 soumission acceptée : bandeau « soumis » + champs verrouillés","soumis" in pi.locator(".ctx-s").inner_text() and inp(pi,0).is_disabled())
    pa.evaluate("syncTick()");pa.wait_for_timeout(300)
    pa.evaluate("lastRev=null;syncTick()");pa.wait_for_timeout(900)
    rec("W16 synchronisation automatique : l'admin voit « soumis » sans recharger",re.search(r"Dakar-Plateau\s+soumis",pa.locator("table").first.inner_text().replace("\t"," ")) is not None,pa.locator("table").first.inner_text()[:80].replace("\n"," "))
    pa.click("button:text-is('Valider')");pa.wait_for_timeout(500)
    rec("W17 validation par l'admin","validé" in pa.locator("table").first.inner_text())
    pi.evaluate("lastRev=null;syncTick()");pi.wait_for_timeout(900)
    rec("W18 l'IEF voit « validé » par synchronisation","validé" in pi.locator(".ctx-s").inner_text(),pi.locator(".ctx-s").inner_text())
    # IEF ne peut pas tricher via l'API
    r=pi.evaluate("fetch('/api/data',{method:'PUT',headers:{'Content-Type':'application/json','X-Requested-With':'synthese'},body:JSON.stringify({ief:'Dakar-Plateau',period:'2026-2027 T1',disc:0,values:{'CI|Public|cl':9}})}).then(r=>r.status)")
    rec("W19 saisie verrouillée côté serveur même via API (409)",r==409,r)
    r=pi.evaluate("fetch('/api/users').then(r=>r.status)");rec("W20 liste des comptes interdite à l'IEF (403)",r==403,r)
    # Tableau de bord admin
    pa.click(".nv[data-k=dash]");pa.wait_for_timeout(900)
    rec("W21 tableau de bord : 15 tableaux de rubriques, aucune condensation",pa.locator("table.rub").count()==15 and "F / G / Total" not in pa.inner_text("#sub"))
    kv=pa.locator(".kpi-v").all_inner_texts();rec("W22 KPI exacts (inscrits 42, évalués 38, taux 50,0 %)",kv[0]=="42" and kv[1]=="38" and kv[3]=="50.0 %",kv)
    # Résumé : tri
    pa.click(".nv[data-k=summ]");pa.wait_for_timeout(500);pa.click("th.sort:has-text('IEF')");pa.wait_for_timeout(200);pa.click("th.sort:has-text('IEF')");pa.wait_for_timeout(200)
    nm=[r.split("\t")[1] for r in pa.locator("table").filter(has_text="Rang").locator("tr").all_inner_texts()[1:5]]
    rec("W23 tri du résumé (aller/retour) sans erreur",nm==sorted(nm,reverse=True),nm)
    # Couleurs persistantes
    pa.click(".nv[data-k=colors]");pa.wait_for_timeout(300);pa.evaluate("setCol('Almadies','#112233')");pa.wait_for_timeout(500)
    pa.reload();pa.wait_for_selector(".nv");rec("W24 couleur d'IEF enregistrée serveur (survit au rechargement)",pa.evaluate("ICOL['Almadies']")=="#112233")
    # comparaison sauvegardée + notes
    pa.click(".nv[data-k=comp]");pa.wait_for_timeout(500);pa.fill("#cname","Test comp");pa.click("button:text-is('Enregistrer')");pa.wait_for_timeout(500);pa.reload();pa.wait_for_selector(".nv");pa.click(".nv[data-k=comp]");pa.wait_for_timeout(400)
    rec("W25 comparaison sauvegardée côté serveur","Test comp" in pa.inner_text("#sub"))
    pa.click(".nv[data-k=analyse]");pa.wait_for_timeout(500);pa.evaluate("synth.innerText='Synthèse validée par la direction.'");pa.click("button:text-is('Enregistrer')");pa.wait_for_timeout(500);pa.reload();pa.wait_for_selector(".nv");pa.click(".nv[data-k=analyse]");pa.wait_for_timeout(500)
    rec("W26 synthèse rédigée conservée sur le serveur","Synthèse validée par la direction." in pa.inner_text("#sub"))
    # comptes
    pa.click(".nv[data-k=comptes]");pa.wait_for_timeout(400);pa.click("text=+ Nouveau compte");pa.fill("#fu","insp2");pa.select_option("#fr","admin");pa.fill("#fp","Motdepasse9");pa.click("button:text-is('Enregistrer')");pa.wait_for_timeout(700)
    rec("W27 création de compte via serveur (mot de passe affiché une fois)","Motdepasse9" in pa.inner_text("#sub") and "insp2" in pa.inner_text("#sub"))
    pa.locator("tr:has-text('insp2') button:text-is('Supprimer')").click();pa.click("#mok");pa.wait_for_timeout(600);rec("W28 suppression de compte",pa.locator("tr:has-text('insp2')").count()==0)
    pa.click("text=Journal") if pa.locator("text=Journal").count() else None
    rec("W29 journal d'activité serveur affiché","Saisie validée" in pa.inner_text("#sub") or "Connexion" in pa.inner_text("#sub"))
    # IEF voit la couleur
    pi.reload();pi.wait_for_selector(".nv");rec("W30 couleur modifiée visible côté IEF",pi.evaluate("ICOL['Almadies']")=="#112233")
    # mot de passe perso
    pi.click(".nv[data-k=monmdp]");pi.fill("#cp0","mauvais");pi.fill("#cp1","Autre2026sn");pi.fill("#cp2","Autre2026sn");pi.click("button:text-is('Modifier')");pi.wait_for_timeout(600);rec("W31 mauvais mot de passe actuel refusé","incorrect" in pi.locator("#cpm").inner_text())
    pi.fill("#cp0","Plateau2026sn");pi.click("button:text-is('Modifier')");pi.wait_for_timeout(600);rec("W32 changement de mot de passe accepté","modifié" in pi.locator("#cpm").inner_text())
    # déconnexion
    pi.click("text=Déconnexion");pi.wait_for_timeout(600);rec("W33 déconnexion : retour au login",pi.locator(".lg-card").count()==1)
    r=pi.evaluate("fetch('/api/bootstrap').then(r=>r.status)");rec("W34 cookie supprimé : API protégée (401)",r==401,r)
    pi.reload();pi.wait_for_selector("#u");rec("W35 après rechargement : login (pas de session)",pi.locator(".lg-card").count()==1)
    login(pi,"ief1","Autre2026sn");rec("W36 reconnexion avec le nouveau mot de passe",pi.locator(".nv").count()>3)
    # thème + mobile
    pi.click(".thm");pi.wait_for_timeout(500);rec("W37 mode sombre fonctionne",pi.evaluate("document.documentElement.dataset.theme")=="dark");pi.click(".thm")
    m=mk(390,800);m.goto(U);login(m,"ief2",P["ief2"]);m.fill("#np1","Grand2026dk");m.fill("#np2","Grand2026dk");m.click("text=Enregistrer et continuer");m.wait_for_timeout(700)
    ov=[]
    for k in ["entry","dash","summ","dtab","prog","follow","analyse","monmdp"]:
        m.click(".nv[data-k=%s]"%k) if m.locator(".nv[data-k=%s]"%k).count() else None;m.wait_for_timeout(250);ov.append((k,m.evaluate("document.documentElement.scrollWidth>document.documentElement.clientWidth")))
    rec("W38 mobile : aucun débordement horizontal (8 écrans)",not any(x[1] for x in ov),ov)
    rec("W39 aucune erreur JS / aucun dialogue natif (3 navigateurs)",not (pi.errs or pa.errs or m.errs),(pi.errs+pa.errs+m.errs)[:4])
    b.close()
print(json.dumps({"ok":sum(1 for r in R if r[1]),"total":len(R),"fails":[r for r in R if not r[1]]},ensure_ascii=False))

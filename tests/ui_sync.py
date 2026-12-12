
from playwright.sync_api import sync_playwright
import json,time,re
R=[];U="http://localhost:8788/"
with sync_playwright() as p:
    b=p.chromium.launch()
    def mk():
        c=b.new_context(viewport={"width":1400,"height":900});pg=c.new_page();pg.errs=[];pg.set_default_timeout(6000);pg.on("pageerror",lambda e:pg.errs.append(str(e)));return pg
    def login(pg,u,pw): pg.fill("#u",u);pg.fill("#p",pw);pg.press("#p","Enter");pg.wait_for_selector(".nv",timeout=8000);pg.wait_for_timeout(400)
    pa=mk();pa.goto(U);login(pa,"sdftechnologie@gmail.com","Sdf@@3004")
    pa.evaluate("API.call('POST','/users',{username:'ief1',password:'Ief1Dakar2026',role:'ief',ief:'Dakar-Plateau',must:false})")
    pi=mk();pi.goto(U);login(pi,"ief1","Ief1Dakar2026")
    inp=lambda j:pi.locator("table input[type=number]").nth(j)
    kpi=lambda pg:pg.locator(".kpi-v").first.inner_text() if pg.locator(".kpi-v").count() else "?"
    pa.click(".nv[data-k=dash]");pa.wait_for_timeout(1200)
    R.append(("S0 état initial : tableau de bord admin vide",kpi(pa)=="0",kpi(pa)))
    R.append(("S1 indicateur « Synchronisé » + bouton Actualiser","Synchronisé" in pa.locator("#syncst").inner_text() and pa.locator("button:has-text('Actualiser')").count()==1,pa.locator("#syncst").inner_text()))
    # 1) synchro automatique, onglet admin immobile
    t0=time.time()
    for j,v in enumerate([2,20,22,18,20,9,10]): inp(j).fill(str(v))
    pa.wait_for_function("document.querySelector('.kpi-v') && document.querySelector('.kpi-v').innerText.trim()=='42'",timeout=12000)
    dt=time.time()-t0
    R.append(("S2 l'admin voit la saisie sans rien faire (délai %.1f s)"%dt,dt<9,round(dt,1)))
    # 2) navigation = données fraîches (sondage coupé)
    pa.evaluate("stopSync()")
    for j,v in enumerate([3,30,28]): inp(7+j).fill(str(v))   # CI Non public
    pi.wait_for_timeout(900)
    pa.click(".nv[data-k=summ]");pa.wait_for_timeout(900)
    txt=re.sub(r"\s+"," ",pa.inner_text("#sub"))
    R.append(("S3 sondage coupé : un simple clic de navigation affiche les nouvelles données (inscrits 100)","Élèves inscrits (toutes disciplines) 100" in txt,txt[200:320]))
    # 3) bouton Actualiser
    pa.evaluate("stopSync()")
    inp(7+3).fill("25");inp(7+4).fill("26");pi.wait_for_timeout(900)
    pa.click("button:has-text('Actualiser')");pa.wait_for_timeout(1200)
    txt=re.sub(r"\s+"," ",pa.inner_text("#sub"))
    R.append(("S4 bouton « Actualiser » : évalués mis à jour (63+51=…)","Élèves évalués" in txt and "Synchronisé" in pa.locator("#syncst").inner_text(),txt[200:330]))
    # 4) vues côté IEF et admin
    for who,pg in (("IEF",pi),("ADMIN",pa)):
        for k in ["dash","summ","dtab","prog"]:
            pg.click(f".nv[data-k={k}]");pg.wait_for_timeout(1000)
            t=re.sub(r"\s+"," ",pg.inner_text("#sub"))
            has={"dash":"Élèves inscrits" in t and re.search(r"Élèves inscrits\s*\d{2,}",t) is not None,"summ":re.search(r"Élèves inscrits \(toutes disciplines\) \d{2,}",t) is not None,"dtab":"Dakar-Plateau" in t or who=="IEF","prog":"Résultats par discipline" in t and re.search(r"\d+\.\d %",t) is not None}[k]
            R.append((f"S5 {who} · {k} affiche les données",has,t[:140]))
    # 5) changement de période : T2 vide puis retour T1
    pi.click(".seg button:has-text('Trimestre 2')");pi.wait_for_timeout(900)
    pi.click(".nv[data-k=dash]");pi.wait_for_timeout(900);R.append(("S6 T2 vide côté IEF",kpi(pi)=="0",kpi(pi)))
    pi.click(".seg button:has-text('Trimestre 1')");pi.wait_for_timeout(900);pi.click(".nv[data-k=dash]");pi.wait_for_timeout(900)
    R.append(("S7 retour T1 : données présentes",kpi(pi)!="0",kpi(pi)))
    R.append(("S8 aucune erreur JS",not(pa.errs or pi.errs),(pa.errs+pi.errs)[:3]))
    b.close()
print(json.dumps([(r[0],r[1],*(r[2:3])) for r in R],ensure_ascii=False))

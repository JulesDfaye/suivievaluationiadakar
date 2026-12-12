// Synthèse des évaluations des IEF – IA Dakar
// API Cloudflare Worker + base D1. Sans dépendance externe.

const NIV = ["CI", "CP", "CE1", "CE2", "CM1", "CM2"];
const STAT = ["Public", "Non public"];
const FIELDS = ["cl", "ins_f", "ins_g", "ev_f", "ev_g", "moy_f", "moy_g"];
const DISC = ["Langue et communication", "Mathématiques", "IST"];
const IEFS = ["Dakar-Plateau", "Grand Dakar", "Almadies", "Parcelles"];
const KEY_RE = /^(CI|CP|CE1|CE2|CM1|CM2)\|(Public|Non public)\|(cl|ins_f|ins_g|ev_f|ev_g|moy_f|moy_g)$/;
const PERIOD_RE = /^(\d{4})-(\d{4}) T[123]$/;
const USER_RE = /^[A-Za-z0-9._@+-]{3,60}$/;
const DEFAULT_CFG = { min: 8, digit: true, maxFails: 5 };
const DEFAULT_AI = { enabled: false };
const AI_DEFAULT_MODEL = "@cf/meta/llama-3.1-8b-instruct";
const AI_PER_HOUR = 10;
const AI_TOP_KEYS = new Set(["periode", "periode_precedente", "portee", "seuils", "global", "global_precedent", "disciplines", "niveaux", "croisement", "public", "non_public", "ief", "constats_automatiques"]);
const SESSION_SECONDS = 8 * 3600;
const PBKDF2_ITER = 100000; // maximum accepté par Cloudflare Workers
const enc = new TextEncoder();

class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}

// ---------- utilitaires ----------
const nowIso = () => new Date().toISOString();
const b64 = (buf) => { let s = ""; new Uint8Array(buf).forEach((x) => (s += String.fromCharCode(x))); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64u = (buf) => b64(buf).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (s) => unb64(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
const safeEq = (a, b) => {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
};
const randomB64 = (n = 16) => b64(crypto.getRandomValues(new Uint8Array(n)));

async function pbkdf2(password, saltB64, iter) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64(saltB64), iterations: iter }, key, 256);
  return b64(bits);
}
async function hmac(secret, data) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}
function genPassword() {
  const alpha = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const r = crypto.getRandomValues(new Uint8Array(12));
  let p = "";
  r.forEach((x) => (p += alpha[x % alpha.length]));
  return p.slice(0, 11) + String(r[11] % 10);
}

function secHeaders(extra = {}) {
  return {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    ...extra,
  };
}
const json = (body, status = 200, extra) => new Response(JSON.stringify(body), { status, headers: secHeaders(extra) });

function parseCookies(req) {
  const out = {};
  (req.headers.get("Cookie") || "").split(";").forEach((p) => {
    const i = p.indexOf("=");
    if (i > 0) out[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  });
  return out;
}
function cookieHeader(env, value, maxAge) {
  const secure = env.INSECURE_COOKIES === "1" ? "" : "; Secure";
  return `sid=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}
async function issueSession(env, user) {
  const payload = b64u(enc.encode(JSON.stringify({ u: user.username, tv: user.tv, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS })));
  return `${payload}.${await hmac(env.SESSION_SECRET, payload)}`;
}
async function readSession(env, req) {
  const raw = parseCookies(req).sid;
  if (!raw || !raw.includes(".")) return null;
  const [payload, sig] = raw.split(".");
  if (!safeEq(sig, await hmac(env.SESSION_SECRET, payload))) return null;
  let p;
  try { p = JSON.parse(new TextDecoder().decode(unb64u(payload))); } catch { return null; }
  if (!p || p.exp < Date.now() / 1000) return null;
  const user = await env.DB.prepare("SELECT * FROM users WHERE username = ?").bind(p.u).first();
  if (!user || !user.active || user.tv !== p.tv) return null;
  return user;
}

async function audit(env, actor, msg) {
  await env.DB.prepare("INSERT INTO audit (t, actor, msg) VALUES (?, ?, ?)").bind(nowIso(), actor, String(msg).slice(0, 300)).run();
}
async function getSetting(env, key, fallback) {
  const r = await env.DB.prepare("SELECT value FROM settings WHERE key = ?").bind(key).first();
  if (!r) return fallback;
  try { return JSON.parse(r.value); } catch { return fallback; }
}
async function putSetting(env, key, value) {
  await env.DB.prepare("INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(key, JSON.stringify(value), nowIso()).run();
}
const getCfg = async (env) => ({ ...DEFAULT_CFG, ...(await getSetting(env, "cfg", {})) });

function passwordError(pw, username, cfg) {
  if (typeof pw !== "string" || pw.length < cfg.min) return `Le mot de passe doit contenir au moins ${cfg.min} caractères.`;
  if (pw.length > 200) return "Mot de passe trop long.";
  if (cfg.digit && !/\d/.test(pw)) return "Le mot de passe doit contenir au moins un chiffre.";
  if (username && pw.toLowerCase() === username.toLowerCase()) return "Le mot de passe ne doit pas être identique à l'identifiant.";
  return "";
}
async function newCredentials(password) {
  const salt = randomB64(16);
  return { salt, hash: await pbkdf2(password, salt, PBKDF2_ITER), iter: PBKDF2_ITER };
}
const publicUser = (u) => ({ u: u.username, role: u.role, ief: u.ief, active: !!u.active, must: !!u.must_change, fails: u.fails, last: u.last_login });
const need = (cond, status, msg) => { if (!cond) throw new HttpError(status, msg); };
async function body(req) {
  try { const j = await req.json(); return j && typeof j === "object" ? j : {}; } catch { throw new HttpError(400, "Corps de requête JSON invalide."); }
}
const requireAdmin = (me) => need(me.role === "admin", 403, "Réservé à l'administrateur.");

// ---------- règles métier ----------
function sanitizeValues(vals) {
  need(vals && typeof vals === "object" && !Array.isArray(vals), 400, "Valeurs invalides.");
  const out = {};
  for (const [k, v] of Object.entries(vals)) {
    need(KEY_RE.test(k), 400, "Champ inconnu : " + k.slice(0, 40));
    const n = Number(v);
    need(Number.isFinite(n) && n >= 0 && n <= 1000000, 400, "Valeur hors limites pour " + k);
    const i = Math.floor(n);
    if (i > 0) out[k] = i;
  }
  return out;
}
function coherenceErrors(valsByDisc) {
  const E = [];
  DISC.forEach((dn, d) => {
    const v = valsByDisc[d] || {};
    const g = (n, s, f) => +v[`${n}|${s}|${f}`] || 0;
    NIV.forEach((n) => STAT.forEach((s) => {
      for (const [x, l] of [["f", "filles"], ["g", "garçons"]]) {
        if (g(n, s, "ev_" + x) > g(n, s, "ins_" + x)) E.push(`${dn} ${n} ${s} : évalués ${l} > inscrits`);
        if (g(n, s, "moy_" + x) > g(n, s, "ev_" + x)) E.push(`${dn} ${n} ${s} : moyenne ${l} > évalués`);
      }
      if (g(n, s, "ins_f") + g(n, s, "ins_g") > 0 && g(n, s, "cl") === 0) E.push(`${dn} ${n} ${s} : élèves sans classe`);
    }));
  });
  return E;
}
async function currentState(env, ief, period) {
  const r = await env.DB.prepare("SELECT state FROM status WHERE ief = ? AND period = ?").bind(ief, period).first();
  return r ? r.state : "brouillon";
}
async function setState(env, ief, period, state, by) {
  await env.DB.prepare("INSERT INTO status (ief, period, state, updated_at, updated_by) VALUES (?, ?, ?, ?, ?) ON CONFLICT(ief, period) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at, updated_by = excluded.updated_by")
    .bind(ief, period, state, nowIso(), by).run();
}
async function adminCountExcluding(env, username) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active = 1 AND username <> ? COLLATE NOCASE").bind(username).first();
  return r.n;
}

// ---------- gestionnaires ----------
async function login(env, req) {
  const b = await body(req);
  const username = String(b.username || "").trim().slice(0, 60), password = String(b.password || "").slice(0, 200);
  const cfg = await getCfg(env);
  const user = await env.DB.prepare("SELECT * FROM users WHERE username = ?").bind(username).first();
  if (!user) { await pbkdf2(password, "AAAAAAAAAAAAAAAAAAAAAA==", PBKDF2_ITER); throw new HttpError(401, "Identifiants incorrects"); }
  if (!user.active) throw new HttpError(403, "Compte désactivé. Contactez l'administrateur.");
  if (user.fails >= cfg.maxFails) throw new HttpError(423, "Compte verrouillé après trop de tentatives. Contactez l'administrateur.");
  const ok = safeEq(await pbkdf2(password, user.salt, user.iter), user.hash);
  if (!ok) {
    const fails = user.fails + 1;
    await env.DB.prepare("UPDATE users SET fails = ? WHERE id = ?").bind(fails, user.id).run();
    await audit(env, user.username, "Échec de connexion");
    throw new HttpError(401, fails >= cfg.maxFails ? "Compte verrouillé après trop de tentatives." : `Identifiants incorrects (${cfg.maxFails - fails} tentative(s) restante(s))`);
  }
  await env.DB.prepare("UPDATE users SET fails = 0, last_login = ? WHERE id = ?").bind(nowIso(), user.id).run();
  await audit(env, user.username, "Connexion");
  const sid = await issueSession(env, user);
  return json({ me: publicUser(user) }, 200, { "Set-Cookie": cookieHeader(env, sid, SESSION_SECONDS) });
}

async function bootstrap(env, me) {
  const [d, s, rows] = await Promise.all([
    env.DB.prepare("SELECT ief, period, disc, vals FROM data").all(),
    env.DB.prepare("SELECT ief, period, state FROM status").all(),
    env.DB.prepare("SELECT key, value FROM settings").all(),
  ]);
  const data = {}, status = {}, set = {};
  for (const r of d.results) { try { data[`${r.ief}|${r.period}|${r.disc}`] = JSON.parse(r.vals); } catch { /* ligne corrompue ignorée */ } }
  for (const r of s.results) status[`${r.ief}|${r.period}`] = r.state;
  for (const r of rows.results) { try { set[r.key] = JSON.parse(r.value); } catch { /* ignoré */ } }
  const out = {
    me: publicUser(me), data, status,
    years: set.years && set.years.length ? set.years : ["2026-2027"],
    cfg: { ...DEFAULT_CFG, ...(set.cfg || {}) },
    colors: set.colors || {}, notes: set.notes || {}, saved: set.saved || [],
    ai: { ...DEFAULT_AI, enabled: false }, users: [], log: [],
  };
  if (me.role === "admin") {
    out.ai = { enabled: !!(set.ai && set.ai.enabled), available: !!env.AI, model: env.AI_MODEL || AI_DEFAULT_MODEL };
    out.users = (await env.DB.prepare("SELECT * FROM users ORDER BY id").all()).results.map(publicUser);
    out.log = (await env.DB.prepare("SELECT t, actor, msg FROM audit ORDER BY id DESC LIMIT 100").all()).results.map((r) => ({ t: r.t, by: r.actor, m: r.msg }));
  }
  return out;
}

async function revision(env) {
  const r = await env.DB.batch([
    env.DB.prepare("SELECT COALESCE(MAX(updated_at), '') AS v, COUNT(*) AS n FROM data"),
    env.DB.prepare("SELECT COALESCE(MAX(updated_at), '') AS v, COUNT(*) AS n FROM status"),
    env.DB.prepare("SELECT COALESCE(MAX(updated_at), '') AS v FROM settings"),
    env.DB.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(fails + active + tv), 0) AS x FROM users"),
  ]);
  const [a, b, c, d] = r.map((x) => x.results[0]);
  return `${a.v}#${a.n}|${b.v}#${b.n}|${c.v}|${d.n}#${d.x}`;
}

async function putData(env, me, req) {
  need(me.role === "ief", 403, "Seuls les comptes IEF peuvent saisir des données.");
  const b = await body(req);
  need(b.ief === me.ief, 403, "Vous ne pouvez saisir que pour votre IEF.");
  need(PERIOD_RE.test(String(b.period)), 400, "Période invalide.");
  need(Number.isInteger(b.disc) && b.disc >= 0 && b.disc <= 2, 400, "Discipline invalide.");
  need((await currentState(env, me.ief, b.period)) === "brouillon", 409, "Saisie verrouillée : le trimestre est déjà soumis ou validé.");
  const vals = sanitizeValues(b.values);
  const t = nowIso();
  await env.DB.prepare("INSERT INTO data (ief, period, disc, vals, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(ief, period, disc) DO UPDATE SET vals = excluded.vals, updated_at = excluded.updated_at, updated_by = excluded.updated_by")
    .bind(me.ief, b.period, b.disc, JSON.stringify(vals), t, me.username).run();
  return json({ ok: true, updated_at: t });
}

async function postStatus(env, me, req) {
  const b = await body(req);
  need(IEFS.includes(b.ief), 400, "IEF inconnu.");
  need(PERIOD_RE.test(String(b.period)), 400, "Période invalide.");
  const cur = await currentState(env, b.ief, b.period);
  if (b.action === "submit") {
    need(me.role === "ief" && me.ief === b.ief, 403, "Seul l'IEF concerné peut soumettre sa saisie.");
    need(cur === "brouillon", 409, "Cette saisie est déjà soumise ou validée.");
    const rows = (await env.DB.prepare("SELECT disc, vals FROM data WHERE ief = ? AND period = ?").bind(b.ief, b.period).all()).results;
    const byDisc = {};
    rows.forEach((r) => { try { byDisc[r.disc] = JSON.parse(r.vals); } catch { byDisc[r.disc] = {}; } });
    const errs = coherenceErrors(byDisc);
    if (errs.length) throw new HttpError(422, "Corrigez les anomalies avant de soumettre.", { errors: errs.slice(0, 30) });
    await setState(env, b.ief, b.period, "soumis", me.username);
    await audit(env, me.username, `Saisie soumise : ${b.ief} ${b.period}`);
  } else if (b.action === "validate") {
    requireAdmin(me);
    need(cur === "soumis", 409, "Seule une saisie soumise peut être validée.");
    await setState(env, b.ief, b.period, "validé", me.username);
    await audit(env, me.username, `Saisie validée : ${b.ief} ${b.period}`);
  } else if (b.action === "reopen") {
    need(me.role === "ief" && me.ief === b.ief, 403, "Seul l'IEF concerné peut rouvrir sa saisie.");
    need(cur === "soumis" || cur === "validé", 409, "Cette saisie est déjà modifiable.");
    const motif = String(b.motif || "").trim().slice(0, 200);
    need(cur !== "validé" || motif.length >= 5, 400, "Indiquez le motif de la correction (5 caractères minimum).");
    await setState(env, b.ief, b.period, "brouillon", me.username);
    await audit(env, me.username, `Saisie rouverte (était ${cur}) : ${b.ief} ${b.period}${motif ? " – motif : " + motif : ""}`);
  } else if (b.action === "reject") {
    requireAdmin(me);
    need(cur === "soumis" || cur === "validé", 409, "Cette saisie est déjà en brouillon.");
    await setState(env, b.ief, b.period, "brouillon", me.username);
    await audit(env, me.username, `Saisie renvoyée en brouillon : ${b.ief} ${b.period}`);
  } else throw new HttpError(400, "Action inconnue.");
  return json({ ok: true, state: await currentState(env, b.ief, b.period) });
}

async function postYear(env, me, req) {
  const b = await body(req);
  const m = /^(\d{4})-(\d{4})$/.exec(String(b.year || ""));
  need(m && +m[2] === +m[1] + 1, 400, "Format attendu : 2027-2028 (années consécutives).");
  const years = await getSetting(env, "years", ["2026-2027"]);
  if (!years.includes(b.year)) { years.push(b.year); years.sort(); await putSetting(env, "years", years); await audit(env, me.username, "Année ajoutée : " + b.year); }
  return json({ years });
}

const HEX = /^#[0-9a-fA-F]{6}$/;
function validateSetting(key, v) {
  switch (key) {
    case "cfg":
      need(v && Number.isInteger(v.min) && v.min >= 6 && v.min <= 64 && typeof v.digit === "boolean" && Number.isInteger(v.maxFails) && v.maxFails >= 3 && v.maxFails <= 20, 400, "Politique invalide (longueur 6-64, tentatives 3-20).");
      return { min: v.min, digit: v.digit, maxFails: v.maxFails };
    case "colors": {
      need(v && typeof v === "object", 400, "Couleurs invalides.");
      const o = {};
      for (const i of IEFS) if (v[i] !== undefined) { need(HEX.test(v[i]), 400, "Couleur invalide pour " + i); o[i] = v[i]; }
      return o;
    }
    case "saved":
      need(Array.isArray(v) && v.length <= 50, 400, "Comparaisons invalides.");
      return v.map((x) => {
        need(x && typeof x.name === "string" && x.name.length > 0 && x.name.length <= 80 && Array.isArray(x.ids) && x.ids.every((i) => IEFS.includes(i)), 400, "Comparaison invalide.");
        return { name: x.name, ids: x.ids, disc: Number.isInteger(x.disc) && x.disc >= 0 && x.disc <= 2 ? x.disc : 0 };
      });
    case "notes": {
      need(v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length <= 300, 400, "Notes invalides.");
      const o = {};
      for (const [k, t] of Object.entries(v)) { need(typeof t === "string" && t.length <= 8000 && k.length <= 120, 400, "Note invalide."); o[k] = t; }
      return o;
    }
    case "ai":
      need(v && typeof v.enabled === "boolean", 400, "Paramètres IA invalides.");
      return { enabled: v.enabled };
    default:
      throw new HttpError(404, "Paramètre inconnu.");
  }
}

async function usersCreate(env, me, req) {
  requireAdmin(me);
  const b = await body(req), cfg = await getCfg(env);
  const username = String(b.username || "").trim();
  need(USER_RE.test(username), 400, "Identifiant : 3 à 60 caractères (lettres, chiffres, . _ - @ +).");
  need(b.role === "admin" || b.role === "ief", 400, "Rôle invalide.");
  need(b.role === "admin" || IEFS.includes(b.ief), 400, "IEF invalide.");
  const pe = passwordError(b.password, username, cfg);
  need(!pe, 400, pe);
  need(!(await env.DB.prepare("SELECT 1 AS x FROM users WHERE username = ?").bind(username).first()), 409, "Cet identifiant existe déjà.");
  const c = await newCredentials(b.password);
  await env.DB.prepare("INSERT INTO users (username, role, ief, salt, hash, iter, active, must_change, fails, tv, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, 0, 0, ?)")
    .bind(username, b.role, b.role === "admin" ? null : b.ief, c.salt, c.hash, c.iter, b.must === false ? 0 : 1, nowIso()).run();
  await audit(env, me.username, `Compte créé : ${username} (${b.role}${b.role === "admin" ? "" : " – " + b.ief})`);
  return json({ ok: true }, 201);
}
async function userByName(env, name) {
  const u = await env.DB.prepare("SELECT * FROM users WHERE username = ?").bind(name).first();
  need(u, 404, "Compte introuvable.");
  return u;
}
async function usersPatch(env, me, name, req) {
  requireAdmin(me);
  const u = await userByName(env, name), b = await body(req);
  const self = u.username.toLowerCase() === me.username.toLowerCase();
  let role = u.role, ief = u.ief, active = u.active;
  if (b.role !== undefined) {
    need(b.role === "admin" || b.role === "ief", 400, "Rôle invalide.");
    need(!(self && b.role !== u.role), 400, "Vous ne pouvez pas modifier votre propre rôle.");
    role = b.role;
  }
  if (role === "ief") { const target = b.ief !== undefined ? b.ief : u.ief; need(IEFS.includes(target), 400, "IEF invalide."); ief = target; } else ief = null;
  if (b.active !== undefined) { need(typeof b.active === "boolean", 400, "Valeur invalide."); need(!(self && !b.active), 400, "Vous ne pouvez pas désactiver votre propre compte."); active = b.active ? 1 : 0; }
  const wasActiveAdmin = u.role === "admin" && u.active;
  const stillActiveAdmin = role === "admin" && active;
  if (wasActiveAdmin && !stillActiveAdmin) need((await adminCountExcluding(env, u.username)) >= 1, 400, "Il doit rester au moins un administrateur actif.");
  const bump = (role !== u.role || active !== u.active) ? u.tv + 1 : u.tv;
  await env.DB.prepare("UPDATE users SET role = ?, ief = ?, active = ?, tv = ? WHERE id = ?").bind(role, ief, active, bump, u.id).run();
  await audit(env, me.username, active !== u.active ? `Compte ${active ? "activé" : "désactivé"} : ${u.username}` : `Compte modifié : ${u.username}`);
  return json({ ok: true });
}
async function usersPassword(env, me, name, req) {
  requireAdmin(me);
  const u = await userByName(env, name), b = await body(req), cfg = await getCfg(env);
  const pe = passwordError(b.password, u.username, cfg);
  need(!pe, 400, pe);
  const c = await newCredentials(b.password);
  await env.DB.prepare("UPDATE users SET salt = ?, hash = ?, iter = ?, must_change = ?, fails = 0, tv = tv + 1 WHERE id = ?").bind(c.salt, c.hash, c.iter, b.must === false ? 0 : 1, u.id).run();
  await audit(env, me.username, `Mot de passe réinitialisé : ${u.username}`);
  return json({ ok: true });
}
async function usersUnlock(env, me, name) {
  requireAdmin(me);
  const u = await userByName(env, name);
  await env.DB.prepare("UPDATE users SET fails = 0 WHERE id = ?").bind(u.id).run();
  await audit(env, me.username, `Compte déverrouillé : ${u.username}`);
  return json({ ok: true });
}
async function usersDelete(env, me, name) {
  requireAdmin(me);
  const u = await userByName(env, name);
  need(u.username.toLowerCase() !== me.username.toLowerCase(), 400, "Vous ne pouvez pas supprimer votre propre compte.");
  if (u.role === "admin" && u.active) need((await adminCountExcluding(env, u.username)) >= 1, 400, "Il doit rester au moins un administrateur actif.");
  await env.DB.prepare("DELETE FROM users WHERE id = ?").bind(u.id).run();
  await audit(env, me.username, `Compte supprimé : ${u.username}`);
  return json({ ok: true });
}

async function changePassword(env, me, req, forced) {
  const b = await body(req), cfg = await getCfg(env);
  if (forced) need(me.must_change, 403, "Changement forcé non requis.");
  else need(safeEq(await pbkdf2(String(b.current || ""), me.salt, me.iter), me.hash), 400, "Mot de passe actuel incorrect.");
  const pe = passwordError(b.password, me.username, cfg);
  need(!pe, 400, pe);
  const c = await newCredentials(b.password);
  const tv = me.tv + 1;
  await env.DB.prepare("UPDATE users SET salt = ?, hash = ?, iter = ?, must_change = 0, tv = ? WHERE id = ?").bind(c.salt, c.hash, c.iter, tv, me.id).run();
  await audit(env, me.username, forced ? "Mot de passe modifié (première connexion)" : "Mot de passe modifié");
  const sid = await issueSession(env, { ...me, tv });
  return json({ ok: true }, 200, { "Set-Cookie": cookieHeader(env, sid, SESSION_SECONDS) });
}

async function setup(env, req) {
  need(env.SETUP_TOKEN, 404, "Introuvable.");
  const b = await body(req);
  need(typeof b.token === "string" && safeEq(b.token, env.SETUP_TOKEN), 403, "Jeton d'initialisation invalide.");
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
  need(n.n === 0, 409, "L'initialisation a déjà été effectuée.");
  const created = [];
  const mk = async (username, role, ief) => {
    const pw = genPassword(), c = await newCredentials(pw);
    await env.DB.prepare("INSERT INTO users (username, role, ief, salt, hash, iter, active, must_change, fails, tv, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1, 0, 0, ?)")
      .bind(username, role, ief, c.salt, c.hash, c.iter, nowIso()).run();
    created.push({ username, role, ief, password: pw });
  };
  await mk("admin", "admin", null);
  for (let i = 0; i < IEFS.length; i++) await mk("ief" + (i + 1), "ief", IEFS[i]);
  await audit(env, "système", "Initialisation : comptes créés");
  return json({ created, note: "Notez ces mots de passe : ils ne seront plus affichés. Changement obligatoire à la première connexion." }, 201);
}


// Création automatique du premier administrateur à partir des variables ADMIN_EMAIL (public)
// et ADMIN_PASSWORD (secret). Ne s'exécute que si la table des comptes est vide.
let adminChecked = false;
async function ensureAdmin(env) {
  if (adminChecked) return;
  if (!env.ADMIN_EMAIL || !env.ADMIN_PASSWORD) { adminChecked = true; return; }
  const email = String(env.ADMIN_EMAIL).trim();
  if (!USER_RE.test(email)) { console.error("ADMIN_EMAIL invalide"); adminChecked = true; return; }
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM users").first();
  if (n.n === 0) {
    const c = await newCredentials(String(env.ADMIN_PASSWORD));
    try {
      await env.DB.prepare("INSERT INTO users (username, role, ief, salt, hash, iter, active, must_change, fails, tv, created_at) VALUES (?, 'admin', NULL, ?, ?, ?, 1, ?, 0, 0, ?)")
        .bind(email, c.salt, c.hash, c.iter, env.ADMIN_MUST_CHANGE === "1" ? 1 : 0, nowIso()).run();
      await audit(env, "système", "Administrateur créé automatiquement : " + email);
    } catch (e) { /* créé en parallèle par une autre instance */ }
  }
  adminChecked = true;
}

// ---------- synthèse rédigée par IA (Cloudflare Workers AI, binding « AI ») ----------
function checkAiPayload(p) {
  need(p && typeof p === "object" && !Array.isArray(p), 400, "Données invalides.");
  for (const k of Object.keys(p)) need(AI_TOP_KEYS.has(k), 400, "Champ non autorisé : " + k.slice(0, 30));
  need(typeof p.periode === "string" && PERIOD_RE.test(p.periode), 400, "Période invalide.");
  need(typeof p.portee === "string" && p.portee.length > 0 && p.portee.length <= 120, 400, "Portée invalide.");
  need(p.global && typeof p.global === "object", 400, "Données globales manquantes.");
  const walk = (x, d) => {
    need(d < 7, 400, "Données trop imbriquées.");
    if (typeof x === "string") need(x.length <= 400, 400, "Texte trop long.");
    else if (Array.isArray(x)) { need(x.length <= 80, 400, "Liste trop longue."); x.forEach((y) => walk(y, d + 1)); }
    else if (x && typeof x === "object") Object.values(x).forEach((y) => walk(y, d + 1));
  };
  walk(p, 0);
}
const AI_SYSTEM = "Tu es inspecteur pédagogique à l'Inspection d'Académie de Dakar (Sénégal). Tu rédiges, en français administratif clair et sobre, la synthèse des résultats des évaluations standardisées de l'enseignement élémentaire (niveaux CI, CP, CE1, CE2, CM1, CM2 ; disciplines LC = Langue et communication, MATHS = Mathématiques, IST = Initiation scientifique et technologique). Un élève est compté comme réussite s'il obtient 5/10 ou plus. "
  + "Règles strictes : utilise uniquement les chiffres du JSON fourni ; n'invente aucune donnée, aucune cause, aucun nom de personne ; recopie les pourcentages tels que fournis ; si une donnée est absente (null), ne la commente pas ; n'utilise aucun markdown, aucun tableau, aucun symbole de mise en forme. "
  + "Structure : quatre parties dont les titres sont en majuscules (CONSTATS GÉNÉRAUX, POINTS FORTS, POINTS DE VIGILANCE, RECOMMANDATIONS), 300 mots au maximum.";
function aiText(out) {
  const t = out && (out.response ?? (out.result && out.result.response) ?? (out.choices && out.choices[0] && out.choices[0].message && out.choices[0].message.content));
  return typeof t === "string" ? t : "";
}
function aiWarnings(text, payload) {
  const nums = [];
  JSON.stringify(payload).replace(/-?\d+(?:\.\d+)?/g, (m) => { nums.push(parseFloat(m)); return m; });
  const out = [], seen = new Set();
  for (const m of text.matchAll(/(\d+(?:[.,]\d+)?)\s*%/g)) {
    const v = parseFloat(m[1].replace(",", "."));
    if (seen.has(v)) continue;
    seen.add(v);
    if (!nums.some((n) => Math.abs(n - v) < 0.06 || (Number.isInteger(v) && Math.round(n) === v))) out.push(`Le pourcentage ${m[1]} % ne figure pas dans les données transmises : vérifiez-le.`);
  }
  return out;
}
async function aiSynthese(env, me, req) {
  requireAdmin(me);
  const cfg = await getSetting(env, "ai", {});
  need(cfg.enabled, 409, "La génération par IA est désactivée (Administration → Connexion IA).");
  need(env.AI, 503, "Service d'IA non configuré sur le serveur (binding AI manquant).");
  const since = new Date(Date.now() - 3600000).toISOString();
  const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM audit WHERE actor = ? AND msg LIKE 'Synthèse IA%' AND t > ?").bind(me.username, since).first();
  need(c.n < AI_PER_HOUR, 429, `Limite atteinte : ${AI_PER_HOUR} générations par heure.`);
  const raw = await req.text();
  need(raw.length <= 40000, 413, "Données trop volumineuses.");
  let p;
  try { p = JSON.parse(raw); } catch { throw new HttpError(400, "Corps de requête JSON invalide."); }
  checkAiPayload(p);
  const model = env.AI_MODEL || AI_DEFAULT_MODEL;
  let out;
  try {
    out = await env.AI.run(model, {
      messages: [
        { role: "system", content: AI_SYSTEM },
        { role: "user", content: `Rédige la synthèse pour : ${p.portee} – période ${p.periode}.\nDonnées (JSON) :\n${JSON.stringify(p)}` },
      ],
      max_tokens: 900,
      temperature: 0.2,
    });
  } catch (e) {
    console.error("Workers AI", e && e.message || e);
    throw new HttpError(502, "Le service d'IA n'a pas répondu. Réessayez dans un instant.");
  }
  const texte = aiText(out).replace(/\*\*/g, "").replace(/^#+\s*/gm, "").trim().slice(0, 6000);
  need(texte.length >= 40, 502, "Le service d'IA a renvoyé une réponse vide. Réessayez.");
  await audit(env, me.username, "Synthèse IA générée : " + p.portee);
  return json({ texte, modele: model, avertissements: aiWarnings(texte, p) });
}

// ---------- routeur ----------
async function route(req, env, url) {
  const path = url.pathname, m = req.method;
  if (m !== "GET" && m !== "HEAD") {
    need(req.headers.get("X-Requested-With") === "synthese", 403, "En-tête de sécurité manquant.");
    const origin = req.headers.get("Origin");
    if (origin) need(new URL(origin).host === url.host, 403, "Origine non autorisée.");
  }
  if (path === "/api/health" && m === "GET") return json({ ok: true, time: nowIso() });
  if (path === "/api/setup" && m === "POST") return setup(env, req);
  if (path === "/api/login" && m === "POST") return login(env, req);
  if (path === "/api/logout" && m === "POST") return json({ ok: true }, 200, { "Set-Cookie": cookieHeader(env, "", 0) });

  const me = await readSession(env, req);
  need(me, 401, "Session expirée ou non connecté.");
  if (path === "/api/me" && m === "GET") return json({ me: publicUser(me) });
  if (path === "/api/password/force" && m === "POST") return changePassword(env, me, req, true);
  need(!me.must_change, 403, "Vous devez d'abord définir un nouveau mot de passe.");
  if (path === "/api/password" && m === "POST") return changePassword(env, me, req, false);
  if (path === "/api/bootstrap" && m === "GET") return json(await bootstrap(env, me));
  if (path === "/api/rev" && m === "GET") return json({ rev: await revision(env), u: me.username });
  if (path === "/api/data" && m === "PUT") return putData(env, me, req);
  if (path === "/api/status" && m === "POST") return postStatus(env, me, req);
  if (path === "/api/years" && m === "POST") return postYear(env, me, req);
  if (path === "/api/ai/synthese" && m === "POST") return aiSynthese(env, me, req);
  if (path === "/api/ai/health" && m === "GET") { requireAdmin(me); return json({ ok: true, configuree: !!env.AI, modele: env.AI_MODEL || AI_DEFAULT_MODEL }); }

  let r;
  if ((r = /^\/api\/settings\/([a-z]+)$/.exec(path)) && m === "PUT") {
    requireAdmin(me);
    const b = await body(req), v = validateSetting(r[1], b.value);
    await putSetting(env, r[1], v);
    await audit(env, me.username, "Paramètre modifié : " + r[1]);
    return json({ ok: true });
  }
  if (path === "/api/users" && m === "GET") { requireAdmin(me); return json({ users: (await env.DB.prepare("SELECT * FROM users ORDER BY id").all()).results.map(publicUser), log: (await env.DB.prepare("SELECT t, actor, msg FROM audit ORDER BY id DESC LIMIT 100").all()).results.map((x) => ({ t: x.t, by: x.actor, m: x.msg })) }); }
  if (path === "/api/users" && m === "POST") return usersCreate(env, me, req);
  if ((r = /^\/api\/users\/([^/]+)$/.exec(path))) {
    const name = decodeURIComponent(r[1]);
    if (m === "PATCH") return usersPatch(env, me, name, req);
    if (m === "DELETE") return usersDelete(env, me, name);
  }
  if ((r = /^\/api\/users\/([^/]+)\/password$/.exec(path)) && m === "POST") return usersPassword(env, me, decodeURIComponent(r[1]), req);
  if ((r = /^\/api\/users\/([^/]+)\/unlock$/.exec(path)) && m === "POST") return usersUnlock(env, me, decodeURIComponent(r[1]));
  throw new HttpError(404, "Route inconnue.");
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(req);
    try {
      need(env.SESSION_SECRET && env.SESSION_SECRET.length >= 32, 500, "Configuration serveur incomplète (SESSION_SECRET).");
      await ensureAdmin(env);
      return await route(req, env, url);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message, ...(e.extra || {}) }, e.status);
      console.error("Erreur interne", e && e.stack || e);
      return json({ error: "Erreur interne du serveur." }, 500);
    }
  },
};

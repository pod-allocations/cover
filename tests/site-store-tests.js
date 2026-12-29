/* site-store-tests.js: this page, unchanged, reading and saving to the Salford Consultant Rota site instead of the SharePoint file.
   Run with SITE=<a checkout of consultant-rota>. The site's own sums answer; nothing leaves this machine. */
const fs = require("fs"), path = require("path"), vm = require("vm"), { JSDOM } = require("jsdom");
const BASE = path.join(__dirname, ".."), SITE = process.env.SITE || "/home/claude/ps-wt";
(async () => {
  let pass = 0, fail = 0; const ok = (n, c, g) => { c ? pass++ : fail++; console.log((c ? "  ok   " : "  FAIL ") + n + (c ? "" : "  got: " + JSON.stringify(g))); };
  const K = await import("file://" + SITE + "/supabase/functions/cr-cover/core.js"), PA = require(SITE + "/podalloc.js"), clone = o => JSON.parse(JSON.stringify(o));
  const ctx = { console, window: {}, module: { exports: {} }, URL }; ctx.globalThis = ctx; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(SITE + "/stub.js", "utf8"), ctx);
  ["allocator.js", "podalloc.js"].forEach(f => vm.runInContext("(function(){ var module; " + fs.readFileSync(SITE + "/" + f, "utf8") + " })()", ctx));
  vm.runInContext(fs.readFileSync(SITE + "/db.js", "utf8"), ctx);
  const { DB, STUB } = vm.runInContext("({ DB, STUB })", ctx); STUB.settings = Object.assign(STUB.settings || {}, { pods_here: true }); DB.configure(null); await DB.signIn("c6"); await DB.podSave();
  let kept = {}, tick = 0; const snaps = {}, posts = [];
  const facts = async () => { const d = await DB.load(), pub = new Set(d.rota_versions.filter(v => v.status === "published").map(v => v.id)), t = new Date();
    return { consultants: clone(d.consultants), dutyCode: Object.fromEntries(d.duties.map(x => [x.id, x.code])), marks: clone(d.pod_marks || []), settings: clone(d.settings), rota: clone(d.rota_entries.filter(e => pub.has(e.rota_version_id))), state: clone(DB.podState().data), kept: clone(kept), today: t.toLocaleDateString("en-CA"), now: t.toISOString() }; };
  const server = async (url, body) => { const x = await facts();
    if (/read/.test(url)) { const b = K.build(PA, x), t = "t" + (++tick); snaps[t] = b.cells; b.file.source.rev = t; return clone(b.file); }
    const f = JSON.parse(body), ch = K.changes(PA, x, f, snaps[f.source.rev]); posts.push(ch); if (ch.refused.length) return null;
    for (const m of ch.pods) await DB.setPod(m.day, m.pod, m.entry); kept = K.keep(kept, f, ch.fins); snaps[f.source.rev] = K.cellsOf(f.days); return { ok: true }; };
  const open = async () => {
    let html = fs.readFileSync(path.join(BASE, "index.html"), "utf8");
    html = html.replace(/<link rel="stylesheet" href="core\.css[^"]*">/, "").replace(/<script src="core\.js[^"]*"><\/script>/, () => "<script>" + fs.readFileSync(path.join(BASE, "core.js"), "utf8") + "</script>")
      .replace(/<script src="k\.js[^"]*"><\/script>/, "").replace("<head>", '<head><script>window.__POD_KEYS={cr:"https://x.invalid/read",cs:"https://x.invalid/save"};</script>');
    const dom = new JSDOM(html, { runScripts: "dangerously", pretendToBeVisual: true, url: "https://consultants.salford.icu/", beforeParse(w) {
      w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }); w.scrollTo = () => {}; w.HTMLElement.prototype.scrollIntoView = () => {};
      w.fetch = async (u, o) => { const b = o && o.body; const text = b && typeof b !== "string" ? await new Promise(r => { const fr = new w.FileReader(); fr.onload = () => r(fr.result); fr.readAsText(b); }) : b; const a = await server(String(u), text); return { ok: !!a, json: async () => a, text: async () => JSON.stringify(a) }; }; } });
    const w = dom.window; await new Promise(r => setTimeout(r, 300)); await w.eval("loadC()"); return w; };
  const w = await open(), today = new Date().toLocaleDateString("en-CA"), P = ["A", "B", "C", "D", "E"];
  ok("the page opens the site's file and isn't in test mode", w.eval("!!cdata && !coverLoadFailed && !TESTMODE && canSave() && Object.keys(cdata.days).length > 200"));
  const days = Object.keys(w.eval("cdata.days")).filter(d => { const c = w.eval("cdata.days")[d].cur; return d > today && !c.wkend && P.every(p => c[p]) && new Set(P.map(p => c[p])).size === 5; }), [d1, d2] = days;
  ok("it names everybody the site has in a pod", days.every(d => P.every(p => w.eval("cdata.map")[w.eval("cdata.days")[d].cur[p]])));
  const swap = (w0, d, a, b) => w0.eval(`(() => { const c = cdata.days["${d}"].cur, x = c.${a}; c.${a} = c.${b}; c.${b} = x; cdata.savedBy = "AJC"; return saveCover(); })()`);
  const was = clone(w.eval("cdata.days")[d1].cur); ok("a swap saves, and the page sees its own stamp come back", await swap(w, d1, "A", "C") === true);
  const code = K.who(PA, (await facts()).consultants).code; let m = DB.podMap().days[d1].cur; ok("the site shows it", code[m.A] === was.C && code[m.C] === was.A);
  /* the site changes a pod this page has already saved, then the page saves something else */
  const e = DB.podMap().days[d1]; await DB.movePod(d1, "A", e.entryOf[e.cur.D]); const mine = DB.podMap().days[d1].cur.A;
  ok("its next save goes through", await swap(w, d2, "B", "D") === true); ok("and doesn't put back what the site changed in between", DB.podMap().days[d1].cur.A === mine, posts[posts.length - 1].pods);
  const w2 = await open(); ok("another page opens with both changes", w2.eval("cdata.days")[d1].cur.A === code[mine] && w2.eval("cdata.days")[d2].cur.B === w.eval("cdata.days")[d2].cur.B);
  await swap(w2, d2, "A", "E"); let said = ""; w.eval("window.toast = t => { window.__said = t; }"); const r = await swap(w, d2, "C", "E"); ok("an old page is told somebody else changed it, as now", r === false, r);
  console.log("\nsite store " + pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
})().catch(e => { console.log("FAIL", e); process.exit(1); });

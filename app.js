/* P3 · Gestão de Usinas — núcleo da tela: estado, API, rotas, utilidades. */
(function () {
  "use strict";
  const M = window.P3_MOTOR, N = window.P3_NUM;
  const state = { db: null, views: {}, route: "", params: [], vez: 0, guarda: null, mes: { comp: "" } };

  // ───────── formatação ─────────
  const fmt = {
    brl: v => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }),
    num: (v, d = 0) => (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }),
    kwh: v => `${Math.round(Number(v) || 0).toLocaleString("pt-BR")} kWh`,
    pct: v => `${((Number(v) || 0) * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`,
    pctN: v => `${(Number(v) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`,
    data: iso => iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—",
    dataHora: iso => iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—",
    mes: mk => M.monthLabel(mk), mesLongo: mk => M.monthLong(mk),
    uc: n => { const s = String(n || ""); return s.length >= 11 ? s.padStart(15, "0") : s; }
  };
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => [...(el || document).querySelectorAll(sel)];

  // ───────── API ─────────
  async function api(path, opts = {}) {
    const o = { method: opts.method || "GET", headers: { "X-P3": "1", ...(opts.headers || {}) } };
    if (opts.body !== undefined) {
      if (opts.raw) o.body = opts.body;
      else { o.body = JSON.stringify(opts.body); o.headers["Content-Type"] = "application/json"; }
    }
    const r = await fetch(`/api/${path}`, o);
    if (r.status === 401) { location.href = "login.html"; throw new Error("Sessão encerrada: entre de novo."); }
    const ct = r.headers.get("content-type") || "";
    const data = ct.includes("json") ? await r.json() : await r.text();
    if (!r.ok) throw new Error((data && data.erro) || `Erro ${r.status}`);
    return data;
  }
  const save = (t, data, id) => api(id ? `${t}/${encodeURIComponent(id)}` : t, { method: id ? "PUT" : "POST", body: data });
  const del = (t, id) => api(`${t}/${encodeURIComponent(id)}`, { method: "DELETE" });

  async function load() {
    state.db = await api("estado");
    const db = state.db;
    db.by = {
      usinas: new Map(db.usinas.map(x => [x.id, x])), donos: new Map(db.donos.map(x => [x.id, x])),
      clientes: new Map(db.clientes.map(x => [x.id, x])), ucs: new Map(db.ucs.map(x => [x.id, x]))
    };
    const n = db.faturas.length;
    $("#baseInfo").textContent = `Base na nuvem · ${db.usinas.length} usinas · ${n} faturas`;
    try {
      const c = window.P3_CONFERENCIA.conferir(db, db.hoje);
      const e = c.resumo.erro;
      const el = $("#navAlert"); el.hidden = !e; el.textContent = e;
      state.conferencia = c;
    } catch (_) {}
    return db;
  }

  // ───────── consultas comuns ─────────
  const db = () => state.db;
  const nomeUsina = id => (db().by.usinas.get(id) || {}).nome || "—";
  const nomeCliente = id => (db().by.clientes.get(id) || {}).nome || "—";
  const nomeDono = id => (db().by.donos.get(id) || {}).nome || "—";
  const ucNum = uc => uc ? fmt.uc(uc.numero || uc.numero_conces) : "—";
  const ucLabel = id => { const u = db().by.ucs.get(id); if (!u) return "—"; return `${ucNum(u)}${u.descricao ? " · " + u.descricao : ""}`; };
  const usinasDaUc = id => db().vinculos.filter(v => v.uc_id === id);
  const competencias = () => [...new Set(db().faturas.map(f => f.competencia))].sort();
  // Dia de hoje no horário de Brasília (toISOString é UTC: depois das 21h já seria amanhã).
  const hoje = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const mesAtual = () => ((db() && db().hoje) || hoje()).slice(0, 7);
  // Mês padrão das telas: o último com fatura lançada (ou o mês anterior ao atual).
  const mesPadrao = () => { const c = competencias(); return c[c.length - 1] || M.addMonths(mesAtual(), -1); };
  const calcMes = comp => M.calcMes(db(), comp);
  const ultimosMeses = (fim, n) => { const out = []; for (let i = n - 1; i >= 0; i--) out.push(M.addMonths(fim, -i)); return out; };

  // ───────── UI ─────────
  function toast(msg, kind) {
    const t = document.createElement("div");
    t.className = `toast ${kind || ""}`; t.textContent = msg;
    $("#toasts").appendChild(t);
    setTimeout(() => t.remove(), kind === "bad" ? 7000 : 3500);
  }
  // Com "href", o número vira um atalho para a tela de onde ele vem.
  const kpi = (label, value, sub, cls, href) => `<${href ? `a href="${esc(href)}"` : "div"} class="kpi ${cls || ""}"><small>${esc(label)}</small><b>${value}</b>${sub ? `<span>${sub}</span>` : ""}</${href ? "a" : "div"}>`;

  // ───────── ligações entre as telas: um jeito só de apontar para cada cadastro ─────────
  const rota = (...partes) => `#/${partes.filter(x => x != null && x !== "").map(encodeURIComponent).join("/")}`;
  const lk = (href, texto, dica) => `<a class="lk" href="${esc(href)}"${dica ? ` title="${esc(dica)}"` : ""}>${esc(texto)}</a>`;
  const ligar = (nome, achar, tela) => (id, texto) => { const x = id && achar(id); return x ? lk(rota(...tela, id), texto || x, `Abrir ${nome}`) : esc(texto || "—"); };
  const ver = {
    usina: ligar("a usina", id => (db().by.usinas.get(id) || {}).nome, ["usinas"]),
    dono: ligar("o dono", id => (db().by.donos.get(id) || {}).nome, ["donos"]),
    cliente: ligar("o cliente", id => (db().by.clientes.get(id) || {}).nome, ["clientes"]),
    uc: ligar("a UC", id => ucNum(db().by.ucs.get(id)), ["clientes", "uc"]),
    fatura: ligar("a fatura", id => (db().faturas.find(f => f.id === id) || {}).referencia, ["faturas"]),
    // Cadastros que não vêm na base carregada: quem chama passa o texto.
    obra: (id, texto) => (id ? lk(rota("obras", id), texto || "Obra", "Abrir a obra") : esc(texto || "—")),
    proposta: (id, texto) => (id ? lk(rota("propostas", id), texto || "Proposta", "Abrir a proposta") : esc(texto || "—")),
    laudo: (id, texto) => (id ? lk(rota("laudos", id), texto || "Relatório técnico", "Abrir o relatório técnico") : esc(texto || "—")),
    tarefa: (id, texto) => (id ? lk(rota("tarefas", id), texto || "Tarefa", "Abrir a tarefa") : esc(texto || "—")),
    conta: (id, texto) => (id ? lk(rota("financeiro-p3", id), texto || "Conta", "Abrir a conta") : esc(texto || "—")),
    nota: (id, texto) => (id ? lk(rota("notas", id), texto || "NF", "Abrir a nota") : esc(texto || "—"))
  };
  const badge = (txt, kind) => `<span class="badge ${kind || ""}">${esc(txt)}</span>`;
  const opts = (list, sel, empty) => `${empty !== undefined ? `<option value="">${esc(empty)}</option>` : ""}${list.map(([v, l]) => `<option value="${esc(v)}"${String(v) === String(sel ?? "") ? " selected" : ""}>${esc(l)}</option>`).join("")}`;
  const mesSelect = (id, sel, lista) => {
    const ms = lista || (() => { const c = competencias(); const fim = [mesAtual(), ...c].sort().pop(); const ini = c[0] || M.addMonths(fim, -11); return M.monthRange(M.addMonths(ini, -1) < ini ? ini : ini, fim).reverse(); })();
    return `<select id="${id}">${ms.map(m => `<option value="${m}"${m === sel ? " selected" : ""}>${esc(fmt.mesLongo(m))}</option>`).join("")}</select>`;
  };
  const STATUS = { aberto: ["Em aberto", "warn"], cobrado: ["Cobrado", "info"], recebido: ["Recebido", "ok"], repassado: ["Repassado ao dono", "ok"] };
  const statusBadge = s => { const [l, k] = STATUS[s] || [s, ""]; return badge(l, k); };

  // Janelas empilhadas: Esc e clique fora valem só para a de cima; com algo digitado, pergunta antes de fechar.
  const pilha = [];
  document.addEventListener("keydown", e => {
    const m = pilha[pilha.length - 1]; if (!m) return;
    if (e.key === "Escape") { e.preventDefault(); m.tentarFechar(); }
    else if (e.key === "Tab") {
      const f = $$("a[href],button,input,select,textarea,summary,[tabindex]", m.bg).filter(x => !x.disabled && x.tabIndex >= 0 && x.offsetParent !== null);
      if (!f.length) return;
      const fora = !m.bg.contains(document.activeElement);
      if (e.shiftKey && (fora || document.activeElement === f[0])) { e.preventDefault(); f[f.length - 1].focus(); }
      else if (!e.shiftKey && (fora || document.activeElement === f[f.length - 1])) { e.preventDefault(); f[0].focus(); }
    }
  });
  function modal(title, bodyHtml, { onSave, saveLabel = "Salvar", wide, danger, guardar } = {}) {
    return new Promise(resolve => {
      const bg = document.createElement("div"), voltarPara = document.activeElement;
      bg.className = "modal-bg";
      bg.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}" style="${wide ? "width:min(1000px,100%)" : ""}">
        <header><h3>${esc(title)}</h3><button class="btn ghost" data-x="topo" aria-label="Fechar">✕</button></header>
        <div class="body">${bodyHtml}</div>
        ${onSave ? `<footer><span class="muted" data-msg role="alert" style="margin-right:auto;font-size:13px"></span><button class="btn" data-x>Cancelar</button><button class="btn ${danger ? "danger" : "primary"}" data-ok>${esc(saveLabel)}</button></footer>` : ""}
      </div>`;
      const vigiar = guardar ?? (!!onSave && !danger);
      const m = { bg, vigiar, sujo: false, salvando: false, fechar: null, tentarFechar: null };
      m.fechar = v => {
        const i = pilha.indexOf(m); if (i < 0) return;
        pilha.splice(i, 1); bg.remove();
        if (voltarPara && voltarPara.isConnected) voltarPara.focus({ preventScroll: true });
        resolve(v);
      };
      m.tentarFechar = async () => {
        if (m.salvando) return;
        if (m.sujo && m.vigiar && !await perguntarSair("O que você mudou nesta janela ainda não foi salvo.")) return;
        m.fechar(null);
      };
      bg.addEventListener("input", () => { m.sujo = true; });
      bg.addEventListener("change", () => { m.sujo = true; });
      bg.addEventListener("mousedown", e => { if (e.target === bg) { e.preventDefault(); m.tentarFechar(); } });
      $$("[data-x]", bg).forEach(b => b.onclick = () => (b.dataset.x === "topo" ? m.tentarFechar() : m.fechar(null)));
      const okBtn = $("[data-ok]", bg);
      if (okBtn) okBtn.onclick = async () => {
        okBtn.disabled = true; m.salvando = true;
        try { const r = await onSave(bg); if (r !== false) m.fechar(r === undefined ? true : r); }
        catch (e) { $("[data-msg]", bg).textContent = e.message; $("[data-msg]", bg).style.color = "var(--bad)"; }
        finally { okBtn.disabled = false; m.salvando = false; }
      };
      pilha.push(m);
      document.body.appendChild(bg);
      const first = $("input, select, textarea", bg) || okBtn || $("[data-x]", bg); if (first) first.focus();
    });
  }
  const confirmar = (title, msg, label) => modal(title, `<p>${msg}</p>`, { onSave: () => true, saveLabel: label || "Confirmar", danger: true });
  const perguntarSair = msg => confirmar("Sair sem salvar?", esc(msg), "Sair sem salvar");
  // Lê os campos [name] de um formulário para um objeto. Campo com data-num="dinheiro" ou "medida" sai como número;
  // o que não for número segue como texto, e a gravação avisa que o valor é inválido.
  const formData = el => {
    const o = {};
    $$("[name]", el).forEach(i => {
      if (i.type === "checkbox") { o[i.name] = i.checked ? 1 : 0; return; }
      if (i.type === "radio") { if (i.checked) o[i.name] = i.value; return; }
      const n = i.dataset.num ? N.ler(i.value, i.dataset.num) : NaN;
      o[i.name] = !i.dataset.num || Number.isNaN(n) ? i.value : n === null ? "" : n;
    });
    return o;
  };

  // ───────── gráfico simples (barras lado a lado) ─────────
  // Barras por mês. "abrir(competencia)" devolve o endereço que a coluna abre ao ser clicada.
  function chart(meses, series, abrir) {
    const max = Math.max(1, ...meses.flatMap(m => series.map(s => Math.abs(s.get(m)))));
    const coluna = m => {
      const c = m.competencia || m, h = abrir && abrir(c), t = h ? "a" : "div";
      return `<${t} class="col"${h ? ` href="${esc(h)}"` : ' tabindex="0"'} aria-label="${esc(fmt.mesLongo(c))}: ${series.map(s => `${esc(s.label)} ${esc(fmt.brl(s.get(m)))}`).join(", ")}">${series.map(s => `<i class="${s.cls}" style="height:${Math.max(.6, Math.abs(s.get(m)) / max * 88).toFixed(1)}%"></i>`).join("")}<span class="dica" aria-hidden="true"><b>${esc(fmt.mesLongo(c))}</b>${series.map(s => `${esc(s.label)}: ${esc(fmt.brl(s.get(m)))}`).join("<br>")}</span></${t}>`;
    };
    return `<div class="chart" role="group" aria-label="Gráfico por mês">${meses.map(coluna).join("")}</div>
      <div class="chart-l" aria-hidden="true">${meses.map(m => `<span>${esc(fmt.mes(m.competencia || m))}</span>`).join("")}</div>
      <div class="legend">${series.map(s => `<span><i class="${s.cls}"></i>${esc(s.label)}</span>`).join("")}</div>`;
  }

  // ───────── rotas ─────────
  function register(name, view) { state.views[name] = view; }
  async function render() {
    const hash = location.hash.replace(/^#\/?/, "");
    const [name, ...params] = hash.split("/").map(decodeURIComponent);
    const antiga = desvios[name];
    if (antiga) { const h = antiga(params); history.replaceState(null, "", h); hashAberto = h; return render(); }
    const route = state.views[name] ? name : "painel";
    state.route = route; state.params = params; state.vez++; state.guarda = null;
    const ainda = vez();
    marcarArea(route);
    $("#side").classList.remove("open");
    const view = state.views[route];
    const main = $("#main");
    try { await view.render(main, params); } catch (e) { console.error(e); if (ainda()) main.innerHTML = `<div class="note bad">Erro ao abrir a tela: ${esc(e.message)} <button class="btn sm" onclick="P3.refresh()">Tentar de novo</button></div>`; }
  }
  // "const ainda = P3.vez()" antes de esperar a rede; depois, "if (!ainda()) return": a pessoa já foi para outra tela.
  const vez = () => { const v = state.vez; return () => v === state.vez; };
  // Endereço antigo que agora mora em outra tela (favoritos e links guardados continuam valendo).
  const desvios = {};
  const desviar = (nome, para) => { desvios[nome] = para; };
  // Tela com edição aberta: P3.guardar(() => sujo). Ao sair com algo por salvar, pergunta antes.
  const guardar = fn => { state.guarda = fn; };
  const porSalvar = () => { try { return !!(state.guarda && state.guarda()); } catch (_) { return false; } };
  const janelaPorSalvar = () => pilha.some(m => m.sujo && m.vigiar && !m.salvando);
  let hashAberto = location.hash, perguntando = false;
  async function aoMudarEndereco() {
    if (perguntando || location.hash === hashAberto) return;
    if (porSalvar() || janelaPorSalvar()) {
      perguntando = true;
      const sair = await perguntarSair("Há mudanças que ainda não foram salvas nesta tela.");
      perguntando = false;
      if (!sair) { history.replaceState(null, "", hashAberto || "#/"); return; }
    }
    [...pilha].reverse().forEach(m => m.fechar(null));
    hashAberto = location.hash;
    await render();
    window.scrollTo(0, 0);
  }
  // Link direto para um registro que abre em janela (#/obras/<id>): lê o id e limpa o endereço,
  // assim salvar ou fechar volta para a lista em vez de abrir a janela de novo.
  function idDoLink() {
    const id = state.params[0]; if (!id) return null;
    const h = `#/${state.route}`;
    history.replaceState(null, "", h); hashAberto = h; state.params = [];
    return id;
  }
  // ───────── áreas: o menu tem 6 áreas; cada uma mostra as suas telas em abas no topo ─────────
  const areaDa = route => { const a = $(`#sub a[data-r="${CSS.escape(route)}"]`); return a ? a.closest(".sub-grupo").dataset.s : "inicio"; };
  const NO_MAIS = ["energia", "ajustes"]; // áreas que no celular ficam dentro do "Mais"
  function marcarArea(route) {
    const area = areaDa(route);
    $$(".sub-grupo").forEach(g => { g.hidden = g.dataset.s !== area; });
    $$("#sub a").forEach(a => a.classList.toggle("on", a.dataset.r === route));
    $$("#nav a, #tabs a").forEach(a => a.classList.toggle("on", a.dataset.s === area));
    $("#menuBtn").classList.toggle("on", NO_MAIS.includes(area));
    const ativa = $("#sub a.on"); if (ativa) ativa.scrollIntoView({ block: "nearest", inline: "center" });
  }
  // Número de pendências de cada tela somado na área (menu lateral e abas do celular).
  function somarAlertas() {
    const soma = {};
    $$("#sub em[id]").forEach(e => { if (e.hidden) return; const s = e.closest(".sub-grupo").dataset.s; soma[s] = (soma[s] || 0) + (Number(e.textContent) || 0); });
    const pinta = (el, n) => { if (!el) return; el.hidden = !n; el.textContent = n || ""; };
    $$("#nav a, #tabs a").forEach(a => pinta($(".soma", a), soma[a.dataset.s]));
    pinta($("#menuBtn .soma"), NO_MAIS.reduce((t, s) => t + (soma[s] || 0), 0));
  }

  const go = h => { if (location.hash === h) render(); else location.hash = h; };
  // Linha ou cartão com data-go="#/..." abre a tela; botão, link ou campo dentro dele continua com a própria função.
  const alvoGo = e => {
    const el = e.target.closest && e.target.closest("[data-go^='#/']");
    if (!el || el.onclick) return null;
    const dentro = e.target.closest("a,button,input,select,textarea,label,summary");
    return dentro && dentro !== el && el.contains(dentro) ? null : el;
  };
  document.addEventListener("click", e => {
    const el = alvoGo(e); if (!el || e.defaultPrevented) return;
    if (String(window.getSelection() || "").trim()) return; // está copiando um texto da linha
    if (e.ctrlKey || e.metaKey) { window.open(el.dataset.go, "_blank", "noopener"); return; }
    go(el.dataset.go);
  });
  document.addEventListener("keydown", e => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const el = e.target.closest && e.target.closest("[data-go^='#/']");
    if (el && el === e.target && !el.onclick && !/^(A|BUTTON)$/.test(el.tagName)) { e.preventDefault(); go(el.dataset.go); }
  });
  const daTeclado = () => $$("#main [data-go^='#/']:not([tabindex]):not(a):not(button)").forEach(el => { el.tabIndex = 0; if (el.tagName !== "TR") el.setAttribute("role", "link"); });
  // Contadores do menu: cada tela registra o seu; rodam depois que a primeira tela aparece, sem atrasar a abertura.
  const aoAbrir = [];
  const registrarAlerta = fn => { aoAbrir.push(fn); };
  const refresh = async () => { await load(); await render(); };

  async function start() {
    $("#menuBtn").onclick = () => $("#side").classList.toggle("open");
    $("#fundoMenu").onclick = () => $("#side").classList.remove("open");
    window.addEventListener("hashchange", aoMudarEndereco);
    window.addEventListener("beforeunload", e => { if (porSalvar() || janelaPorSalvar()) { e.preventDefault(); e.returnValue = ""; } });
    // PDF solto fora do quadro de envio: o navegador abriria o arquivo no lugar do site e a fila se perderia.
    for (const ev of ["dragover", "drop"]) window.addEventListener(ev, e => { if (!e.defaultPrevented && e.dataTransfer && [...e.dataTransfer.types].includes("Files")) { e.preventDefault(); if (ev === "drop") toast("Solte o arquivo dentro do quadro de envio.", "bad"); } });
    // Falha que nenhuma tela tratou: avisa em vez de parecer que o botão não fez nada.
    window.addEventListener("unhandledrejection", e => { const m = e.reason && e.reason.message; if (m) toast(`Não deu certo: ${m}`, "bad"); });
    new MutationObserver(daTeclado).observe($("#main"), { subtree: true, childList: true });
    new MutationObserver(somarAlertas).observe($("#sub"), { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden"] });
    try { await load(); } catch (e) { $("#main").innerHTML = `<div class="note bad">Não consegui abrir a base (${esc(e.message)}). Confira a internet e recarregue a página.</div>`; fecharAbertura(); return; }
    await render();
    fecharAbertura();
    for (const fn of aoAbrir) try { await fn(); } catch (e) { console.error("Contador do menu:", e.message); }
  }
  // Tela de abertura (logo) some quando a primeira tela fica pronta.
  function fecharAbertura() {
    const a = $("#abertura"); if (!a) return;
    a.classList.add("saindo");
    setTimeout(() => a.remove(), 400);
  }

  window.P3 = {
    state, api, save, del, load, refresh, render, go, register, start, vez, guardar, desviar, idDoLink, registrarAlerta, rota, ver, lk, hoje, num: N,
    fmt, esc, $, $$, kpi, badge, opts, mesSelect, statusBadge, STATUS, modal, confirmar, formData, toast, chart,
    db, nomeUsina, nomeCliente, nomeDono, ucNum, ucLabel, usinasDaUc, competencias, mesAtual, mesPadrao, calcMes, ultimosMeses, M
  };
})();

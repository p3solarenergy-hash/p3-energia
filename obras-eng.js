// Engenharia: obras em andamento e demandas entre o comercial (Eduardo, Rafael) e a engenharia (Alan).
// Usado na gestão (rota #/engenharia) e na página engenharia.html (login de engenharia).
// Tudo passa pelas funções eng_* do banco: a engenharia não vê venda, custo, margem nem lançamentos.
// Regra das demandas: quem recebe marca "em andamento" e "entregue"; quem pediu ou qualquer administrador aceita (conclui) ou reabre.
(function () {
  "use strict";
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const data = iso => iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—";
  const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const COMERCIAL = ["Eduardo", "Rafael"];
  const FASES = [["projeto", "Projeto"], ["concessionaria", "Concessionária (Copel)"], ["compras", "Compras e materiais"], ["execucao", "Execução"], ["comissionamento", "Comissionamento"], ["entregue", "Entregue"]];
  const nomeFase = f => (FASES.find(x => x[0] === f) || [f, f || "Sem fase"])[1];
  const SIT = { aberta: ["Aberta", "eg-b"], andamento: ["Em andamento", "eg-b info"], entregue: ["Entregue · aguardando aceite", "eg-b warn"], concluida: ["Concluída", "eg-b ok"] };
  const PRIO = { alta: "Alta", media: "Média", baixa: "Baixa" };
  const num = v => (Number(v) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 });
  const link = u => /^https?:\/\//i.test(u || "") ? esc(u) : ""; // só abre endereço de internet
  const atrasada = d => d.status !== "concluida" && d.status !== "entregue" && d.prazo && d.prazo < hoje();

  const CSS = `
  .eg,.eg-modal{--eg-v:var(--brand,#53663a);--eg-v2:var(--brand-2,#53663a);--eg-l:var(--line,#dde4d6);--eg-m:var(--muted,#66735f);--eg-bad:var(--bad,#b3261e);--eg-warn:var(--warn,#a86a00);--eg-ok:var(--ok,#2c7a43);--eg-info:var(--info,#2f6fa8);--eg-p:var(--panel,#fff);--eg-p2:var(--panel-2,#f4f6f1);--eg-t:var(--ink,#1d261c);--eg-t2:var(--ink-2,#3c4a37);color:var(--eg-t)}
  .eg h2{font-size:17px;margin:0 0 4px}.eg .eg-sub{color:var(--eg-m);font-size:13px;margin:0 0 12px}
  .eg-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin:0 0 16px}
  .eg-kpi{background:var(--eg-p);border:1px solid var(--eg-l);border-radius:12px;padding:10px 12px}.eg-kpi small{display:block;color:var(--eg-m);font-size:13px;font-weight:500}.eg-kpi b{font-size:22px;color:var(--eg-t)}
  .eg-kpi.bad b{color:var(--eg-bad)}.eg-kpi.warn b{color:var(--eg-warn)}
  .eg-bar{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 12px}
  .eg-btn{background:var(--eg-v);color:#fff;border:0;border-radius:8px;padding:8px 12px;font:inherit;font-size:13.5px;font-weight:600;cursor:pointer}
  .eg-btn.sec{background:var(--eg-p);color:var(--eg-t);border:1px solid var(--eg-l)}.eg-btn.sm{padding:5px 9px;font-size:12.5px}.eg-btn:disabled{opacity:.5}
  .eg-cols{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:22px}
  .eg-col{background:var(--eg-p2);border:1px solid var(--eg-l);border-radius:12px;padding:10px;min-height:80px}
  .eg-col>header{display:flex;align-items:baseline;gap:8px;margin:2px 2px 10px}.eg-col>header b{font-size:14.5px;color:var(--eg-t)}.eg-col>header small{color:var(--eg-m)}
  .eg-card{background:var(--eg-p);border:1px solid var(--eg-l);border-left:4px solid var(--eg-info);border-radius:10px;padding:10px 12px;margin-bottom:8px}
  .eg-card.late{border-left-color:var(--eg-bad)}.eg-card.entregue{border-left-color:var(--eg-warn)}.eg-card.concluida{border-left-color:var(--eg-ok);opacity:.75}
  .eg-card .t{font-weight:600}.eg-card .o{font-size:12px;color:var(--eg-v2);font-weight:600}
  .eg-card .m{font-size:12.5px;color:var(--eg-m);margin-top:4px}.eg-card .d{font-size:13px;margin-top:4px;white-space:pre-wrap}
  .eg-card .r{font-size:13px;margin-top:6px;background:var(--eg-p2);border-radius:8px;padding:6px 8px;white-space:pre-wrap}
  .eg-card .a{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}
  .eg-b{display:inline-block;font-size:11.5px;font-weight:600;border-radius:999px;padding:2px 8px;background:var(--line-2,#eef1ea);color:var(--eg-t2)}
  .eg-b.info{background:var(--info-bg,#e4eef8);color:var(--eg-info)}.eg-b.warn{background:var(--warn-bg,#fbf0dc);color:var(--eg-warn)}.eg-b.ok{background:var(--ok-bg,#e3f2e7);color:var(--eg-ok)}.eg-b.bad{background:var(--bad-bg,#fbe5e3);color:var(--eg-bad)}
  .eg-obras{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:12px}
  .eg-obra{background:var(--eg-p);border:1px solid var(--eg-l);border-radius:12px;padding:12px 14px;display:flex;flex-direction:column;gap:6px}
  .eg-obra.foco{border-color:var(--eg-v);box-shadow:0 0 0 2px var(--eg-v)}.eg a.eg-btn{text-decoration:none;display:inline-block}.eg .eg-lk{color:inherit;text-decoration:none}.eg .eg-lk:hover{text-decoration:underline}
  .eg-obra h3{margin:0;font-size:15.5px}.eg-obra .c{font-size:12.5px;color:var(--eg-m)}
  .eg-obra .cp{font-size:12.5px;background:var(--eg-p2);border-radius:8px;padding:6px 8px}
  .eg-obra .a{display:flex;gap:6px;flex-wrap:wrap;margin-top:auto;padding-top:4px}
  .eg-obra select{font:inherit;font-size:13px;padding:4px 6px;border:1px solid var(--eg-l);border-radius:6px;background:var(--eg-p);color:var(--eg-t)}
  .eg-prog{height:6px;background:var(--line-2,#eef1ea);border-radius:99px;overflow:hidden}.eg-prog i{display:block;height:100%;background:var(--eg-v)}
  .eg-vazio{color:var(--eg-m);font-size:13px;padding:8px}
  .eg-modal{position:fixed;inset:0;background:rgba(20,28,18,.5);display:grid;place-items:center;padding:16px;z-index:1000}
  .eg-modal form{background:var(--eg-p);border-radius:14px;padding:20px;width:min(460px,100%);max-height:92vh;overflow:auto}
  .eg-modal h3{margin:0 0 12px;font-size:17px}.eg-modal label{display:block;font-size:12.5px;color:var(--eg-m);font-weight:600;margin-bottom:10px}
  .eg-modal input,.eg-modal select,.eg-modal textarea{display:block;width:100%;margin-top:4px;padding:9px;border:1px solid var(--eg-l);border-radius:8px;font:inherit;font-size:15px;color:var(--eg-t);background:var(--eg-p);box-sizing:border-box}
  .eg-modal textarea{min-height:80px}.eg-modal .eg-err{color:var(--eg-bad);font-size:13px;min-height:1em}.eg-modal .eg-acts{display:flex;gap:8px;justify-content:flex-end;margin-top:8px}
  @media (max-width:760px){.eg-cols{grid-template-columns:1fr}}`;

  // opcoes.obra: obra que abre em destaque. opcoes.abrirObra(id): endereço da ficha da obra; só a gestão passa isto,
  // porque a ficha tem valores e o login da engenharia não pode vê-la.
  function montar(raiz, sb, aoErro, opcoes = {}) {
    if (!document.getElementById("eg-css")) { const s = document.createElement("style"); s.id = "eg-css"; s.textContent = CSS; document.head.appendChild(s); }
    const ui = { obra: opcoes.obra || "", concluidas: false };
    let P = null, foco = opcoes.obra || "";
    const nomeObra = (id, nome) => opcoes.abrirObra && id ? `<a class="eg-lk" href="${esc(opcoes.abrirObra(id))}" title="Abrir a obra">${esc(nome)}</a>` : esc(nome);
    const rpc = async (fn, args) => { const r = await sb.rpc(fn, args || {}); if (r.error) throw new Error(r.error.message); return r.data; };
    const falha = e => (aoErro ? aoErro(e.message) : alert(e.message));

    async function carregar() {
      // Depois de salvar, a tela antiga fica até a nova chegar (a página não pula para o começo).
      if (!P) raiz.innerHTML = `<p class="eg-vazio">Carregando as obras…</p>`;
      try { P = await rpc("eng_painel"); }
      catch (e) {
        if (P) return falha(e);
        raiz.innerHTML = `<p class="eg-vazio">Não consegui abrir: ${esc(e.message)} <button class="eg-btn sm sec" type="button">Tentar de novo</button></p>`;
        raiz.querySelector("button").onclick = carregar; return;
      }
      const some = foco && !P.obras.some(o => o.id === foco);
      if (some) ui.obra = "";
      desenhar();
      if (some) { raiz.querySelector(".eg").insertAdjacentHTML("afterbegin", `<p class="eg-col" style="min-height:0;margin:0 0 12px">Esta obra não está em estudo, orçamento ou andamento, por isso não aparece aqui.${opcoes.abrirObra ? ` <a href="${esc(opcoes.abrirObra(foco))}">Abrir a obra</a>` : ""}</p>`); foco = ""; }
      else if (foco) { const el = raiz.querySelector(".eg-obra.foco"); foco = ""; if (el) el.scrollIntoView({ block: "center" }); }
    }

    function modal(titulo, corpo, salvar, rotulo) {
      const bg = document.createElement("div");
      bg.className = "eg-modal eg";
      bg.innerHTML = `<form><h3>${esc(titulo)}</h3>${corpo}<div class="eg-err"></div><div class="eg-acts"><button type="button" class="eg-btn sec" data-x>Cancelar</button><button class="eg-btn">${esc(rotulo || "Salvar")}</button></div></form>`;
      let mudou = false;
      const fechar = () => { bg.remove(); document.removeEventListener("keydown", tecla); window.removeEventListener("hashchange", fechar); };
      const tentar = () => { if (!mudou || window.confirm("Fechar sem salvar o que você escreveu?")) fechar(); };
      const tecla = e => { if (e.key === "Escape") tentar(); };
      bg.addEventListener("input", () => { mudou = true; });
      bg.querySelector("[data-x]").onclick = fechar;
      bg.addEventListener("mousedown", e => { if (e.target === bg) tentar(); });
      document.addEventListener("keydown", tecla); window.addEventListener("hashchange", fechar);
      bg.querySelector("form").onsubmit = async e => {
        e.preventDefault();
        const b = bg.querySelector("button:not([data-x])"); b.disabled = true;
        try { await salvar(bg); fechar(); await carregar(); } catch (er) { bg.querySelector(".eg-err").textContent = er.message; } finally { b.disabled = false; }
      };
      document.body.appendChild(bg);
      const f = bg.querySelector("input,select,textarea"); if (f) f.focus();
    }
    const val = (bg, n) => (bg.querySelector(`[name="${n}"]`) || {}).value || "";

    function novaDemanda(obraId) {
      const eu = P.eu;
      const paraOpc = (COMERCIAL.includes(eu) ? ["Alan", ...COMERCIAL.filter(x => x !== eu)] : COMERCIAL);
      const obras = P.obras.map(o => `<option value="${esc(o.id)}"${o.id === obraId ? " selected" : ""}>${esc(o.nome)}</option>`).join("");
      modal("Nova demanda", `
        <label>Obra<select name="obra" required><option value="">Escolha…</option>${obras}</select></label>
        <label>Para quem<select name="para">${paraOpc.map(p => `<option>${esc(p)}</option>`).join("")}</select></label>
        <label>O que precisa<input name="titulo" required maxlength="160" placeholder="Ex.: Diagrama unifilar para a Copel"></label>
        <label>Detalhes<textarea name="descricao" placeholder="Contexto, arquivos, o que está esperando"></textarea></label>
        <label>Prazo<input name="prazo" type="date"></label>
        <label>Prioridade<select name="prioridade"><option value="media">Média</option><option value="alta">Alta</option><option value="baixa">Baixa</option></select></label>`,
        bg => { if (!val(bg, "obra")) throw new Error("Escolha a obra."); return rpc("eng_demanda_criar", { p_obra: val(bg, "obra"), p_para: val(bg, "para"), p_titulo: val(bg, "titulo"), p_descricao: val(bg, "descricao"), p_prazo: val(bg, "prazo"), p_prioridade: val(bg, "prioridade") }); },
        "Enviar demanda");
    }

    function entregar(d) {
      modal("Entregar demanda", `<p class="eg-sub">${esc(d.titulo)}</p>
        <label>O que foi feito<textarea name="resposta" required placeholder="Resumo da entrega">${esc(d.resposta || "")}</textarea></label>
        <label>Link do arquivo (pasta da obra no Drive)<input name="link" type="url" value="${esc(d.entrega_link || "")}" placeholder="https://drive.google.com/…"></label>`,
        bg => rpc("eng_demanda_atualizar", { p_id: d.id, p_status: "entregue", p_resposta: val(bg, "resposta"), p_link: val(bg, "link") }), "Marcar como entregue");
    }

    function reabrir(d) {
      modal("Reabrir demanda", `<p class="eg-sub">${esc(d.titulo)}</p><label>O que ainda falta<textarea name="resposta" required></textarea></label>`,
        bg => rpc("eng_demanda_atualizar", { p_id: d.id, p_status: "aberta", p_resposta: `${d.resposta ? d.resposta + "\n\n" : ""}Reaberta por ${P.eu}: ${val(bg, "resposta")}`, p_link: "" }), "Reabrir");
    }

    function editarObra(o) {
      const c = o.copel || {};
      const campo = (n, r, t) => `<label>${r}<input name="${n}" ${t ? `type="${t}"` : ""} value="${esc(c[n] || "")}"></label>`;
      modal(`Engenharia · ${o.nome}`, `
        <label>Fase<select name="fase">${FASES.some(([k]) => k === o.fase) ? "" : `<option value="" selected>Sem fase</option>`}${FASES.map(([k, l]) => `<option value="${k}"${o.fase === k ? " selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
        <h3 style="font-size:14.5px;margin:6px 0 8px">Copel</h3>
        <label>Processo<select name="processo">${["", "Ligação nova", "Segundo padrão", "Aumento de carga", "Outro"].map(p => `<option${(c.processo || "") === p ? " selected" : ""}>${esc(p)}</option>`).join("")}</select></label>
        ${campo("protocolo", "Protocolo")}${campo("uc", "Unidade consumidora (UC)")}${campo("pedido_em", "Pedido feito em", "date")}${campo("previsao", "Previsão", "date")}
        <label>Situação<select name="situacao">${["", "a pedir", "pedido feito", "aguardando vistoria", "em análise", "reprovado / com pendência", "aprovado", "ligado / energizado"].map(p => `<option${(c.situacao || "") === p ? " selected" : ""}>${esc(p)}</option>`).join("")}</select></label>
        <label>Observações da Copel<textarea name="obs">${esc(c.obs || "")}</textarea></label>
        <label>Observações da engenharia<textarea name="eng_obs">${esc(o.eng_obs || "")}</textarea></label>`,
        bg => {
          const copel = {}; ["processo", "protocolo", "uc", "pedido_em", "previsao", "situacao", "obs"].forEach(k => { const v = val(bg, k).trim(); if (v) copel[k] = v; });
          return rpc("eng_obra_atualizar", { p_id: o.id, p_fase: val(bg, "fase") || null, p_copel: copel, p_obs: val(bg, "eng_obs") });
        });
    }

    function cartao(d) {
      const o = P.obras.find(x => x.id === d.obra_id);
      const eu = P.eu, adm = P.admin;
      const souPara = d.responsavel === eu, souDe = d.solicitante === eu;
      const late = atrasada(d);
      const acoes = [];
      if (d.status === "aberta" && (souPara || adm)) acoes.push(`<button class="eg-btn sm sec" data-ac="andamento" data-id="${esc(d.id)}">Comecei</button>`);
      if ((d.status === "aberta" || d.status === "andamento") && (souPara || adm)) acoes.push(`<button class="eg-btn sm" data-ac="entregar" data-id="${esc(d.id)}">Entregar</button>`);
      if (d.status === "entregue" && (souDe || adm)) acoes.push(`<button class="eg-btn sm" data-ac="aceitar" data-id="${esc(d.id)}">Aceitar entrega</button>`, `<button class="eg-btn sm sec" data-ac="reabrir" data-id="${esc(d.id)}">Reabrir</button>`);
      return `<div class="eg-card ${late ? "late" : ""} ${d.status}">
        <div class="o">${o ? nomeObra(o.id, o.nome) : "Obra"}</div><div class="t">${esc(d.titulo)}</div>
        <div class="m">${esc(d.solicitante || "?")} → ${esc(d.responsavel || "?")} · <span class="${SIT[d.status] ? SIT[d.status][1] : "eg-b"}">${esc(SIT[d.status] ? SIT[d.status][0] : d.status)}</span>
          ${d.prazo ? ` · prazo <b style="${late ? "color:var(--eg-bad)" : ""}">${esc(data(d.prazo))}${late ? " (atrasada)" : ""}</b>` : ""}${d.prioridade === "alta" ? ` · <span class="eg-b bad">Alta</span>` : ""}</div>
        ${d.descricao ? `<div class="d">${esc(d.descricao)}</div>` : ""}
        ${d.resposta ? `<div class="r"><b>Entrega:</b> ${esc(d.resposta)}${link(d.entrega_link) ? `<br><a href="${link(d.entrega_link)}" target="_blank" rel="noopener">Abrir arquivo</a>` : ""}</div>` : ""}
        ${acoes.length ? `<div class="a">${acoes.join("")}</div>` : ""}</div>`;
    }

    function desenhar() {
      const todas = P.demandas.filter(d => !ui.obra || d.obra_id === ui.obra);
      const vis = todas.filter(d => ui.concluidas || d.status !== "concluida");
      const ordem = (a, b) => (atrasada(b) - atrasada(a)) || String(a.prazo || "9999").localeCompare(String(b.prazo || "9999"));
      const paraEng = vis.filter(d => d.responsavel === "Alan").sort(ordem);
      const paraCom = vis.filter(d => d.responsavel !== "Alan").sort(ordem);
      const abertas = P.demandas.filter(d => d.status !== "concluida");
      const andamento = P.obras.filter(o => o.status === "andamento");
      const minhas = abertas.filter(d => d.responsavel === P.eu && d.status !== "entregue").length;
      const aceite = abertas.filter(d => d.status === "entregue" && (P.admin || d.solicitante === P.eu)).length;
      const coluna = (titulo, sub, lista) => `<div class="eg-col"><header><b>${titulo}</b><small>${sub}</small></header>${lista.length ? lista.map(cartao).join("") : `<p class="eg-vazio">Nada aqui.</p>`}</div>`;
      raiz.innerHTML = `<div class="eg">
        <div class="eg-kpis">
          <div class="eg-kpi"><small>Obras em andamento</small><b>${andamento.length}</b></div>
          <div class="eg-kpi"><small>Demandas abertas</small><b>${abertas.length}</b></div>
          <div class="eg-kpi ${abertas.some(atrasada) ? "bad" : ""}"><small>Atrasadas</small><b>${abertas.filter(atrasada).length}</b></div>
          <div class="eg-kpi"><small>Comigo (${esc(P.eu)})</small><b>${minhas}</b></div>
          <div class="eg-kpi ${aceite ? "warn" : ""}"><small>Para eu aceitar</small><b>${aceite}</b></div>
        </div>
        <h2>Demandas</h2><p class="eg-sub">Quem recebe marca "Comecei" e "Entregar". Quem pediu, ou qualquer administrador, aceita a entrega ou reabre.</p>
        <div class="eg-bar"><button class="eg-btn" data-nova>+ Nova demanda</button>
          <select id="egObra" aria-label="Filtrar por obra" class="eg-btn sec"><option value="">Todas as obras</option>${P.obras.map(o => `<option value="${esc(o.id)}"${ui.obra === o.id ? " selected" : ""}>${esc(o.nome)}</option>`).join("")}</select>
          <label style="font-size:13px"><input type="checkbox" id="egConc" ${ui.concluidas ? "checked" : ""}> mostrar concluídas</label></div>
        <div class="eg-cols">${coluna("Comercial → Engenharia", "pedidos para o Alan", paraEng)}${coluna("Engenharia → Comercial", "pedidos para Eduardo e Rafael", paraCom)}</div>
        <h2>Obras</h2><p class="eg-sub">Em andamento, em orçamento e em estudo. A pasta do Drive é onde os Claudes leem e registram o Estado da Obra.</p>
        <div class="eg-obras">${P.obras.map(o => {
          const c = o.copel || {}, ab = abertas.filter(d => d.obra_id === o.id), u = o.uby || {};
          const equip = [o.carregadores_dc ? `${o.carregadores_dc} DC` : "", o.carregadores_ac ? `${o.carregadores_ac} AC` : "", o.potencia_kw ? `${num(o.potencia_kw)} kW` : "", o.kwp ? `${num(o.kwp)} kWp` : ""].filter(Boolean).join(" · ");
          return `<div class="eg-obra${opcoes.obra && opcoes.obra === o.id ? " foco" : ""}">
            <h3>${nomeObra(o.id, o.nome)}</h3><div class="c">${esc([o.tipo, equip].filter(Boolean).join(" · "))}<br>${esc(o.cidade || "")}</div>
            <div><span class="eg-b ${o.fase === "entregue" ? "ok" : "info"}">${esc(nomeFase(o.fase))}</span> ${o.status === "orcamento" ? `<span class="eg-b">orçamento</span>` : o.status === "estudo" ? `<span class="eg-b">estudo</span>` : ""} ${ab.length ? `<span class="eg-b ${ab.some(atrasada) ? "bad" : "warn"}">${ab.length} demanda${ab.length > 1 ? "s" : ""}</span>` : ""}</div>
            ${u.progresso != null ? `<div class="c">Checklist na Uby: ${esc(u.progresso)}%${u.entrega ? ` · entrega ${esc(data(u.entrega))}` : ""}</div><div class="eg-prog"><i style="width:${Math.min(100, Number(u.progresso) || 0)}%"></i></div>` : ""}
            ${Object.keys(c).length ? `<div class="cp"><b>Copel${c.processo ? " · " + esc(c.processo) : ""}</b>${c.situacao ? ` — ${esc(c.situacao)}` : ""}${c.protocolo ? `<br>Protocolo ${esc(c.protocolo)}` : ""}${c.pedido_em ? ` · pedido ${esc(data(c.pedido_em))}` : ""}${c.previsao ? ` · previsão ${esc(data(c.previsao))}` : ""}${c.obs ? `<br>${esc(c.obs)}` : ""}</div>` : `<div class="c">Copel: nada registrado</div>`}
            ${o.eng_obs ? `<div class="c">${esc(o.eng_obs)}</div>` : ""}
            <div class="a">${link(o.drive_url) ? `<a class="eg-btn sm sec" href="${link(o.drive_url)}" target="_blank" rel="noopener">Pasta no Drive</a>` : ""}
              <button class="eg-btn sm sec" data-obra="${esc(o.id)}">Fase e Copel</button><button class="eg-btn sm" data-nova-obra="${esc(o.id)}">+ Demanda</button></div></div>`;
        }).join("") || `<p class="eg-vazio">Nenhuma obra em andamento.</p>`}</div></div>`;

      raiz.querySelector("[data-nova]").onclick = () => novaDemanda(ui.obra);
      raiz.querySelector("#egObra").onchange = e => { ui.obra = e.target.value; desenhar(); };
      raiz.querySelector("#egConc").onchange = e => { ui.concluidas = e.target.checked; desenhar(); };
      raiz.querySelectorAll("[data-nova-obra]").forEach(b => b.onclick = () => novaDemanda(b.dataset.novaObra));
      raiz.querySelectorAll("[data-obra]").forEach(b => b.onclick = () => editarObra(P.obras.find(o => o.id === b.dataset.obra)));
      raiz.querySelectorAll("[data-ac]").forEach(b => b.onclick = async () => {
        const d = P.demandas.find(x => x.id === b.dataset.id);
        if (b.dataset.ac === "entregar") return entregar(d);
        if (b.dataset.ac === "reabrir") return reabrir(d);
        b.disabled = true;
        try { await rpc("eng_demanda_atualizar", { p_id: d.id, p_status: b.dataset.ac === "aceitar" ? "concluida" : "andamento", p_resposta: "", p_link: "" }); await carregar(); }
        catch (e) { b.disabled = false; falha(e); }
      });
    }

    carregar();
    return { recarregar: carregar };
  }

  window.P3_ENG = { montar };

  // Dentro da gestão da P3: tela #/engenharia.
  if (window.P3 && window.P3.register) {
    let sb = null;
    window.P3.register("engenharia", {
      render(main, params) {
        sb = sb || window.P3_SB || window.supabase.createClient(window.P3_CONFIG.url, window.P3_CONFIG.chave);
        main.innerHTML = `<div class="head"><div><p class="kicker">Obras</p><h1>Engenharia</h1><p>Demandas entre o comercial e a engenharia (Alan), fase e Copel de cada obra. O Alan vê esta mesma tela, sem valores.</p></div></div><div id="egRaiz"></div>`;
        montar(main.querySelector("#egRaiz"), sb, m => window.P3.toast(m, "bad"), { obra: (params && params[0]) || "", abrirObra: id => window.P3.rota("obras", id) });
      }
    });
  }
})();

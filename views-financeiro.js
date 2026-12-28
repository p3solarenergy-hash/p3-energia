/* Financeiro: o que vence, custos do mês, custos fixos e acerto com os donos. */
(function () {
  "use strict";
  const { api, fmt, esc, $, $$, kpi, badge, opts, modal, confirmar, formData, toast, db, M } = P3;
  const F = window.P3_FINANCEIRO;
  // Aba, mês e usina moram no endereço (#/financeiro/custos/2026-12/<usina>): link direto e Voltar funcionam.
  // "f" é o filtro rápido de quem clicou num número da tela; some ao mudar de endereço.
  const ui = { aba: "visao", comp: "", usina: "", f: "", ende: "" };
  const ABAS = [["visao", "Visão geral"], ["custos", "Custos do mês"], ["acerto", "Acerto com donos"], ["fixos", "Custos fixos"]];
  const hoje = () => (db().hoje || P3.hoje()).slice(0, 10);
  const PAGA = { p3: "P3", dono: "Dono", cliente: "Cliente" };
  const REEMB = { nao: "Sem reembolso", dono: "Dono reembolsa", cliente: "Cliente reembolsa" };
  const catOpts = Object.entries(F.CATEGORIAS);
  const usinaOpts = () => db().usinas.map(u => [u.id, u.nome]);
  const compacto = v => { const x = Number(v) || 0; return x >= 1000 ? `R$ ${fmt.num(x / 1000, 1)} mil` : `R$ ${fmt.num(x)}`; };

  const rotaDe = (aba, comp, usina) => aba === "visao" ? "#/financeiro/visao" : P3.rota("financeiro", aba, comp, usina);
  const irPara = mudar => P3.go(rotaDe(mudar.aba ?? ui.aba, mudar.comp ?? ui.comp, mudar.usina ?? ui.usina));

  function render(main, params) {
    const [aba, comp, usina] = params || [];
    ui.aba = ABAS.some(([k]) => k === aba) ? aba : "visao";
    if (ui.aba !== "visao") { ui.comp = /^\d{4}-(0[1-9]|1[0-2])$/.test(comp || "") ? comp : P3.mesAtual(); ui.usina = db().by.usinas.has(usina) ? usina : ""; }
    if (!ui.comp) ui.comp = P3.mesAtual();
    if (ui.ende !== location.hash) { ui.ende = location.hash; ui.f = ""; }
    main.innerHTML = `
      <div class="head"><div><p class="kicker">Contas e acertos</p><h1>Financeiro das usinas</h1><p>O que a P3 tem a pagar pelas usinas, quem paga cada custo, o que precisa ser reembolsado e o acerto com cada dono. As contas da própria empresa ficam em ${P3.lk("#/financeiro-p3", "Empresa P3")}.</p></div>
        <div class="actions"><button class="btn" id="novoParc">+ Serviço parcelado</button><button class="btn primary" id="novoCusto">+ Novo custo</button></div></div>
      <div class="tabs">${ABAS.map(([k, l]) => `<button data-aba="${k}" class="${ui.aba === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <div id="finAba"></div>`;
    $$(".tabs button", main).forEach(b => b.onclick = () => irPara({ aba: b.dataset.aba }));
    $("#novoCusto").onclick = () => editarCusto(null);
    $("#novoParc").onclick = async () => { if (await P3.servicoParcelado({ usina_id: ui.usina })) await P3.refresh(); };
    ({ visao, custos, acerto, fixos })[ui.aba]($("#finAba", main));
  }

  // Número que filtra a lista da própria tela (clicar de novo, ou em "Limpar", tira o filtro).
  const kpiFiltro = (rot, v, sub, cls, f) => kpi(rot, v, sub, cls, location.hash || "#/financeiro").replace("<a ", `<a role="button" data-f="${esc(f)}" aria-pressed="${ui.f === f}" `);
  const limpar = () => ui.f ? ` <button class="btn ghost sm" data-f="${esc(ui.f)}">Limpar filtro</button>` : "";
  function ligarFiltros(el, redesenhar) {
    $$("[data-f]", el).forEach(b => {
      b.onclick = e => {
        e.preventDefault(); ui.f = ui.f === b.dataset.f ? "" : b.dataset.f; redesenhar();
        const l = $("#finLista"); if (l && ui.f) l.scrollIntoView({ block: "start", behavior: "smooth" });
      };
      if (!/^(A|BUTTON)$/.test(b.tagName)) { b.tabIndex = 0; b.setAttribute("role", "button"); b.onkeydown = e => { if (e.key === "Enter" || e.key === " ") b.onclick(e); }; }
    });
  }

  // Usina e mês: os mesmos seletores em Custos, Acerto e Custos fixos.
  function filtros(comMes, extra) {
    const atual = P3.mesAtual(), meses = [M.addMonths(atual, -24), M.addMonths(atual, 3), ui.comp].sort();
    return `<div class="inline" style="margin-bottom:12px;align-items:flex-end">
        ${comMes ? `<label class="f">Mês${P3.mesSelect("finComp", ui.comp, M.monthRange(meses[0], meses[2]).reverse())}</label>` : ""}
        <label class="f">Usina<select id="finUsina">${opts(usinaOpts(), ui.usina, "Todas")}</select></label>${extra || ""}</div>`;
  }
  function ligarSeletores() {
    if ($("#finComp")) $("#finComp").onchange = e => irPara({ comp: e.target.value });
    $("#finUsina").onchange = e => irPara({ usina: e.target.value });
  }

  // ───────── Visão geral ─────────
  // Lista de baixo conforme o número clicado em cima: "atrasado", "semana", "semdata", "reembolso", "cat:x", "dia:x" ou "de:ate".
  function listaDaVisao(v) {
    const [tipo, a, b] = ui.f.split(":"), L = v.proximos, fimSemana = v.calendario.find(d => d.semana === 0).dia;
    const abertos = () => db().custos.filter(c => F.emAberto(c) && !c.vencimento);
    return ({
      atrasado: () => ["Contas em atraso", L.filter(c => c.vencimento < hoje())],
      semana: () => ["Vencem até domingo", L.filter(c => c.vencimento >= hoje() && c.vencimento <= fimSemana)],
      prazo: () => ["Vencem nos próximos 30 dias", L.filter(c => c.vencimento >= hoje())],
      semdata: () => ["Contas sem vencimento", abertos()],
      reembolso: () => ["Reembolsos a receber", db().custos.filter(F.reembolsoPendente).sort((x, y) => x.competencia.localeCompare(y.competencia))],
      cat: () => [`${F.CATEGORIAS[a] || a} · próximos 30 dias`, L.filter(c => c.vencimento >= hoje() && (c.categoria || "outro") === a)],
      dia: () => [`Vencem em ${fmt.data(a)}`, L.filter(c => c.vencimento === a)],
      de: () => [`Vencem de ${fmt.data(a)} a ${fmt.data(b)}`, L.filter(c => c.vencimento >= a && c.vencimento <= b)]
    }[tipo] || (() => ["Próximas contas", L]))();
  }
  // Total único: contas da empresa + custos das usinas. A parte da empresa vem de outra tabela, então entra um instante depois.
  async function totalGeral() {
    const ainda = P3.vez();
    let t; try { t = (await window.P3_FINANCAS.proximos(30)).total; } catch (_) { t = null; }
    const el = $("#finTotal"); if (!ainda() || !el) return;
    el.innerHTML = t ? window.P3_FINANCAS.kpi(t, "#/financeiro-p3") : kpi("A pagar nos próximos 30 dias (empresa + usinas)", "—", "não consegui ler as contas da empresa", "lead", "#/financeiro-p3");
  }

  function visao(el) {
    const v = F.visao(db().custos, hoje(), 30, db().custosFixos);
    const prev = F.previsao(db(), P3.mesAtual(), 6);
    const max = Math.max(1, ...v.calendario.map(d => d.valor));
    const maxSem = Math.max(1, ...v.semanas.map(s => s.valor));
    const brancos = (v.calendario[0].semana + 6) % 7;
    const celula = d => {
      const forca = Math.round(18 + d.valor / max * 72), dica = `${fmt.data(d.dia)}${d.valor ? `: ${fmt.brl(d.valor)}` : ""}`;
      const cls = `d ${d.valor ? "tem" : ""} ${d.valor && forca > 55 ? "forte" : ""} ${d.dia === hoje() ? "hoje" : ""}`, n = Number(d.dia.slice(8));
      return d.valor ? `<button type="button" class="${cls}" data-f="dia:${d.dia}" style="--forca:${forca}%" title="${esc(dica)}">${n}<b>${esc(compacto(d.valor))}</b></button>`
        : `<div class="${cls}" style="cursor:default" title="${esc(dica)}">${n}</div>`;
    };
    const maxCat = Math.max(1, ...v.categorias.map(c => c.valor));
    const [titulo, lista] = listaDaVisao(v);
    const totalAntes = $("#finTotal");
    el.innerHTML = `
      ${v.qtdSemData ? `<div class="note warn" style="margin-bottom:12px">${v.qtdSemData} custo(s) sem vencimento (${fmt.brl(v.semData)}) não aparecem no calendário. <button class="btn sm" data-f="semdata">Ver quais</button></div>` : ""}
      <div style="margin-bottom:12px" id="finTotal">${totalAntes ? totalAntes.innerHTML : kpi("A pagar nos próximos 30 dias (empresa + usinas)", "…", "somando as contas da empresa", "lead", "#/financeiro-p3")}</div>
      <div class="kpis">
        ${kpiFiltro("Usinas · a vencer em 30 dias", fmt.brl(v.aPagar), `${v.qtdAPagar} conta(s) que a P3 paga`, "", "prazo")}
        ${kpiFiltro("Vence esta semana", fmt.brl(v.semana), "até domingo", "", "semana")}
        ${kpiFiltro("Em atraso", fmt.brl(v.atrasado), v.qtdAtrasado ? `<span style="color:var(--bad)">${v.qtdAtrasado} conta(s) vencida(s)</span>` : "nada vencido", "", "atrasado")}
        ${kpiFiltro("A receber de volta", fmt.brl(v.aReceber), `${v.qtdAReceber} reembolso(s) pendente(s)`, "", "reembolso")}
      </div>
      <div class="section grid2">
        <div class="card"><h2>Calendário de vencimentos</h2><p class="sub">Próximos 30 dias · quanto mais escuro, mais sai do caixa da P3 · clique num dia para ver as contas</p>
          <div class="cal cal-dias">${["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map(d => `<div class="wd">${d}</div>`).join("")}${'<div class="d vazio" style="cursor:default"></div>'.repeat(brancos)}${v.calendario.map(celula).join("")}</div></div>
        <div class="stack">
          <div class="card"><h2>Saídas por semana</h2><p class="sub">Contas que a P3 paga, em aberto</p>
            <div class="chart">${v.semanas.map(s => `<div class="col" style="flex-direction:column;align-items:stretch;justify-content:flex-end${s.valor ? `;cursor:pointer" data-f="de:${s.de}:${s.ate}` : ""}" title="${esc(fmt.data(s.de))} a ${esc(fmt.data(s.ate))}: ${esc(fmt.brl(s.valor))}"><small class="muted" style="text-align:center;font-size:11px">${s.valor ? esc(compacto(s.valor)) : ""}</small><i class="a" style="flex:none;height:${Math.max(1, s.valor / maxSem * 115)}px"></i></div>`).join("")}</div>
            <div class="chart-l">${v.semanas.map(s => `<span>${esc(s.de.slice(8))}/${esc(s.de.slice(5, 7))}</span>`).join("")}</div></div>
          <div class="card"><h2>Por categoria</h2><p class="sub">Próximos 30 dias</p>
            ${v.categorias.map(c => `<div data-f="cat:${esc(c.categoria)}" style="cursor:pointer"><div class="linha-cat"><span class="lk">${esc(F.CATEGORIAS[c.categoria] || c.categoria)}</span><b>${fmt.brl(c.valor)}</b></div><div class="barra"><i style="width:${c.valor / maxCat * 100}%"></i></div></div>`).join("") || `<p class="muted" style="margin:0">Nenhuma conta em aberto.</p>`}</div>
        </div>
      </div>
      <div class="section" id="finLista" style="scroll-margin-top:110px"><div class="section-head"><div><h2>${esc(titulo)}</h2><p>${ui.f ? `${lista.length} conta(s) · ${fmt.brl(lista.reduce((s, c) => s + (Number(c.valor) || 0), 0))}` : "Atrasadas primeiro, depois por vencimento. As marcadas como previstas vêm dos custos fixos e ainda não foram lançadas."}</p></div>${limpar()}</div>
        ${tabelaCustos(lista, ui.f ? "Nada aqui." : "Nenhuma conta da P3 em aberto. Lance os custos em Custos do mês.")}</div>
      <div class="section"><div class="section-head"><div><h2>Previsão dos próximos 6 meses</h2><p>Arrendamento e gestão pelo cadastro das usinas; custos lançados mais os previstos pelos custos fixos. Clique no mês para ver os custos dele.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Mês</th><th class="n">Arrendamento contratado</th><th class="n">Gestão P3</th><th class="n">Custos da P3</th><th class="n">Custos dos donos</th><th class="n">Sai do caixa da P3</th><th class="n">Resultado P3</th></tr></thead><tbody>
        ${prev.map(p => `<tr class="clickable" data-go="${esc(rotaDe("custos", p.competencia))}"><td><b>${P3.lk(rotaDe("custos", p.competencia), fmt.mesLongo(p.competencia))}</b>${p.previsto ? `<small>${fmt.brl(p.previsto)} previsto</small>` : ""}</td><td class="n">${fmt.brl(p.arrendamento)}</td><td class="n">${fmt.brl(p.gestao)}</td><td class="n">${fmt.brl(p.custoP3)}</td><td class="n">${fmt.brl(p.custoDono)}</td><td class="n">${fmt.brl(p.saiCaixaP3)}<small>o que a P3 paga, com reembolso ou não</small></td><td class="n"><b class="${p.resultadoP3 < 0 ? "neg" : "pos"}">${fmt.brl(p.resultadoP3)}</b></td></tr>`).join("")}
        </tbody></table></div></div>`;
    ligarTabela(el);
    ligarFiltros(el, () => visao(el));
    if (!totalAntes) totalGeral();
  }

  // ───────── Custos do mês ─────────
  function custos(el) {
    const D = db();
    const doMes = D.custos.concat(F.previstos(D.custosFixos, D.custos, ui.comp, 1)).filter(c => c.competencia === ui.comp && (!ui.usina || c.usina_id === ui.usina)).sort((a, b) => String(a.vencimento || "9").localeCompare(String(b.vencimento || "9")));
    const faltam = F.gerarDoMes(D.custosFixos, D.custos, ui.comp).length;
    const S = f => doMes.filter(f).reduce((s, c) => s + (Number(c.valor) || 0), 0);
    // Parcela de serviço da P3 não é conta dela: é dinheiro que o dono devolve no repasse.
    const daP3 = c => (c.pago_por || "p3") === "p3" && !F.parcelaDeServico(c);
    const GRUPOS = {
      p3pago: ["Por conta da P3 · pago", c => daP3(c) && c.status === "pago"], p3aberto: ["Por conta da P3 · a pagar", c => daP3(c) && c.status !== "pago"],
      dono: ["O dono paga direto", c => c.pago_por === "dono"], cliente: ["O cliente paga direto", c => c.pago_por === "cliente"], parcela: ["Serviço parcelado a receber", c => F.parcelaDeServico(c) && F.reembolsoPendente(c)]
    };
    const g = GRUPOS[ui.f], lista = g ? doMes.filter(g[1]) : doMes, previsto = S(c => daP3(c) && c.previsto);
    const sub = { p3pago: "já saiu do caixa", p3aberto: previsto ? `${fmt.brl(previsto)} ainda não lançado` : "falta pagar", dono: "não passa pela P3", cliente: "não passa pela P3", parcela: "o dono devolve no repasse" };
    el.innerHTML = `
      ${filtros(true, faltam ? `<button class="btn lime" id="gerar">Lançar ${faltam} custo(s) fixo(s) deste mês</button>` : "")}
      <div class="kpis" style="margin-bottom:12px">${Object.entries(GRUPOS).filter(([k, x]) => k !== "parcela" || S(x[1])).map(([k, x]) => kpiFiltro(x[0], fmt.brl(S(x[1])), sub[k], "", k)).join("")}</div>
      <div id="finLista" style="scroll-margin-top:110px">${g ? `<div class="section-head"><div><h2>${esc(g[0])}</h2><p>${lista.length} custo(s) · ${fmt.brl(S(g[1]))}</p></div>${limpar()}</div>` : ""}
      ${tabelaCustos(lista, g ? "Nada aqui neste mês." : "Nenhum custo neste mês.")}</div>
      <p style="margin:12px 0 0">${P3.lk(P3.rota("fechar", ui.comp), `Ver o Fechamento de ${fmt.mesLongo(ui.comp)}`)}</p>`;
    ligarSeletores();
    ligarFiltros(el, () => custos(el));
    if ($("#gerar")) $("#gerar").onclick = async e => {
      e.target.disabled = true;
      try { const r = await api("custos/gerar", { method: "POST", body: { competencia: ui.comp } }); toast(`${r.criados} custo(s) lançado(s).`, "ok"); await P3.refresh(); } catch (x) { toast(x.message, "bad"); e.target.disabled = false; }
    };
    ligarTabela(el);
  }

  function tabelaCustos(lista, vazio) {
    if (!lista.length) return `<div class="empty">${esc(vazio)}</div>`;
    const atrasado = c => F.emAberto(c) && c.vencimento && c.vencimento < hoje();
    return `<div class="table-wrap"><table><thead><tr><th>Vence</th><th>Custo</th><th>Usina</th><th>Quem paga</th><th>Reembolso</th><th class="n">Valor</th><th>Situação</th><th></th></tr></thead><tbody>
      ${lista.map(c => `<tr>
        <td style="white-space:nowrap">${fmt.data(c.vencimento)}${atrasado(c) ? `<small class="neg">atrasado</small>` : ""}</td>
        <td><b>${esc(c.descricao)}</b><small>${esc(F.CATEGORIAS[c.categoria] || c.categoria || "")}${c.fixo_id ? ` · ${P3.lk(rotaDe("fixos", c.competencia, c.usina_id), "custo fixo")}` : ""}</small></td>
        <td>${c.usina_id ? P3.ver.usina(c.usina_id) : `<span class="muted">P3 geral</span>`}</td>
        <td>${esc(PAGA[c.pago_por] || c.pago_por)}</td>
        <td>${c.reembolso && c.reembolso !== "nao" ? `${esc(REEMB[c.reembolso])}${c.reembolso_status === "recebido" ? `<small class="pos">recebido ${fmt.data(c.reembolsado_em)}</small>` : F.reembolsoPendente(c) ? `<small class="neg">pendente</small>` : `<small>depois de pagar</small>`}` : `<span class="muted">—</span>`}</td>
        <td class="n"><b>${fmt.brl(c.valor)}</b></td>
        <td>${c.previsto ? badge("Previsto", "info") + `<small>custo fixo</small>` : c.status === "pago" ? badge("Pago", "ok") + (c.pago_em ? `<small>${fmt.data(c.pago_em)}</small>` : "") : badge("A pagar", atrasado(c) ? "bad" : "warn")}</td>
        <td class="right" style="white-space:nowrap">${c.previsto ? `<button class="btn sm" data-lancar="${esc(c.id)}">Lançar</button>` : `${c.status !== "pago" ? `<button class="btn sm" data-pagar="${esc(c.id)}">Marcar pago</button>` : ""}${F.reembolsoPendente(c) ? `<button class="btn sm" data-reemb="${esc(c.id)}">Recebi o reembolso</button>` : ""}${c.reembolso_status === "recebido" ? `<button class="btn ghost sm" data-desfaz="${esc(c.id)}" title="Voltar o reembolso para pendente">Desfazer reembolso</button>` : ""}<button class="btn ghost sm" data-edc="${esc(c.id)}">Editar</button>`}</td></tr>`).join("")}
      </tbody></table></div>`;
  }
  function ligarTabela(el) {
    const achar = id => db().custos.find(c => c.id === id);
    const gravar = async (id, dados, msg) => { try { await P3.save("custos", dados, id); toast(msg, "ok"); await P3.refresh(); } catch (e) { toast(e.message, "bad"); } };
    $$("[data-pagar]", el).forEach(b => b.onclick = () => gravar(b.dataset.pagar, { status: "pago", pago_em: hoje() }, "Marcado como pago."));
    $$("[data-reemb]", el).forEach(b => b.onclick = () => gravar(b.dataset.reemb, { reembolso_status: "recebido", reembolsado_em: hoje() }, "Reembolso registrado."));
    $$("[data-desfaz]", el).forEach(b => b.onclick = () => gravar(b.dataset.desfaz, { reembolso_status: "pendente", reembolsado_em: null }, "Reembolso voltou para pendente."));
    $$("[data-edc]", el).forEach(b => b.onclick = () => editarCusto(achar(b.dataset.edc)));
    // Previsto → vira lançamento de verdade, ligado ao custo fixo (não duplica depois).
    $$("[data-lancar]", el).forEach(b => b.onclick = async () => {
      const [, fixo, comp] = b.dataset.lancar.match(/^prev_(.+)_(\d{4}-\d{2})$/) || [];
      const c = F.previstos(db().custosFixos.filter(f => f.id === fixo), db().custos, comp, 1)[0];
      if (!c) return toast("Este custo já foi lançado.", "bad");
      const { id, previsto, ...dados } = c; dados.status = "a_pagar";
      try { await P3.save("custos", dados); toast("Custo lançado.", "ok"); await P3.refresh(); } catch (e) { toast(e.message, "bad"); }
    });
  }

  const camposPagamento = v => `
    <label class="f">Quem paga<select name="pago_por">${opts(Object.entries(PAGA).map(([k, l]) => [k, l === "P3" ? "P3 (eu pago)" : `${l} paga direto`]), v.pago_por || "p3")}</select></label>
    <label class="f">Reembolso à P3<select name="reembolso">${opts(Object.entries(REEMB), v.reembolso || "nao")}</select><small>só quando a P3 paga e depois cobra</small></label>`;
  // Reembolso não existe quando outra pessoa paga: a tela já zera para não dar erro ao salvar.
  function ligarPagamento(bg) {
    const paga = $("[name=pago_por]", bg), re = $("[name=reembolso]", bg);
    const ajustar = () => { const p3 = paga.value === "p3"; if (!p3) re.value = "nao"; re.disabled = !p3; };
    paga.onchange = ajustar; ajustar();
  }

  // A janela aberta por último (pode haver outra embaixo) e o "Cancelar" dela, que fecha sem perguntar.
  const janela = () => $$(".modal-bg").pop();
  const fecharJanela = () => $("footer [data-x]", janela()).click();

  async function editarCusto(c, padrao) {
    const v = c || { competencia: ui.comp || P3.mesAtual(), categoria: "internet", pago_por: "p3", reembolso: "nao", status: "a_pagar", usina_id: ui.usina, ...(padrao || {}) };
    const html = `<div class="grid-form">
      <label class="f wide">Descrição<input name="descricao" value="${esc(v.descricao || "")}" placeholder="Ex.: Internet da usina"></label>
      <label class="f">Usina<select name="usina_id">${opts(usinaOpts(), v.usina_id, "P3 geral (sem usina)")}</select></label>
      <label class="f">Categoria<select name="categoria">${opts(catOpts, v.categoria)}</select></label>
      <label class="f">Valor (R$)<input name="valor" inputmode="decimal" data-num="dinheiro" value="${esc(P3.num.campo(v.valor))}"></label>
      <label class="f">Mês do custo<input type="month" name="competencia" value="${esc(v.competencia || "")}"></label>
      <label class="f">Vencimento<input type="date" name="vencimento" value="${esc(v.vencimento || "")}"></label>
      ${camposPagamento(v)}
      <label class="f">Situação<select name="status">${opts([["a_pagar", "A pagar"], ["pago", "Pago"]], v.status)}</select></label>
      <label class="f">Pago em<input type="date" name="pago_em" value="${esc(v.pago_em || "")}"></label>
      <label class="f wide">Observação<textarea name="obs">${esc(v.obs || "")}</textarea></label></div>
      ${c ? `<hr class="sep"><button class="btn danger sm" id="exCusto">Excluir custo</button>` : ""}`;
    const p = modal(c ? "Editar custo" : "Novo custo", html, {
      onSave: async bg => {
        const d = formData(bg);
        if (d.status !== "pago") d.pago_em = ""; else if (!d.pago_em && !F.parcelaDeServico(v)) d.pago_em = hoje();
        await P3.save("custos", d, c && c.id);
        if (!c) ui.f = ""; // o custo novo precisa aparecer na lista, mesmo com filtro ligado
        toast("Custo salvo.", "ok");
      }
    });
    ligarPagamento(janela());
    if (c) $("#exCusto").onclick = async () => {
      fecharJanela();
      if (!await confirmar("Excluir custo", `Excluir <b>${esc(c.descricao)}</b>? O registro fica guardado na auditoria.`, "Excluir")) return;
      try { await P3.del("custos", c.id); toast("Excluído.", "ok"); await P3.refresh(); } catch (e) { toast(e.message, "bad"); }
    };
    if (await p) await P3.refresh();
  }

  // ───────── Acerto com donos ─────────
  function acerto(el) {
    const A = F.acertoMes(db(), ui.comp), donos = A.donos.filter(d => !ui.usina || d.usinas.some(u => u.usina_id === ui.usina));
    const fechar = P3.rota("fechar", ui.comp);
    const texto = s => s > 0 ? `<span class="pos">P3 repassa ao dono</span>` : s < 0 ? `<span class="neg">Dono paga à P3</span>` : "Sem saldo";
    el.innerHTML = `
      ${filtros(true)}
      <div class="note" style="margin-bottom:14px"><b>Saldo</b> = o que a P3 recebeu do cliente (o arrendamento todo, ou só a gestão quando é dividido) − gestão P3 − imposto da NF da P3 − custos do dono que a P3 pagou. Os custos entram depois que a P3 os paga.
        <details style="margin-top:6px"><summary style="cursor:pointer">Por que o valor pode ser diferente do cartão do Fechamento?</summary>
          <p style="margin:6px 0 0">O cartão mostra quanto repassar ao dono no mês: já desconta os custos dele que a P3 ainda não pagou e os custos escritos no próprio Fechamento. Aqui é a conta corrente com o dono: o custo só entra depois que a P3 paga.</p>
          <p style="margin:6px 0 0">Marcar o reembolso como recebido não muda o saldo do mês do custo: o valor aparece no mês em que entrou. Para saber quanto pagar ao dono, use o ${P3.lk(fechar, `cartão do Fechamento de ${fmt.mesLongo(ui.comp)}`)}.</p></details></div>
      ${donos.map(d => `<div class="card"><div class="usina-card"><div><h2>${P3.ver.dono(d.dono_id)}</h2><p class="sub">${esc(fmt.mesLongo(ui.comp))} · ${P3.lk(fechar, "ver no Fechamento")}</p></div>
          <div class="right"><b style="font-size:20px">${fmt.brl(Math.abs(d.saldo))}</b><small style="display:block">${texto(d.saldo)}</small></div></div>
        <div class="table-wrap" style="box-shadow:none"><table><thead><tr><th>Usina</th><th>Quem recebe</th><th class="n">Arrendamento</th><th class="n">Recebido pela P3<small>do cliente</small></th><th class="n">Gestão P3</th><th class="n">Custos do dono<small>pagos pela P3</small></th><th class="n">Saldo</th></tr></thead><tbody>
        ${d.usinas.map(u => `<tr><td><b>${P3.ver.usina(u.usina_id, u.nome)}</b> ${P3.situacaoHtml(ui.comp, u.usina_id, u.status)}${u.custosFechamento ? `<small>${P3.lk(fechar, "custos no Fechamento")}: ${fmt.brl(u.custosFechamento)} (fora do saldo)</small>` : ""}${u.aindaNaoPago ? `<small>${P3.lk(rotaDe("custos", ui.comp, u.usina_id), `${fmt.brl(u.aindaNaoPago)} a pagar`)}, ainda fora do saldo</small>` : ""}${u.impostoNf ? `<small>imposto da NF: ${fmt.brl(u.impostoNf)} (já no saldo)</small>` : ""}${u.entrou.map(e => `<small class="pos">entrou neste mês: ${P3.lk(rotaDe("custos", e.competencia, u.usina_id), `${fmt.brl(e.valor)} de reembolso de ${fmt.mes(e.competencia)}`)} (não muda o saldo)</small>`).join("")}</td>
          <td><select data-recebe="${esc(u.usina_id)}" aria-label="Quem recebe o arrendamento">${opts([["dono", "Dono"], ["p3", "P3"], ["dividido", "Dividido (gestão direto à P3)"]], u.recebe)}</select></td>
          <td class="n">${fmt.brl(u.arrendamento)}</td><td class="n">${fmt.brl(u.recebidoP3)}</td><td class="n">${fmt.brl(u.gestao)}</td><td class="n">${u.reembolsos ? P3.lk(rotaDe("custos", ui.comp, u.usina_id), fmt.brl(u.reembolsos), "Ver os custos desta usina no mês") : fmt.brl(0)}${u.reembolsosRecebidos ? `<small class="pos">${u.reembolsosPendentes ? `${fmt.brl(u.reembolsosRecebidos)} já recebidos` : "já recebido"}</small>` : ""}</td><td class="n"><b>${fmt.brl(Math.abs(u.saldo))}</b><small>${u.saldo < 0 && !u.reembolsosPendentes && u.saldo + u.reembolsosRecebidos >= 0 ? `<span class="pos">Dono já pagou</span>` : texto(u.saldo)}</small></td></tr>`).join("")}
        </tbody></table></div></div>`).join("") || `<div class="empty">Sem movimento em ${esc(fmt.mesLongo(ui.comp))}.</div>`}`;
    ligarSeletores();
    $$("[data-recebe]", el).forEach(s => s.onchange = async () => {
      try { await P3.save("usinas", { arrendamento_recebe: s.value }, s.dataset.recebe); toast("Salvo.", "ok"); await P3.refresh(); } catch (e) { toast(e.message, "bad"); await P3.refresh(); }
    });
  }

  // ───────── Custos fixos ─────────
  function fixos(el) {
    const lista = db().custosFixos.filter(f => !ui.usina || f.usina_id === ui.usina);
    el.innerHTML = `
      ${filtros(false)}
      <div class="section-head"><div><p style="margin:0" class="muted">Custos que se repetem todo mês, como internet e arrendamento do terreno. Eles já aparecem como previsão no calendário, nos meses seguintes e nos custos do dono no Fechamento; em Custos do mês você lança de verdade (um a um ou todos de uma vez).</p></div><button class="btn" id="novoFixo">+ Novo custo fixo</button></div>
      ${lista.length ? `<div class="table-wrap"><table><thead><tr><th>Custo</th><th>Usina</th><th>Quem paga</th><th>Reembolso</th><th class="n">Dia</th><th class="n">Valor</th><th>Situação</th><th></th></tr></thead><tbody>
      ${lista.map(f => `<tr><td><b>${esc(f.descricao)}</b><small>${esc(F.CATEGORIAS[f.categoria] || "")}</small></td><td>${f.usina_id ? P3.ver.usina(f.usina_id) : `<span class="muted">P3 geral</span>`}</td><td>${esc(PAGA[f.pago_por] || "")}</td><td>${esc(REEMB[f.reembolso || "nao"])}</td><td class="n">${esc(f.dia_vencimento)}</td><td class="n"><b>${fmt.brl(f.valor)}</b></td><td>${Number(f.ativo ?? 1) === 0 ? badge("Inativo") : badge("Ativo", "ok")}</td><td class="right"><button class="btn ghost sm" data-edf="${esc(f.id)}">Editar</button></td></tr>`).join("")}
      </tbody></table></div>` : `<div class="empty">${ui.usina ? "Nenhum custo fixo nesta usina." : "Nenhum custo fixo ainda."}</div>`}`;
    ligarSeletores();
    $("#novoFixo").onclick = () => editarFixo(null, { usina_id: ui.usina });
    $$("[data-edf]", el).forEach(b => b.onclick = () => editarFixo(db().custosFixos.find(f => f.id === b.dataset.edf)));
  }

  async function editarFixo(f, padrao) {
    const v = f || { categoria: "internet", dia_vencimento: 10, pago_por: "p3", reembolso: "nao", ativo: 1, inicio: P3.mesAtual(), ...(padrao || {}) };
    const html = `<div class="grid-form">
      <label class="f wide">Descrição<input name="descricao" value="${esc(v.descricao || "")}" placeholder="Ex.: Internet da usina"></label>
      <label class="f">Usina<select name="usina_id">${opts(usinaOpts(), v.usina_id, "P3 geral (sem usina)")}</select></label>
      <label class="f">Categoria<select name="categoria">${opts(catOpts, v.categoria)}</select></label>
      <label class="f">Valor por mês (R$)<input name="valor" inputmode="decimal" data-num="dinheiro" value="${esc(P3.num.campo(v.valor))}"></label>
      <label class="f">Dia do vencimento<input name="dia_vencimento" inputmode="numeric" data-num="dinheiro" value="${esc(P3.num.campo(v.dia_vencimento ?? 10))}"></label>
      ${camposPagamento(v)}
      <label class="f">A partir de<input type="month" name="inicio" value="${esc(v.inicio || "")}"></label>
      <label class="f">Até<input type="month" name="fim" value="${esc(v.fim || "")}"></label>
      <label class="f">Situação<select name="ativo">${opts([["1", "Ativo"], ["0", "Inativo"]], String(v.ativo ?? 1))}</select></label></div>
      ${f ? `<hr class="sep"><button class="btn danger sm" id="exFixo">Excluir custo fixo</button><p class="muted" style="font-size:12.5px;margin:6px 0 0">Os custos já lançados continuam nos meses deles.</p>` : ""}`;
    const p = modal(f ? "Editar custo fixo" : "Novo custo fixo", html, { onSave: async bg => { await P3.save("custos_fixos", formData(bg), f && f.id); toast("Custo fixo salvo.", "ok"); } });
    ligarPagamento(janela());
    if (f) $("#exFixo").onclick = async () => {
      fecharJanela();
      if (!await confirmar("Excluir custo fixo", `Excluir <b>${esc(f.descricao)}</b>?`, "Excluir")) return;
      try { await P3.del("custos_fixos", f.id); toast("Excluído.", "ok"); await P3.refresh(); } catch (e) { toast(e.message, "bad"); }
    };
    if (await p) await P3.refresh();
  }

  P3.editarFixo = editarFixo;
  P3.editarCusto = editarCusto;
  P3.register("financeiro", { render });
})();

/* Painel: a primeira tela. Em cima, o que vence nos próximos 14 dias (tarefas, compromissos, fechamento e dinheiro);
   embaixo, os números do mês. Tudo abre a tela de onde veio. */
(function (raiz) {
  "use strict";
  const FONTES = { tarefa: "Tarefa", compromisso: "Compromisso", fechamento: "Fechamento", pagar: "A pagar", receber: "A receber" };
  const somaDias = (dia, n) => new Date(Date.parse(`${dia}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

  /* itens: [{ fonte, dia: "AAAA-MM-DD", titulo, … }] → { atrasados, dias: [{ dia, itens }] } com "quantos" dias a partir de hoje.
     Compromisso de dia que já passou não é atraso: some da faixa. */
  function distribuir(itens, hoje, quantos = 14) {
    const dias = Array.from({ length: quantos }, (_, i) => ({ dia: somaDias(hoje, i), itens: [] }));
    const porDia = new Map(dias.map(d => [d.dia, d.itens])), atrasados = [];
    for (const it of itens) {
      if (!it.dia) continue;
      if (it.dia < hoje) { if (it.fonte !== "compromisso") atrasados.push(it); }
      else if (porDia.has(it.dia)) porDia.get(it.dia).push(it);
    }
    const ordem = Object.keys(FONTES), porFonte = (a, b) => ordem.indexOf(a.fonte) - ordem.indexOf(b.fonte);
    dias.forEach(d => d.itens.sort((a, b) => (a.hora || "99").localeCompare(b.hora || "99") || porFonte(a, b)));
    atrasados.sort((a, b) => a.dia.localeCompare(b.dia) || porFonte(a, b));
    return { atrasados, dias };
  }
  if (typeof module === "object" && module.exports) { module.exports = { distribuir, somaDias }; return; }

  const P3 = raiz.P3, { api, fmt, esc, $, $$, kpi, badge, chart, db, nomeCliente, ver, rota, M } = P3;
  // Mês escolhido: vale para o Painel e a Auditoria ao mesmo tempo.
  const ui = P3.state.mes;
  let diaAberto = null, tudoAberto = false;
  const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

  const deQuem = c => [c.usina_id ? P3.nomeUsina(c.usina_id) : c.origem === "usina" ? "Usinas" : "Empresa P3", c.quem].filter(Boolean).join(", ");

  // ───────── próximos 14 dias ─────────
  async function buscarAgenda() {
    const falhas = [], tentar = (nome, fn) => Promise.resolve().then(fn).catch(e => { console.error(`Painel, ${nome}:`, e.message); falhas.push(nome); return null; });
    const [tarefas, compromissos, dinheiro, cartoes] = await Promise.all([
      tentar("tarefas", () => api("tarefas")),
      tentar("compromissos", () => api("agenda_eventos")),
      tentar("contas", () => raiz.P3_FINANCAS.proximos(30)),
      tentar("fechamento", () => raiz.P3_FECHAR.abertos())
    ]);
    const itens = [];
    for (const t of tarefas || []) {
      if (!["aberta", "andamento"].includes(t.status) || !t.prazo) continue;
      const evento = t.tipo === "evento";
      itens.push({ fonte: evento ? "compromisso" : "tarefa", dia: t.prazo, hora: t.hora, titulo: t.titulo, sub: [t.responsavel, t.cliente].filter(Boolean).join(", "), lado: t.hora ? t.hora.slice(0, 5) : "", href: rota("tarefas", t.id) });
    }
    for (const e of compromissos || []) {
      if (["removido", "feito"].includes(e.status) || !e.dia) continue;
      itens.push({ fonte: "compromisso", dia: e.dia, hora: e.hora, titulo: e.titulo, sub: [e.responsavel, e.local].filter(Boolean).join(", "), lado: e.hora ? e.hora.slice(0, 5) : "", href: e.grupo_jid ? rota("cerebro", "grupo", e.grupo_jid) : rota("cerebro", "agenda") });
    }
    for (const c of cartoes || []) itens.push({ fonte: "fechamento", dia: c.prazo, titulo: c.titulo, sub: [c.proximoPasso, c.comp && fmt.mes(c.comp)].filter(Boolean).join(", "), lado: "", href: c.href });
    for (const lado of ["pagar", "receber"]) for (const c of (dinheiro && dinheiro[lado]) || []) itens.push({ fonte: lado, dia: c.vencimento, titulo: c.descricao, sub: deQuem(c), lado: fmt.brl(c.valor), href: c.href });
    return { itens, falhas, dinheiro };
  }
  function desenharAgenda(el, dados) {
    const hoje = P3.hoje(), { atrasados, dias } = distribuir(dados.itens, hoje);
    const colunas = [{ dia: "atrasado", itens: atrasados }, ...dias];
    const atual = colunas.find(c => c.dia === diaAberto) || (dias[0].itens.length ? colunas[1] : atrasados.length ? colunas[0] : colunas.find(c => c.itens.length) || colunas[1]);
    const semana = d => new Date(`${d}T12:00:00Z`).toLocaleDateString("pt-BR", { weekday: "short", timeZone: "UTC" }).replace(".", "");
    const nome = c => c.dia === "atrasado" ? "Atrasado" : c.dia === hoje ? "Hoje" : c.dia === somaDias(hoje, 1) ? "Amanhã" : new Date(`${c.dia}T12:00:00Z`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
    const coluna = c => {
      const n = c.itens.length, atraso = c.dia === "atrasado", fds = !atraso && [0, 6].includes(new Date(`${c.dia}T12:00:00Z`).getUTCDay());
      // Até 12 marcas; acima disso a coluna fica cheia e o número diz o total.
      const marcas = c.itens.slice(0, 12).map(i => `<i class="pn-${i.fonte}"></i>`).join("");
      return `<button type="button" class="pn-dia ${atraso ? "atrasado" : ""} ${c.dia === hoje ? "hoje" : ""} ${fds ? "fds" : ""} ${c === atual ? "on" : ""}" data-dia="${c.dia}" aria-pressed="${c === atual}" aria-label="${esc(nome(c))}: ${plural(n, "item", "itens")}">
        <span class="conta ${n ? "" : "zero"}">${n}</span><span class="pilha">${marcas}</span><span class="quando">${atraso ? "<b>Atrasado</b>até ontem" : `<b>${Number(c.dia.slice(8))}</b>${c.dia === hoje ? "hoje" : esc(semana(c.dia))}`}</span></button>`;
    };
    const mostrar = tudoAberto ? atual.itens : atual.itens.slice(0, 10);
    const usadas = Object.keys(FONTES).filter(f => colunas.some(c => c.itens.some(i => i.fonte === f)));
    el.innerHTML = `<div class="section-head"><div><h2>Próximos 14 dias</h2></div><div class="pn-legenda">${usadas.map(f => `<span class="pn-${f}"><i></i>${FONTES[f]}</span>`).join("")}</div></div>
      ${dados.falhas.length ? `<div class="note warn" style="margin-bottom:10px">Não consegui carregar: ${esc(dados.falhas.join(", "))}. <button class="btn sm" data-denovo>Tentar de novo</button></div>` : ""}
      <div class="pn-dias">${colunas.map(coluna).join("")}</div>
      ${mostrar.length ? `<ul class="pn-lista" aria-label="${esc(nome(atual))}">${mostrar.map(i => `<li><a class="pn-item pn-${i.fonte}" href="${esc(i.href)}"><i></i><b>${esc(i.titulo)}</b><span>${esc(i.lado)}</span><small>${esc([FONTES[i.fonte], i.sub, atual.dia === "atrasado" && `venceu ${fmt.data(i.dia)}`].filter(Boolean).join(", "))}</small></a></li>`).join("")}</ul>` : `<p class="muted" style="margin:14px 0 0">${atual.dia === "atrasado" ? "Nada atrasado." : `Nada marcado para ${esc(nome(atual).toLowerCase())}.`}</p>`}
      <p class="pn-mais">${atual.itens.length > mostrar.length ? `<button class="btn sm" data-tudo>Ver os ${atual.itens.length}</button> ` : ""}<a href="#/tarefas">Tarefas</a> · <a href="#/cerebro/agenda">Agenda</a></p>`;
    $$("[data-dia]", el).forEach(b => b.onclick = () => { diaAberto = b.dataset.dia; tudoAberto = false; desenharAgenda(el, dados); $(`[data-dia="${diaAberto}"]`, el).focus({ preventScroll: true }); });
    const t = $("[data-tudo]", el); if (t) t.onclick = () => { tudoAberto = true; desenharAgenda(el, dados); };
    const r = $("[data-denovo]", el); if (r) r.onclick = () => P3.refresh();
  }
  function desenharDinheiro(el, d) {
    if (!d) { el.innerHTML = `<h2>Dinheiro nos próximos 30 dias</h2><p class="muted">Não consegui carregar as contas agora. <a href="#/financeiro-p3">Abrir o financeiro</a></p>`; return; }
    const soma = l => l.reduce((s, x) => s + (Number(x.valor) || 0), 0), atr = l => l.filter(x => x.atrasado).length;
    const pago = d.pagar || [], rec = d.receber || [];
    const lista = [...pago.map(x => ({ ...x, sai: true })), ...rec].sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento))).slice(0, 6);
    const total = (l, nome) => `<a href="#/financeiro-p3"><small>${nome}</small><b>${fmt.brl(soma(l))}</b><small class="${atr(l) ? "neg" : ""}">${atr(l) ? plural(atr(l), "atrasada", "atrasadas") : plural(l.length, "conta", "contas")}</small></a>`;
    el.innerHTML = `<h2>Dinheiro nos próximos 30 dias</h2><p class="sub">Empresa P3 e usinas, com o que já venceu.</p>
      <div class="pn-dinheiro">${total(rec, "A receber")}${total(pago, "A pagar")}</div>
      <ul class="pn-linhas">${lista.map(c => `<li><a href="${esc(c.href)}"><b>${esc(c.descricao)}<small class="${c.atrasado ? "neg" : ""}">${c.atrasado ? "Venceu" : "Vence"} ${fmt.data(c.vencimento)}, ${esc(deQuem(c))}</small></b><span class="${c.sai ? "" : "pos"}">${c.sai ? "−" : "+"} ${fmt.brl(c.valor)}</span></a></li>`).join("") || `<li class="muted">Nenhuma conta aberta neste período.</li>`}</ul>`;
  }

  // ───────── a tela ─────────
  async function painel(main) {
    const ainda = P3.vez(), D = db();
    if (!D.usinas.length) {
      main.innerHTML = `<div class="head"><div><h1>P3 · Gestão de Usinas</h1><p>A base está vazia. Comece de um destes jeitos:</p></div></div>
        <div class="grid2">
          <a class="card" href="#/usinas" style="text-decoration:none;color:inherit"><h2>Cadastrar a primeira usina</h2><p class="sub">Dono, UC geradora, arrendamento e % de gestão.</p></a>
          <a class="card" href="#/faturas/subir" style="text-decoration:none;color:inherit"><h2>Subir faturas</h2><p class="sub">A leitura já cadastra as UCs novas com o titular da fatura.</p></a>
        </div>`;
      return;
    }
    const data = new Date(`${P3.hoje()}T12:00:00Z`).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
    main.innerHTML = `<div class="head"><div><h1>${esc(data[0].toUpperCase() + data.slice(1))}</h1><p class="pn-resumo" id="pnResumo">Juntando o que vence nos próximos dias…</p></div></div>
      <div class="card" id="pnAgenda" style="min-height:330px"></div>
      <div id="pnMes"></div>`;
    desenharMes($("#pnMes"));
    const dados = await buscarAgenda();
    if (!ainda()) return;
    const { atrasados, dias } = distribuir(dados.itens, P3.hoje());
    const emDia = dias[0].itens.length, semana = dias.slice(1, 7).reduce((s, d) => s + d.itens.length, 0);
    $("#pnResumo").textContent = `${atrasados.length ? plural(atrasados.length, "item atrasado", "itens atrasados") : "Nada atrasado"}, ${emDia ? `${emDia} para hoje` : "nada para hoje"} e ${semana ? `${semana} nos próximos 6 dias` : "nada nos próximos 6 dias"}.`;
    desenharAgenda($("#pnAgenda"), dados);
    dinheiroDaVez = dados.dinheiro; desenharDinheiro($("#pnDinheiro"), dados.dinheiro);
  }
  let dinheiroDaVez;

  function desenharMes(el) {
    const D = db(), comp = ui.comp || P3.mesPadrao(), m = P3.calcMes(comp), T = m.totais;
    const hist = P3.ultimosMeses(comp, 12).map(c => P3.calcMes(c));
    const conf = P3.state.conferencia || { resumo: { erro: 0, atencao: 0 }, achados: [] };
    const opera = us => us && us.inicio_operacao && comp >= us.inicio_operacao && (!us.fim_operacao || comp <= us.fim_operacao) && !M.desativada(us, comp);
    const ucsAtivas = D.ucs.filter(u => !u.usina_geradora_id && u.ativa !== 0 && D.vinculos.some(v => v.uc_id === u.id && opera(D.by.usinas.get(v.usina_id))));
    const comFatura = new Set(D.faturas.filter(f => f.competencia === comp).map(f => f.uc_id));
    const faltam = ucsAtivas.filter(u => !comFatura.has(u.id));
    const achados = conf.achados.filter(a => a.gravidade !== "info");
    const clientes = porCliente(m), fechar = rota("fechar", comp);
    el.innerHTML = `
      <div class="section"><div class="section-head"><div><h2>Usinas em ${esc(fmt.mesLongo(comp))}</h2><p>Calculado das faturas da Copel já lançadas.</p></div>
        <div class="actions"><label class="f"><span class="sr">Mês</span>${P3.mesSelect("selComp", comp)}</label><a class="btn" href="${fechar}">Abrir fechamento</a></div></div>
      <div class="kpis">
        ${kpi("Arrendamento", fmt.brl(T.arrendamento), plural(m.usinas.filter(u => u.arrendamento > 0).length, "usina", "usinas"), "lead", fechar)}
        ${kpi("Gestão P3", fmt.brl(T.gestao), T.arrendamento ? `${fmt.pct(T.gestao / T.arrendamento)} do arrendamento` : "", "", rota("financeiro", "resultado", comp))}
        ${kpi("Líquido dos donos", fmt.brl(T.liquidoDonos), T.custosDono ? `custos de ${fmt.brl(T.custosDono)}` : "depois da gestão e dos custos", "", fechar)}
        ${kpi("Economia dos clientes", fmt.brl(T.economia), `${fmt.pct(T.economiaPct)} da conta sem usina`, "", "#/relatorios")}
        ${kpi("Faturas lançadas", `${ucsAtivas.length - faltam.length} de ${ucsAtivas.length}`, faltam.length ? `${faltam.length === 1 ? "falta" : "faltam"} ${faltam.length}` : `${fmt.kwh(T.compensadoKwh)} compensados`, "", faltam.length ? "#/faturas/cobertura" : rota("faturas", "lista", comp))}
      </div></div>
      <div class="section grid2">
        <div class="card" id="pnDinheiro"><h2>Dinheiro nos próximos 30 dias</h2><p class="muted">Carregando as contas…</p></div>
        <div class="card"><h2>Pendências nos dados</h2><p class="sub">${achados.length ? `${plural(conf.resumo.erro, "erro muda", "erros mudam")} os números; ${plural(conf.resumo.atencao, "ponto", "pontos")} para olhar.` : "A conferência automática não achou nada."}</p>
          ${achados.length ? `<ul class="pn-linhas">${achados.slice(0, 6).map(a => `<li><a href="${esc(((P3.destinoDoAchado && P3.destinoDoAchado(a)) || ["#/auditoria"])[0])}"><b style="font-weight:400">${esc(a.texto)}</b>${badge(a.gravidade === "erro" ? "Erro" : "Atenção", a.gravidade === "erro" ? "bad" : "warn")}</a></li>`).join("")}</ul>${achados.length > 6 ? `<p class="pn-mais"><a href="#/auditoria">Ver as ${achados.length} pendências</a></p>` : ""}` : ""}</div>
      </div>
      <div class="section card"><h2>Últimos 12 meses</h2><p class="sub">Clique num mês para ver os números dele nesta tela.</p>
        ${chart(hist, [{ label: "Arrendamento", cls: "a", get: x => x.totais.arrendamento }, { label: "Economia dos clientes", cls: "b", get: x => x.totais.economia }], c => rota("fechar", c))}</div>
      <div class="section"><div class="section-head"><h2>Por usina</h2></div>
        <div class="table-wrap"><table><thead><tr><th>Usina</th><th>Dono</th><th class="n">Arrendamento</th><th class="n">Gestão P3</th><th class="n">Líquido do dono</th><th class="n">Faturas</th><th class="n">Energia entregue</th><th class="n">Economia</th><th>Situação</th></tr></thead>
        <tbody>${m.usinas.map(u => `<tr class="clickable" data-go="${rota("usinas", u.usina_id)}"><td><b>${ver.usina(u.usina_id)}</b>${u.avisos.length ? `<small class="neg">${esc(u.avisos[0])}</small>` : ""}</td><td>${ver.dono(u.dono_id)}</td>
          <td class="n">${fmt.brl(u.arrendamento)}</td><td class="n">${fmt.brl(u.gestao)}</td><td class="n"><b>${fmt.brl(u.liquidoDono)}</b></td>
          <td class="n">${u.ucs.filter(x => x.temFatura).length}/${u.ucs.length}</td><td class="n">${fmt.kwh(u.kwhCompensado)}</td><td class="n ${u.economiaClientes >= 0 ? "pos" : "neg"}">${u.ucs.some(x => x.temFatura) ? fmt.brl(u.economiaClientes) : "—"}</td><td>${P3.situacaoHtml(comp, u.usina_id, u.status)}</td></tr>`).join("") || `<tr><td colspan="9" class="muted">Sem movimento neste mês.</td></tr>`}</tbody>
        <tfoot><tr><td colspan="2">Total</td><td class="n">${fmt.brl(T.arrendamento)}</td><td class="n">${fmt.brl(T.gestao)}</td><td class="n">${fmt.brl(T.liquidoDonos)}</td><td class="n">${T.faturas}</td><td class="n">${fmt.kwh(T.compensadoKwh)}</td><td class="n">${fmt.brl(m.usinas.reduce((s, u) => s + u.economiaClientes, 0))}</td><td></td></tr></tfoot></table></div></div>
      <div class="section"><div class="section-head"><h2>Por cliente</h2></div>
        <div class="table-wrap"><table><thead><tr><th>Cliente</th><th class="n">UCs</th><th class="n">Copel sem usina</th><th class="n">Copel com usina</th><th class="n">Arrendamento</th><th class="n">Total pago</th><th class="n">Economia</th><th></th></tr></thead>
        <tbody>${clientes.map(r => `<tr class="clickable" data-go="${rota("clientes", r.id)}"><td><b>${ver.cliente(r.id)}</b>${r.parcial ? `<small class="neg">mês parcial: faltam faturas de outras UCs da mesma usina</small>` : ""}</td><td class="n">${r.n}</td><td class="n">${fmt.brl(r.sem)}</td><td class="n">${fmt.brl(r.com)}</td><td class="n">${fmt.brl(r.arr + r.ger)}</td><td class="n">${fmt.brl(r.custo)}</td><td class="n ${r.eco >= 0 ? "pos" : "neg"}"><b>${fmt.brl(r.eco)}</b><small>${fmt.pct(r.sem ? r.eco / r.sem : 0)}</small></td>
          <td class="right"><a class="btn sm" href="${rota("relatorios", "cliente", r.id, comp)}">Relatório</a></td></tr>`).join("") || `<tr><td colspan="8" class="muted">Nenhuma fatura de cliente neste mês.</td></tr>`}</tbody></table></div></div>`;
    $("#selComp", el).onchange = e => { ui.comp = e.target.value; desenharMes(el); if (dinheiroDaVez !== undefined) desenharDinheiro($("#pnDinheiro"), dinheiroDaVez); };
    $$(".chart a.col", el).forEach((a, i) => a.addEventListener("click", e => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); ui.comp = hist[i].competencia; const y = window.scrollY; desenharMes(el); if (dinheiroDaVez !== undefined) desenharDinheiro($("#pnDinheiro"), dinheiroDaVez); window.scrollTo(0, y); }));
  }
  function porCliente(m) {
    const map = new Map();
    for (const u of m.ucs) {
      if (!u.cliente_id) continue;
      const r = map.get(u.cliente_id) || { id: u.cliente_id, nome: nomeCliente(u.cliente_id), n: 0, sem: 0, com: 0, arr: 0, ger: 0, custo: 0, eco: 0 };
      r.n++; r.parcial = r.parcial || !!u.parcial; r.sem += u.semUsina; r.com += u.comUsina; r.arr += u.arrendamento; r.ger += u.geradora; r.custo += u.custoTotal; r.eco += u.economia;
      map.set(u.cliente_id, r);
    }
    return [...map.values()].sort((a, b) => b.eco - a.eco);
  }

  P3.register("painel", { render: painel });
})(typeof window !== "undefined" ? window : globalThis);

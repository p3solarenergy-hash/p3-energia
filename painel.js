/* Painel: a primeira tela da gestão. */
(function () {
  "use strict";
  const { api, fmt, esc, $, $$, kpi, badge, opts, statusBadge, modal, toast, chart, db, nomeCliente, nomeDono, ucNum, M } = P3;
  // Mês escolhido: vale para o Painel, o Fechamento e a Auditoria ao mesmo tempo.
  const ui = P3.state.mes;

  // ───────── Painel ─────────
  function painel(main) {
    const D = db();
    if (!D.usinas.length) {
      main.innerHTML = `<div class="head"><div><p class="kicker">Bem-vindo</p><h1>P3 · Gestão de Usinas</h1><p>A base está vazia. Comece de um destes jeitos:</p></div></div>
        <div class="kpis">
                    <a class="card" href="#/usinas" style="text-decoration:none;color:inherit"><h2>Cadastrar a primeira usina</h2><p class="sub">Dono, UC geradora, arrendamento e % de gestão.</p></a>
          <a class="card" href="#/faturas" style="text-decoration:none;color:inherit"><h2>Subir faturas</h2><p class="sub">A leitura já cadastra as UCs novas com o titular da fatura.</p></a>
        </div>`;
      return;
    }
    const comp = ui.comp || P3.mesPadrao();
    const m = P3.calcMes(comp);
    const T = m.totais;
    const hist = P3.ultimosMeses(comp, 12).map(c => P3.calcMes(c));
    const conf = P3.state.conferencia || { resumo: { erro: 0, atencao: 0 }, achados: [] };
    const ucsAtivas = D.ucs.filter(u => !u.usina_geradora_id && u.ativa !== 0 && D.vinculos.some(v => v.uc_id === u.id));
    const comFatura = new Set(D.faturas.filter(f => f.competencia === comp).map(f => f.uc_id));
    const faltam = ucsAtivas.filter(u => !comFatura.has(u.id) && D.vinculos.some(v => v.uc_id === u.id && (() => { const us = D.by.usinas.get(v.usina_id); return us && us.inicio_operacao && comp >= us.inicio_operacao; })()));
    main.innerHTML = `
      <div class="head"><div><p class="kicker">Visão P3</p><h1>Painel</h1><p>Números de ${esc(fmt.mesLongo(comp))}, calculados das faturas da Copel lançadas.</p></div>
        <div class="actions"><label class="f">Competência${P3.mesSelect("selComp", comp)}</label></div></div>
      ${conf.resumo.erro || faltam.length ? `<div class="note ${conf.resumo.erro ? "bad" : "warn"}" style="margin-bottom:14px">${faltam.length ? `Faltam <b>${faltam.length}</b> fatura(s) de clientes em ${esc(fmt.mes(comp))}. ` : ""}${conf.resumo.erro ? `A conferência encontrou <b>${conf.resumo.erro}</b> erro(s) que mudam números. ` : ""}<a href="#/auditoria">Ver na Auditoria →</a></div>` : ""}${window.P3_NF ? window.P3_NF.aviso() : ""}${window.P3_ENVIOS ? window.P3_ENVIOS.aviso() : ""}
      <div class="kpis">
        ${kpi("Economia dos clientes", fmt.brl(T.economia), `${fmt.pct(T.economiaPct)} da conta sem usina`, "lead")}
        ${kpi("Arrendamento do mês", fmt.brl(T.arrendamento), `${m.usinas.filter(u => u.arrendamento > 0).length} usina(s)`)}
        ${kpi("Receita P3 (gestão)", fmt.brl(T.gestao), T.arrendamento ? `${fmt.pct(T.gestao / T.arrendamento)} do arrendamento` : "")}
        ${kpi("Líquido aos donos", fmt.brl(T.liquidoDonos), T.custosDono ? `custos ${fmt.brl(T.custosDono)}` : "após gestão e custos")}
        ${kpi("Energia compensada", fmt.kwh(T.compensadoKwh), `${T.faturas} fatura(s) · ${ucsAtivas.length - faltam.length}/${ucsAtivas.length} UCs`)}
      </div>
      <div class="section grid2">
        <div class="card"><h2>Últimos 12 meses</h2><p class="sub">Arrendamento cobrado × economia gerada aos clientes</p>
          ${chart(hist, [{ label: "Arrendamento", cls: "a", get: x => x.totais.arrendamento }, { label: "Economia dos clientes", cls: "b", get: x => x.totais.economia }])}</div>
        <div class="card"><h2>Pendências</h2><p class="sub">${conf.resumo.erro} erro(s) · ${conf.resumo.atencao} atenção</p>
          ${conf.achados.filter(a => a.gravidade !== "info").slice(0, 7).map(a => `<div style="display:flex;gap:8px;padding:5px 0;border-bottom:1px solid var(--line-2)">${badge(a.gravidade === "erro" ? "Erro" : "Atenção", a.gravidade === "erro" ? "bad" : "warn")}<span style="font-size:13px">${esc(a.texto)}</span></div>`).join("") || `<div class="note ok">Tudo conferido.</div>`}
          ${conf.achados.length > 7 ? `<p style="margin:8px 0 0"><a href="#/auditoria">ver todas (${conf.achados.length})</a></p>` : ""}</div>
      </div>
      <div class="section"><div class="section-head"><div><h2>Por usina · ${esc(fmt.mes(comp))}</h2><p>Clique numa usina para ver o detalhe e o histórico.</p></div><a class="btn" href="#/fechamento">Abrir fechamento</a></div>
        <div class="table-wrap"><table><thead><tr><th>Usina</th><th>Dono</th><th class="n">Arrendamento</th><th class="n">Gestão P3</th><th class="n">Líquido dono</th><th class="n">Faturas</th><th class="n">Energia entregue</th><th class="n">Economia clientes</th><th>Situação</th></tr></thead>
        <tbody>${m.usinas.map(u => `<tr class="clickable" data-go="#/usinas/${encodeURIComponent(u.usina_id)}"><td><b>${esc(u.usina.nome)}</b>${u.avisos.length ? `<small class="neg">${esc(u.avisos[0])}</small>` : ""}</td><td>${esc(nomeDono(u.dono_id))}</td>
          <td class="n">${fmt.brl(u.arrendamento)}</td><td class="n">${fmt.brl(u.gestao)}</td><td class="n"><b>${fmt.brl(u.liquidoDono)}</b></td>
          <td class="n">${u.ucs.filter(x => x.temFatura).length}/${u.ucs.length}</td><td class="n">${fmt.kwh(u.kwhCompensado)}</td><td class="n ${u.economiaClientes >= 0 ? "pos" : "neg"}">${u.ucs.some(x => x.temFatura) ? fmt.brl(u.economiaClientes) : "—"}</td><td>${statusBadge(u.status)}</td></tr>`).join("") || `<tr><td colspan="9" class="empty">Sem movimento neste mês.</td></tr>`}</tbody>
        <tfoot><tr><td colspan="2">Total</td><td class="n">${fmt.brl(T.arrendamento)}</td><td class="n">${fmt.brl(T.gestao)}</td><td class="n">${fmt.brl(T.liquidoDonos)}</td><td class="n">${T.faturas}</td><td class="n">${fmt.kwh(T.compensadoKwh)}</td><td class="n">${fmt.brl(m.usinas.reduce((s, u) => s + u.economiaClientes, 0))}</td><td></td></tr></tfoot></table></div></div>
      <div class="section"><div class="section-head"><div><h2>Por cliente · ${esc(fmt.mes(comp))}</h2></div></div>
        <div class="table-wrap"><table><thead><tr><th>Cliente</th><th class="n">UCs</th><th class="n">Copel sem usina</th><th class="n">Copel com usina</th><th class="n">Arrendamento</th><th class="n">Total pago</th><th class="n">Economia</th><th></th></tr></thead>
        <tbody>${porCliente(m).map(r => `<tr><td><b>${esc(r.nome)}</b>${r.parcial ? `<small class="neg">mês parcial: faltam faturas de outras UCs da mesma usina</small>` : ""}</td><td class="n">${r.n}</td><td class="n">${fmt.brl(r.sem)}</td><td class="n">${fmt.brl(r.com)}</td><td class="n">${fmt.brl(r.arr + r.ger)}</td><td class="n">${fmt.brl(r.custo)}</td><td class="n ${r.eco >= 0 ? "pos" : "neg"}"><b>${fmt.brl(r.eco)}</b><small>${fmt.pct(r.sem ? r.eco / r.sem : 0)}</small></td>
          <td class="right"><a class="btn ghost sm" href="#/relatorios/cliente/${encodeURIComponent(r.id)}/${comp}">Extrato</a></td></tr>`).join("") || `<tr><td colspan="8" class="empty">Nenhuma fatura de cliente neste mês.</td></tr>`}</tbody></table></div></div>`;
    $("#selComp").onchange = e => { ui.comp = e.target.value; painel(main); };
    $$("[data-go]", main).forEach(tr => tr.onclick = () => P3.go(tr.dataset.go));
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
})();

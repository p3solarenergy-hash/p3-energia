/* Fechamento por UC: rateio de cada usina no mês e a janela "Ajustar mês". */
(function () {
  "use strict";
  const { api, fmt, esc, $, $$, kpi, badge, opts, statusBadge, modal, toast, chart, db, nomeCliente, nomeDono, ucNum, M } = P3;
  // Mês escolhido: vale para o Painel, o Fechamento e a Auditoria ao mesmo tempo.
  const ui = P3.state.mes;

  // ───────── Fechamento do mês ─────────
  function fechamento(main) {
    const D = db();
    const comp = ui.comp || P3.mesPadrao();
    const m = P3.calcMes(comp);
    const usinas = D.usinas.filter(u => u.status !== "inativa" || m.usinas.some(x => x.usina_id === u.id));
    main.innerHTML = `
      <div class="head"><div><p class="kicker">Arrendamento · gestão · custos</p><h1>Fechamento do mês</h1>
        <p>Para cada usina: quanto foi cobrado de arrendamento, a gestão P3, os custos do dono e a situação do pagamento. O rateio entre os clientes é automático, pelos kWh que cada UC recebeu.</p></div>
        <div class="actions"><label class="f">Competência${P3.mesSelect("selComp", comp)}</label></div></div>
      <div class="stack">${usinas.map(us => cardUsina(us, m.usinas.find(x => x.usina_id === us.id), comp)).join("") || `<div class="empty">Cadastre uma usina primeiro.</div>`}</div>`;
    $("#selComp").onchange = e => { ui.comp = e.target.value; fechamento(main); };
    $$("[data-fech]", main).forEach(b => b.onclick = () => editarFechamento(b.dataset.fech, comp));
    $$("[data-status]", main).forEach(s => s.onchange = async () => {
      try { await api("fechamento", { method: "PUT", body: { usina_id: s.dataset.status, competencia: comp, status: s.value } }); toast("Situação salva.", "ok"); await P3.refresh(); } catch (e) { toast(e.message, "bad"); }
    });
  }
  function cardUsina(us, r, comp) {
    if (!r) return `<div class="card"><div class="usina-card"><div><h2>${esc(us.nome)}</h2><p class="sub">${esc(nomeDono(us.dono_id))} · ${us.inicio_operacao ? `início em ${esc(fmt.mesLongo(us.inicio_operacao))}` : "sem início da operação definido"}</p></div>
      <div><button class="btn sm" data-fech="${esc(us.id)}">Lançar arrendamento deste mês</button></div></div><p class="muted" style="margin:0">Sem arrendamento nem faturas em ${esc(fmt.mes(comp))}.</p></div>`;
    return `<div class="card">
      <div class="usina-card"><div><h2>${esc(us.nome)}</h2><p class="sub">${esc(nomeDono(us.dono_id))} · contrato ${fmt.brl(us.arrendamento_mensal)}/mês · geradora ${esc({ cliente: "paga pelo cliente", dono: "paga pelo dono", p3: "paga pela P3" }[us.geradora_paga_por || "cliente"])}</p></div>
        <div class="inline"><select data-status="${esc(us.id)}" aria-label="Situação">${opts(Object.entries(P3.STATUS).map(([k, [l]]) => [k, l]), r.status)}</select><button class="btn sm" data-fech="${esc(us.id)}">Ajustar mês</button></div></div>
      <div class="kpis" style="margin:4px 0 12px">
        ${kpi("Arrendamento", fmt.brl(r.arrendamento), r.arrendamentoOrigem === "mes" ? "ajustado neste mês" : "contratual")}
        ${kpi("Gestão P3", fmt.brl(r.gestao), r.gestaoModo === "pct" ? fmt.pctN(r.gestaoPct) : "valor fixo")}
        ${kpi("Custos do dono", fmt.brl(r.custosDono + r.geradoraDono), r.custos.map(c => c.descricao).join(", ") || (r.geradoraDono ? "fatura da geradora" : "nenhum"))}
        ${kpi("Líquido ao dono", fmt.brl(r.liquidoDono), "", "lead")}
        ${kpi("UC geradora", r.valorGeradora ? fmt.brl(r.valorGeradora) : "—", r.geracaoKwh ? `geração ${fmt.kwh(r.geracaoKwh)}` : "")}
      </div>
      ${r.avisos.length ? `<div class="note warn" style="margin-bottom:10px">${r.avisos.map(esc).join("<br>")}</div>` : ""}
      <div class="table-wrap"><table><thead><tr><th>UC · cliente</th><th class="n">% desta usina</th><th class="n">kWh recebidos</th><th class="n">Créditos na fatura</th><th class="n">Arrendamento</th>${r.valorGeradora && r.geradoraPagaPor === "cliente" ? `<th class="n">Geradora</th>` : ""}<th>Fatura</th></tr></thead>
      <tbody>${r.ucs.map(x => { const uc = db().by.ucs.get(x.uc_id); return `<tr><td><b>${esc(ucNum(uc))}</b><small>${esc(nomeCliente(x.cliente_id))}${uc && uc.descricao ? " · " + esc(uc.descricao) : ""}</small></td><td class="n">${fmt.pctN(x.pct)}${x.pct < 100 ? `<small>${x.fontePct === "copel" ? "pelo demonstrativo Copel" : "pelo cadastro"}</small>` : ""}</td><td class="n">${fmt.kwh(x.kwh)}</td><td class="n pos">${fmt.brl(x.creditos)}</td><td class="n"><b>${fmt.brl(x.arrendamento)}</b></td>${r.valorGeradora && r.geradoraPagaPor === "cliente" ? `<td class="n">${fmt.brl(x.geradora)}</td>` : ""}<td>${x.temFatura ? badge("lançada", "ok") : badge("falta", "bad")}</td></tr>`; }).join("")}</tbody>
      <tfoot><tr><td colspan="2">Total</td><td class="n">${fmt.kwh(r.kwhCompensado)}</td><td class="n">${fmt.brl(r.creditosClientes)}</td><td class="n">${fmt.brl(r.arrendamento - r.naoAtribuido)}${r.naoAtribuido ? `<small class="neg">${fmt.brl(r.naoAtribuido)} sem cliente</small>` : ""}</td>${r.valorGeradora && r.geradoraPagaPor === "cliente" ? `<td class="n">${fmt.brl(r.valorGeradora)}</td>` : ""}<td></td></tr></tfoot></table></div>
    </div>`;
  }
  async function editarFechamento(usinaId, comp) {
    const D = db();
    const us = D.by.usinas.get(usinaId);
    const um = D.usinaMes.find(x => x.usina_id === usinaId && x.competencia === comp) || {};
    const custos = Array.isArray(um.custos) ? um.custos.slice() : [];
    const linhaMes = P3.calcMes(comp).usinas.find(x => x.usina_id === usinaId);
    const doFin = linhaMes ? linhaMes.custos.filter(c => c.origem !== "fechamento") : [];
    const linhaCusto = (c, i) => `<div class="inline" data-c="${i}" style="margin-bottom:6px"><input placeholder="Descrição (ex.: arrendamento do terreno)" value="${esc(c.descricao || "")}" data-cd style="flex:2"><input placeholder="Valor" inputmode="decimal" value="${esc(c.valor ?? "")}" data-cv style="flex:1"><button class="btn ghost sm" data-crm>✕</button></div>`;
    const html = `<p class="muted" style="margin-top:0">${esc(us.nome)} · ${esc(fmt.mesLongo(comp))}. Deixe em branco para usar o valor do contrato da usina.</p>
      <div class="grid-form">
        <label class="f">Arrendamento cobrado (R$)<input name="arrendamento" inputmode="decimal" value="${esc(um.arrendamento ?? "")}" placeholder="${esc(fmt.num(us.arrendamento_mensal, 2))} (contrato)"><small>0 = não houve cobrança neste mês</small></label>
        <label class="f">Gestão P3<select name="gestao_modo">${opts([["", `Igual à usina (${us.gestao_modo === "valor" ? fmt.brl(us.gestao_valor) : fmt.pctN(us.gestao_pct)})`], ["pct", "Percentual"], ["valor", "Valor fixo"]], um.gestao_modo || "")}</select></label>
        <label class="f">Gestão %<input name="gestao_pct" inputmode="decimal" value="${esc(um.gestao_pct ?? "")}"></label>
        <label class="f">Gestão valor fixo (R$)<input name="gestao_valor" inputmode="decimal" value="${esc(um.gestao_valor ?? "")}"></label>
        <label class="f">Geração da usina (kWh)<input name="geracao_kwh" inputmode="decimal" value="${esc(um.geracao_kwh ?? "")}"><small>vem do demonstrativo da Copel</small></label>
        <label class="f">Situação<select name="status">${opts(Object.entries(P3.STATUS).map(([k, [l]]) => [k, l]), um.status || "aberto")}</select></label>
      </div>
      <hr class="sep"><b style="font-size:13px">Custos do dono neste mês</b><p class="muted" style="font-size:12.5px;margin:2px 0 8px">Saem do líquido do dono (manutenção, terreno, seguro…).</p>
      ${doFin.length ? `<div class="note" style="margin-bottom:8px"><b>Já entram sozinhos</b> (não precisa escrever aqui):${doFin.map(c => `<div class="linha-cat"><span>${esc(c.descricao)}${{ previsto: " · previsto pelo custo fixo", financeiro: " · do Financeiro", nf: " · da NF lançada", "nf-previsto": " · projetado pela regra da NF" }[c.origem] || ""}</span><b>${fmt.brl(c.valor)}</b></div>`).join("")}</div>` : ""}
      <div id="custos">${custos.map(linhaCusto).join("")}</div><button class="btn sm" id="addCusto">+ outro custo</button>
      <hr class="sep"><label class="f">Observação<textarea name="obs">${esc(um.obs || "")}</textarea></label>`;
    const p = modal("Fechamento do mês", html, {
      onSave: async bg => {
        const d = P3.formData(bg);
        const lista = $$("[data-c]", bg).map(r => ({ descricao: $("[data-cd]", r).value.trim(), valor: Number(String($("[data-cv]", r).value).replace(/\./g, "").replace(",", ".")) || 0 })).filter(c => c.descricao || c.valor);
        await api("fechamento", { method: "PUT", body: { usina_id: usinaId, competencia: comp, ...d, gestao_modo: d.gestao_modo || null, custos: lista } });
        toast("Fechamento salvo.", "ok");
      }
    });
    const bind = () => $$("[data-crm]").forEach(b => b.onclick = () => b.parentElement.remove());
    $("#addCusto").onclick = () => { $("#custos").insertAdjacentHTML("beforeend", linhaCusto({}, Date.now())); bind(); };
    bind();
    if (await p) await P3.refresh();
  }

  P3.editarFechamento = editarFechamento;
  P3.register("fechamento", { render: fechamento });
})();

// Fechamento em cards: um card por cobrança (cliente + usinas) com tudo do mês num lugar só — arrendamento,
// custos, NF/boleto, textos e repasse — e o que ainda falta. As contas vêm de fechamento-cards.js (P3_FECH_CARDS),
// que usa o mesmo motor das outras telas; as janelas de edição são as mesmas das telas antigas.
(function () {
  "use strict";
  const { esc, $, $$, fmt, api, toast, badge, modal, confirmar, db, nomeUsina, M } = window.P3;
  const FC = window.P3_FECH_CARDS;
  const ui = { comp: "" };
  const extra = { regras: [], notas: [], envios: [], marcas: [] };
  const hojeIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const ESTADO = { fechado: ["Fechado", "ok"], falta: ["Falta", "warn"], atrasado: ["Atrasado", "bad"] };
  const ORDEM = { atrasado: 0, falta: 1, fechado: 2 };

  async function carregar() {
    const [regras, notas, envios, marcas, lotes, movs] = await Promise.all(["nf_regras", "notas_fiscais", "envios", "fechamento_marcas", "creditos_lotes", "creditos_mov"].map(t => api(t)));
    Object.assign(extra, { regras, notas, envios, marcas, creditos: { lotes, movs } });
  }
  const cardsDo = comp => FC.montarCards(db(), comp, { ...extra, hoje: hojeIso() });

  // Número no menu: cards atrasados do mês padrão.
  function marcarMenu(cards) {
    const el = $("#fcAlert"); if (!el) return;
    const q = cards.filter(c => c.estado === "atrasado").length;
    el.hidden = !q; el.textContent = q;
  }
  setTimeout(() => carregar().then(() => marcarMenu(cardsDo(window.P3.mesPadrao()))).catch(() => {}), 2000);

  // #/fechar/AAAA-MM/chave (vindo de Envios e pagamentos): abre no mês do item e rola até o card.
  async function render(main, params) {
    const [mes, chave] = params || [];
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(mes || "")) ui.comp = mes;
    if (!ui.comp) ui.comp = window.P3.mesPadrao();
    main.innerHTML = `<div class="loading">Carregando o fechamento…</div>`;
    try { await carregar(); } catch (e) { main.innerHTML = `<div class="note bad">${esc(e.message)}</div>`; return; }
    if (window.P3.state.route !== "fechar") return;
    desenhar(main);
    const el = chave && $(`#fc-${chave.replace(/[^\w-]/g, "_")}`);
    if (el) el.scrollIntoView({ block: "start" });
  }

  function desenhar(main) {
    const comp = ui.comp;
    const cards = cardsDo(comp);
    if (comp === window.P3.mesPadrao()) marcarMenu(cards);
    const cob = cards.filter(c => c.tipo === "cobranca").sort((a, b) => ORDEM[a.estado] - ORDEM[b.estado] || a.titulo.localeCompare(b.titulo));
    const acomp = cards.filter(c => c.tipo === "acompanhamento");
    const pend = FC.pendencias(cob);
    const meses = M.monthRange(M.addMonths(window.P3.mesAtual(), -12), window.P3.mesAtual()).reverse();
    main.innerHTML = `
      <div class="head"><div><p class="kicker">Tudo do mês num lugar só</p><h1>Fechamento</h1>
        <p>Um card por cobrança: arrendamento, custos, NF ou boleto, textos e repasse. Os passos se marcam sozinhos pelo que já está lançado.</p></div>
        <div class="actions"><label class="f">Mês de referência${window.P3.mesSelect("fcComp", comp, meses)}</label></div></div>
      <style>.fc-kpis .kpi{padding:9px 11px;min-width:0;box-shadow:none}.fc-kpis .kpi small{font-size:10px;letter-spacing:.3px}.fc-kpis .kpi b{font-size:clamp(14px,1.35vw,18px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}@media (max-width:560px){.fc-kpis .kpi{padding:7px 8px}.fc-kpis .kpi small{font-size:9px}.fc-kpis .kpi b{font-size:13px;white-space:normal;overflow:visible}}</style>
      <div class="kpis" style="margin-bottom:14px">
        <div class="kpi lead"><small>Fechados</small><b>${cob.filter(c => c.estado === "fechado").length} de ${cob.length}</b><span>${esc(fmt.mesLongo(comp))}</span></div>
        <div class="kpi"><small>Atrasados</small><b class="${cob.some(c => c.estado === "atrasado") ? "neg" : ""}">${cob.filter(c => c.estado === "atrasado").length}</b><span>prazo passou</span></div>
        <div class="kpi"><small>A repassar</small><b>${fmt.brl(cob.filter(c => c.passos.some(p => p.id === "repasse" && !p.repassado)).reduce((s, c) => s + c.valores.repasse, 0))}</b><span>aos donos</span></div>
      </div>
      ${pend.length ? `<div class="card" style="margin-bottom:16px"><h2>O que falta</h2>
        <div class="table-wrap" style="box-shadow:none"><table><tbody>${pend.slice(0, 6).map(linhaPend).join("")}</tbody></table></div>${pend.length > 6 ? `<details style="margin-top:6px"><summary class="muted" style="cursor:pointer;font-size:13px">Mais ${pend.length - 6} pendência(s)</summary><div class="table-wrap" style="box-shadow:none"><table><tbody>${pend.slice(6).map(linhaPend).join("")}</tbody></table></div></details>` : ""}</div>`
        : cob.length ? `<div class="note ok" style="margin-bottom:16px">Tudo fechado em ${esc(fmt.mesLongo(comp))}.</div>` : ""}
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(440px,100%),1fr));gap:16px;align-items:start">${cob.map(c => cardHtml(c, comp)).join("") || `<div class="empty">Nenhuma cobrança cadastrada.</div>`}</div>
      ${acomp.length ? `<div class="section"><div class="section-head"><div><h2>Só acompanhamento</h2><p>Usinas cujo arrendamento não passa pela P3: faturas, arrendamento e custos do mês.</p></div></div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(360px,100%),1fr));gap:16px;align-items:start">${acomp.map(c => cardHtml(c, comp)).join("")}</div></div>` : ""}`;
    ligar(main, cards, comp);
  }

  function custosDoCard(c, comp) {
    const D = db();
    const lanc = D.custos.filter(x => c.usina_ids.includes(x.usina_id) && x.competencia === comp);
    const prev = window.P3_FINANCEIRO.previstos(D.custosFixos.filter(f => c.usina_ids.includes(f.usina_id)), D.custos, comp, 1);
    return lanc.concat(prev);
  }

  function cardHtml(c, comp) {
    const [rot, tom] = ESTADO[c.estado];
    const D = db();
    const linhaUsina = row => {
      const us = row.usina, um = D.usinaMes.find(x => x.usina_id === us.id && x.competencia === comp) || {};
      // Usina com lote em Créditos arrendados (Garcia): o valor vem de lá, calibrado pelos kWh da fatura.
      if (c.creditos && us.id in c.creditos) {
        const cr = c.creditos[us.id];
        return `<div class="linha-cat" style="align-items:center;gap:8px"><span><b>${esc(us.nome)}</b><small style="display:block" class="muted">pelos kWh dos Créditos arrendados</small></span>
        <span class="inline" style="gap:6px">${cr ? `<span class="right"><b>${fmt.brl(cr.valor)}</b><small style="display:block" class="muted">${fmt.num(cr.kwh, 0)} kWh${cr.pago ? ` · pago ${fmt.data(cr.pago)}` : " · a pagar"}</small></span>` : `<span class="muted" style="font-size:12.5px">mês não lançado</span>`}
        <a class="btn ghost sm" href="#/creditos" title="Abrir Créditos arrendados">Créditos</a></span></div>`;
      }
      const parte = c.cobranca ? (c.cobranca.usinas.find(u => u.id === us.id) || {}).arr : row.arrendamento;
      return `<div class="linha-cat" style="align-items:center;gap:8px"><span><b>${esc(us.nome)}</b><small style="display:block" class="muted">${n(us.arrendamento_mensal) ? `contrato ${fmt.brl(us.arrendamento_mensal)}` : "valor variável"}${parte != null && c.cobranca && parte !== row.arrendamento ? ` · parte deste cliente ${fmt.brl(parte)}` : ""}</small></span>
        <span class="inline" style="gap:6px"><input data-arr="${esc(us.id)}" inputmode="decimal" style="width:110px;text-align:right" value="${um.arrendamento != null && um.arrendamento !== "" ? esc(fmt.num(um.arrendamento, 2)) : ""}" placeholder="${esc(fmt.num(us.arrendamento_mensal || 0, 2))}" aria-label="Arrendamento de ${esc(us.nome)}">
        <button class="btn sm" data-arrok="${esc(us.id)}" title="Gravar o arrendamento do mês (em branco = valor do contrato)">✓</button><button class="btn ghost sm" data-ajustar="${esc(us.id)}" title="Gestão, geração, situação e custos do mês">…</button></span></div>`;
    };
    const usinasSemMov = c.usina_ids.filter(id => !c.usinas.some(r => r.usina_id === id));
    const custos = custosDoCard(c, comp);
    const passoHtml = p => `<div style="display:flex;gap:8px;align-items:flex-start;padding:6px 0;border-top:1px solid var(--line-2)">
      <span style="font-size:16px;line-height:1.2">${p.feito ? "✅" : p.atrasado ? "⛔" : "⬜"}</span>
      <div style="flex:1"><b style="font-size:13.5px">${esc(p.rotulo)}</b>${p.prazo && !p.feito ? ` <small class="${p.atrasado ? "neg" : "muted"}">até ${fmt.data(p.prazo)}</small>` : ""}
        ${p.id === "envio_cliente" && vistoWhats(c, comp) ? `<small style="display:block" class="muted">${esc(vistoWhats(c, comp))}</small>`
          : p.detalhe ? `<small style="display:block" class="muted">${esc(p.detalhe)}</small>` : ""}
        ${p.itens ? `<small style="display:block">${p.itens.map(i => `${i.feito ? "✓" : "○"} ${esc(i.rotulo)}`).join(" · ")}</small>` : ""}
        <div class="inline" style="gap:6px;margin-top:4px;flex-wrap:wrap">${acoes(c, p, comp)}</div></div></div>`;
    return `<div class="card" id="fc-${esc(c.chave.replace(/[^\w-]/g, "_"))}" style="margin:0">
      <div class="usina-card" style="margin-bottom:6px"><div><h2 style="font-size:17px">${esc(c.titulo)}</h2><p class="sub">${esc(c.dono_ids.map(window.P3.nomeDono).join(" / "))}</p></div>
        <div class="right">${badge(rot, tom)}<small style="display:block" class="muted">${c.feitos} de ${c.total} ✓</small></div></div>
      ${c.tipo === "cobranca" ? `<div class="kpis fc-kpis" style="margin:6px 0 10px;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">
        <div class="kpi"><small>Cobrar do cliente</small><b>${fmt.brl(c.valores.cobrar)}</b></div>
        <div class="kpi"><small>Gestão P3</small><b>${fmt.brl(c.valores.gestao)}</b></div>
        <div class="kpi lead"><small>Ao dono</small><b>${fmt.brl(c.valores.repasse)}</b></div></div>${c.divergente ? `<p class="muted" style="margin:-4px 0 10px;font-size:12.5px">⚠ ${[
          Math.abs(c.valores.cobrar - c.calculado.cobrar) > 0.009 ? `A cobrança é a da nota (${fmt.brl(c.valores.cobrar)}); pelo cálculo de hoje seria ${fmt.brl(c.calculado.cobrar)}.` : "",
          c.notaRepasse != null && Math.abs(c.valores.repasse - c.notaRepasse) > 0.009 ? `A nota dizia repassar ${fmt.brl(c.notaRepasse)}; com os custos lançados depois, são ${fmt.brl(c.valores.repasse)}. Ao marcar repassado, a nota é atualizada.` : ""
        ].filter(Boolean).join(" ")}</p>` : ""}` : ""}
      <b style="font-size:12.5px" class="muted">ARRENDAMENTO DO MÊS</b>
      ${c.usinas.map(linhaUsina).join("")}${usinasSemMov.map(id => linhaUsina({ usina: db().by.usinas.get(id), arrendamento: 0 })).join("")}
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px"><b style="font-size:12.5px" class="muted">CUSTOS</b>
        <span class="inline" style="gap:6px">${custos.some(x => x.previsto) ? `<button class="btn sm lime" data-fixos>Lançar fixos</button>` : ""}<button class="btn ghost sm" data-novocusto="${esc(c.usina_ids[0])}">+ custo</button><button class="btn ghost sm" data-parc="${esc(c.usina_ids[0])}">+ parcelado</button></span></div>
      ${custos.length ? custos.map(x => `<div class="linha-cat"><span>${esc(x.descricao)} <small class="muted">${esc(nomeUsina(x.usina_id))}${x.previsto ? " · previsto" : x.status === "pago" ? " · pago" : " · a pagar"}</small></span>
        <span class="inline" style="gap:6px"><b>${fmt.brl(x.valor)}</b>${x.previsto ? "" : `<button class="btn ghost sm" data-edcusto="${esc(x.id)}">editar</button>`}</span></div>`).join("") : `<p class="muted" style="margin:4px 0">Nenhum custo neste mês.</p>`}
      <div style="margin-top:10px">${c.passos.map(passoHtml).join("")}</div>
    </div>`;
  }
  const n = v => Number(v) || 0;
  // Relatório que a ponte do WhatsApp viu sair: o envio tem obs "visto no WhatsApp — contato".
  function vistoWhats(c, comp) {
    const e = extra.envios.find(x => x.tipo === "cliente" && x.cliente_id === c.cliente_id && x.referencia === comp);
    const obs = e ? String(e.obs || "").trim() : "";
    return /^visto no whatsapp/i.test(obs) ? `${e.enviado_em ? `${fmt.data(e.enviado_em)} · ` : ""}${obs}` : "";
  }
  function linhaPend(p) {
    return `<tr data-ir="${esc(p.chave)}" style="cursor:pointer"><td>${esc(p.rotulo)}</td><td class="right" style="white-space:nowrap">${p.prazo ? (p.atrasado ? badge(`atrasado · ${fmt.data(p.prazo)}`, "bad") : badge(fmt.data(p.prazo), "warn")) : `<span class="muted">sem prazo</span>`}</td></tr>`;
  }

  // Botões de cada passo: o que resolve ali mesmo.
  function acoes(c, p, comp) {
    const k = esc(c.chave);
    if (p.id === "faturas") return p.feito ? "" : `<a class="btn sm" href="#/faturas">Lançar faturas</a>`;
    if (p.id === "emissao") return c.regras.map(r => {
      const nota = c.notas.find(x => x.regra_id === r.id);
      const item = r.tipo === "boleto" ? "boleto" : r.emitente === "dono" ? "NF do dono" : "NF";
      return (nota ? `<button class="btn ghost sm" data-vernf="${esc(nota.id)}">Ver ${item}</button>` : `<button class="btn sm primary" data-emitir="${esc(r.id)}">Lançar ${item}</button>`)
        + (Number(r.com_boleto) ? marcaBtn(c, "boleto_nf", "Boleto da NF gerado") : "");
    }).join("");
    if (p.id === "envio_cliente") return `<button class="btn sm${p.feito ? " ghost" : " primary"}" data-txtcli="${k}">${p.feito ? "Ver texto" : "Texto do cliente"}</button>`;
    if (p.id === "cliente_pagou") return marcaBtn(c, "cliente_pagou", "Cliente pagou");
    if (p.id === "repasse") {
      const nota = c.notas.find(x => Number((c.regras.find(r => r.id === x.regra_id) || {}).repasse) === 1);
      const rep = p.manual ? marcaBtn(c, "repasse", `Repasse feito · ${fmt.brl(c.valores.repasse)}`)
        : nota ? (nota.repasse_status === "pago" ? `<span class="muted" style="font-size:12.5px">repassado ${fmt.data(nota.repasse_em)}</span>` : `<button class="btn sm primary" data-repassei="${esc(nota.id)}" data-chave="${k}">Marcar repassado · ${fmt.brl(c.valores.repasse)}</button>`)
        : `<span class="muted" style="font-size:12.5px">lance o boleto/NF primeiro</span>`;
      return rep + `<button class="btn sm${p.textoEnviado ? " ghost" : ""}" data-txtdono="${k}">${p.textoEnviado ? "Ver texto do dono" : "Texto do dono"}</button>`;
    }
    return "";
  }
  function marcaBtn(c, passo, rotulo) {
    const m = extra.marcas.find(x => x.chave === c.chave && x.competencia === ui.comp && x.passo === passo);
    return m ? `<button class="btn ghost sm" data-desmarcar="${esc(m.id)}" title="Desfazer">✓ ${esc(rotulo)}${m.feito_em ? ` · ${fmt.data(m.feito_em)}` : ""}</button>`
      : `<button class="btn sm" data-marcar="${esc(passo)}" data-chave="${esc(c.chave)}">${esc(rotulo)}</button>`;
  }

  async function textoModal(titulo, texto, rotuloMarcar, marcar) {
    const html = `<p class="muted" style="margin:0 0 8px;font-size:12.5px">Dá para ajustar o texto antes de copiar.</p><textarea id="fcTxt" style="width:100%;min-height:340px;font-family:inherit;font-size:13.5px">${esc(texto)}</textarea>
      <p style="margin:8px 0 0"><button type="button" class="btn sm" id="fcCopiar">Só copiar</button></p>`;
    const copiar = async () => { try { await navigator.clipboard.writeText($("#fcTxt").value); toast("Texto copiado.", "ok"); } catch (_) { toast("Não consegui copiar.", "bad"); } };
    const p = modal(titulo, html, { wide: true, saveLabel: rotuloMarcar, onSave: async () => { await copiar(); await marcar(); } });
    $("#fcCopiar").onclick = copiar;
    return p;
  }

  function ligar(main, cards, comp) {
    const achar = chave => cards.find(c => c.chave === chave);
    const atualizar = async () => { await window.P3.load(); await carregar(); desenhar(main); };
    const tentar = f => async (...a) => { try { await f(...a); } catch (e) { toast(e.message, "bad"); } };
    $("#fcComp").onchange = e => { ui.comp = e.target.value; desenhar(main); };
    $$("[data-ir]", main).forEach(tr => tr.onclick = () => { const el = $(`#fc-${tr.dataset.ir.replace(/[^\w-]/g, "_")}`); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); });
    $$("[data-arrok]", main).forEach(b => b.onclick = tentar(async () => {
      const id = b.dataset.arrok, us = db().by.usinas.get(id), campo = b.parentElement.querySelector("[data-arr]");
      const valor = FC.lerArrendamento(campo.value, us);
      await api("fechamento", { method: "PUT", body: { usina_id: id, competencia: comp, arrendamento: valor } });
      toast(`Arrendamento de ${us.nome} gravado: ${fmt.brl(valor)}.`, "ok"); await atualizar();
    }));
    $$("[data-ajustar]", main).forEach(b => b.onclick = tentar(async () => { await window.P3.editarFechamento(b.dataset.ajustar, comp); await atualizar(); }));
    $$("[data-fixos]", main).forEach(b => b.onclick = tentar(async () => { const r = await api("custos/gerar", { method: "POST", body: { competencia: comp } }); toast(`${r.criados} custo(s) lançado(s).`, "ok"); await atualizar(); }));
    $$("[data-novocusto]", main).forEach(b => b.onclick = tentar(async () => { await window.P3.editarCusto(null, { competencia: comp, usina_id: b.dataset.novocusto }); await atualizar(); }));
    $$("[data-parc]", main).forEach(b => b.onclick = tentar(async () => { if (await window.P3.servicoParcelado({ usina_id: b.dataset.parc, inicio: comp })) await atualizar(); }));
    $$("[data-edcusto]", main).forEach(b => b.onclick = tentar(async () => { await window.P3.editarCusto(db().custos.find(x => x.id === b.dataset.edcusto)); await atualizar(); }));
    $$("[data-emitir]", main).forEach(b => b.onclick = tentar(async () => {
      const r = extra.regras.find(x => x.id === b.dataset.emitir);
      await window.P3.notas.editarNf(main, window.P3.notas.novaDaRegra(r, M.addMonths(comp, FC.atrasoNf(r.cliente_id ? db().by.clientes.get(r.cliente_id) : null))));
    }));
    $$("[data-vernf]", main).forEach(b => b.onclick = tentar(async () => { await window.P3.notas.editarNf(main, extra.notas.find(x => x.id === b.dataset.vernf)); }));
    $$("[data-repassei]", main).forEach(b => b.onclick = tentar(async () => {
      const nota = extra.notas.find(x => x.id === b.dataset.repassei), dia = hojeIso(), c = achar(b.dataset.chave);
      // Uma nota de repasse no card: grava o valor de hoje (com os custos lançados depois do boleto).
      const umaSo = c && c.notas.filter(x => Number((c.regras.find(r => r.id === x.regra_id) || {}).repasse) === 1).length === 1;
      const body = { repasse_status: "pago", repasse_em: dia, ...(umaSo ? { repasse_valor: c.valores.repasse, custos_valor: c.custosRepasse } : {}) };
      await api(`notas_fiscais/${encodeURIComponent(nota.id)}`, { method: "PUT", body });
      const q = await window.P3.notas.quitarReembolsos({ ...nota, ...body }, dia);
      toast(`Repasse marcado.${q ? ` ${q} reembolso(s) do dono marcado(s) como recebido(s).` : ""}`, "ok"); await atualizar();
    }));
    $$("[data-marcar]", main).forEach(b => b.onclick = tentar(async () => {
      const chave = b.dataset.chave, passo = b.dataset.marcar;
      const c = achar(chave);
      if (!c) throw new Error("Card não encontrado; recarregue a página.");
      await api("fechamento_marcas", { method: "POST", body: { chave, competencia: comp, passo, feito_em: hojeIso(), valor: passo === "repasse" ? c.valores.repasse : passo === "cliente_pagou" ? c.valores.cobrar : null } });
      toast("Marcado.", "ok"); await atualizar();
    }));
    $$("[data-desmarcar]", main).forEach(b => b.onclick = tentar(async () => {
      if (!await confirmar("Desfazer", "Tirar esta marca do fechamento?", "Desfazer")) return;
      await api(`fechamento_marcas/${encodeURIComponent(b.dataset.desmarcar)}`, { method: "DELETE" }); await atualizar();
    }));
    $$("[data-txtcli]", main).forEach(b => b.onclick = tentar(async () => {
      const c = achar(b.dataset.txtcli);
      let rel = "";
      try { rel = window.P3_RELATORIOS.textoWhats(db(), { cliente_id: c.cliente_id, de: comp, ate: comp }); } catch (e) { rel = `(${e.message})`; }
      const texto = [rel, FC.textoCobranca(c)].filter(Boolean).join("\n\n");
      if (await textoModal(`Texto para ${c.titulo}`, texto, "Copiar e marcar enviado", () => window.P3.envios.marcar("cliente", c.cliente_id, comp))) { toast("Envio marcado.", "ok"); await atualizar(); }
    }));
    $$("[data-txtdono]", main).forEach(b => b.onclick = tentar(async () => {
      const c = achar(b.dataset.txtdono);
      const dono = db().donos.find(d => d.id === c.dono_ids[0]) || {};
      const texto = FC.textoDono(c, db(), dono.idioma);
      if (await textoModal(`Texto para ${c.dono_ids.map(window.P3.nomeDono).join(" / ")}${dono.idioma === "en" ? " (inglês)" : ""}`, texto, "Copiar e marcar enviado",
        async () => { for (const d of c.dono_ids) await window.P3.envios.marcar("dono", d, comp); })) { toast("Envio marcado.", "ok"); await atualizar(); }
    }));
  }

  window.P3.register("fechar", { render });
})();

// Fechamento em cards: um card por cobrança (cliente + usinas) com tudo do mês num lugar só — arrendamento,
// custos, NF/boleto, textos e repasse — e o que ainda falta. As contas vêm de fechamento-cards.js (P3_FECH_CARDS),
// que usa o mesmo motor das outras telas. Os botões de cada passo (P3_FECHAR.acoes) também aparecem em Envios e pagamentos.
(function () {
  "use strict";
  const { esc, $, $$, fmt, api, toast, badge, kpi, modal, confirmar, db, nomeUsina, nomeDono, ver, rota, lk, M } = window.P3;
  const P3 = window.P3, FC = window.P3_FECH_CARDS, F = window.P3_FECHAR, extra = F.dados;
  const n = v => Number(v) || 0;
  const ehMes = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(m || "");
  const idDe = chave => `fc-${String(chave).replace(/[^\w-]/g, "_")}`;
  // "chegando" = a pessoa acabou de abrir o endereço (só então a tela rola até o card); "rateios" = detalhes abertos.
  const ui = { comp: "", troca: "", chegando: true, rateios: new Set() };
  window.addEventListener("hashchange", () => { ui.chegando = true; });
  const ESTADO = { fechado: ["Fechado", "ok"], falta: ["Falta", "warn"], atrasado: ["Atrasado", "bad"] };
  const ORDEM = { atrasado: 0, falta: 1, fechado: 2 };

  // #/fechar/<mês>/<chave>: abre no mês e rola até o card. Sem mês no endereço: o escolhido no Painel ou o mais antigo em aberto.
  async function render(main, params) {
    const [mes, chave] = params || [], ainda = P3.vez(), chegando = ui.chegando, troca = !!mes && ui.troca === mes;
    ui.chegando = false; ui.troca = "";
    if (chegando && !troca) main.innerHTML = `<div class="loading">Carregando o fechamento…</div>`;
    if (!troca) await F.carregar();
    if (!ainda()) return;
    if (troca) P3.state.mes.comp = mes;
    if (ehMes(mes)) ui.comp = mes;
    else if (chegando || !ui.comp) ui.comp = P3.state.mes.comp || F.mesInicial();
    desenhar(main);
    // Arrendamento digitado e ainda não gravado: pergunta antes de sair.
    P3.guardar(() => digitados(main).length > 0);
    if (chegando && chave) setTimeout(() => irPara(chave, "auto"), 60);
  }
  function irPara(chave, modo) {
    const el = document.getElementById(idDe(chave));
    if (!el) return toast("Este card não existe neste mês.", "bad");
    el.scrollIntoView({ behavior: modo, block: "start" });
    if (el.animate) el.animate([{ boxShadow: "0 0 0 3px var(--brand-2)" }, { boxShadow: "0 0 0 3px transparent" }], 1800);
  }
  const digitados = main => $$("[data-arr]", main).filter(i => i.value !== i.defaultValue);
  function listaMeses(comp) {
    const c = P3.competencias(), pontas = [comp, P3.mesAtual(), ...F.mesesAbertos(), ...c].sort();
    return M.monthRange(pontas[0], pontas[pontas.length - 1]).reverse();
  }

  function desenhar(main) {
    const comp = ui.comp;
    const cards = F.cardsDo(comp);
    const cob = cards.filter(c => c.tipo === "cobranca").sort((a, b) => ORDEM[a.estado] - ORDEM[b.estado] || a.titulo.localeCompare(b.titulo));
    const acomp = cards.filter(c => c.tipo === "acompanhamento");
    const pend = FC.pendencias(cob);
    const outros = F.mesesAbertos().filter(m => m !== comp && F.cardsDo(m).some(c => c.tipo === "cobranca" && c.estado !== "fechado"));
    // Usina com movimento no mês e sem card (inativa hoje): só o rateio.
    const noCard = new Set(cards.flatMap(c => c.usina_ids)), fora = P3.calcMes(comp).usinas.filter(u => !noCard.has(u.usina_id));
    const semCard = comp >= FC.INICIO_ENVIOS && comp <= P3.mesAtual() ? F.semCard(comp) : [];
    main.innerHTML = `
      <div class="head"><div><h1>Fechamento</h1>
        <p>Um card por cobrança: arrendamento, custos, NF ou boleto, textos e repasse. Os passos se marcam sozinhos pelo que já está lançado.</p></div>
        <div class="actions"><label class="f">Mês de referência${P3.mesSelect("fcComp", comp, listaMeses(comp))}</label></div></div>
      <style>.fc-kpis .kpi{padding:9px 11px;min-width:0;box-shadow:none}.fc-kpis .kpi small{font-size:10px;letter-spacing:.3px}.fc-kpis .kpi b{font-size:clamp(14px,1.35vw,18px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}@media (max-width:560px){.fc-kpis .kpi{padding:7px 8px}.fc-kpis .kpi small{font-size:9px}.fc-kpis .kpi b{font-size:13px;white-space:normal;overflow:visible}}</style>
      ${outros.length ? `<div class="note info" style="margin-bottom:14px">Também há cobrança em aberto em ${outros.map(m => lk(rota("fechar", m), fmt.mesLongo(m))).join(", ")}.</div>` : ""}
      <div class="kpis" style="margin-bottom:14px">
        ${kpi("Fechados", `${cob.filter(c => c.estado === "fechado").length} de ${cob.length}`, esc(fmt.mesLongo(comp)), "lead")}
        ${kpi("Atrasados", F.vermelho(cob.filter(c => c.estado === "atrasado").length), "prazo passou")}
        ${kpi("A repassar", fmt.brl(cob.filter(c => c.passos.some(p => p.id === "repasse" && !p.repassado)).reduce((s, c) => s + c.valores.repasse, 0)), "aos donos", "", "#/linha")}
      </div>
      ${pend.length ? `<div class="card" style="margin-bottom:16px"><h2>O que falta</h2>
        <div class="table-wrap" style="box-shadow:none"><table><tbody>${pend.slice(0, 6).map(linhaPend).join("")}</tbody></table></div>${pend.length > 6 ? `<details style="margin-top:6px"><summary class="muted" style="cursor:pointer;font-size:13px">Mais ${pend.length - 6} pendência(s)</summary><div class="table-wrap" style="box-shadow:none"><table><tbody>${pend.slice(6).map(linhaPend).join("")}</tbody></table></div></details>` : ""}</div>`
        : cob.length ? `<div class="note ok" style="margin-bottom:16px">Tudo fechado em ${esc(fmt.mesLongo(comp))}.</div>` : ""}
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(440px,100%),1fr));gap:16px;align-items:start">${cob.map(c => cardHtml(c, comp)).join("") || `<div class="empty">Nenhuma cobrança cadastrada.</div>`}</div>
      ${acomp.length ? `<div class="section"><div class="section-head"><div><h2>Só acompanhamento</h2><p>Usinas cujo arrendamento não passa pela P3: faturas, arrendamento, custos e relatório ao dono.</p></div></div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(min(360px,100%),1fr));gap:16px;align-items:start">${acomp.map(c => cardHtml(c, comp)).join("")}</div></div>` : ""}
      ${semCard.length ? `<div class="section"><div class="section-head"><div><h2>Outros relatórios</h2><p>Quem recebe o relatório deste mês e não tem card.</p></div></div>
        <div class="table-wrap"><table><tbody>${semCard.map(F.semCardHtml).join("")}</tbody></table></div></div>` : ""}
      ${fora.length ? `<div class="section"><div class="section-head"><div><h2>Usinas inativas com movimento</h2><p>Só o rateio do mês, sem cobrança.</p></div></div>${fora.map(u => `<div class="card" style="margin-bottom:12px">${F.rateioHtml(u.usina, u, comp)}</div>`).join("")}</div>` : ""}`;
    ligar(main, comp);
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
      // Usina com lote em Créditos arrendados (Gomes): o valor vem de lá, calibrado pelos kWh da fatura.
      if (c.creditos && us.id in c.creditos) {
        const cr = c.creditos[us.id], lote = extra.creditos.lotes.find(l => l.usina_id === us.id) || {};
        return `<div class="linha-cat" style="align-items:center;gap:8px"><span><b>${ver.usina(us.id)}</b><small style="display:block" class="muted">pelos kWh dos Créditos arrendados</small></span>
        <span class="inline" style="gap:6px">${cr ? `<span class="right"><b>${fmt.brl(cr.valor)}</b><small style="display:block" class="muted">${fmt.num(cr.kwh, 0)} kWh${cr.pago ? ` · pago ${fmt.data(cr.pago)}` : " · a pagar"}</small></span>` : `<span class="muted" style="font-size:12.5px">mês não lançado</span>`}
        <a class="btn ghost sm" href="${esc(rota("creditos", lote.id))}" title="Abrir Créditos arrendados">Créditos</a></span></div>`;
      }
      const parte = c.cobranca ? (c.cobranca.usinas.find(u => u.id === us.id) || {}).arr : row.arrendamento;
      return `<div class="linha-cat" style="align-items:center;gap:8px"><span><b>${ver.usina(us.id)}</b><small style="display:block" class="muted">${n(us.arrendamento_mensal) ? `contrato ${fmt.brl(us.arrendamento_mensal)}` : "valor variável"}${parte != null && c.cobranca && parte !== row.arrendamento ? ` · parte deste cliente ${fmt.brl(parte)}` : ""}</small></span>
        <span class="inline" style="gap:6px"><input data-arr="${esc(us.id)}" inputmode="decimal" style="width:110px;text-align:right" value="${um.arrendamento != null && um.arrendamento !== "" ? esc(fmt.num(um.arrendamento, 2)) : ""}" placeholder="${esc(fmt.num(us.arrendamento_mensal || 0, 2))}" aria-label="Arrendamento de ${esc(us.nome)}">
        <button class="btn sm" data-arrok="${esc(us.id)}" title="Gravar o arrendamento do mês (em branco = valor do contrato)" aria-label="Gravar o arrendamento de ${esc(us.nome)}">✓</button><button class="btn ghost sm" data-ajustar="${esc(us.id)}" title="Gestão, geração e custos do mês" aria-label="Ajustar o mês de ${esc(us.nome)}">…</button></span></div>`;
    };
    const usinasSemMov = c.usina_ids.filter(id => !c.usinas.some(r => r.usina_id === id));
    const custos = custosDoCard(c, comp);
    const passoHtml = p => `<div style="display:flex;gap:8px;align-items:flex-start;padding:6px 0;border-top:1px solid var(--line-2)">
      <span style="font-size:16px;line-height:1.2">${p.feito ? "✅" : p.atrasado ? "⛔" : "⬜"}</span>
      <div style="flex:1"><b style="font-size:13.5px">${esc(p.rotulo)}</b>${p.prazo && !p.feito ? ` <small class="${p.atrasado ? "neg" : "muted"}">até ${fmt.data(p.prazo)}</small>` : ""}
        ${noPortal(c, p, comp) ? ` ${badge("já no portal", "info")}` : ""}
        ${p.id === "envio_cliente" && vistoWhats(c, comp) ? `<small style="display:block" class="muted">${esc(vistoWhats(c, comp))}</small>`
          : p.detalhe ? `<small style="display:block" class="muted">${esc(p.detalhe.replace(/(\d{4})-(\d\d)-(\d\d)/g, "$3/$2/$1"))}</small>` : ""}
        ${p.itens ? `<small style="display:block">${p.itens.map(i => `${i.feito ? "✓" : "○"} ${esc(i.rotulo)}`).join(" · ")}</small>` : ""}
        <div class="inline" style="gap:6px;margin-top:4px;flex-wrap:wrap">${acoes(c, p, comp)}</div></div></div>`;
    return `<div class="card" id="${esc(idDe(c.chave))}" style="margin:0;scroll-margin-top:80px">
      <div class="usina-card" style="margin-bottom:6px"><div><h2 style="font-size:17px">${tituloHtml(c)}</h2><p class="sub">${c.dono_ids.map(d => ver.dono(d)).join(" / ")}</p></div>
        <div class="right">${badge(rot, tom)}<small style="display:block" class="muted">${c.feitos} de ${c.total} ✓</small></div></div>
      ${c.tipo === "cobranca" ? `<div class="kpis fc-kpis" style="margin:6px 0 10px;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px">
        ${kpi("Cobrar do cliente", fmt.brl(c.valores.cobrar), "", "", c.notas.length === 1 ? rota("notas", c.notas[0].id) : "")}
        ${kpi("Gestão P3", fmt.brl(c.valores.gestao), "", "", rota("financeiro", "resultado", comp))}
        ${kpi("Ao dono", fmt.brl(c.valores.repasse), "", "lead", c.dono_ids.length === 1 ? rota("relatorios", "dono", c.dono_ids[0], comp) : "")}</div>${c.divergente ? `<p class="muted" style="margin:-4px 0 10px;font-size:12.5px">⚠ ${[
          Math.abs(c.valores.cobrar - c.calculado.cobrar) > 0.009 ? `A cobrança é a da nota (${fmt.brl(c.valores.cobrar)}); pelo cálculo de hoje seria ${fmt.brl(c.calculado.cobrar)}.` : "",
          c.notaRepasse != null && Math.abs(c.valores.repasse - c.notaRepasse) > 0.009 ? `A nota dizia repassar ${fmt.brl(c.notaRepasse)}; com os custos lançados depois, são ${fmt.brl(c.valores.repasse)}. Ao marcar repassado, a nota é atualizada.` : ""
        ].filter(Boolean).join(" ")}</p>` : ""}` : ""}
      <b style="font-size:12.5px" class="muted">ARRENDAMENTO DO MÊS</b>
      ${c.usinas.map(linhaUsina).join("")}${usinasSemMov.map(id => linhaUsina({ usina: db().by.usinas.get(id), arrendamento: 0 })).join("")}
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px"><b style="font-size:12.5px" class="muted">CUSTOS</b>
        <span class="inline" style="gap:6px">${custos.some(x => x.previsto) ? `<button class="btn sm lime" data-fixos="${esc(c.usina_ids.join(","))}">Lançar fixos</button>` : ""}<button class="btn ghost sm" data-novocusto="${esc(c.usina_ids[0])}">+ custo</button><button class="btn ghost sm" data-parc="${esc(c.usina_ids[0])}">+ parcelado</button></span></div>
      ${custos.length ? custos.map(x => `<div class="linha-cat"><span>${esc(x.descricao)} <small class="muted">${esc(nomeUsina(x.usina_id))}${x.previsto ? " · previsto" : x.status === "pago" ? " · pago" : " · a pagar"}</small></span>
        <span class="inline" style="gap:6px"><b>${fmt.brl(x.valor)}</b>${x.previsto ? "" : `<button class="btn ghost sm" data-edcusto="${esc(x.id)}">editar</button>`}</span></div>`).join("") : `<p class="muted" style="margin:4px 0">Nenhum custo neste mês.</p>`}
      <div style="margin-top:10px">${c.passos.map(passoHtml).join("")}</div>
      <details data-rateio="${esc(c.chave)}"${ui.rateios.has(c.chave) ? " open" : ""} style="border-top:1px solid var(--line-2);padding-top:8px;margin-top:4px"><summary style="cursor:pointer;font-weight:600;font-size:13px">Rateio por UC</summary>
        ${c.usina_ids.map(id => F.rateioHtml(db().by.usinas.get(id), c.usinas.find(u => u.usina_id === id), comp)).join("")}</details>
    </div>`;
  }
  const tituloHtml = c => `${c.cliente_id ? `${ver.cliente(c.cliente_id)} · ` : ""}${c.usina_ids.map(id => ver.usina(id)).join(" + ")}`;
  // Relatório daquele mês publicado no portal (do cliente, ou de todos os donos do passo).
  const noPortal = (c, p, comp) => p.id === "envio_cliente" ? window.P3_ENVIOS.noPortal("cliente", c.cliente_id, comp) : !!(p.donos && p.donos.length) && p.donos.every(d => window.P3_ENVIOS.noPortal("dono", d, comp));
  // Relatório que a ponte do WhatsApp viu sair: o envio tem obs "visto no WhatsApp — contato".
  function vistoWhats(c, comp) {
    const e = extra.envios.find(x => x.tipo === "cliente" && x.cliente_id === c.cliente_id && x.referencia === comp);
    const obs = e ? String(e.obs || "").trim() : "";
    return /^visto no whatsapp/i.test(obs) ? `${e.enviado_em ? `${fmt.data(e.enviado_em)} · ` : ""}${obs}` : "";
  }
  function linhaPend(p) {
    return `<tr class="clickable" data-ir="${esc(p.chave)}" tabindex="0"><td>${esc(p.rotulo)}</td><td class="right" style="white-space:nowrap">${p.prazo ? (p.atrasado ? badge(`atrasado · ${fmt.data(p.prazo)}`, "bad") : badge(fmt.data(p.prazo), "warn")) : `<span class="muted">sem prazo</span>`}</td></tr>`;
  }

  // Botões de cada passo: o que resolve ali mesmo. Cada um leva o card e o mês, então valem em qualquer tela.
  function acoes(c, p, comp) {
    const botao = (ac, rotulo, cls, id, dica) => `<button class="btn sm ${cls || ""}" data-ac="${ac}" data-chave="${esc(c.chave)}" data-mes="${comp}"${id ? ` data-id="${esc(id)}"` : ""}${dica ? ` title="${esc(dica)}"` : ""}>${esc(rotulo)}</button>`;
    const marca = (passo, rotulo) => {
      const m = extra.marcas.find(x => x.chave === c.chave && x.competencia === comp && x.passo === passo);
      return m ? botao("desmarcar", `✓ ${rotulo}${m.feito_em ? ` · ${fmt.data(m.feito_em)}` : ""}`, "ghost", m.id, "Desfazer") : botao("marcar", rotulo, "", passo);
    };
    const relatorio = (tipo, id, nome) => `<a class="btn ghost sm" href="${esc(rota("relatorios", tipo, id, comp))}">Abrir relatório${nome ? ` · ${esc(nome)}` : ""}</a>`;
    const relDonos = () => p.donos.map(d => relatorio("dono", d, p.donos.length > 1 ? nomeDono(d) : "")).join("");
    if (p.id === "faturas") {
      if (p.feito) return `<a class="btn ghost sm" href="${esc(rota("faturas", "lista", comp))}">Ver faturas</a>`;
      return `<a class="btn sm" href="#/faturas">Lançar faturas</a>${p.ucs.length && p.ucs.length <= 3 ? p.ucs.map(id => `<small>falta ${ver.uc(id)}</small>`).join(" ") : `<a class="btn ghost sm" href="#/faturas/cobertura">Ver o que falta</a>`}`;
    }
    if (p.id === "emissao") return c.regras.map(r => {
      const nota = c.notas.find(x => x.regra_id === r.id);
      const item = r.tipo === "boleto" ? "boleto" : r.emitente === "dono" ? "NF do dono" : "NF";
      return (nota ? botao("vernf", `Ver ${item}`, "ghost", nota.id) : botao("emitir", `Lançar ${item}`, "primary", r.id)) + (Number(r.com_boleto) ? marca("boleto_nf", "Boleto da NF gerado") : "");
    }).join("");
    if (p.id === "envio_cliente") return botao("txtcli", p.feito ? "Ver texto" : "Texto do cliente", p.feito ? "ghost" : "primary") + relatorio("cliente", c.cliente_id)
      + (p.feito ? botao("desenviar", "Desfazer envio", "ghost", "cliente") : botao("enviado", "Marcar enviado", "ghost", "cliente"));
    if (p.id === "envio_dono") return relDonos() + (p.feito ? botao("desenviar", "Desfazer envio", "ghost", "dono") : botao("enviado", "Marcar enviado", "", "dono"));
    if (p.id === "cliente_pagou") return marca("cliente_pagou", "Cliente pagou");
    if (p.id === "repasse") {
      // Com duas notas de repasse, a próxima a marcar é a que ainda não foi paga.
      const notas = FC.notasDeRepasse(c), nota = notas.find(x => x.repasse_status !== "pago") || notas[0];
      const rep = p.manual ? marca("repasse", `Repasse feito · ${fmt.brl(c.valores.repasse)}`)
        : nota ? (nota.repasse_status === "pago" ? `<span class="muted" style="font-size:12.5px">repassado ${fmt.data(nota.repasse_em)}</span>` : botao("repassei", `Marcar repassado · ${fmt.brl(notas.length === 1 ? c.valores.repasse : nota.repasse_valor)}`, "primary", nota.id))
        : `<span class="muted" style="font-size:12.5px">lance o boleto/NF primeiro</span>`;
      return rep + botao("txtdono", p.textoEnviado ? "Ver texto do dono" : "Texto do dono", p.textoEnviado ? "ghost" : "") + relDonos() + (p.textoEnviado ? botao("desenviar", "Desfazer envio", "ghost", "dono") : "");
    }
    return "";
  }

  // Janela do texto. Se o navegador não deixar copiar, nada é marcado: avisa, e o segundo clique marca sem copiar.
  async function textoModal(titulo, texto, marcar) {
    const html = `<p class="muted" style="margin:0 0 8px;font-size:12.5px">Dá para ajustar o texto antes de copiar.</p><textarea id="fcTxt" aria-label="Texto" style="width:100%;min-height:340px;font-family:inherit;font-size:13.5px">${esc(texto)}</textarea>
      <p style="margin:8px 0 0"><button type="button" class="btn sm" id="fcCopiar">Só copiar</button></p>`;
    let falhou = false;
    const copiar = async () => {
      const ta = $("#fcTxt");
      try { await navigator.clipboard.writeText(ta.value); }
      catch (_) { ta.focus(); ta.select(); if (!document.execCommand("copy")) return false; }
      toast("Texto copiado.", "ok"); return true;
    };
    const p = modal(titulo, html, { wide: true, saveLabel: "Copiar e marcar enviado", guardar: false, onSave: async () => {
      if (!falhou && !await copiar()) { falhou = true; throw new Error("Não consegui copiar: use Ctrl+C no texto. Depois clique de novo para marcar como enviado."); }
      await marcar();
    } });
    $("#fcCopiar").onclick = async () => { if (!await copiar()) toast("Não consegui copiar: use Ctrl+C no texto.", "bad"); };
    return p;
  }

  // O que cada botão faz. "atualizar" redesenha a tela onde ele está.
  const FAZER = {
    async emitir({ comp, id, main, atualizar }) {
      const regra = extra.regras.find(x => x.id === id), cli = regra.cliente_id ? db().by.clientes.get(regra.cliente_id) : null;
      await P3.notas.editarNf(main, P3.notas.novaDaRegra(regra, M.addMonths(comp, FC.atrasoRegra(regra, cli))), atualizar);
    },
    async vernf({ id, main, atualizar }) { await P3.notas.editarNf(main, extra.notas.find(x => x.id === id), atualizar); },
    async repassei({ id, atualizar }) { toast(await P3.notas.repassar(extra.notas.find(x => x.id === id), P3.hoje()), "ok"); await atualizar(); },
    async marcar({ c, comp, id, atualizar }) {
      await api("fechamento_marcas", { method: "POST", body: { chave: c.chave, competencia: comp, passo: id, feito_em: P3.hoje(), valor: id === "repasse" ? c.valores.repasse : id === "cliente_pagou" ? c.valores.cobrar : null } });
      toast("Marcado." + (id === "repasse" ? await P3.notas.quitarDoCard(c, comp, P3.hoje()) : ""), "ok"); await atualizar();
    },
    async desmarcar({ c, comp, id, atualizar }) {
      // Desfazer o repasse também devolve para "a receber" os reembolsos que ele quitou (mesma data).
      const m = extra.marcas.find(x => x.id === id), volta = m && m.passo === "repasse" ? P3.notas.quitadosPor(c, comp, m.feito_em) : [];
      if (!await confirmar("Desfazer", `Tirar esta marca do fechamento?${volta.length ? ` ${volta.length} reembolso(s) do dono recebido(s) em ${fmt.data(m.feito_em)} volta(m) a ficar a receber.` : ""}`, "Desfazer")) return;
      await api(`fechamento_marcas/${encodeURIComponent(id)}`, { method: "DELETE" });
      for (const x of volta) await P3.save("custos", { reembolso_status: "pendente", reembolsado_em: null }, x.id);
      await atualizar();
    },
    async enviado({ c, comp, id, atualizar }) { await enviar(c, comp, id); toast("Envio marcado.", "ok"); await atualizar(); },
    async desenviar({ c, comp, id, atualizar }) {
      if (!await confirmar("Desfazer envio", `Tirar a marca de relatório de ${esc(fmt.mesLongo(comp))} enviado?`, "Desfazer")) return;
      for (const quem of destinos(c, id)) await window.P3_ENVIOS.desfazer(id, quem, comp);
      toast("Envio desmarcado.", "ok"); await atualizar();
    },
    async txtcli({ c, comp, atualizar }) {
      let rel = "";
      try { rel = window.P3_RELATORIOS.textoWhats(db(), { cliente_id: c.cliente_id, de: comp, ate: comp }); } catch (e) { rel = `(${e.message})`; }
      if (await textoModal(`Texto para ${c.titulo}`, [rel, FC.textoCobranca(c)].filter(Boolean).join("\n\n"), () => enviar(c, comp, "cliente"))) { toast("Envio marcado.", "ok"); await atualizar(); }
    },
    async txtdono({ c, comp, atualizar }) {
      const idioma = (db().by.donos.get(c.dono_ids[0]) || {}).idioma;
      if (await textoModal(`Texto para ${c.dono_ids.map(nomeDono).join(" / ")}${idioma === "en" ? " (inglês)" : ""}`, FC.textoDono(c, db(), idioma), () => enviar(c, comp, "dono"))) { toast("Envio marcado.", "ok"); await atualizar(); }
    }
  };
  const destinos = (c, tipo) => tipo === "cliente" ? [c.cliente_id] : (c.passos.find(p => p.donos) || { donos: c.dono_ids }).donos;
  async function enviar(c, comp, tipo) { for (const quem of destinos(c, tipo)) await window.P3_ENVIOS.marcar(tipo, quem, comp); }

  // Roda a função do botão uma vez só (o segundo clique espera) e mostra o erro, se houver.
  const tentar = f => async e => {
    const b = e && e.currentTarget; if (b && b.disabled) return;
    if (b) b.disabled = true;
    try { await f(b); } catch (x) { toast(x.message, "bad"); } finally { if (b) b.disabled = false; }
  };
  function ligarAcoes(main, atualizar) {
    $$("[data-ac]", main).forEach(b => b.onclick = tentar(async () => {
      const comp = b.dataset.mes, c = F.cardsDo(comp).find(x => x.chave === b.dataset.chave);
      if (!c) throw new Error("Card não encontrado; recarregue a página.");
      await FAZER[b.dataset.ac]({ c, comp, id: b.dataset.id, main, atualizar });
    }));
    // Relatório de quem não tem card.
    $$("[data-semcard]", main).forEach(b => b.onclick = tentar(async () => {
      const [tipo, id, ref, fazer] = b.dataset.semcard.split("|");
      await window.P3_ENVIOS[fazer](tipo, id, ref);
      toast(fazer === "marcar" ? "Envio marcado." : "Envio desmarcado.", "ok"); await atualizar();
    }));
  }
  Object.assign(F, { acoes, ligarAcoes, tentar, tituloHtml });

  function ligar(main, comp) {
    const atualizar = async () => {
      const ainda = P3.vez();
      await P3.load(); await F.carregar();
      if (!ainda()) return;
      // O que foi digitado em outro campo e ainda não gravado continua lá.
      const antes = digitados(main).map(i => [i.dataset.arr, i.value]);
      desenhar(main);
      for (const [id, v] of antes) { const i = $$("[data-arr]", main).find(x => x.dataset.arr === id); if (i) i.value = v; }
    };
    const em = (sel, f) => $$(sel, main).forEach(b => b.onclick = tentar(f));
    ligarAcoes(main, atualizar);
    $("#fcComp").onchange = e => { const mes = e.target.value; e.target.value = comp; ui.troca = mes; P3.go(rota("fechar", mes)); };
    $$("[data-ir]", main).forEach(tr => { tr.onclick = () => irPara(tr.dataset.ir, "smooth"); tr.onkeydown = e => { if (e.key === "Enter") irPara(tr.dataset.ir, "smooth"); }; });
    $$("[data-rateio]", main).forEach(d => { d.ontoggle = () => ui.rateios[d.open ? "add" : "delete"](d.dataset.rateio); });
    $$("[data-arr]", main).forEach(i => { i.onkeydown = e => { if (e.key === "Enter") i.parentElement.querySelector("[data-arrok]").click(); }; });
    em("[data-arrok]", async b => {
      const id = b.dataset.arrok, us = db().by.usinas.get(id), campo = b.parentElement.querySelector("[data-arr]");
      const valor = FC.lerArrendamento(campo.value, us);
      await api("fechamento", { method: "PUT", body: { usina_id: id, competencia: comp, arrendamento: valor } });
      campo.defaultValue = campo.value;
      toast(`Arrendamento de ${us.nome} gravado: ${fmt.brl(valor)}.`, "ok"); await atualizar();
    });
    em("[data-ajustar]", b => P3.editarFechamento(b.dataset.ajustar, comp, atualizar));
    $$("[data-status]", main).forEach(s => s.onchange = async () => {
      try { await api("fechamento", { method: "PUT", body: { usina_id: s.dataset.status, competencia: comp, status: s.value } }); toast("Situação atualizada.", "ok"); }
      catch (e) { toast(e.message, "bad"); }
      await atualizar();
    });
    em("[data-fixos]", async b => { const x = await api("custos/gerar", { method: "POST", body: { competencia: comp, usina_ids: b.dataset.fixos.split(",") } }); toast(`${x.criados} custo(s) lançado(s).`, "ok"); await atualizar(); });
    // A janela de custo já recarrega a tela sozinha ao salvar.
    em("[data-novocusto]", b => P3.editarCusto(null, { competencia: comp, usina_id: b.dataset.novocusto }));
    em("[data-edcusto]", b => P3.editarCusto(db().custos.find(x => x.id === b.dataset.edcusto)));
    em("[data-parc]", async b => { if (await P3.servicoParcelado({ usina_id: b.dataset.parc, inicio: comp })) await atualizar(); });
  }

  P3.register("fechar", { render });
  // A tela detalhada virou o "Rateio por UC" de cada card.
  P3.desviar("fechamento", p => p[0] ? rota("fechar", p[0]) : "#/fechar");
})();

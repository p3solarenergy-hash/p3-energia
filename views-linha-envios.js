// Envios e pagamentos: o que vence quando, para quem e de qual período — sem escolher mês.
// As contas vêm de linha-envios.js (P3_LINHA), que achata os cards do Fechamento (fechamento-cards.js) de out/26 até
// o mês passado. Nenhuma regra nova de "feito": o que a tela grava é o mesmo que os botões do card gravam.
// Sugestões do WhatsApp (comprovante de pagamento/repasse) nunca marcam sozinhas: o Eduardo confirma ou descarta.
(function () {
  "use strict";
  const { esc, $, $$, fmt, api, toast, kpi, badge, modal, db } = window.P3;
  const FC = window.P3_FECH_CARDS, L = window.P3_LINHA;

  // Contatos de cobrança (cópia de whatsapp-ponte/contatos-cobranca.json sem os ids do WhatsApp; nada de telefone aqui).
  const CONTATOS = [
    { nome: "Mariana Dequech", cliente_id: "c_norton" },
    { nome: "Elaine Prisma", cliente_id: "c_prisma" },
    { nome: "Prisma", cliente_id: "c_prisma" },
    { nome: "Gustavo - Financeiro Prisma", cliente_id: "c_prisma" },
    { nome: "Marcela Prisma", cliente_id: "c_prisma" },
    { nome: "João (Posto Malassise/R.K)", cliente_id: "c_stareast" },
    { nome: "Neto Malassise", cliente_id: "c_stareast" },
    { nome: "Manoel Cruz Malassise Neto", cliente_id: "c_stareast" },
    { nome: "Grupo Torre Valência", cliente_id: "c_torrevalencia" },
    { nome: "Ronnie Muller", dono_id: "d_ots" },
    { nome: "Thiago Miksza", dono_id: "d_miksza" },
    { nome: "Rodney Meditrônica", dono_id: "do_rodney" }
  ];
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const TIPO = { pagamento: "comprovante de pagamento", repasse: "comprovante de repasse", relatorio: "relatório", nf: "NF", boleto: "boleto", documento: "documento" };
  const ui = { cli: "" };
  const extra = { regras: [], notas: [], envios: [], marcas: [], creditos: { lotes: [], movs: [] }, vistos: [], contatos: CONTATOS };

  // Datas sempre no fuso de Brasília (o aviso chega em UTC: 23:30 do dia 30 é dia 30, não dia 1º).
  const diaBr = d => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
  const hojeBr = () => diaBr(new Date());
  const diaDoAviso = em => { const d = new Date(em); return isNaN(d) ? null : diaBr(d); };
  const ddmm = iso => iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : "—";
  const mesCurto = mk => mk ? `${MESES[Number(mk.slice(5, 7)) - 1]}/${mk.slice(2, 4)}` : "";
  const diasEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
  const ancora = chave => String(chave).replace(/[^\w-]/g, "_");

  async function carregar() {
    const [regras, notas, envios, marcas, lotes, movs, vistos] = await Promise.all(
      ["nf_regras", "notas_fiscais", "envios", "fechamento_marcas", "creditos_lotes", "creditos_mov", "envios_vistos"].map(t => api(t)));
    Object.assign(extra, { regras, notas, envios, marcas, creditos: { lotes, movs }, vistos });
  }
  const linha = () => L.montarLinha(db(), extra, hojeBr());

  // Número no menu: itens atrasados + sugestões novas.
  function marcarMenu(r) {
    const el = $("#lnAlert"); if (!el) return;
    const q = r.grupos.atrasado.length + r.sugestoes.length;
    el.hidden = !q; el.textContent = q;
  }
  setTimeout(() => carregar().then(() => marcarMenu(linha())).catch(() => {}), 2500);

  async function render(main) {
    main.innerHTML = `<div class="loading">Carregando envios e pagamentos…</div>`;
    try { await carregar(); } catch (e) { main.innerHTML = `<div class="note bad">${esc(e.message)}</div>`; return; }
    if (window.P3.state.route !== "linha") return;
    desenhar(main);
  }

  function desenhar(main) {
    const r = linha();
    marcarMenu(r);
    const g = r.grupos;
    const clientes = [...new Map(r.itens.map(i => [i.cliente_id || i.chave, i.titulo])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
    if (ui.cli && !clientes.some(([id]) => id === ui.cli)) ui.cli = "";
    const filtra = lista => ui.cli ? lista.filter(i => (i.cliente_id || i.chave) === ui.cli) : lista;
    const chip = (v, l) => `<button class="btn sm ${ui.cli === v ? "primary" : "ghost"}" data-cli="${esc(v)}">${esc(l)}</button>`;
    main.innerHTML = `
      <div class="head"><div><p class="kicker">Por data de vencimento</p><h1>Envios e pagamentos</h1>
        <p>Relatórios, NF/boleto, pagamento do cliente e repasse ao dono, de ${esc(mesCurto(L.mesesAbertos(hojeBr())[0] || ""))} até o mês passado. O que aparece no WhatsApp entra sozinho; pagamento e repasse só com a sua confirmação.</p></div></div>
      <div class="kpis" style="margin-bottom:14px">
        <div class="kpi"><small>Atrasados</small><b class="${g.atrasado.length ? "neg" : ""}">${g.atrasado.length}</b><span>prazo passou</span></div>
        ${kpi("Esta semana", String(g.semana.length), "vence em até 7 dias")}
        ${kpi("Em dia", String(g.proximos.length), "vence depois")}
        ${kpi("Sugestões", String(r.sugestoes.length), "do WhatsApp, a confirmar", r.sugestoes.length ? "lead" : "")}
      </div>
      ${r.sugestoes.length ? `<div class="card" style="margin-bottom:16px;border-left:4px solid var(--warn)"><h2>⚠ Sugestões do WhatsApp</h2>
        <p class="muted" style="margin:0 0 6px;font-size:13px">Comprovantes vistos nas conversas de cobrança. Nada é marcado sem você confirmar.</p>
        <div class="table-wrap" style="box-shadow:none"><table><tbody>${r.sugestoes.map(sugestaoHtml).join("")}</tbody></table></div></div>` : ""}
      ${clientes.length > 1 ? `<div class="ob-filtros"><div class="ob-chips">${chip("", "Todos")}${clientes.map(([id, nome]) => chip(id, nome)).join("")}</div></div>` : ""}
      ${grupo("Atrasado", "O prazo já passou.", filtra(g.atrasado), "bad")}
      ${grupo("Esta semana", "Vence de hoje até 7 dias.", filtra(g.semana), "warn")}
      ${grupo("Próximos", "Vence depois desta semana.", filtra(g.proximos), "")}
      <details class="section"${g.atrasado.length + g.semana.length + g.proximos.length ? "" : " open"}><summary style="cursor:pointer"><b>Feitos</b> <span class="muted">(${filtra(g.feitos).length}, últimos 60 dias)</span></summary>
        ${tabela(filtra(g.feitos))}</details>`;
    ligar(main, r);
  }

  function grupo(titulo, sub, itens, tom) {
    return `<div class="section"><div class="section-head"><div><h2>${esc(titulo)} ${itens.length ? badge(String(itens.length), tom) : ""}</h2><p>${esc(sub)}</p></div></div>
      ${itens.length ? tabela(itens) : `<div class="empty">Nada aqui.</div>`}</div>`;
  }

  function tabela(itens) {
    if (!itens.length) return `<div class="empty">Nada aqui.</div>`;
    return `<div class="table-wrap"><table><thead><tr><th>Data</th><th>Cliente</th><th>O quê</th><th>Para quem</th><th>Situação</th><th></th></tr></thead>
      <tbody>${itens.map(itemHtml).join("")}</tbody></table></div>`;
  }

  // Avisos de NF/boleto/documento não marcam passo: aparecem como prova a mais no item do mesmo cliente e período.
  function vistosDoItem(i) {
    if (i.passo !== "emissao" && i.passo !== "envio_cliente") return [];
    const tipos = i.passo === "emissao" ? ["nf", "boleto"] : ["documento"];
    return extra.vistos.filter(v => tipos.includes(v.tipo) && v.cliente_id && v.cliente_id === i.cliente_id && v.referencia === i.referencia && v.situacao !== "descartado");
  }

  function situacao(i) {
    const hoje = hojeBr();
    if (i.feito) {
      const p = i.prova || {};
      const txt = p.origem === "whatsapp" ? "visto no WhatsApp" : p.origem === "nota" ? p.texto : "marcado por você";
      return `✅ ${p.quando ? `${esc(ddmm(p.quando))} — ` : ""}${esc(txt)}`;
    }
    const falta = (i.falta || []).length ? ` <small class="muted">falta ${esc(i.falta.join(", "))}</small>` : "";
    if (!i.data) return `<span class="muted">sem prazo</span>${falta}`;
    if (i.atrasado) { const d = diasEntre(i.data, hoje); return badge(`atrasado ${d} dia${d === 1 ? "" : "s"}`, "bad") + falta; }
    if (i.data === hoje) return badge("vence hoje", "warn") + falta;
    return badge("falta", "warn") + falta;
  }

  function itemHtml(i) {
    const mais = vistosDoItem(i).map(v => `<small style="display:block" class="muted">📎 ${esc(TIPO[v.tipo] || v.tipo)} visto no WhatsApp ${esc(ddmm(diaDoAviso(v.em)))}${v.contato ? ` — ${esc(v.contato)}` : ""}</small>`).join("");
    return `<tr><td style="white-space:nowrap"><b>${esc(ddmm(i.data))}</b></td><td>${esc(i.titulo)}</td>
      <td>${esc(i.rotulo)}</td><td>${i.para.length ? esc(i.para.join(", ")) : `<span class="muted">—</span>`}</td>
      <td>${situacao(i)}${mais}</td>
      <td class="right"><a class="btn ghost sm" href="#/fechar/${encodeURIComponent(i.referencia)}/${encodeURIComponent(i.chave)}">Abrir card</a></td></tr>`;
  }

  function sugestaoHtml(v) {
    const quem = v.contato || (v.cliente_id ? window.P3.nomeCliente(v.cliente_id) : window.P3.nomeDono(v.dono_id));
    const ref = v.referencia ? ` — referente a ${esc(mesCurto(v.referencia))}?` : "";
    return `<tr><td><b>${esc(quem)}</b> mandou ${esc(TIPO[v.tipo] || v.tipo)}${v.arquivo_nome ? ` <small class="muted">(${esc(v.arquivo_nome)})</small>` : ""} ${esc(ddmm(diaDoAviso(v.em)))}${ref}</td>
      <td class="right" style="white-space:nowrap"><button class="btn sm primary" data-sim="${esc(v.id)}">${v.tipo === "repasse" ? "É repasse" : "É pagamento"}</button>
      <button class="btn ghost sm" data-nao="${esc(v.id)}">Não é</button></td></tr>`;
  }

  // Cards e meses em que o passo do aviso ainda está pendente, do mais antigo ao mais novo.
  function candidatos(v) {
    const passo = v.tipo === "repasse" ? "repasse" : "cliente_pagou";
    const out = [];
    for (const mes of L.mesesAbertos(hojeBr())) {
      for (const c of FC.montarCards(db(), mes, { ...extra, hoje: hojeBr() })) {
        if (c.tipo !== "cobranca") continue;
        if (passo === "cliente_pagou" ? c.cliente_id !== v.cliente_id : !(v.dono_id && c.dono_ids.includes(v.dono_id))) continue;
        const p = c.passos.find(x => x.id === passo);
        if (!p) continue;
        const pendente = passo === "repasse" ? !p.repassado : !p.feito;
        // Repasse pela nota: sem nota de repasse lançada (e ainda não paga) não há o que marcar.
        const semNota = passo === "repasse" && !p.manual && !c.notas.some(x => x.repasse_status !== "pago" && Number((c.regras.find(r => r.id === x.regra_id) || {}).repasse) === 1);
        if (pendente) out.push({ mes, card: c, passo: p, semNota });
      }
    }
    return out;
  }

  // Grava o mesmo que o botão do card grava (fechamento_marcas, ou a nota de repasse + reembolsos do dono).
  async function gravarPasso(cand, dia) {
    const { mes, card: c, passo: p } = cand;
    if (p.id === "cliente_pagou") {
      await api("fechamento_marcas", { method: "POST", body: { chave: c.chave, competencia: mes, passo: "cliente_pagou", feito_em: dia, valor: c.valores.cobrar } });
      return "Pagamento do cliente marcado.";
    }
    if (p.manual) {
      await api("fechamento_marcas", { method: "POST", body: { chave: c.chave, competencia: mes, passo: "repasse", feito_em: dia, valor: c.valores.repasse } });
      return "Repasse marcado.";
    }
    const notasRep = c.notas.filter(x => Number((c.regras.find(r => r.id === x.regra_id) || {}).repasse) === 1);
    const nota = notasRep.find(x => x.repasse_status !== "pago");
    if (!nota) throw new Error("Lance o boleto/NF deste mês primeiro (o repasse é marcado na nota).");
    const umaSo = notasRep.length === 1;
    const body = { repasse_status: "pago", repasse_em: dia, ...(umaSo ? { repasse_valor: c.valores.repasse, custos_valor: c.custosRepasse } : {}) };
    await api(`notas_fiscais/${encodeURIComponent(nota.id)}`, { method: "PUT", body });
    const q = await window.P3.notas.quitarReembolsos({ ...nota, ...body }, dia);
    return `Repasse marcado.${q ? ` ${q} reembolso(s) do dono marcado(s) como recebido(s).` : ""}`;
  }

  async function confirmarSugestao(v) {
    const cands = candidatos(v);
    const quem = v.tipo === "repasse" ? "repasse ao dono" : "pagamento do cliente";
    if (!cands.length) {
      toast(`Nenhum card com ${quem} pendente para este contato. Marque à mão no Fechamento ou clique "Não é".`, "bad");
      return false;
    }
    const valor = c => v.tipo === "repasse" ? c.valores.repasse : c.valores.cobrar;
    const padrao = cands.findIndex(x => !x.semNota);
    if (padrao < 0) { toast("O repasse deste dono é marcado na nota: lance o boleto/NF do mês antes.", "bad"); return false; }
    const html = `<p style="margin:0 0 10px">${esc(v.contato || "")} · ${esc(TIPO[v.tipo] || v.tipo)} de ${esc(ddmm(diaDoAviso(v.em)))}${v.arquivo_nome ? ` <small class="muted">(${esc(v.arquivo_nome)})</small>` : ""}</p>
      <label class="f">Card e mês de referência<select id="lnCand">${cands.map((x, k) => `<option value="${k}"${x.semNota ? " disabled" : ""}${k === padrao ? " selected" : ""}>${esc(x.card.titulo)} — ${esc(mesCurto(x.mes))} · ${x.semNota ? "lance a nota antes" : esc(fmt.brl(valor(x.card)))}</option>`).join("")}</select></label>
      <label class="f" style="margin-top:8px">Data do ${v.tipo === "repasse" ? "repasse" : "pagamento"}<input type="date" id="lnDia" value="${esc(diaDoAviso(v.em) || hojeBr())}"></label>
      <p class="muted" style="margin:8px 0 0;font-size:12.5px">A data vem da mensagem do WhatsApp; ajuste se o ${v.tipo === "repasse" ? "repasse" : "pagamento"} foi em outro dia. Grava o mesmo que o botão do card no Fechamento.</p>`;
    return modal(`Confirmar ${quem}`, html, {
      saveLabel: "Confirmar", onSave: async bg => {
        const cand = cands[Number($("#lnCand", bg).value)];
        if (!cand || cand.semNota) throw new Error("Lance o boleto/NF deste mês antes de marcar o repasse.");
        const dia = $("#lnDia", bg).value || hojeBr();
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dia)) throw new Error("Data inválida.");
        // Primeiro a marca; só depois o aviso vira "confirmado" (se a marca falhar, o aviso continua aqui).
        const msg = await gravarPasso(cand, dia);
        await api(`envios_vistos/${encodeURIComponent(v.id)}`, { method: "PUT", body: { situacao: "confirmado", marcado_em: hojeBr() } });
        toast(cand.passo.id === "repasse" && !cand.passo.textoEnviado ? `${msg.replace(/\.$/, "")} — falta o texto do dono.` : msg, "ok");
        return true;
      }
    });
  }

  function ligar(main, r) {
    const tentar = f => async (...a) => { try { await f(...a); } catch (e) { toast(e.message, "bad"); } };
    const atualizar = async () => { await window.P3.load(); await carregar(); if (window.P3.state.route === "linha") desenhar(main); };
    const achar = id => r.sugestoes.find(x => String(x.id) === id);
    $$("[data-cli]", main).forEach(b => b.onclick = () => { ui.cli = b.dataset.cli; desenhar(main); });
    $$("[data-sim]", main).forEach(b => b.onclick = tentar(async () => {
      const v = achar(b.dataset.sim); if (!v) return;
      if (await confirmarSugestao(v)) await atualizar();
    }));
    $$("[data-nao]", main).forEach(b => b.onclick = tentar(async () => {
      const v = achar(b.dataset.nao); if (!v) return;
      await api(`envios_vistos/${encodeURIComponent(v.id)}`, { method: "PUT", body: { situacao: "descartado", marcado_em: hojeBr() } });
      toast("Sugestão descartada.", "ok"); await atualizar();
    }));
  }

  window.P3.register("linha", { render });
})();

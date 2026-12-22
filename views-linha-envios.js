// Envios e pagamentos: o que vence quando, para quem e de qual período — sem escolher mês.
// As contas vêm de linha-envios.js (P3_LINHA), que achata os cards do Fechamento (fechamento-cards.js) de out/26 até
// o mês passado. Nenhuma regra nova de "feito": os botões de cada linha são os mesmos do card (P3_FECHAR.acoes).
// Sugestões do WhatsApp (comprovante de pagamento/repasse) nunca marcam sozinhas: o Eduardo confirma ou descarta.
(function () {
  "use strict";
  const { esc, $, $$, fmt, api, toast, kpi, badge, modal, db, nomeCliente, ver, rota, lk } = window.P3;
  const FC = window.P3_FECH_CARDS, L = window.P3_LINHA, F = window.P3_FECHAR, extra = F.dados;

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
  extra.contatos = CONTATOS;

  // Datas sempre no fuso de Brasília (o aviso chega em UTC: 23:30 do dia 30 é dia 30, não dia 1º).
  const diaBr = d => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
  const hojeBr = () => diaBr(new Date());
  const diaDoAviso = em => { const d = new Date(em); return isNaN(d) ? null : diaBr(d); };
  const ddmm = iso => iso ? `${String(iso).slice(8, 10)}/${String(iso).slice(5, 7)}` : "—";
  const mesCurto = mk => mk ? `${MESES[Number(mk.slice(5, 7)) - 1]}/${mk.slice(2, 4)}` : "";
  const diasEntre = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

  async function render(main) {
    const ainda = window.P3.vez();
    main.innerHTML = `<div class="loading">Carregando envios e pagamentos…</div>`;
    await F.carregar();
    if (ainda()) desenhar(main);
  }

  function desenhar(main) {
    const r = F.linha(), semCard = F.semCardHoje();
    const g = r.grupos;
    const clientes = [...new Map(r.itens.map(i => [i.cliente_id || i.chave, i.cliente_id ? nomeCliente(i.cliente_id) : i.titulo])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
    if (ui.cli && !clientes.some(([id]) => id === ui.cli)) ui.cli = "";
    const filtra = lista => ui.cli ? lista.filter(i => (i.cliente_id || i.chave) === ui.cli) : lista;
    const chip = (v, l) => `<button class="btn sm ${ui.cli === v ? "primary" : "ghost"}" data-cli="${esc(v)}">${esc(l)}</button>`;
    main.innerHTML = `
      <div class="head"><div><h1>Envios e pagamentos</h1>
        <p>Relatórios, NF/boleto, pagamento do cliente e repasse ao dono, de ${esc(mesCurto(L.mesesAbertos(hojeBr())[0] || ""))} até o mês passado. O que aparece no WhatsApp entra sozinho; pagamento e repasse só com a sua confirmação.</p></div></div>
      <div class="kpis" style="margin-bottom:14px">
        ${kpi("Atrasados", F.vermelho(g.atrasado.length), "prazo passou")}
        ${kpi("Esta semana", String(g.semana.length), "vence em até 7 dias")}
        ${kpi("Em dia", String(g.proximos.length), "vence depois")}
        ${kpi("Sugestões", String(r.sugestoes.length), "do WhatsApp, a confirmar", r.sugestoes.length ? "lead" : "")}
      </div>
      ${r.sugestoes.length ? `<div class="card" style="margin-bottom:16px;border-left:4px solid var(--warn)"><h2>⚠ Sugestões do WhatsApp</h2>
        <p class="muted" style="margin:0 0 6px;font-size:13px">Comprovantes vistos nas conversas de cobrança. Nada é marcado sem você confirmar.</p>
        <div class="table-wrap" style="box-shadow:none"><table><tbody>${r.sugestoes.map(sugestaoHtml).join("")}</tbody></table></div></div>` : ""}
      ${clientes.length > 1 ? `<div class="ob-filtros"><div class="ob-chips">${chip("", "Todos")}${clientes.map(([id, nome]) => chip(id, nome)).join("")}</div></div>` : ""}
      ${filtra([...g.atrasado, ...g.semana, ...g.proximos]).length ? "" : `<div class="note ok">Nada pendente${ui.cli ? " deste cliente" : ""}.</div>`}
      ${grupo("Atrasado", "O prazo já passou.", filtra(g.atrasado), "bad")}
      ${grupo("Esta semana", "Vence de hoje até 7 dias.", filtra(g.semana), "warn")}
      ${grupo("Próximos", "Vence depois desta semana.", filtra(g.proximos), "")}
      ${semCard.length ? `<div class="section"><div class="section-head"><div><h2>Outros relatórios a enviar</h2><p>Quem recebe relatório neste mês e não tem card no Fechamento.</p></div></div>
        <div class="table-wrap"><table><tbody>${semCard.map(F.semCardHtml).join("")}</tbody></table></div></div>` : ""}
      <details class="section"${g.atrasado.length + g.semana.length + g.proximos.length ? "" : " open"}><summary style="cursor:pointer"><b>Feitos</b> <span class="muted">(${filtra(g.feitos).length}, últimos 60 dias)</span></summary>
        ${tabela(filtra(g.feitos))}</details>`;
    ligar(main, r);
  }

  const grupo = (titulo, sub, itens, tom) => !itens.length ? "" : `<div class="section"><div class="section-head"><div><h2>${esc(titulo)} ${badge(String(itens.length), tom)}</h2><p>${esc(sub)}</p></div></div>
      ${tabela(itens)}</div>`;

  function tabela(itens) {
    if (!itens.length) return `<div class="empty">Nada aqui.</div>`;
    return `<div class="table-wrap linha-tab"><table><thead><tr><th>Data</th><th>Cliente</th><th>O quê</th><th>Para quem</th><th>Situação</th><th></th></tr></thead>
      <tbody>${itens.map(itemHtml).join("")}</tbody></table></div>`;
  }

  // Avisos de NF/boleto (emissão) e de relatório (envio ao cliente) não marcam passo: são prova a mais no item.
  // A escolha é de linha-envios.js (item.vistos); aqui só desenha. Envio já provado pelo WhatsApp não repete a linha.
  function vistosDoItem(i) {
    const lista = i.vistos || [];
    return i.passo === "envio_cliente" && i.prova && i.prova.origem === "whatsapp" ? [] : lista;
  }

  function situacao(i) {
    const hoje = hojeBr();
    if (i.feito) {
      const p = i.prova || {};
      const nota = p.origem === "nota" && i.card.notas[0];
      const txt = nota ? ver.nota(nota.id, p.texto) : p.origem === "whatsapp" ? "visto no WhatsApp" : "marcado por você";
      return `✅ ${p.quando ? `${esc(ddmm(p.quando))} — ` : ""}${txt}`;
    }
    const falta = (i.falta || []).length ? ` <small class="muted">falta ${esc(i.falta.join(", "))}</small>` : "";
    if (!i.data) return `<span class="muted">sem prazo</span>${falta}`;
    if (i.atrasado) { const d = diasEntre(i.data, hoje); return badge(`atrasado ${d} dia${d === 1 ? "" : "s"}`, "bad") + falta; }
    if (i.data === hoje) return badge("vence hoje", "warn") + falta;
    return badge("falta", "warn") + falta;
  }

  function itemHtml(i) {
    const mais = vistosDoItem(i).map(v => `<small style="display:block" class="muted">📎 ${esc(TIPO[v.tipo] || v.tipo)} visto no WhatsApp ${esc(ddmm(diaDoAviso(v.em)))}${v.contato ? ` — ${esc(v.contato)}` : ""}</small>`).join("");
    const passo = i.card.passos.find(p => p.id === i.passo), card = rota("fechar", i.referencia, i.chave);
    const para = passo.donos ? passo.donos.map(d => ver.dono(d)).join(", ") : esc(i.para.join(", "));
    return `<tr><td style="white-space:nowrap"><b>${esc(ddmm(i.data))}</b></td><td>${F.tituloHtml(i.card)}</td>
      <td>${lk(card, i.rotulo, "Abrir o card no Fechamento")}</td><td>${para || `<span class="muted">—</span>`}</td>
      <td>${situacao(i)}${mais}</td>
      <td><div class="inline" style="gap:6px;justify-content:flex-end">${i.feito ? "" : F.acoes(i.card, passo, i.referencia)}<a class="btn ghost sm" href="${esc(card)}">Abrir card</a></div></td></tr>`;
  }

  function sugestaoHtml(v) {
    const quem = v.contato || (v.cliente_id ? window.P3.nomeCliente(v.cliente_id) : window.P3.nomeDono(v.dono_id));
    const ref = v.referencia ? ` — referente a ${esc(mesCurto(v.referencia))}?` : "";
    return `<tr><td><b>${v.cliente_id ? ver.cliente(v.cliente_id, quem) : ver.dono(v.dono_id, quem)}</b> mandou ${esc(TIPO[v.tipo] || v.tipo)}${v.arquivo_nome ? ` <small class="muted">(${esc(v.arquivo_nome)})</small>` : ""} ${esc(ddmm(diaDoAviso(v.em)))}${ref}</td>
      <td class="right" style="white-space:nowrap"><button class="btn sm primary" data-sim="${esc(v.id)}">${v.tipo === "repasse" ? "É repasse" : "É pagamento"}</button>
      <button class="btn ghost sm" data-nao="${esc(v.id)}">Não é</button></td></tr>`;
  }

  // Cards e meses em que o passo do aviso ainda está pendente, do mais antigo ao mais novo.
  function candidatos(v) {
    const passo = v.tipo === "repasse" ? "repasse" : "cliente_pagou";
    const out = [];
    for (const mes of L.mesesAbertos(hojeBr())) {
      for (const c of F.cardsDo(mes)) {
        if (c.tipo !== "cobranca") continue;
        if (passo === "cliente_pagou" ? c.cliente_id !== v.cliente_id : !(v.dono_id && c.dono_ids.includes(v.dono_id))) continue;
        const p = c.passos.find(x => x.id === passo);
        if (!p) continue;
        const pendente = passo === "repasse" ? !p.repassado : !p.feito;
        // Repasse pela nota: sem nota de repasse lançada (e ainda não paga) não há o que marcar.
        const semNota = passo === "repasse" && !p.manual && !FC.notasDeRepasse(c).some(x => x.repasse_status !== "pago");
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
    const nota = FC.notasDeRepasse(c).find(x => x.repasse_status !== "pago");
    if (!nota) throw new Error("Lance o boleto/NF deste mês primeiro (o repasse é marcado na nota).");
    return window.P3.notas.repassar(nota, dia);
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
    const atualizar = async () => { const ainda = window.P3.vez(); await window.P3.load(); await F.carregar(); if (ainda()) desenhar(main); };
    const achar = id => r.sugestoes.find(x => String(x.id) === id), tentar = F.tentar;
    F.ligarAcoes(main, atualizar);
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

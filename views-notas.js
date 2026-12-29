// NFs e cobranças ao cliente final. Cada regra diz o que se emite todo mês e em que dia:
//  • NF (P3 ou dono emite): ex.: Delta — a P3 emite 100%, desconta gestão e custo da NF e repassa ao dono;
//    Verde — uma NF da P3 e outra do dono (aqui só se guarda a cópia).
//  • Boleto sem NF: ex.: Norte — cobra arrendamento + faturas das UCs geradoras do mês de referência; a P3 paga
//    as geradoras, fica com a gestão e repassa o resto ao dono. Valor a cobrar e repasse saem do fechamento do mês.
// A tela lembra o que falta emitir, guarda o arquivo de cada uma e deixa o texto pronto para o contador.
(function () {
  "use strict";
  const { esc, $, $$, fmt, api, toast, opts, modal, confirmar, formData, kpi, badge, db, nomeUsina, nomeCliente, M, num, ver, rota, lk } = window.P3;
  const F = window.P3_FECHAR, FC = window.P3_FECH_CARDS, dados = F.dados;
  const n = v => num.valor(v), pct = v => num.valor(v, "medida");
  const r2 = v => Math.round(v * 100) / 100;
  const EMITENTE = { p3: "P3", dono: "Dono da usina" };
  const TIPO = { nf: "NF", boleto: "Boleto (sem NF)" };
  const SERVICO_PADRAO = "Arrendamento de usina solar fotovoltaica (geração distribuída)";
  const AVISAR_ANTES = 5; // dias antes do dia de emitir em que a tela começa a lembrar

  const hojeIso = window.P3.hoje;
  const vencimento = (comp, dia) => { const [a, m] = comp.split("-").map(Number); const ult = new Date(a, m, 0).getDate(); return `${comp}-${String(Math.min(dia, ult)).padStart(2, "0")}`; };
  const diasAte = iso => Math.round((new Date(iso + "T12:00:00") - new Date(hojeIso() + "T12:00:00")) / 864e5);
  const ehBoleto = x => x && x.tipo === "boleto";
  // Usinas de uma regra/NF: a lista (várias usinas num documento só, ex.: Sol Azul 2 e 4) ou a usina antiga.
  const usinasDe = x => (Array.isArray(x.usina_ids) && x.usina_ids.length ? x.usina_ids : x.usina_id ? [x.usina_id] : []);
  const nomesUsinas = x => usinasDe(x).map(nomeUsina).join(" + ");
  // Para quem é: o cliente e as usinas.
  const alvo = x => [x.cliente_id ? nomeCliente(x.cliente_id) : "", nomesUsinas(x)].filter(Boolean).join(" · ") || "—";
  const alvoHtml = x => [x.cliente_id ? ver.cliente(x.cliente_id) : "", usinasDe(x).map(u => ver.usina(u)).join(" + ")].filter(Boolean).join(" · ") || "—";
  const incluiUc = x => x.incluir_uc == null ? ehBoleto(x) : !!Number(x.incluir_uc);
  // Mês de referência padrão de uma nota: a competência menos o atraso do cliente (Delta paga 2 meses depois; padrão 1).
  // O boleto sem NF é emitido no próprio mês de referência.
  const atrasoDe = x => FC.atrasoRegra(x, x.cliente_id ? db().by.clientes.get(x.cliente_id) : null);
  const refPadrao = (comp, x) => M.addMonths(comp, -atrasoDe(x));
  const refDe = x => x.referencia || refPadrao(x.competencia, x);
  const cardDa = x => FC.cardDaNota(F.cardsDo(refDe(x)), x);

  // O que falta emitir, com o dia e quantos dias faltam. O mês de referência manda, como no Fechamento.
  function pendencias() {
    return FC.aEmitir(dados.regras, dados.notas, db().clientes, hojeIso().slice(0, 7)).map(p => {
      const venc = p.regra.dia ? vencimento(p.comp, p.regra.dia) : null;
      return { ...p, venc, dias: venc ? diasAte(venc) : null };
    }).sort((a, b) => (a.venc || "0").localeCompare(b.venc || "0"));
  }
  const repassesAbertos = () => dados.notas.filter(x => x.repasse_status === "pendente" && x.status !== "cancelada");
  const quando = p => p.dias == null ? badge("Defina o dia", "info") : p.dias < 0 ? badge(`Atrasada ${-p.dias} dia(s)`, "bad") : p.dias === 0 ? badge("Emitir hoje", "warn") : badge(`Em ${p.dias} dia(s) · ${fmt.data(p.venc)}`, p.dias <= AVISAR_ANTES ? "warn" : "");
  const acao = r => ehBoleto(r) ? "Emitir boleto" : r.emitente === "dono" ? "Pegar a NF do dono" : "Emitir NF";

  // Número do menu: o que já venceu (ou não tem dia definido) e os repasses a fazer.
  const contar = () => pendencias().filter(p => p.dias == null || p.dias <= 0).length + repassesAbertos().length;

  // ───────── cálculos ─────────
  // Gestão pelo cadastro, para quando o fechamento do mês "ref" não dá um valor. Mês sem operação não paga a fixa.
  function gestaoDa(usinaId, valor, ref) {
    const u = db().by.usinas.get(usinaId) || {};
    if (u.gestao_modo === "valor" && u.gestao_valor != null) {
      const mes = ref && window.P3.calcMes(ref).usinas.find(y => y.usina_id === usinaId);
      if (mes) return mes.gestao;
      return ref && ((u.inicio_operacao && ref < u.inicio_operacao) || window.P3.M.desativada(u, ref)) ? 0 : n(u.gestao_valor);
    }
    if (u.gestao_pct) return r2(valor * n(u.gestao_pct) / 100);
    return 0;
  }
  // Soma das usinas da nota, dividindo o valor na proporção do arrendamento de cada uma no mês (sem ele, em partes iguais).
  function gestaoDasUsinas(ids, valor, ref) {
    const linhas = ref ? window.P3.calcMes(ref).usinas : [];
    const partes = window.P3.M.splitCents(valor, ids.map(id => n((linhas.find(y => y.usina_id === id) || {}).arrendamento)));
    return r2(ids.reduce((s, id, i) => s + gestaoDa(id, partes[i], ref), 0));
  }
  // NF que a P3 emite por inteiro: valor − gestão − custo da NF (% sobre o valor). Ex.: 5.000 − 500 − 6% (300) = 4.200.
  const repasseNf = (valor, gestao, custoPct) => { const custo = r2(n(valor) * pct(custoPct) / 100); return { custo, liquido: Math.max(0, r2(n(valor) - n(gestao) - custo)) }; };

  // Valor projetado pelo fechamento do mês de referência, para as usinas escolhidas (vazio = todas as do cliente):
  //  • arrendamento: a parte do cliente (ou o arrendamento inteiro da usina, se não há cliente);
  //  • custos da UC: a parte nas faturas das UCs geradoras — entram no boleto por padrão e na NF só se marcar.
  // Repasse ao dono = cobrado − custos da UC cobrados (a P3 paga a Copel) − gestão − custos do dono, na proporção
  // do arrendamento que coube ao cliente em cada usina.
  function calcCobranca(x, ref) { return { ref, ...FC.cobranca(window.P3.calcMes(ref), x) }; }

  // O que a regra gera no mês: valor projetado pelo fechamento do mês de referência (ou o valor fixo da regra, se houver) e o repasse.
  function novaDaRegra(r, comp) {
    const ids = usinasDe(r), ref = refPadrao(comp, r), comUc = incluiUc(r);
    const base = { regra_id: r.id, tipo: r.tipo || "nf", usina_ids: ids, usina_id: ids[0] || null, cliente_id: r.cliente_id || null, incluir_uc: comUc ? 1 : 0, competencia: comp, referencia: ref,
      emitente: ehBoleto(r) ? "p3" : r.emitente, tomador: r.tomador || (r.cliente_id ? nomeCliente(r.cliente_id) : ""), status: "emitida", data_emissao: hojeIso(), repasse_status: r.repasse ? "pendente" : "" };
    const c = calcCobranca(base, ref);
    // Boleto: o vencimento já vem no dia 30 do mês; se ele já passou, fica para preencher.
    const venc = FC.vencimentoBoleto(ref);
    if (ehBoleto(r)) return { ...base, data_emissao: venc >= hojeIso() ? venc : "", valor: c.cobrar || null, geradora_valor: c.uc, gestao_valor: c.gest, custos_valor: c.custos, repasse_valor: r.repasse ? c.repasse : null };
    const valor = r.valor_padrao || c.cobrar || null;
    const gestao = r.repasse && valor ? (c.gest || gestaoDasUsinas(ids, valor, ref)) : null;
    const uc = comUc ? c.uc : 0;
    return { ...base, valor, custo_pct: r.custo_pct ?? null, gestao_valor: gestao, geradora_valor: comUc ? uc : null, repasse_valor: r.repasse && valor ? Math.max(0, r2(repasseNf(valor, gestao, r.custo_pct).liquido - uc)) : null };
  }

  // ───────── textos prontos ─────────
  function textoPronto(x) {
    const r = dados.regras.find(y => y.id === x.regra_id) || {};
    const cli = db().by.clientes.get(x.cliente_id) || {};
    const tomador = cli.nome || x.tomador || "(cliente)";
    const mes = fmt.mesLongo(ehBoleto(x) ? (x.referencia || x.competencia) : x.competencia);
    if (ehBoleto(x)) {
      const linhas = [`Boleto ${tomador}${cli.documento ? ` (${cli.documento})` : ""}${usinasDe(x).length ? ` · ${nomesUsinas(x)}` : ""}`, `Valor: ${fmt.brl(x.valor)}`,
        n(x.geradora_valor) ? `Referente a ${mes}: arrendamento ${fmt.brl(n(x.valor) - n(x.geradora_valor))} + custos das UCs geradoras ${fmt.brl(x.geradora_valor)}` : `Referente a ${mes}: arrendamento`];
      if (x.data_emissao) linhas.push(`Vencimento: ${fmt.data(x.data_emissao)}`);
      if (x.repasse_valor != null) {
        linhas.push("", `Repasse ao dono: ${fmt.brl(x.repasse_valor)} (cobrado${n(x.geradora_valor) ? ` − custos da UC ${fmt.brl(x.geradora_valor)}` : ""} − gestão ${fmt.brl(x.gestao_valor)}${n(x.custos_valor) ? ` − custos ${fmt.brl(x.custos_valor)}` : ""})`);
        donosDe(x).forEach(d => linhas.push(`${d.nome}${d.pix ? ` · Pix: ${d.pix}` : ""}`));
      }
      return linhas.join("\n");
    }
    return [`Olá! Por favor, emitir a NF de serviço deste mês:`, ``,
      `• Tomador: ${tomador}${cli.documento ? ` — CNPJ/CPF ${cli.documento}` : ""}`,
      `• Valor: ${fmt.brl(x.valor)}${n(x.geradora_valor) ? ` (arrendamento ${fmt.brl(n(x.valor) - n(x.geradora_valor))} + custos da UC ${fmt.brl(x.geradora_valor)})` : ""}`,
      `• Serviço: ${r.servico || SERVICO_PADRAO}`,
      `• Referência: ${mes}${usinasDe(x).length ? ` · ${nomesUsinas(x)}` : ""}`,
      cli.email ? `• Enviar para: ${cli.email}` : null, ``, `Obrigado!`].filter(l => l !== null).join("\n");
  }
  function mostrarTexto(x) {
    const txt = textoPronto(x);
    const titulo = ehBoleto(x) ? "Resumo do boleto e do repasse" : "Texto para o contador";
    modal(titulo, `<textarea id="nfTexto" rows="11" style="width:100%;font:inherit;font-size:14px">${esc(txt)}</textarea>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn primary" id="nfCopiar">Copiar</button><a class="btn" id="nfZap" target="_blank" rel="noopener">Enviar no WhatsApp</a></div>`);
    const bgs = document.querySelectorAll(".modal-bg"), bg = bgs[bgs.length - 1];
    const ta = $("#nfTexto", bg), zap = $("#nfZap", bg);
    const atual = () => { zap.href = `https://wa.me/?text=${encodeURIComponent(ta.value)}`; };
    ta.oninput = atual; atual();
    $("#nfCopiar", bg).onclick = () => copiar(ta);
  }
  async function copiar(ta) {
    try { await navigator.clipboard.writeText(ta.value); toast("Texto copiado.", "ok"); }
    catch (_) { ta.select(); if (document.execCommand("copy")) toast("Texto copiado.", "ok"); else toast("Não consegui copiar: selecione o texto e use Ctrl+C.", "bad"); }
  }

  // ───────── tela ─────────
  const filtro = { alvo: "", ano: "" };
  async function render(main) {
    const ainda = window.P3.vez();
    main.innerHTML = `<div class="loading">Carregando as NFs e cobranças…</div>`;
    await F.carregar();
    if (!ainda()) return;
    desenhar(main);
    // #/notas/<id>: abre a nota.
    const id = window.P3.idDoLink(); if (!id) return;
    const x = dados.notas.find(y => y.id === id);
    if (x) editarNf(main, x); else toast("Esta nota não existe mais.", "bad");
  }

  function desenhar(main) {
    const pend = pendencias().map(p => ({ ...p, prev: novaDaRegra(p.regra, p.comp) })), rep = repassesAbertos().map(x => {
      // O valor a repassar é o do card de hoje (com os custos lançados depois da nota): é o que fica gravado ao marcar.
      const c = cardDa(x), corpo = FC.corpoRepasse(c, null);
      return { ...x, ...(corpo.repasse_valor != null ? { repasse_valor: corpo.repasse_valor, custos_valor: corpo.custos_valor } : {}), href: rota("fechar", refDe(x), c && c.chave) };
    });
    const anos = [...new Set(dados.notas.map(x => x.competencia.slice(0, 4)))].sort().reverse();
    const lista = dados.notas.filter(x => (!filtro.alvo || usinasDe(x).includes(filtro.alvo) || x.cliente_id === filtro.alvo) && (!filtro.ano || x.competencia.startsWith(filtro.ano)))
      .sort((a, b) => (b.competencia + (b.data_emissao || "")).localeCompare(a.competencia + (a.data_emissao || "")));
    const ano = hojeIso().slice(0, 4), doAno = dados.notas.filter(x => x.competencia.startsWith(ano) && x.status !== "cancelada" && x.emitente === "p3");
    const atrasadas = pend.filter(p => p.dias != null && p.dias < 0).length;
    // Usinas cobertas: as das regras de NF e as que atendem os clientes com boleto.
    const cobertas = new Set(dados.regras.flatMap(usinasDe));
    const clientesBoleto = new Set(dados.regras.filter(r => ehBoleto(r) && !usinasDe(r).length).map(r => r.cliente_id));
    db().vinculos.forEach(v => { const uc = db().by.ucs.get(v.uc_id); if (uc && clientesBoleto.has(uc.cliente_id)) cobertas.add(v.usina_id); });
    const semRegra = db().usinas.filter(u => !cobertas.has(u.id));
    main.innerHTML = `
      <div class="head"><div><h1>NFs e cobranças</h1><p>O que emitir todo mês ao cliente final (NF ou boleto), o lembrete do dia, o arquivo de cada uma e o repasse ao dono.</p></div>
        <div class="actions"><button class="btn primary" id="nfNova">+ Lançar NF / boleto</button></div></div>
      <div class="kpis">
        ${kpi("A emitir", String(pend.length), atrasadas ? `${atrasadas} atrasada(s)` : "neste e nos últimos meses", atrasadas ? "" : "lead")}
        ${kpi(`Emitido pela P3 em ${ano}`, fmt.brl(doAno.reduce((s, x) => s + n(x.valor), 0)), `${doAno.filter(x => !ehBoleto(x)).length} NF(s) · ${doAno.filter(ehBoleto).length} boleto(s)`)}
        ${kpi("Repasses ao dono", fmt.brl(rep.reduce((s, x) => s + n(x.repasse_valor), 0)), `${rep.length} a fazer`)}
      </div>
      <div class="section"><div class="section-head"><div><h2>Para emitir</h2><p>Lance cada uma (com o arquivo) para tirar daqui. O boleto já vem com o valor a cobrar e o repasse calculados do próprio mês.</p></div></div>
        ${pend.length ? `<div class="table-wrap"><table><thead><tr><th>Para</th><th>O quê</th><th>Mês</th><th>Quando</th><th class="n">Valor</th><th class="n">Repasse</th><th></th></tr></thead><tbody>
          ${pend.map((p, i) => `<tr><td><b>${alvoHtml(p.regra)}</b></td><td>${esc(p.regra.descricao || acao(p.regra))}<small>${ehBoleto(p.regra) ? "boleto" : `${esc(EMITENTE[p.regra.emitente] || "")} emite`} · ref. ${lk(F.hrefDaRegra(p.regra.id, p.ref), fmt.mes(p.ref), "Abrir no Fechamento")} · ${incluiUc(p.regra) ? "arrendamento + custos da UC" : "só arrendamento"}${p.regra.repasse ? " · repassa ao dono" : ""}</small></td><td>${esc(fmt.mes(p.comp))}</td><td>${quando(p)}</td>
            <td class="n">${p.prev.valor ? fmt.brl(p.prev.valor) : "—"}</td><td class="n">${p.prev.repasse_valor != null ? fmt.brl(p.prev.repasse_valor) : "—"}</td>
            <td class="right" style="white-space:nowrap">${p.regra.emitente !== "dono" ? `<button class="btn sm ghost" data-texto="${i}">${ehBoleto(p.regra) ? "Resumo" : "Texto p/ contador"}</button> ` : ""}<button class="btn sm primary" data-pend="${i}">${ehBoleto(p.regra) ? "Lançar boleto" : p.regra.emitente === "dono" ? "Guardar NF do dono" : "Lançar NF"}</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="note ok">Nada pendente.</div>`}</div>
      ${rep.length ? `<div class="section"><div class="section-head"><div><h2>Repasses ao dono</h2><p>Recebido pela P3 e ainda não repassado.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Para</th><th>Dono</th><th>Referência</th><th>Documento</th><th class="n">Recebido</th><th class="n">Repassar</th><th></th></tr></thead><tbody>
        ${rep.map(x => { const donos = donosDe(x); return `<tr><td><b>${alvoHtml(x)}</b></td><td>${donos.map(d => `${ver.dono(d.id)}${d.pix ? `<small>Pix: ${esc(d.pix)}</small>` : ""}`).join("") || "—"}</td><td>${lk(x.href, fmt.mes(refDe(x)), "Abrir no Fechamento")}</td><td><button class="btn ghost sm" data-ver="${esc(x.id)}">${ehBoleto(x) ? "Boleto" : "NF"} ${esc(x.numero || "")}</button></td><td class="n">${fmt.brl(x.valor)}</td>
          <td class="n"><b>${fmt.brl(x.repasse_valor)}</b><small>${[x.geradora_valor ? `− ${fmt.brl(x.geradora_valor)} geradoras` : "", x.gestao_valor != null ? `− ${fmt.brl(x.gestao_valor)} gestão` : "", x.custo_pct ? `− ${fmt.brl(n(x.valor) * pct(x.custo_pct) / 100)} NF` : "", n(x.custos_valor) ? `− ${fmt.brl(x.custos_valor)} custos` : ""].filter(Boolean).join(" ")}</small></td>
          <td class="right"><button class="btn sm" data-repassei="${esc(x.id)}">Marcar repassado</button></td></tr>`; }).join("")}</tbody></table></div></div>` : ""}
      <div class="section"><div class="section-head"><div><h2>Regras</h2><p>O que se emite todo mês, para quem e em que dia. Clique para editar.</p></div><button class="btn" id="nfRegraNova">+ Regra</button></div>
        <div class="table-wrap"><table><thead><tr><th>Para</th><th>O quê</th><th>Quem emite</th><th class="n">Dia</th><th class="n">Valor</th><th>Repasse</th></tr></thead><tbody>
        ${dados.regras.map(r => `<tr class="clickable" data-regra="${esc(r.id)}"><td><b>${alvoHtml(r)}</b></td><td>${esc(TIPO[r.tipo || "nf"])}<small>${esc(r.descricao || "")}</small>${r.ativo === 0 ? ` ${badge("Pausada", "")}` : ""}</td><td>${esc(EMITENTE[r.emitente] || r.emitente)}</td><td class="n">${r.dia ? `dia ${r.dia}` : `<span class="neg">definir</span>`}</td>
          <td class="n">${r.valor_padrao ? `${fmt.brl(r.valor_padrao)} fixo` : "projetado"}<small>${incluiUc(r) ? "arrendamento + custos da UC" : "só arrendamento"}</small></td><td>${r.repasse ? `Sim · desconta ${[incluiUc(r) ? "custos da UC" : "", "gestão", r.custo_pct ? `${fmt.pctN(r.custo_pct)} da NF` : ""].filter(Boolean).join(", ")}` : "—"}</td></tr>`).join("") || `<tr><td colspan="6" class="empty">Nenhuma regra. Crie uma para cada NF ou boleto que se repete todo mês.</td></tr>`}</tbody></table></div></div>
      <div class="section"><div class="section-head"><div><h2>Lançadas</h2></div>
        <div class="actions"><select id="nfFAlvo"><option value="">Todas</option><optgroup label="Usinas">${opts(db().usinas.map(u => [u.id, u.nome]), filtro.alvo)}</optgroup><optgroup label="Clientes">${opts(db().clientes.map(c => [c.id, c.nome]), filtro.alvo)}</optgroup></select><select id="nfFAno">${opts(anos.map(a => [a, a]), filtro.ano, "Todos os anos")}</select></div></div>
        <div class="table-wrap"><table><thead><tr><th>Mês</th><th>Para</th><th>Tipo</th><th>Nº</th><th>Data</th><th class="n">Valor</th><th>Repasse</th><th></th></tr></thead><tbody>
        ${lista.map(x => `<tr class="clickable" data-nf="${esc(x.id)}"><td>${esc(fmt.mes(x.competencia))}<small>ref. ${lk(rota("fechar", refDe(x)), fmt.mes(refDe(x)), "Abrir no Fechamento")}</small></td><td><b>${alvoHtml(x)}</b></td><td>${ehBoleto(x) ? "Boleto" : `NF · ${esc(EMITENTE[x.emitente] || x.emitente)}`}${x.status === "cancelada" ? ` ${badge("Cancelada", "bad")}` : ""}</td><td>${esc(x.numero || "—")}</td><td>${fmt.data(x.data_emissao)}</td><td class="n">${fmt.brl(x.valor)}</td>
          <td>${x.repasse_status === "pendente" ? badge(`A repassar ${fmt.brl(x.repasse_valor)}`, "warn") : x.repasse_status === "pago" ? badge(`Repassado${x.repasse_em ? " " + fmt.data(x.repasse_em) : ""}`, "ok") : "—"}</td>
          <td class="right">${x.arquivo ? `<button class="btn ghost sm" data-arq="${esc(x.arquivo)}" title="Abrir o arquivo" aria-label="Abrir o arquivo">📎</button>` : ""}</td></tr>`).join("") || `<tr><td colspan="8" class="empty">Nada lançado${filtro.alvo || filtro.ano ? " com esse filtro" : ""}.</td></tr>`}</tbody></table></div></div>
      ${semRegra.length ? `<p class="muted" style="font-size:12.5px">Usinas sem regra de NF ou boleto: ${semRegra.map(u => ver.usina(u.id)).join(", ")}.</p>` : ""}`;

    $("#nfNova").onclick = () => editarNf(main, {});
    $("#nfRegraNova").onclick = () => editarRegra(main, { tipo: "nf", emitente: "p3", ativo: 1 });
    $$("[data-pend]", main).forEach(b => b.onclick = () => editarNf(main, pend[Number(b.dataset.pend)].prev));
    $$("[data-texto]", main).forEach(b => b.onclick = () => mostrarTexto(pend[Number(b.dataset.texto)].prev));
    $$("[data-regra]", main).forEach(tr => tr.onclick = e => { if (!e.target.closest("a,button")) editarRegra(main, dados.regras.find(r => r.id === tr.dataset.regra)); });
    $$("[data-nf]", main).forEach(tr => tr.onclick = e => { if (!e.target.closest("a,button")) editarNf(main, dados.notas.find(x => x.id === tr.dataset.nf)); });
    $$("[data-ver]", main).forEach(b => b.onclick = () => editarNf(main, dados.notas.find(x => x.id === b.dataset.ver)));
    $$("[data-arq]", main).forEach(b => b.onclick = () => window.P3_COMPROVANTE.abrirAnexo(b.dataset.arq));
    $$("[data-repassei]", main).forEach(b => b.onclick = async () => {
      b.disabled = true;
      try { const msg = await repassar(dados.notas.find(y => y.id === b.dataset.repassei), hojeIso()); await recarregar(main); toast(msg, "ok"); }
      catch (e) { b.disabled = false; toast(e.message, "bad"); }
    });
    $("#nfFAlvo").onchange = e => { filtro.alvo = e.target.value; desenhar(main); };
    $("#nfFAno").onchange = e => { filtro.ano = e.target.value; desenhar(main); };
  }
  // Marca o repasse de uma nota (aqui, no Fechamento e em Envios e pagamentos): grava o valor de hoje do card e quita
  // os reembolsos que já saíram dele. Devolve a mensagem para a tela.
  async function repassar(nota, dia) {
    const corpo = FC.corpoRepasse(cardDa(nota), dia);
    await api(`notas_fiscais/${encodeURIComponent(nota.id)}`, { method: "PUT", body: corpo });
    return "Repasse marcado." + avisoQuitados(await quitarReembolsos({ ...nota, ...corpo }, dia));
  }
  // Repasse que já descontou os custos do dono: os reembolsos à P3 desses custos (usinas do repasse, mês de referência,
  // já pagos pela P3) ficam quitados na mesma data. Vale para boleto, NF e repasse sem nota. Devolve quantos marcou.
  // Nota sem custos descontados (custos_valor vazio, como a NF marcada à mão na janela dela) não quita nada.
  const quitarReembolsos = async (x, data) => n(x.custos_valor) > 0 ? quitar(FC.reembolsosDoRepasse(db().custos, usinasDe(x), refDe(x)), data) : 0;
  const quitarDoCard = async (c, comp, data) => avisoQuitados(await quitar(FC.reembolsosDoRepasse(db().custos, c.usina_ids, comp), data));
  // Os que um repasse sem nota quitou, para o "Desfazer".
  const quitadosPor = (c, comp, data) => (db().custos || []).filter(y => data && c.usina_ids.includes(y.usina_id) && y.competencia === comp && y.reembolso === "dono" && y.reembolso_status === "recebido" && y.reembolsado_em === data);
  async function quitar(lista, data) {
    for (const c of lista) await window.P3.save("custos", { reembolso_status: "recebido", reembolsado_em: data }, c.id);
    if (lista.length) await window.P3.load();
    return lista.length;
  }
  const avisoQuitados = q => q ? ` ${q} reembolso(s) do dono marcado(s) como recebido(s).` : "";
  async function recarregar(main) { await window.P3.load(); await F.carregar(); if (window.P3.state.route === "notas") desenhar(main); else await window.P3.render(); }
  function donosDe(x) {
    const ids = usinasDe(x).length ? usinasDe(x).map(u => (db().by.usinas.get(u) || {}).dono_id)
      : calcCobranca(x, refDe(x)).usinas.map(u => u.dono_id);
    return [...new Set(ids)].map(id => db().by.donos.get(id)).filter(Boolean);
  }

  // Lê o PDF/foto da NF para sugerir número, valor e data.
  function lerNf(texto) {
    const t = texto.replace(/\r/g, "");
    const numero = (t.match(/N[úu]mero\s+da\s+NFS-?e\s*[:\s]*(\d{1,12})/i) || t.match(/NFS-?e\s*(?:n[º°o.]*)?\s*[:\s]\s*(\d{1,12})/i) || t.match(/N[úu]mero(?:\s+da\s+nota)?\s*[:\n]\s*(\d{1,12})/i) || [])[1] || "";
    const v = (t.match(/Valor\s+(?:L[íi]quido(?:\s+da\s+NFS-?e)?|Total(?:\s+da\s+Nota)?|dos?\s+Servi[çc]os?|do\s+Documento|Cobrado)[^\d]{0,40}([\d.]+,\d{2})/i) || [])[1];
    const d = (t.match(/(?:Data\s*(?:e\s*Hora\s*)?(?:da\s*|de\s*)?(?:Emiss[ãa]o|Vencimento))[^\d]{0,40}(\d{2})\/(\d{2})\/(\d{4})/i) || t.match(/(\d{2})\/(\d{2})\/(\d{4})/) || []);
    const base = window.P3_COMPROVANTE ? window.P3_COMPROVANTE.interpretar(texto, "") : {};
    return { numero, valor: v ? n(v) : base.valor || null, data_emissao: d[3] ? `${d[3]}-${d[2]}-${d[1]}` : base.data || "" };
  }

  // Campo de número que ficou com texto não grava: avisa qual é.
  function semTexto(f, nomes) { for (const k in nomes) if (typeof f[k] === "string") throw new Error(`Número inválido em "${nomes[k]}": ${f[k]}`); }

  // Caixas de seleção das usinas (uma NF ou um boleto pode juntar várias, ex.: Sol Azul 2 e 4).
  const caixasUsinas = sel => `<div class="f wide"><span style="font-size:12px;font-weight:600;color:var(--ink-2)">Usinas</span><div style="display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:4px">${db().usinas.map(u => `<label style="display:flex;gap:6px;align-items:center;font-size:13px"><input type="checkbox" data-us="${esc(u.id)}" ${sel.includes(u.id) ? "checked" : ""}>${esc(u.nome)}</label>`).join("")}</div></div>`;
  const marcadas = bg => $$("[data-us]", bg).filter(i => i.checked).map(i => i.dataset.us);

  const NUMEROS = { valor: "valor", repasse_valor: "valor a repassar", gestao_valor: "gestão", custo_pct: "custo da NF", geradora_valor: "custos da UC", custos_valor: "custos do dono" };
  const DIN = 'data-num="dinheiro" inputmode="decimal"', MED = 'data-num="medida" inputmode="decimal"';
  const valorCampo = (v, extra) => esc(/data-num/.test(extra) ? num.campo(v) : v ?? "");
  // "aoSalvar" redesenha a tela de quem abriu a janela (Fechamento, Envios); sem ele, volta para esta tela.
  async function editarNf(main, orig, aoSalvar) {
    await F.garantir();
    const depois = aoSalvar || (() => recarregar(main));
    const x = { tipo: "nf", status: "emitida", emitente: "p3", competencia: hojeIso().slice(0, 7), ...orig };
    if (x.incluir_uc == null) x.incluir_uc = ehBoleto(x) ? 1 : 0;
    if (!x.referencia) x.referencia = refPadrao(x.competencia, x);
    let arquivo = null;
    const campo = (nome, rot, extra = "", cls = "") => `<label class="f ${cls}">${rot}<input name="${nome}" value="${valorCampo(x[nome], extra)}" ${extra}></label>`;
    const so = (t, html) => html.replace(/^<label class="f/, `<label data-t="${t}" class="f`);
    const html = `
      <div class="grid-form" id="nfForm">
        <label class="f">Tipo<select name="tipo">${opts(Object.entries(TIPO), x.tipo)}</select></label>
        <label class="f">Cliente<select name="cliente_id">${opts(db().clientes.map(c => [c.id, c.nome]), x.cliente_id, "—")}</select></label>
        <label class="f">Regra<select name="regra_id">${opts(dados.regras.map(r => [r.id, `${TIPO[r.tipo || "nf"]} · ${alvo(r)}`]), x.regra_id, "Avulsa (sem regra)")}</select></label>
        ${caixasUsinas(usinasDe(x))}
        ${campo("competencia", "Mês de emissão", 'type="month"')}
        ${campo("referencia", "Referente a (mês do fechamento)", 'type="month"')}
        <label class="f pr-check"><span style="display:flex;gap:8px;align-items:center;font-weight:500;font-size:13px"><input type="checkbox" name="incluir_uc" ${Number(x.incluir_uc) ? "checked" : ""}> Incluir custos da UC (faturas das geradoras)</span></label>
        ${so("nf", `<label class="f">Quem emitiu<select name="emitente">${opts(Object.entries(EMITENTE), x.emitente)}</select></label>`)}
        ${campo("numero", "Número", 'autocomplete="off"')}
        <label class="f"><span data-rot-data>Data de emissão</span><input name="data_emissao" type="date" value="${esc(x.data_emissao || "")}"></label>
        ${campo("valor", "Valor (R$)", DIN)}
        ${so("nf", campo("tomador", "Tomador (como sai na NF)"))}
        <label class="f">Repasse ao dono<select name="repasse_status">${opts([["", "Não há"], ["pendente", "A repassar"], ["pago", "Repassado"]], x.repasse_status || "")}</select></label>
        ${campo("geradora_valor", "Custos da UC pagos pela P3 (R$)", `${DIN} data-rep data-uc`)}
        ${campo("gestao_valor", "Gestão P3 (R$)", `${DIN} data-rep`)}
        ${so("nf", campo("custo_pct", "Custo da NF (%)", `${MED} placeholder="Ex.: 6" data-rep`))}
        ${so("boleto", campo("custos_valor", "Custos do dono (R$)", `${DIN} data-rep`))}
        ${campo("repasse_valor", "Valor a repassar (R$)", `${DIN} data-rep`)}
        ${campo("repasse_em", "Repassado em", 'type="date" data-rep')}
        <p class="muted wide" id="nfConta" style="margin:0;font-size:12.5px;white-space:pre-line"></p>
        <label class="f wide" data-t="boleto">Texto do boleto (copiar e colar no banco)
          <textarea id="nfBoletoTexto" rows="3" readonly style="width:100%;font:inherit;font-size:14px"></textarea>
          <small id="nfBoletoAviso" class="neg"></small>
          <span><button type="button" class="btn sm" id="nfBoletoCopiar">Copiar texto do boleto</button></span></label>
        <label class="f">Situação<select name="status">${opts([["emitida", "Emitida"], ["cancelada", "Cancelada"]], x.status)}</select></label>
        ${campo("obs", "Observações", "", "wide")}
        <label class="f wide">Arquivo (PDF ou foto)<input type="file" id="nfArq" accept="application/pdf,image/*"><small id="nfArqMsg">${x.arquivo ? `Já tem arquivo. <a href="#" id="nfVer">Abrir</a> · escolher outro substitui.` : "O número, o valor e a data são lidos do arquivo."}</small></label>
      </div>
      <p style="margin:12px 0 0;display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn sm" id="nfPuxar">Projetar pelo fechamento</button><button type="button" class="btn sm" id="nfTextoBtn"></button>${x.id ? `<button type="button" class="btn ghost sm danger" id="nfExcluir">Excluir</button>` : ""}</p>`;
    const salvo = modal(x.id ? `${ehBoleto(x) ? "Boleto" : "NF"} ${x.numero || ""} · ${alvo(x)}` : "Lançar NF / boleto", html, {
      wide: true,
      onSave: async el => {
        const f = lerForm(el);
        if (f.tipo === "nf" && !f.usina_ids.length) throw new Error("Marque a usina (ou as usinas) da NF.");
        if (f.tipo === "boleto" && !f.cliente_id) throw new Error("Escolha o cliente do boleto.");
        if (!f.competencia) throw new Error("Informe o mês de emissão.");
        semTexto(f, NUMEROS);
        if (arquivo) {
          $("[data-msg]", el).textContent = "Enviando o arquivo…";
          const r = await api("anexo", { method: "POST", raw: true, body: arquivo, headers: { "X-Nome": encodeURIComponent(arquivo.name || "documento"), "X-Usina": f.usina_id || f.cliente_id } });
          f.arquivo = r.caminho;
        }
        const r = await (x.id ? api(`notas_fiscais/${encodeURIComponent(x.id)}`, { method: "PUT", body: f }) : api("notas_fiscais", { method: "POST", body: f }));
        if (f.repasse_status === "pago" && x.repasse_status !== "pago") { const q = await quitarReembolsos({ ...x, ...f }, f.repasse_em); if (q) toast(avisoQuitados(q).trim(), "ok"); }
        return r;
      }
    });
    const bgs = document.querySelectorAll(".modal-bg"), bg = bgs[bgs.length - 1];
    const sel = nm => $(`[name="${nm}"]`, bg);
    const tipo = () => sel("tipo").value;
    const comUc = () => sel("incluir_uc").checked;
    // O que está escolhido agora (para o cálculo pelo fechamento).
    const atual = () => ({ tipo: tipo(), cliente_id: sel("cliente_id").value || null, usina_ids: marcadas(bg), incluir_uc: comUc() ? 1 : 0 });
    // Lê o formulário já no formato da base.
    const lerForm = el => {
      const f = formData(el);
      for (const k in NUMEROS) if (f[k] === "") f[k] = null;
      f.usina_ids = marcadas(el); f.usina_id = f.usina_ids[0] || null;
      if (f.tipo === "boleto") { f.emitente = "p3"; f.custo_pct = null; f.tomador = f.cliente_id ? nomeCliente(f.cliente_id) : null; }
      else f.custos_valor = x.repasse_status === "pago" && x.custos_valor != null ? x.custos_valor : null; // o que o repasse já feito descontou
      if (!f.incluir_uc) f.geradora_valor = null;
      if (!f.cliente_id) f.cliente_id = null;
      if (!f.repasse_status) { f.repasse_status = null; f.repasse_valor = null; f.repasse_em = null; f.gestao_valor = null; f.custos_valor = null; }
      if (f.repasse_status === "pago" && !f.repasse_em) f.repasse_em = hojeIso();
      if (!f.regra_id) f.regra_id = null;
      if (!f.referencia) f.referencia = null;
      return f;
    };
    const mostrarCampos = () => {
      const t = tipo(), rep = !!sel("repasse_status").value;
      $$("label.f", bg).forEach(l => { l.style.display = (!l.dataset.t || l.dataset.t === t) && (!$("[data-rep]", l) || rep) && (!$("[data-uc]", l) || comUc()) ? "" : "none"; });
      sel("repasse_em").closest("label").style.display = sel("repasse_status").value === "pago" ? "" : "none";
      $("[data-rot-data]", bg).textContent = t === "boleto" ? "Vencimento do boleto" : "Data de emissão";
      $("#nfTextoBtn", bg).textContent = t === "boleto" ? "Resumo do boleto e do repasse" : "Texto para o contador";
      $("#nfTextoBtn", bg).style.display = t === "nf" && sel("emitente").value === "dono" ? "none" : "";
    };
    // Explica a conta: o que o fechamento dá e como sai o repasse.
    const conta = () => {
      mostrarCampos();
      const el = $("#nfConta", bg), v = n(sel("valor").value), uc = comUc() ? n(sel("geradora_valor").value) : 0;
      const linhas = [];
      const a = atual();
      $("#nfBoletoTexto", bg).value = $("#nfBoletoAviso", bg).textContent = "";
      if (a.cliente_id || a.usina_ids.length) {
        const c = calcCobranca(a, sel("referencia").value || refPadrao(sel("competencia").value, atual()));
        linhas.push(`Fechamento de ${fmt.mesLongo(c.ref)}: arrendamento ${fmt.brl(c.arr)}${c.comUc ? ` + custos da UC ${fmt.brl(c.uc)}` : c.ger ? ` (custos da UC de ${fmt.brl(c.ger)} ficam fora)` : ""} = ${fmt.brl(c.cobrar)}${c.usinas.length ? ` · ${c.usinas.map(u => u.nome).join(" + ")}` : ""}.`);
        if (c.parcial) linhas.push(`Atenção: ${c.avisos.join(" ")}`);
        $("#nfBoletoTexto", bg).value = FC.textoBoleto(c);
        $("#nfBoletoAviso", bg).textContent = tipo() === "boleto" && Math.abs(v - c.cobrar) >= 0.01 ? `O texto soma ${fmt.brl(c.cobrar)}, diferente do valor do boleto (${fmt.brl(v)}). Confira antes de colar.` : "";
      }
      if (sel("repasse_status").value) {
        if (tipo() === "boleto") linhas.push(`Repasse: ${fmt.brl(v)}${uc ? ` − ${fmt.brl(uc)} custos da UC` : ""} − ${fmt.brl(n(sel("gestao_valor").value))} gestão${n(sel("custos_valor").value) ? ` − ${fmt.brl(n(sel("custos_valor").value))} custos do dono` : ""} = ${fmt.brl(n(sel("repasse_valor").value))} ao dono`);
        else { const c = repasseNf(v, sel("gestao_valor").value, sel("custo_pct").value); linhas.push(`Repasse: ${fmt.brl(v)}${uc ? ` − ${fmt.brl(uc)} custos da UC` : ""} − ${fmt.brl(n(sel("gestao_valor").value))} gestão − ${fmt.brl(c.custo)} custo da NF (${fmt.pctN(pct(sel("custo_pct").value))}) = ${fmt.brl(n(sel("repasse_valor").value))} ao dono`); }
      }
      el.textContent = linhas.join("\n");
    };
    const recalcularRepasse = () => {
      if (sel("repasse_status").value) {
        const v = n(sel("valor").value), uc = comUc() ? n(sel("geradora_valor").value) : 0;
        if (tipo() === "boleto") sel("repasse_valor").value = num.campo(Math.max(0, r2(v - uc - n(sel("gestao_valor").value) - n(sel("custos_valor").value))));
        else {
          if (sel("gestao_valor").value === "" && v) sel("gestao_valor").value = num.campo(gestaoDasUsinas(marcadas(bg), v, sel("referencia").value));
          if (v) sel("repasse_valor").value = num.campo(Math.max(0, r2(repasseNf(v, sel("gestao_valor").value, sel("custo_pct").value).liquido - uc)));
        }
      }
      conta();
    };
    // Projeta pelo fechamento: valor (arrendamento + custos da UC, se marcado), custos da UC, gestão e custos do dono.
    // Na NF com valor fixo na regra, o valor fixo é mantido.
    const puxar = () => {
      const a = atual(); if (!a.cliente_id && !a.usina_ids.length) return conta();
      if (!sel("referencia").value) sel("referencia").value = refPadrao(sel("competencia").value, atual());
      const c = calcCobranca(a, sel("referencia").value);
      const regra = dados.regras.find(y => y.id === sel("regra_id").value);
      const fixo = tipo() === "nf" && regra && regra.valor_padrao;
      sel("valor").value = num.campo(fixo ? regra.valor_padrao : c.cobrar || "");
      sel("geradora_valor").value = num.campo(c.uc); sel("gestao_valor").value = num.campo(c.gest || ""); sel("custos_valor").value = num.campo(c.custos);
      recalcularRepasse();
    };
    sel("tipo").onchange = () => { if (tipo() === "boleto" && !x.id) sel("incluir_uc").checked = true; if (!x.id) sel("referencia").value = refPadrao(sel("competencia").value, atual()); puxar(); };
    sel("cliente_id").onchange = puxar;
    $$("[data-us]", bg).forEach(i => { i.onchange = puxar; });
    sel("referencia").onchange = puxar;
    sel("competencia").onchange = () => { sel("referencia").value = refPadrao(sel("competencia").value, atual()); puxar(); };
    sel("incluir_uc").onchange = puxar;
    sel("emitente").onchange = conta;
    sel("regra_id").onchange = () => {
      const r = dados.regras.find(y => y.id === sel("regra_id").value); if (!r) return;
      const prev = novaDaRegra(r, sel("competencia").value);
      sel("tipo").value = prev.tipo; sel("cliente_id").value = prev.cliente_id || ""; sel("incluir_uc").checked = !!prev.incluir_uc;
      $$("[data-us]", bg).forEach(i => { i.checked = prev.usina_ids.includes(i.dataset.us); });
      for (const k of ["emitente", "tomador", "custo_pct", "repasse_status", "referencia"]) if (sel(k) && prev[k] != null) sel(k).value = /pct/.test(k) ? num.campo(prev[k]) : prev[k];
      puxar();
    };
    $("#nfPuxar", bg).onclick = puxar;
    sel("repasse_status").onchange = () => { if (sel("gestao_valor").value === "") puxar(); else recalcularRepasse(); };
    ["valor", "gestao_valor", "custo_pct", "geradora_valor", "custos_valor"].forEach(k => { sel(k).oninput = recalcularRepasse; });
    sel("repasse_valor").oninput = conta;
    conta();
    $("#nfBoletoCopiar", bg).onclick = () => copiar($("#nfBoletoTexto", bg));
    $("#nfTextoBtn", bg).onclick = () => mostrarTexto({ ...x, ...lerForm(bg) });
    const ver = $("#nfVer", bg); if (ver) ver.onclick = e => { e.preventDefault(); window.P3_COMPROVANTE.abrirAnexo(x.arquivo); };
    $("#nfArq", bg).onchange = async e => {
      arquivo = e.target.files[0]; if (!arquivo) return;
      const msg = $("#nfArqMsg", bg);
      if (arquivo.size > 15 * 1024 * 1024) { msg.textContent = "Arquivo grande demais (máximo de 15 MB)."; arquivo = null; return; }
      msg.textContent = "Lendo o arquivo…";
      try {
        const lido = lerNf(await window.P3_COMPROVANTE.ler(arquivo, t => { msg.textContent = t; }));
        const preenchidos = [];
        if (lido.numero && !sel("numero").value) { sel("numero").value = lido.numero; preenchidos.push("número"); }
        if (lido.valor && tipo() === "nf") { sel("valor").value = num.campo(lido.valor); preenchidos.push("valor"); }
        if (lido.data_emissao) { sel("data_emissao").value = lido.data_emissao; preenchidos.push("data"); }
        recalcularRepasse();
        msg.textContent = preenchidos.length ? `Lido: ${preenchidos.join(", ")}. Confira antes de salvar.` : "Não achei número/valor no arquivo: preencha à mão. O arquivo será guardado.";
      } catch (err) { msg.textContent = "Não consegui ler o arquivo, mas ele será guardado. Preencha à mão."; }
    };
    const exc = $("#nfExcluir", bg);
    if (exc) exc.onclick = async () => {
      if (!await confirmar("Excluir", "Sai da lista (o arquivo continua guardado na nuvem). Continuar?", "Excluir")) return;
      try { await api(`notas_fiscais/${encodeURIComponent(x.id)}`, { method: "DELETE" }); $("footer [data-x]", bg).click(); await depois(); toast("Excluído.", "ok"); }
      catch (e) { toast(e.message, "bad"); }
    };
    if (await salvo) { await depois(); toast("Salvo.", "ok"); }
  }

  async function editarRegra(main, orig) {
    const r = { tipo: "nf", ...orig };
    if (r.incluir_uc == null) r.incluir_uc = ehBoleto(r) ? 1 : 0;
    const campo = (nome, rot, extra = "", cls = "", t = "") => `<label class="f ${cls}" ${t ? `data-t="${t}"` : ""}>${rot}<input name="${nome}" value="${valorCampo(r[nome], extra)}" ${extra}></label>`;
    const html = `<div class="grid-form">
        <label class="f">Tipo<select name="tipo">${opts(Object.entries(TIPO), r.tipo)}</select></label>
        <label class="f">Cliente<select name="cliente_id">${opts(db().clientes.map(c => [c.id, c.nome]), r.cliente_id, "—")}</select></label>
        ${campo("descricao", "Descrição", 'placeholder="Ex.: NF da P3 ao cliente"')}
        ${caixasUsinas(usinasDe(r))}
        <label class="f pr-check"><span style="display:flex;gap:8px;align-items:center;font-weight:500;font-size:13px"><input type="checkbox" name="incluir_uc" ${Number(r.incluir_uc) ? "checked" : ""}> Incluir custos da UC (faturas das geradoras)</span></label>
        <label class="f" data-t="nf">Quem emite<select name="emitente">${opts(Object.entries(EMITENTE), r.emitente)}</select></label>
        <label class="f pr-check" data-t="nf"><span style="display:flex;gap:8px;align-items:center;font-weight:500;font-size:13px"><input type="checkbox" name="com_boleto" ${Number(r.com_boleto) ? "checked" : ""}> Também gerar o boleto desta NF</span></label>
        ${campo("dia", "Dia de emitir (1 a 31)", 'type="number" min="1" max="31"')}
        ${campo("valor_padrao", "Valor fixo (R$) — vazio = projetar pelo fechamento", DIN)}
        ${campo("custo_pct", "Custo da NF (%)", `${MED} placeholder="Ex.: 6"`, "", "nf")}
        ${campo("tomador", "Tomador (como sai na NF)", "", "", "nf")}
        ${campo("servico", "Descrição do serviço na NF", `placeholder="${SERVICO_PADRAO}"`, "wide", "nf")}
        <label class="f">Repasse ao dono<select name="repasse">${opts([["0", "Não"], ["1", "Sim: a P3 recebe e repassa ao dono"]], String(r.repasse || 0))}</select></label>
        <label class="f">Situação<select name="ativo">${opts([["1", "Ativa"], ["0", "Pausada"]], String(r.ativo ?? 1))}</select></label>
        ${campo("obs", "Observações", "", "wide")}
      </div>
      <p class="muted" id="nrAjuda" style="font-size:12.5px;margin:10px 0 0"></p>
      ${r.id ? `<p style="margin:14px 0 0"><button type="button" class="btn ghost sm danger" id="nrExcluir">Excluir esta regra</button></p>` : ""}`;
    const salvo = modal(r.id ? "Regra" : "Nova regra", html, {
      onSave: async el => {
        const f = formData(el);
        f.usina_ids = marcadas(el); f.usina_id = f.usina_ids[0] || null;
        if (f.tipo === "nf" && !f.usina_ids.length) throw new Error("Marque a usina (ou as usinas) da NF.");
        if (f.tipo === "boleto" && !f.cliente_id) throw new Error("Escolha o cliente do boleto.");
        f.com_boleto = f.tipo === "nf" && f.com_boleto ? 1 : 0;
        if (f.tipo === "boleto") { f.emitente = "p3"; f.custo_pct = null; f.servico = null; f.tomador = nomeCliente(f.cliente_id); }
        else if (f.custo_pct === "") f.custo_pct = null;
        if (f.valor_padrao === "") f.valor_padrao = null;
        semTexto(f, { custo_pct: "custo da NF", valor_padrao: "valor fixo" });
        if (!f.cliente_id) f.cliente_id = null;
        f.dia = f.dia === "" ? null : Number(f.dia);
        f.repasse = Number(f.repasse); f.ativo = Number(f.ativo);
        return r.id ? api(`nf_regras/${encodeURIComponent(r.id)}`, { method: "PUT", body: f }) : api("nf_regras", { method: "POST", body: f });
      }
    });
    const bgs = document.querySelectorAll(".modal-bg"), bg = bgs[bgs.length - 1];
    const ajustar = () => {
      const t = $("[name=tipo]", bg).value;
      $$("[data-t]", bg).forEach(l => { l.style.display = l.dataset.t === t ? "" : "none"; });
      $("#nrAjuda", bg).textContent = t === "boleto"
        ? "Boleto sem NF: sai no próprio mês, com o valor do fechamento dele — a parte do cliente no arrendamento das usinas marcadas, mais os custos da UC (faturas das geradoras) se marcado. O repasse ao dono tira os custos da UC, a gestão da P3 e os custos do dono."
        : "NF: por padrão só o arrendamento das usinas marcadas (projetado pelo fechamento), ou o valor fixo. Marque \"incluir custos da UC\" para somar as faturas das geradoras. Quando o dono emite, a regra serve para lembrar de pegar a cópia.";
    };
    $("[name=tipo]", bg).onchange = () => { if (!r.id) $("[name=incluir_uc]", bg).checked = $("[name=tipo]", bg).value === "boleto"; ajustar(); };
    ajustar();
    const exc = $("#nrExcluir", bg);
    if (exc) exc.onclick = async () => {
      if (!await confirmar("Excluir regra", "O que já foi lançado continua guardado; só para de lembrar. Continuar?", "Excluir")) return;
      try { await api(`nf_regras/${encodeURIComponent(r.id)}`, { method: "DELETE" }); $("footer [data-x]", bg).click(); await recarregar(main); toast("Regra excluída.", "ok"); }
      catch (e) { toast(e.message, "bad"); }
    };
    if (await salvo) { await recarregar(main); toast("Regra salva.", "ok"); }
  }

  window.P3_NF = { contar };
  window.P3.notas = { editarNf, novaDaRegra, repassar, quitarDoCard, quitadosPor };
  window.P3.register("notas", { render });
})();

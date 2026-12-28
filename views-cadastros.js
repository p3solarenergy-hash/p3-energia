/* Cadastros: usinas, clientes (com as UCs) e donos. Cada um tem a lista e a página com tudo o que é ligado a ele. */
(function () {
  "use strict";
  const { api, fmt, esc, $, $$, kpi, badge, opts, modal, confirmar, formData, toast, chart, db, nomeUsina, ucNum, ver, lk, rota, M } = P3;
  const N = P3.num;

  // Cadastro novo que falha no meio: se o registro chegou a ser criado, a segunda tentativa altera o mesmo em vez de
  // criar outro. "igual" reconhece, entre os que não existiam antes, o que esta janela criou.
  async function salvarUmaVez(tabela, dados, id, igual) {
    if (id) return P3.save(tabela, dados, id);
    const antes = new Set(db()[tabela].map(x => x.id));
    try { return await P3.save(tabela, dados); } catch (e) {
      await P3.load().catch(() => {});
      const criado = db()[tabela].find(x => !antes.has(x.id) && igual(x));
      if (criado) e.criado = criado.id;
      throw e;
    }
  }
  async function salvarEAtualizar(tabela, dados, id, msg) {
    const r = await P3.save(tabela, dados, id);
    toast(msg || "Salvo.", "ok");
    return r;
  }
  // "voltar": endereço da lista, quando a exclusão parte da página do próprio cadastro.
  async function excluir(tabela, id, nome, voltar) {
    if (!await confirmar("Excluir", `Excluir <b>${esc(nome)}</b>? O registro completo fica guardado na auditoria.`, "Excluir")) return false;
    try { await P3.del(tabela, id); toast("Excluído.", "ok"); await P3.load(); if (voltar) P3.go(voltar); else await P3.render(); return true; } catch (e) { toast(e.message, "bad"); return false; }
  }
  // Fecha a janela de onde o botão foi clicado, sem perguntar (o clique já foi a decisão).
  const fecharJanela = b => $("footer [data-x]", b.closest(".modal-bg")).click();
  const naoAchei = (main, texto, voltar) => { main.innerHTML = `<div class="empty">${esc(texto)} <a href="${voltar}">Voltar para a lista</a></div>`; };

  // ───────── partes comuns das páginas ─────────
  const REL = { "": "Do mês anterior", 1: "Do mês anterior", 2: "De 2 meses atrás", 0: "Do próprio mês", "-1": "Não recebe" };
  const contato = { email: v => (v ? `<a class="lk" href="mailto:${esc(v)}">${esc(v)}</a>` : ""), telefone: v => (v ? `<a class="lk" href="tel:${esc(String(v).replace(/[^\d+]/g, ""))}">${esc(v)}</a>` : "") };
  // Linhas "rótulo: valor" (o valor é HTML pronto); o que está vazio não aparece.
  const ficha = pares => `<div class="table-wrap" style="box-shadow:none"><table><tbody>${pares.filter(p => p[1]).map(([r, v]) => `<tr><td class="muted" style="width:38%">${esc(r)}</td><td style="overflow-wrap:anywhere">${v}</td></tr>`).join("")}</tbody></table></div>`;
  const secao = (titulo, sub, acao, corpo) => `<div class="section"><div class="section-head"><div><h2>${esc(titulo)}</h2>${sub ? `<p>${sub}</p>` : ""}</div>${acao || ""}</div>${corpo}</div>`;
  const cor = v => (v >= 0 ? "pos" : "neg");
  const usinasDaNota = x => (Array.isArray(x.usina_ids) && x.usina_ids.length ? x.usina_ids : x.usina_id ? [x.usina_id] : []);
  // Parte que vem da nuvem depois da página pronta: se falhar, só aquele quadro avisa.
  function depois(sel, buscar) {
    const ainda = P3.vez(), el = $(sel); if (!el) return;
    const por = h => { if (ainda() && el.isConnected) el.innerHTML = h; };
    buscar().then(por).catch(e => por(`<span class="muted">Não consegui carregar agora (${esc(e.message)}).</span>`));
  }
  // Endereço do card no Fechamento (o mesmo card vale para os outros meses).
  function chaveFechar(comp, acha) {
    try { return (window.P3_FECH_CARDS.montarCards(db(), comp).find(acha) || {}).chave || ""; } catch (_) { return ""; }
  }
  const tabelaNotas = (notas, dequem) => (notas.length ? `<div class="table-wrap"><table><thead><tr><th>Mês</th><th>Documento</th><th>Usina(s)</th>${dequem === "dono" ? "<th>Cliente</th>" : ""}<th>Emissão</th><th class="n">Valor</th><th>Repasse ao dono</th></tr></thead><tbody>
    ${notas.map(x => `<tr class="clickable" data-go="${esc(rota("notas", x.id))}"><td><b>${esc(fmt.mes(x.competencia))}</b>${x.referencia && x.referencia !== x.competencia ? `<small>energia de ${esc(fmt.mes(x.referencia))}</small>` : ""}</td>
      <td>${ver.nota(x.id, `${x.tipo === "boleto" ? "Boleto" : x.emitente === "dono" ? "NF do dono" : "NF da P3"}${x.numero ? ` nº ${x.numero}` : ""}`)}${x.status === "cancelada" ? ` ${badge("Cancelada", "bad")}` : ""}</td>
      <td>${usinasDaNota(x).map(id => ver.usina(id)).join(", ") || "—"}</td>${dequem === "dono" ? `<td>${ver.cliente(x.cliente_id, x.tomador)}</td>` : ""}<td>${fmt.data(x.data_emissao)}</td><td class="n"><b>${fmt.brl(x.valor)}</b></td>
      <td>${x.repasse_status === "pendente" ? badge(`A repassar ${fmt.brl(x.repasse_valor)}`, "warn") : x.repasse_status === "pago" ? badge(`Repassado ${fmt.brl(x.repasse_valor)}`, "ok") : "—"}</td></tr>`).join("")}</tbody></table></div>` : `<div class="empty">Nenhuma nota ou boleto lançado.</div>`);
  const maisNovas = lista => lista.slice().sort((a, b) => String(b.competencia || "").localeCompare(String(a.competencia || "")) || String(b.data_emissao || "").localeCompare(String(a.data_emissao || "")));

  // Tarefas e propostas guardam o cliente por escrito: liga pelo nome (sem acento e sem diferença de maiúscula).
  const simples = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  function mesmoNome(a, b) { const x = simples(a), y = simples(b); return !!x && !!y && (x === y || x.startsWith(y + " ") || y.startsWith(x + " ")); }
  async function relacionados(nome) {
    const [tarefas, propostas] = await Promise.all([api("tarefas"), api("propostas")]);
    const t = tarefas.filter(x => mesmoNome(x.cliente, nome)), abertas = t.filter(x => x.status !== "concluida").sort((a, b) => String(a.prazo || "9999").localeCompare(String(b.prazo || "9999")));
    const p = propostas.filter(x => mesmoNome(x.cliente, nome)).sort((a, b) => String(b.criado_em || "").localeCompare(String(a.criado_em || "")));
    const hoje = P3.hoje();
    return `<div class="grid2">
      <div class="card"><h2>Tarefas abertas</h2><p class="sub">${abertas.length} aberta(s) · ${t.length - abertas.length} concluída(s)</p>
        ${abertas.slice(0, 8).map(x => `<div style="display:flex;gap:10px;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line-2)"><span>${ver.tarefa(x.id, x.titulo)}</span><span class="${x.prazo && x.prazo < hoje ? "neg" : "muted"}" style="white-space:nowrap">${x.prazo ? fmt.data(x.prazo) : "sem prazo"}</span></div>`).join("") || `<p class="muted" style="margin:0">Nenhuma tarefa aberta com este nome.</p>`}
        ${abertas.length > 8 ? `<p style="margin:8px 0 0"><a href="#/tarefas">ver todas em Tarefas</a></p>` : ""}</div>
      <div class="card"><h2>Propostas</h2><p class="sub">${p.length} proposta(s) com este nome</p>
        ${p.slice(0, 8).map(x => `<div style="display:flex;gap:10px;justify-content:space-between;padding:6px 0;border-bottom:1px solid var(--line-2)"><span>${ver.proposta(x.id, x.numero || "Proposta")}${x.status ? ` <span class="muted">${esc(x.status)}</span>` : ""}</span><span style="white-space:nowrap">${x.valor_total ? fmt.brl(x.valor_total) : "—"}</span></div>`).join("") || `<p class="muted" style="margin:0">Nenhuma proposta com este nome.</p>`}</div></div>`;
  }
  // Login no portal, relatórios publicados e envio do mês, num quadro só (cliente ou dono).
  async function portalEEnvio(tipo, id) {
    const E = window.P3_ENVIOS, campo = tipo === "dono" ? "dono_id" : "cliente_id";
    const [logins, pubs] = await Promise.all([api("acessos", { method: "POST", body: { acao: "listar" } }).catch(() => null), api("publicacoes").catch(() => null), E ? E.carregar().catch(() => {}) : null]);
    const meus = Array.isArray(logins) ? logins.filter(l => l[campo] === id) : null, s = E && E.situacao(tipo, id);
    const pub = (pubs || []).filter(p => p[campo] === id);
    return ficha([
      ["Relatório do mês", s ? `${lk(rota("relatorios", tipo, id, s.ref), fmt.mesLongo(s.ref), "Abrir o relatório")} ${s.enviado ? badge(`Enviado${s.enviado.enviado_em ? ` em ${fmt.data(s.enviado.enviado_em)}` : ""}`, "ok") : badge("Ainda não enviado", "warn")}` : ""],
      ["Login no portal", meus === null ? `<span class="muted">não consegui consultar</span>` : meus.map(l => `${esc(l.email)} ${l.ativo === false ? badge("Desativado", "bad") : badge("Ativo", "ok")}<small class="muted" style="display:block">${l.ultimo_acesso ? `último acesso ${fmt.dataHora(l.ultimo_acesso)}` : "nunca entrou"}</small>`).join("") || `<span class="muted">sem login</span> · <a class="lk" href="#/acessos">criar</a>`],
      ["No portal", pubs === null ? "" : pub.length ? `${pub.length} relatório(s) · ${lk(rota("relatorios", tipo, id, pub[0].ate), `último: ${fmt.mes(pub[0].ate)}`)}` : `<span class="muted">nenhum relatório publicado</span>`]
    ]);
  }

  // ───────── Usinas ─────────
  function usinas(main, params) {
    if (params && params[0]) return usinaDetalhe(main, params[0]);
    const D = db();
    const comp = P3.mesPadrao();
    const m = P3.calcMes(comp);
    main.innerHTML = `
      <div class="head"><div><p class="kicker">Cadastro</p><h1>Usinas</h1><p>Cada usina tem um dono, uma UC geradora e o arrendamento combinado. Os clientes recebem os créditos pelas UCs vinculadas.</p></div>
        <div class="actions"><button class="btn primary" id="nova">+ Nova usina</button></div></div>
      ${D.usinas.length ? `<div class="table-wrap"><table><thead><tr><th>Usina</th><th>Dono</th><th>UC geradora</th><th class="n">Arrendamento</th><th class="n">Gestão P3</th><th class="n">UCs</th><th>Início</th><th>Situação</th><th class="n">Líquido dono · ${esc(fmt.mes(comp))}</th></tr></thead>
        <tbody>${D.usinas.map(u => { const r = m.usinas.find(x => x.usina_id === u.id); return `<tr class="clickable" data-go="${esc(rota("usinas", u.id))}"><td><b>${ver.usina(u.id)}</b><small>${u.potencia_kwp ? fmt.num(u.potencia_kwp, 2) + " kWp" : ""}${u.cidade ? " · " + esc(u.cidade) : ""}</small></td><td>${ver.dono(u.dono_id)}</td>
          <td class="mono">${esc(fmt.uc(u.uc_geradora) || "—")}<small>${esc(u.uc_geradora_conces || "")}</small></td><td class="n">${Number(u.arrendamento_mensal) ? fmt.brl(u.arrendamento_mensal) : `<span class="muted">sem valor fixo</span>`}</td><td class="n">${u.gestao_modo === "valor" ? fmt.brl(u.gestao_valor) : fmt.pctN(u.gestao_pct)}</td>
          <td class="n">${D.vinculos.filter(v => v.usina_id === u.id).length}</td><td>${esc(u.inicio_operacao ? fmt.mes(u.inicio_operacao) : "—")}</td><td>${badge(u.status === "inativa" ? "Inativa" : "Ativa", u.status === "inativa" ? "" : "ok")}</td><td class="n">${r ? fmt.brl(r.liquidoDono) : "—"}</td></tr>`; }).join("")}</tbody></table></div>`
        : `<div class="empty">Nenhuma usina cadastrada.</div>`}`;
    $("#nova").onclick = () => editarUsina(null);
  }

  // Arrendamento do terreno da usina = custo fixo de categoria "terreno" (um só por usina). O encerrado não conta.
  const terrenoDa = usinaId => terrenoVigente(db().custosFixos, usinaId, P3.mesAtual());
  const terrenoVigente = (fixos, usinaId, mes) => fixos.find(f => f.usina_id === usinaId && f.categoria === "terreno" && Number(f.ativo ?? 1) !== 0 && !(f.fim && f.fim < mes));
  function lerTerreno(bg) {
    const t = {}; $$("[data-t]", bg).forEach(i => { t[i.dataset.t] = i.value.trim(); });
    t.valor = N.dinheiro(t.valor);
    if (Number.isNaN(t.valor) || t.valor < 0) throw new Error("Terreno: o valor por mês não é um número válido.");
    if (t.valor && !(Number(t.dia_vencimento) >= 1 && Number(t.dia_vencimento) <= 31)) throw new Error("Terreno: o dia do vencimento vai de 1 a 31.");
    if (t.pago_por !== "p3") t.reembolso = "nao";
    return t;
  }
  // O que gravar no custo fixo do terreno. Limpar o valor encerra no mês passado e não mexe em mais nada: os meses
  // que já tiveram o custo continuam com ele.
  function mudancaTerreno(t, atual, usinaId, mes, inicioOperacao) {
    if (!t.valor) return atual ? { id: atual.id, dados: { fim: M.addMonths(mes, -1) } } : null;
    const dados = { valor: t.valor, dia_vencimento: Number(t.dia_vencimento), pago_por: t.pago_por, reembolso: t.reembolso };
    if (atual) return { id: atual.id, dados };
    // Começa no mês atual (ou no início da operação, se for depois): meses passados não ganham custo novo.
    return { id: null, dados: { usina_id: usinaId, descricao: "Arrendamento do terreno", categoria: "terreno", ...dados, inicio: [mes, inicioOperacao || ""].sort().pop(), ativo: 1 } };
  }

  // Contrato e gestão valem para todo mês sem valor próprio, inclusive os passados: avisa antes de salvar. A situação não:
  // usina desativada conta até o fim da operação.
  function mudouContrato(u, d) {
    const num = (v, t) => N.valor(v, t), m = [];
    if (num(u.arrendamento_mensal) !== num(d.arrendamento_mensal)) m.push("arrendamento mensal");
    if ((u.gestao_modo || "pct") !== d.gestao_modo || (d.gestao_modo === "valor" ? num(u.gestao_valor) !== num(d.gestao_valor) : num(u.gestao_pct, "medida") !== num(d.gestao_pct, "medida"))) m.push("gestão P3");
    return m;
  }

  async function editarUsina(u) {
    const D = db();
    if (!D.donos.length) { toast("Cadastre o dono antes da usina.", "bad"); return P3.go("#/donos"); }
    const v = u || { gestao_modo: "pct", gestao_pct: 10, rateio_modo: "kwh", geradora_paga_por: "cliente", status: "ativa", inicio_operacao: P3.mesAtual() };
    const terreno = (u && terrenoDa(u.id)) || {};
    const html = `<div class="grid-form">
      <label class="f">Nome da usina<input name="nome" value="${esc(v.nome || "")}" required></label>
      <label class="f">Dono<select name="dono_id">${opts(D.donos.map(d => [d.id, d.nome]), v.dono_id, "Escolha…")}</select></label>
      <label class="f">UC geradora (nº longo)<input name="uc_geradora" value="${esc(fmt.uc(v.uc_geradora) || "")}" placeholder="000123456789012"></label>
      <label class="f">UC geradora (nº curto / conces.)<input name="uc_geradora_conces" value="${esc(v.uc_geradora_conces || "")}" placeholder="12345678"><small>é o que aparece em "Geradora: UC …" nas faturas</small></label>
      <label class="f">Potência (kWp)<input name="potencia_kwp" data-num="medida" inputmode="decimal" value="${esc(N.campo(v.potencia_kwp))}"></label>
      <label class="f">Cidade<input name="cidade" value="${esc(v.cidade || "")}"></label>
      <label class="f">Valor investido (R$)<input name="valor_investido" data-num="dinheiro" inputmode="decimal" value="${esc(N.campo(v.valor_investido))}"></label>
      <label class="f">Arrendamento mensal (R$)<input name="arrendamento_mensal" data-num="dinheiro" inputmode="decimal" value="${esc(N.campo(v.arrendamento_mensal))}"></label>
      <label class="f">Gestão P3<select name="gestao_modo">${opts([["pct", "Percentual do arrendamento"], ["valor", "Valor fixo por mês"]], v.gestao_modo)}</select></label>
      <label class="f">Gestão %<input name="gestao_pct" data-num="medida" inputmode="decimal" value="${esc(N.campo(v.gestao_pct))}"></label>
      <label class="f">Gestão valor fixo (R$)<input name="gestao_valor" data-num="dinheiro" inputmode="decimal" value="${esc(N.campo(v.gestao_valor))}"></label>
      <label class="f">Rateio do arrendamento<select name="rateio_modo">${opts([["kwh", "Pelos kWh que cada UC recebeu"], ["percentual", "Pelo % do vínculo"]], v.rateio_modo)}</select></label>
      <label class="f">Fatura da UC geradora<select name="geradora_paga_por">${opts([["cliente", "Paga pelo cliente (entra no custo dele)"], ["dono", "Paga pelo dono (sai do líquido)"], ["p3", "Paga pela P3"]], v.geradora_paga_por)}</select></label>
      <label class="f">Quem recebe o arrendamento<select name="arrendamento_recebe">${opts([["dono", "Direto o dono"], ["p3", "A P3 (depois repassa ao dono)"], ["dividido", "Dividido: o dono recebe a parte dele e a P3 recebe a gestão direto do cliente"]], v.arrendamento_recebe || "dono")}</select></label>
      <label class="f">Início da operação<input type="month" name="inicio_operacao" value="${esc(v.inicio_operacao || "")}"><small>a partir daqui o arrendamento contratual entra todo mês</small></label>
      <label class="f">Fim da operação<input type="month" name="fim_operacao" value="${esc(v.fim_operacao || "")}"><small>último mês que conta; obrigatório para deixar inativa</small></label>
      <label class="f">Situação<select name="status">${opts([["ativa", "Ativa"], ["inativa", "Inativa"]], v.status)}</select></label>
      <label class="f wide">Observação<textarea name="obs">${esc(v.obs || "")}</textarea></label></div>
      <hr class="sep"><b style="font-size:13px">Arrendamento do terreno</b><p class="muted" style="font-size:12.5px;margin:2px 0 8px">Vira um custo fixo: aparece como previsão no Financeiro e entra nos custos do dono no Fechamento todo mês. Deixe em branco se não houver; apagar o valor encerra o custo a partir deste mês, sem mexer nos meses passados.</p>
      <div class="grid-form">
        <label class="f">Valor por mês (R$)<input data-t="valor" inputmode="decimal" value="${esc(N.campo(terreno.valor))}"></label>
        <label class="f">Dia do vencimento<input data-t="dia_vencimento" inputmode="numeric" value="${esc(terreno.dia_vencimento ?? 10)}"></label>
        <label class="f">Quem paga<select data-t="pago_por">${opts([["p3", "P3 (eu pago)"], ["dono", "Dono paga direto"], ["cliente", "Cliente paga direto"]], terreno.pago_por || "p3")}</select></label>
        <label class="f">Reembolso à P3<select data-t="reembolso">${opts([["nao", "Sem reembolso"], ["dono", "Dono reembolsa"], ["cliente", "Cliente reembolsa"]], terreno.reembolso || "dono")}</select></label>
      </div>`;
    let id = u && u.id; // usina nova: guarda o id criado, para "Salvar" de novo não criar outra
    const r = await modal(u ? `Editar ${u.nome}` : "Nova usina", html, { wide: true, onSave: async bg => {
      const d = formData(bg), t = lerTerreno(bg);
      if (d.status === "inativa" && !d.fim_operacao) throw new Error("Para deixar inativa, informe o fim da operação: os meses até ele continuam como estão.");
      const mudou = u ? mudouContrato(u, d) : [];
      if (mudou.length && !await confirmar("Vale também para o passado", `Você mudou: <b>${esc(mudou.join(", "))}</b>. A mudança vale também para meses passados sem valor próprio. O mês que já tem o valor lançado no Fechamento não muda.`, "Salvar assim mesmo")) return false;
      const nova = !id;
      try { id = (await salvarUmaVez("usinas", d, id, x => x.nome === String(d.nome).trim())).id; } catch (e) {
        if (e.criado) { id = e.criado; throw new Error(`A usina foi criada, mas faltou uma parte: ${e.message} Corrija e salve de novo (não duplica).`); }
        throw e;
      }
      const x = mudancaTerreno(t, terrenoDa(id), id, P3.mesAtual(), d.inicio_operacao);
      if (x) try { await P3.save("custos_fixos", x.dados, x.id); } catch (e) { await P3.load().catch(() => {}); throw new Error(`A usina foi ${nova ? "criada" : "salva"}, mas o terreno não: ${e.message} Corrija e salve de novo${nova ? " (não duplica)" : ""}.`); }
      toast("Usina salva.", "ok");
    } });
    if (r || (id && !u)) { await P3.load(); P3.go(rota("usinas", id)); }
  }

  function usinaDetalhe(main, id) {
    const D = db();
    const u = D.by.usinas.get(id);
    if (!u) return naoAchei(main, "Usina não encontrada.", "#/usinas");
    const fim = P3.mesPadrao();
    // Acumulado = todos os meses com dados, não só os da tabela.
    const meses = M.monthRange([M.primeiraCompetencia(D), fim].filter(Boolean).sort()[0], fim);
    const ix = M.index(D);
    const hist = meses.map(c => M.calcMes(D, c, ix).usinas.find(x => x.usina_id === id)).filter(Boolean);
    const S = k => hist.reduce((s, r) => s + (Number(r[k]) || 0), 0);
    const inv = Number(u.valor_investido) || 0;
    const nOp = hist.filter(r => r.arrendamento > 0).length;
    const vincs = D.vinculos.filter(v => v.usina_id === id);
    const geradora = D.ucs.filter(x => x.usina_geradora_id === id);
    const fixosUs = D.custosFixos.filter(f => f.usina_id === id);
    const lotes = (D.creditos_lotes || []).filter(l => l.usina_id === id);
    const notas = maisNovas(D.notasFiscais.filter(x => usinasDaNota(x).includes(id)));
    const chave = chaveFechar(fim, c => c.usina_ids.includes(id));
    const desde = hist.length ? `desde ${fmt.mes(hist[0].competencia)}` : "";
    const VISIVEIS = 24, linhas = hist.slice().reverse();
    const linhaMes = r => `<tr class="clickable" data-go="${esc(rota("fechar", r.competencia, chave))}"><td><b>${lk(rota("fechar", r.competencia, chave), fmt.mes(r.competencia), "Abrir o fechamento do mês")}</b>${r.avisos.length ? `<small class="neg">${esc(r.avisos.join(" "))}</small>` : ""}</td><td class="n">${fmt.brl(r.arrendamento)}</td><td class="n">${fmt.brl(r.gestao)}</td><td class="n">${r.custosDono ? `<a class="lk" href="${esc(rota("financeiro", "custos", r.competencia, id))}" title="${esc(r.custos.map(c => `${c.descricao}: ${fmt.brl(c.valor)}`).join(" · "))}">${fmt.brl(r.custosDono)}</a>` : "—"}</td><td class="n">${r.valorGeradora ? `<a class="lk" href="${esc(rota("faturas", "lista", r.competencia, id))}" title="Ver as faturas do mês">${fmt.brl(r.valorGeradora)}</a>` : "—"}</td><td class="n"><b>${fmt.brl(r.liquidoDono)}</b></td><td class="n">${r.geracaoKwh ? lk(rota("energia", id, r.competencia), fmt.kwh(r.geracaoKwh), "Ver a energia do mês") : "—"}</td><td class="n">${r.kwhCompensado ? lk(rota("energia", id, r.competencia), fmt.kwh(r.kwhCompensado), "Ver a energia do mês") : "—"}</td><td class="n ${cor(r.economiaClientes)}">${fmt.brl(r.economiaClientes)}</td><td>${P3.situacaoHtml(r.competencia, id, r.status)}</td></tr>`;
    main.innerHTML = `
      <div class="head"><div><p class="kicker"><a href="#/usinas">Usinas</a> ›</p><h1>${esc(u.nome)}</h1><p>${ver.dono(u.dono_id)} · UC geradora ${geradora.length ? ver.uc(geradora[0].id) : esc(fmt.uc(u.uc_geradora) || u.uc_geradora_conces || "—")} · contrato ${Number(u.arrendamento_mensal) ? `${fmt.brl(u.arrendamento_mensal)}/mês` : "sem valor fixo (lançado no mês)"} · gestão ${u.gestao_modo === "valor" ? fmt.brl(u.gestao_valor) : fmt.pctN(u.gestao_pct)}</p></div>
        <div class="actions"><a class="btn primary" href="${esc(rota("fechar", fim, chave))}">Fechar ${esc(fmt.mes(fim))}</a>${u.dono_id ? `<a class="btn" href="${esc(rota("relatorios", "dono", u.dono_id))}">Extrato do dono</a>` : ""}<button class="btn" id="ed">Editar</button><button class="btn ghost danger" id="ex">Excluir</button></div></div>
      <div class="kpis">
        ${kpi("Arrendamento acumulado", fmt.brl(S("arrendamento")), `${nOp} mês(es) com arrendamento${desde ? ` · ${desde}` : ''}`)}
        ${kpi("Gestão P3 acumulada", fmt.brl(S("gestao")), desde)}
        ${kpi("Líquido ao dono", fmt.brl(S("liquidoDono")), nOp ? `média ${fmt.brl(S("liquidoDono") / nOp)}/mês` : "", "lead")}
        ${kpi("Retorno sobre o investido", inv ? fmt.pct(S("liquidoDono") / inv) : "—", inv && nOp ? `~${fmt.pct(S("liquidoDono") / inv / nOp * 12)} ao ano` : "informe o valor investido")}
        ${kpi("Energia entregue", fmt.kwh(S("kwhCompensado")), S("geracaoKwh") ? `geração ${fmt.kwh(S("geracaoKwh"))}` : desde, "", rota("energia", id))}
      </div>
      <div class="section"><div class="section-head"><div><h2>UCs que recebem desta usina</h2><p>O % é a parte dos créditos da UC que vem desta usina (100% quando só ela atende a UC).</p></div><a class="btn" href="#/clientes">Gerenciar UCs</a></div>
        <div class="table-wrap"><table><thead><tr><th>UC</th><th>Cliente</th><th class="n">%</th><th class="n">Defasagem</th><th>Situação</th></tr></thead><tbody>
        ${geradora.map(g => `<tr class="clickable" data-go="${esc(rota("clientes", "uc", g.id))}"><td class="mono">${ver.uc(g.id)}</td><td><span class="muted">UC geradora da usina</span></td><td class="n">—</td><td class="n">—</td><td>${badge("Geradora", "info")}</td></tr>`).join("")}
        ${vincs.map(v => { const uc = D.by.ucs.get(v.uc_id) || {}; return `<tr class="clickable" data-go="${esc(rota("clientes", "uc", uc.id))}"><td><b class="mono">${ver.uc(uc.id)}</b><small>${esc(uc.descricao || "")}</small></td><td>${ver.cliente(uc.cliente_id)}</td><td class="n">${fmt.pctN(v.percentual)}</td><td class="n">${uc.defasagem ? `+${uc.defasagem} mês` : "—"}</td><td>${uc.ativa === 0 ? badge("Inativa") : badge("Ativa", "ok")}</td></tr>`; }).join("") || `<tr><td colspan="5" class="empty">Nenhuma UC vinculada.</td></tr>`}
        </tbody></table></div></div>
      <div class="section"><div class="section-head"><div><h2>Custos fixos desta usina</h2><p>Terreno, internet, seguro… Entram como previsão no Financeiro e nos custos do dono no Fechamento.</p></div><button class="btn" id="novoFixoUs">+ Custo fixo</button></div>
        <div class="table-wrap"><table><thead><tr><th>Custo</th><th>Quem paga</th><th>Reembolso</th><th class="n">Dia</th><th>Desde</th><th class="n">Valor/mês</th><th></th></tr></thead><tbody>
        ${fixosUs.map(f => `<tr><td><b>${esc(f.descricao)}</b><small>${esc(P3_FINANCEIRO.CATEGORIAS[f.categoria] || "")}${f.ativo === 0 ? " · inativo" : ""}</small></td><td>${esc({ p3: "P3", dono: "Dono", cliente: "Cliente" }[f.pago_por] || "P3")}</td><td>${esc({ nao: "—", dono: "Dono reembolsa", cliente: "Cliente reembolsa" }[f.reembolso || "nao"])}</td><td class="n">${esc(f.dia_vencimento ?? "")}</td><td>${f.inicio ? esc(fmt.mes(f.inicio)) : "—"}${f.fim ? ` até ${esc(fmt.mes(f.fim))}` : ""}</td><td class="n"><b>${fmt.brl(f.valor)}</b></td><td class="right"><button class="btn ghost sm" data-edfu="${esc(f.id)}">Editar</button></td></tr>`).join("") || `<tr><td colspan="7" class="empty">Nenhum custo fixo. Os custos lançados só no mês não se repetem sozinhos.</td></tr>`}
        </tbody></table></div></div>
      <div class="section"><div class="section-head"><div><h2>Histórico mês a mês</h2><p>Clique no mês para abrir o fechamento; em custos, geradora e energia, para ver de onde vem o número.</p></div></div>
        <div class="table-wrap"><table><thead><tr><th>Mês</th><th class="n">Arrendamento</th><th class="n">Gestão P3</th><th class="n">Custos</th><th class="n">Geradora</th><th class="n">Líquido dono</th><th class="n">Geração</th><th class="n">Entregue</th><th class="n">Economia clientes</th><th>Situação</th></tr></thead>
        <tbody id="histUs">${linhas.slice(0, VISIVEIS).map(linhaMes).join("") || `<tr><td colspan="10" class="empty">Sem histórico.</td></tr>`}</tbody></table></div>${linhas.length > VISIVEIS ? `<p style="margin:10px 0 0"><button class="btn sm" id="histMais">Mostrar mais ${linhas.length - VISIVEIS} mês(es)</button></p>` : ""}</div>
      ${secao("Notas e boletos", "", `<a class="btn" href="#/notas">Abrir NFs e cobranças</a>`, tabelaNotas(notas.slice(0, 12)))}
      ${lotes.length ? secao("Créditos arrendados", "", "", `<div class="card">${lotes.map(l => `<p style="margin:0 0 6px">${lk(rota("creditos", l.id), l.nome || "Lote", "Abrir o lote")} · ${fmt.kwh(l.kwh_transferidos)}</p>`).join("")}</div>`) : ""}`;
    $("#ed").onclick = () => editarUsina(u);
    if ($("#histMais")) $("#histMais").onclick = e => { $("#histUs").insertAdjacentHTML("beforeend", linhas.slice(VISIVEIS).map(linhaMes).join("")); e.target.parentElement.remove(); };
    $("#novoFixoUs").onclick = () => P3.editarFixo(null, { usina_id: id });
    $$("[data-edfu]", main).forEach(b => b.onclick = () => P3.editarFixo(D.custosFixos.find(f => f.id === b.dataset.edfu)));
    $("#ex").onclick = () => excluir("usinas", u.id, u.nome, "#/usinas");
  }

  // ───────── Clientes e UCs ─────────
  function clientes(main, params) {
    const pagina = params && params[0];
    if (pagina && pagina !== "uc") return clientePagina(main, pagina);
    // #/clientes/uc/<id>: desenha a lista e abre a UC por cima; ao fechar, o endereço já é o da lista.
    const abrirUc = pagina && params[1];
    if (pagina) P3.idDoLink();
    const D = db();
    const comp = P3.mesPadrao();
    const m = P3.calcMes(comp);
    main.innerHTML = `
      <div class="head"><div><p class="kicker">Cadastro</p><h1>Clientes e UCs</h1><p>Clientes são quem arrenda a energia. Cada cliente tem uma ou mais UCs (contas da Copel), e cada UC recebe créditos de uma ou mais usinas.</p></div>
        <div class="actions"><button class="btn" id="novaUc">+ Nova UC</button><button class="btn primary" id="novoCli">+ Novo cliente</button></div></div>
      ${D.clientes.map(c => {
        const ucs = D.ucs.filter(u => u.cliente_id === c.id);
        const eco = m.ucs.filter(u => u.cliente_id === c.id).reduce((s, u) => s + u.economia, 0);
        return `<div class="card"><div class="usina-card"><div><h2>${ver.cliente(c.id)}</h2><p class="sub">${esc([c.documento, c.email, c.telefone].filter(Boolean).join(" · ") || "sem documento")} · ${ucs.length} UC(s) · economia em ${esc(fmt.mes(comp))}: <b class="${cor(eco)}">${fmt.brl(eco)}</b></p></div>
          <div class="inline"><a class="btn sm" href="${esc(rota("clientes", c.id))}">Abrir</a><a class="btn sm" href="#/relatorios/cliente/${encodeURIComponent(c.id)}/${comp}">Extrato</a><button class="btn sm" data-edcli="${esc(c.id)}">Editar</button><button class="btn sm" data-novauc="${esc(c.id)}">+ UC</button></div></div>
          ${tabelaUcs(ucs)}</div>`;
      }).join("") || `<div class="empty">Nenhum cliente. Eles também são criados automaticamente quando você sobe a fatura de uma UC nova.</div>`}
      ${acessoCopel(D)}`;
    $$("[data-copiar]", main).forEach(b => b.onclick = async () => {
      try { await navigator.clipboard.writeText(b.dataset.copiar); toast("Copiado.", "ok"); } catch (_) { toast("Não consegui copiar.", "bad"); }
    });
    if (abrirUc) { const uc = D.by.ucs.get(abrirUc); if (uc) setTimeout(() => editarUc(uc)); else toast("UC não encontrada.", "bad"); }
    $("#novoCli").onclick = () => editarCliente(null);
    $("#novaUc").onclick = () => editarUc(null);
    $$("[data-edcli]", main).forEach(b => b.onclick = () => editarCliente(db().by.clientes.get(b.dataset.edcli)));
    $$("[data-novauc]", main).forEach(b => b.onclick = () => editarUc(null, b.dataset.novauc));
    $$("[data-educ]", main).forEach(b => b.onclick = () => editarUc(db().by.ucs.get(b.dataset.educ)));
  }

  function tabelaUcs(ucs) {
    if (!ucs.length) return `<p class="muted" style="margin:0">Nenhuma UC.</p>`;
    const D = db();
    return `<div class="table-wrap" style="box-shadow:none"><table><thead><tr><th>UC</th><th>Apelido / endereço</th><th>Usina(s)</th><th class="n">Defasagem</th><th>Última fatura</th><th class="n">Saldo de créditos</th><th class="n">Faturas</th><th>Situação</th><th></th></tr></thead><tbody>
      ${ucs.map(u => {
        const fs = D.faturas.filter(f => f.uc_id === u.id).sort((a, b) => String(b.referencia).localeCompare(String(a.referencia))), ult = fs[0];
        return `<tr><td><b class="mono">${ver.uc(u.id)}</b><small>${esc(u.numero && u.numero_conces ? u.numero_conces : "")}</small></td><td>${esc(u.descricao || "")}<small>${esc(u.endereco || "")}</small></td>
        <td>${P3.usinasDaUc(u.id).map(v => `${ver.usina(v.usina_id)}${v.percentual < 100 ? ` <span class="muted">${fmt.pctN(v.percentual)}</span>` : ""}`).join("<br>") || `<span class="neg">nenhuma</span>`}</td>
        <td class="n">${u.defasagem ? `+${esc(u.defasagem)}` : "—"}</td><td>${ult ? ver.fatura(ult.id, fmt.mes(ult.referencia)) : "—"}</td><td class="n">${ult && ult.saldo_creditos_kwh != null ? fmt.kwh(ult.saldo_creditos_kwh) : "—"}</td>
        <td class="n">${fs.length ? `<a class="lk" href="#/faturas/lista//${encodeURIComponent(u.id)}" title="Ver as faturas desta UC">${fs.length}</a>` : "0"}</td><td>${u.ativa === 0 ? badge("Inativa") : badge("Ativa", "ok")}</td>
        <td class="right"><button class="btn ghost sm" data-educ="${esc(u.id)}">Editar</button></td></tr>`;
      }).join("")}</tbody></table></div>`;
  }

  // Página do cliente: tudo o que é dele, com cada número levando para a tela de onde vem.
  function clientePagina(main, id) {
    const D = db(), c = D.by.clientes.get(id);
    if (!c) return naoAchei(main, "Cliente não encontrado.", "#/clientes");
    const fim = P3.mesPadrao(), ix = M.index(D);
    const meses = P3.ultimosMeses(fim, 12).map(comp => {
      const r = { competencia: comp, n: 0, sem: 0, com: 0, arr: 0, custo: 0, eco: 0, kwh: 0, parcial: false };
      for (const u of M.calcMes(D, comp, ix).ucs) if (u.cliente_id === id && u.temFatura) {
        r.n++; r.parcial = r.parcial || !!u.parcial; r.sem += u.semUsina; r.com += u.comUsina; r.arr += u.arrendamento + u.geradora; r.custo += u.custoTotal; r.eco += u.economia; r.kwh += u.compensadoKwh;
      }
      return r;
    });
    const S = k => meses.reduce((t, r) => t + r[k], 0), mes = meses[11];
    const ucs = D.ucs.filter(u => u.cliente_id === id), ativas = ucs.filter(u => u.ativa !== 0);
    const ids = new Set(ucs.map(u => u.id));
    const faturas = D.faturas.filter(f => ids.has(f.uc_id)).sort((a, b) => String(b.referencia).localeCompare(String(a.referencia)));
    const comFatura = new Set(faturas.filter(f => f.competencia === fim).map(f => f.uc_id)), faltam = ativas.filter(u => !comFatura.has(u.id) && D.vinculos.some(v => v.uc_id === u.id));
    const usinasDele = [...new Set(D.vinculos.filter(v => ids.has(v.uc_id)).map(v => v.usina_id))];
    const notas = maisNovas(D.notasFiscais.filter(x => x.cliente_id === id));
    const chave = chaveFechar(fim, x => x.cliente_id === id);
    const extrato = comp => rota("relatorios", "cliente", id, comp);
    main.innerHTML = `
      <div class="head"><div><p class="kicker"><a href="#/clientes">Clientes e UCs</a> ›</p><h1>${esc(c.nome)}</h1><p>${ucs.length} UC(s)${usinasDele.length ? ` · recebe de ${usinasDele.map(u => ver.usina(u)).join(", ")}` : ""}</p></div>
        <div class="actions"><a class="btn primary" href="${esc(rota("fechar", fim, chave))}">Fechar ${esc(fmt.mes(fim))}</a><a class="btn" href="${esc(extrato(fim))}">Extrato</a><button class="btn" id="edCli">Editar</button><button class="btn" id="maisUc">+ UC</button></div></div>
      ${faltam.length ? `<div class="note warn" style="margin-bottom:14px">Falta a fatura de ${faltam.length} UC(s) em ${esc(fmt.mesLongo(fim))}: ${faltam.map(u => ver.uc(u.id, `${ucNum(u)}${u.descricao ? ` (${u.descricao})` : ""}`)).join(", ")}. Os números deste mês ainda são parciais. <a href="#/faturas/subir">Subir faturas →</a></div>` : ""}
      <div class="kpis">
        ${kpi("Economia em 12 meses", fmt.brl(S("eco")), S("sem") ? `${fmt.pct(S("eco") / S("sem"))} da conta sem usina` : "sem faturas no período", "lead")}
        ${kpi(`Economia em ${fmt.mes(fim)}`, fmt.brl(mes.eco), mes.n ? `${mes.parcial ? "mês parcial · " : ""}${fmt.pct(mes.sem ? mes.eco / mes.sem : 0)}` : "sem fatura no mês", "", extrato(fim))}
        ${kpi("Arrendamento em 12 meses", fmt.brl(S("arr")), `${fmt.brl(mes.arr)} em ${esc(fmt.mes(fim))}`)}
        ${kpi("Energia recebida em 12 meses", fmt.kwh(S("kwh")), `${fmt.kwh(mes.kwh)} em ${esc(fmt.mes(fim))}`)}
        ${kpi(`Faturas de ${fmt.mes(fim)}`, `${comFatura.size} de ${comFatura.size + faltam.length}`, faltam.length ? `faltam ${faltam.length}` : "todas lançadas", "", rota("faturas", "lista", fim, id))}
      </div>
      <div class="section grid2">
        <div class="card"><h2>Últimos 12 meses</h2><p class="sub">Economia × arrendamento pago. Clique no mês para ver o extrato.</p>
          ${chart(meses, [{ label: "Arrendamento", cls: "a", get: x => x.arr }, { label: "Economia", cls: "b", get: x => x.eco }], extrato)}</div>
        <div class="card"><h2>Contato e portal</h2>
          ${ficha([["CPF/CNPJ", esc(c.documento)], ["E-mail", contato.email(c.email)], ["Telefone", contato.telefone(c.telefone)], ["Relatório mensal", esc(REL[c.rel_atraso ?? ""] || "")], ["Observação", esc(c.obs)]])}
          <div id="portalCad"><span class="muted">Carregando portal e envios…</span></div></div>
      </div>
      ${secao("UCs deste cliente", "Clique na UC para ver e mudar o cadastro e as usinas ligadas a ela.", "", `<div class="card">${tabelaUcs(ucs)}</div>`)}
      ${secao("Mês a mês", "", "", `<div class="table-wrap"><table><thead><tr><th>Mês</th><th class="n">Faturas</th><th class="n">Copel sem usina</th><th class="n">Copel com usina</th><th class="n">Arrendamento</th><th class="n">Total pago</th><th class="n">Economia</th><th></th></tr></thead><tbody>
        ${meses.filter(r => r.n).reverse().map(r => `<tr class="clickable" data-go="${esc(extrato(r.competencia))}"><td><b>${lk(rota("fechar", r.competencia, chave), fmt.mes(r.competencia), "Abrir o fechamento do mês")}</b>${r.parcial ? `<small class="neg">mês parcial</small>` : ""}</td><td class="n">${lk(rota("faturas", "lista", r.competencia, id), r.n, "Ver as faturas do mês")}</td><td class="n">${fmt.brl(r.sem)}</td><td class="n">${fmt.brl(r.com)}</td><td class="n">${fmt.brl(r.arr)}</td><td class="n">${fmt.brl(r.custo)}</td><td class="n ${cor(r.eco)}"><b>${fmt.brl(r.eco)}</b><small>${r.sem && Math.abs(r.eco) <= r.sem ? fmt.pct(r.eco / r.sem) : ""}</small></td><td class="right"><a class="btn ghost sm" href="${esc(extrato(r.competencia))}">Extrato</a></td></tr>`).join("") || `<tr><td colspan="8" class="empty">Nenhuma fatura nos últimos 12 meses.</td></tr>`}</tbody></table></div>`)}
      ${secao("Últimas faturas", "", `<a class="btn" href="#/faturas/lista//${encodeURIComponent(id)}">Ver todas (${faturas.length})</a>`, faturas.length ? `<div class="table-wrap"><table><thead><tr><th>Referência</th><th>UC</th><th class="n">Consumo</th><th class="n">Compensado</th><th class="n">Créditos</th><th class="n">Total pago</th></tr></thead><tbody>
        ${faturas.slice(0, 10).map(f => `<tr class="clickable" data-go="${esc(rota("faturas", f.id))}"><td><b>${ver.fatura(f.id, fmt.mes(f.referencia))}</b>${f.competencia !== f.referencia ? `<small>conta em ${esc(fmt.mes(f.competencia))}</small>` : ""}</td><td class="mono">${ver.uc(f.uc_id)}</td><td class="n">${fmt.kwh(f.consumo_kwh)}</td><td class="n">${fmt.kwh(f.compensado_kwh)}</td><td class="n">${fmt.brl(f.valor_creditos)}</td><td class="n"><b>${fmt.brl(f.total)}</b></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty">Nenhuma fatura lançada.</div>`)}
      ${secao("Notas e boletos", "", `<a class="btn" href="#/notas">Abrir NFs e cobranças</a>`, tabelaNotas(notas.slice(0, 12)))}
      <div class="section" id="relCad"><span class="muted">Carregando tarefas e propostas…</span></div>`;
    $("#edCli").onclick = () => editarCliente(c, "#/clientes");
    $("#maisUc").onclick = () => editarUc(null, id);
    $$("[data-educ]", main).forEach(b => b.onclick = () => editarUc(db().by.ucs.get(b.dataset.educ)));
    depois("#portalCad", () => portalEEnvio("cliente", id));
    depois("#relCad", () => relacionados(c.nome));
  }

  // Titular como saiu na fatura mais recente da UC (quando o cadastro ainda não tem).
  function titularFatura(ucId) {
    const fs = db().faturas.filter(f => f.uc_id === ucId && f.titular).sort((a, b) => String(b.referencia).localeCompare(String(a.referencia)));
    return fs.length ? fs[0].titular : "";
  }

  // Tudo o que se procura para entrar na Copel, de todas as UCs (clientes e geradoras), num lugar só.
  function acessoCopel(D) {
    const copia = (txt, cls) => txt ? `<span class="${cls || ""}">${esc(txt)}</span> <button class="btn ghost sm" data-copiar="${esc(txt)}" title="Copiar">⧉</button>` : `<span class="muted">—</span>`;
    const linhas = D.ucs.filter(u => u.ativa !== 0).map(u => {
      const cli = u.cliente_id ? D.by.clientes.get(u.cliente_id) : null;
      const usina = u.usina_geradora_id ? D.by.usinas.get(u.usina_geradora_id) : null;
      return {
        u, quem: cli ? cli.nome : usina ? `Geradora · ${usina.nome}` : "—", ligacao: cli ? ver.cliente(cli.id) : usina ? ver.usina(usina.id, `Geradora · ${usina.nome}`) : "—",
        titular: u.titular || titularFatura(u.id), doc: u.titular_documento || (cli && cli.documento) || ""
      };
    }).sort((a, b) => a.quem.localeCompare(b.quem));
    return `<div class="card"><h2>Acesso à Copel</h2><p class="sub">Para entrar na conta de cada UC no site da Copel. Confira a cidade antes de baixar: UCs do mesmo titular aparecem juntas lá. Para preencher, clique em Editar na UC.</p>
      <div class="table-wrap" style="box-shadow:none"><table><thead><tr><th>Cliente / usina</th><th>UC</th><th>Nº curto</th><th>Cidade / endereço</th><th>Titular</th><th>CPF/CNPJ</th><th>Login</th><th></th></tr></thead><tbody>
      ${linhas.map(l => `<tr><td><b>${l.ligacao}</b><small>${esc(l.u.descricao || "")}</small></td><td>${copia(ucNum(l.u), "mono")}</td><td>${copia(l.u.numero_conces, "mono")}</td>
        <td>${esc(l.u.cidade || "")}<small>${esc(l.u.endereco || "")}</small></td><td>${esc(l.titular || "—")}</td><td>${copia(l.doc, "mono")}</td><td>${copia(l.u.copel_login)}</td>
        <td class="right"><button class="btn ghost sm" data-educ="${esc(l.u.id)}">Editar</button></td></tr>`).join("")}</tbody></table></div></div>`;
  }

  async function editarCliente(c, voltar) {
    const v = c || {};
    const html = `<div class="grid-form">
      <label class="f wide">Nome<input name="nome" value="${esc(v.nome || "")}"></label>
      <label class="f">CPF/CNPJ<input name="documento" value="${esc(v.documento || "")}"></label>
      <label class="f">E-mail<input name="email" value="${esc(v.email || "")}"></label>
      <label class="f">Telefone<input name="telefone" value="${esc(v.telefone || "")}"></label>
      <label class="f">Relatório mensal<select name="rel_atraso">${opts([["", "Do mês anterior (padrão)"], ["2", "De 2 meses atrás"], ["0", "Do próprio mês"], ["-1", "Não recebe relatório"]], v.rel_atraso == null || v.rel_atraso === 1 ? "" : String(v.rel_atraso))}</select><small>De qual mês é o extrato que vai em cada envio</small></label>
      <label class="f wide">Observação<textarea name="obs">${esc(v.obs || "")}</textarea></label></div>
      ${c ? `<hr class="sep"><button class="btn danger sm" id="exCli">Excluir cliente</button>` : ""}`;
    const p = modal(c ? `Editar ${c.nome}` : "Novo cliente", html, { onSave: async bg => salvarEAtualizar("clientes", formData(bg), c && c.id, "Cliente salvo.") });
    if (c) $("#exCli").onclick = async e => { fecharJanela(e.target); await excluir("clientes", c.id, c.nome, voltar); };
    if (await p) await P3.refresh();
  }

  /*
    Passos para levar os vínculos de uma UC ao que está na tela, sem a soma passar de 100% em nenhum momento (o banco
    recusa) e sem gravar % de mentira no meio. Usina trocada reaproveita o vínculo que sobrou (um passo só).
    Ordem: exclui o que sobra, baixa os que diminuem, sobe os que aumentam, cria os novos.
  */
  function planoVinculos(atuais, desejados) {
    const livres = atuais.filter(a => !desejados.some(d => d.usina_id === a.usina_id)), passos = [];
    for (const d of desejados) {
      const a = atuais.find(x => x.usina_id === d.usina_id) || livres.shift();
      if (!a) passos.push({ op: "criar", dados: { usina_id: d.usina_id, percentual: d.percentual }, peso: 1000 });
      else if (a.usina_id !== d.usina_id || Number(a.percentual) !== d.percentual) passos.push({ op: "mudar", id: a.id, dados: { usina_id: d.usina_id, percentual: d.percentual }, peso: d.percentual - Number(a.percentual) });
    }
    return [...livres.map(a => ({ op: "excluir", id: a.id })), ...passos.sort((x, y) => x.peso - y.peso).map(({ peso, ...p }) => p)];
  }

  async function editarUc(u, clienteId) {
    const D = db();
    const v = u || { cliente_id: clienteId || "", defasagem: 0, ativa: 1 };
    const vincs = u ? D.vinculos.filter(x => x.uc_id === u.id) : [];
    const linhaV = (x, i) => `<div class="inline" data-v="${i}" style="margin-bottom:6px"><select data-vu style="flex:2">${opts(D.usinas.map(s => [s.id, s.nome]), x.usina_id, "Usina…")}</select><input data-vp inputmode="decimal" value="${esc(N.campo(x.percentual ?? 100))}" style="width:90px" aria-label="Percentual"><span class="muted">%</span><button class="btn ghost sm" data-vrm aria-label="Tirar esta usina">✕</button></div>`;
    const nFat = u ? D.faturas.filter(f => f.uc_id === u.id).length : 0;
    const atalhos = u ? [u.cliente_id && ver.cliente(u.cliente_id), u.usina_geradora_id && ver.usina(u.usina_geradora_id, `Geradora da ${nomeUsina(u.usina_geradora_id)}`), ...vincs.map(x => ver.usina(x.usina_id)), nFat && `<a class="lk" href="#/faturas/lista//${encodeURIComponent(u.id)}">${nFat} fatura(s)</a>`].filter(Boolean) : [];
    const html = `${atalhos.length ? `<p class="sub" style="margin:0 0 12px">Ir para: ${atalhos.join(" · ")}</p>` : ""}<div class="grid-form">
      <label class="f">Nº da UC (longo)<input name="numero" value="${esc(fmt.uc(v.numero) || "")}" placeholder="000123456789012"></label>
      <label class="f">Nº curto (UC Conces.)<input name="numero_conces" value="${esc(v.numero_conces || "")}" placeholder="12345678"></label>
      <label class="f">Cliente<select name="cliente_id">${opts(D.clientes.map(c => [c.id, c.nome]), v.cliente_id, "Escolha…")}</select></label>
      <label class="f">Apelido<input name="descricao" value="${esc(v.descricao || "")}" placeholder="Ex.: Área comum"></label>
      <label class="f wide">Endereço<input name="endereco" value="${esc(v.endereco || "")}"></label>
      <label class="f">Defasagem (meses)<input name="defasagem" inputmode="numeric" value="${esc(v.defasagem ?? 0)}"><small>0 = a fatura entra no mês da referência; 1 = entra no mês seguinte</small></label>
      <label class="f">Situação<select name="ativa">${opts([["1", "Ativa"], ["0", "Inativa"]], String(v.ativa ?? 1))}</select><small>inativa: os meses que já têm fatura não mudam</small></label></div>
      <hr class="sep"><b style="font-size:13px">Acesso à Copel</b><p class="muted" style="font-size:12.5px;margin:2px 0 8px">Os dados que a Copel pede para entrar na conta desta UC. A senha não fica aqui: guarde no gerenciador de senhas do navegador.</p>
      <div class="grid-form">
      <label class="f">Titular na Copel<input name="titular" value="${esc(v.titular || "")}" placeholder="${esc(titularFatura(v.id) || "Como está na fatura")}"></label>
      <label class="f">CPF/CNPJ do titular<input name="titular_documento" value="${esc(v.titular_documento || "")}"></label>
      <label class="f">Login / e-mail na Copel<input name="copel_login" value="${esc(v.copel_login || "")}"></label>
      <label class="f">Cidade<input name="cidade" value="${esc(v.cidade || "")}" placeholder="Ex.: Miraselva"></label></div>
      <hr class="sep"><b style="font-size:13px">Recebe créditos de</b><p class="muted" style="font-size:12.5px;margin:2px 0 8px">Se só uma usina atende a UC, 100%. Se são duas, divida conforme o rateio cadastrado na Copel (veja o demonstrativo).</p>
      <div id="vincs">${vincs.map(linhaV).join("") || (u ? "" : linhaV({ percentual: 100 }, 0))}</div><button class="btn sm" id="addV">+ usina</button>
      ${u ? `<hr class="sep"><button class="btn danger sm" id="exUc">Excluir UC</button>` : ""}`;
    let id = u && u.id; // UC nova: guarda o id criado, para "Salvar" de novo não criar outra
    const p = modal(u ? `UC ${ucNum(u)}` : "Nova UC", html, {
      wide: true,
      onSave: async bg => {
        const d = formData(bg);
        const linhas = $$("[data-v]", bg).map(r => ({ usina_id: $("[data-vu]", r).value, percentual: N.medida($("[data-vp]", r).value) })).filter(x => x.usina_id);
        if (linhas.some(x => !(x.percentual > 0))) throw new Error("Preencha o % de cada usina com um número maior que zero.");
        if (new Set(linhas.map(x => x.usina_id)).size < linhas.length) throw new Error("A mesma usina aparece duas vezes: deixe uma linha só, com o % somado.");
        const soma = linhas.reduce((t, x) => t + x.percentual, 0);
        if (linhas.length && Math.abs(soma - 100) > 0.01) throw new Error(`Os percentuais somam ${fmt.pctN(soma)}: devem somar 100%.`);
        const nova = !id;
        try { id = (await salvarUmaVez("ucs", d, id, x => (d.numero && fmt.uc(x.numero) === fmt.uc(d.numero)) || (d.numero_conces && x.numero_conces === d.numero_conces))).id; } catch (e) { if (e.criado) id = e.criado; throw e; }
        try {
          for (const p of planoVinculos(db().vinculos.filter(x => x.uc_id === id), linhas)) {
            if (p.op === "excluir") await P3.del("vinculos", p.id);
            else await P3.save("vinculos", p.op === "criar" ? { uc_id: id, ...p.dados } : p.dados, p.id);
          }
        } catch (e) {
          await P3.load().catch(() => {}); // a próxima tentativa continua de onde parou
          throw new Error(`A UC foi ${nova ? "criada" : "salva"}, mas a ligação com as usinas não terminou: ${e.message} Salve de novo para completar${nova ? " (não duplica)" : ""}.`);
        }
        toast("UC salva.", "ok");
      }
    });
    $("#addV").onclick = () => { $("#vincs").insertAdjacentHTML("beforeend", linhaV({ percentual: 100 }, Date.now())); bindV(); };
    const bindV = () => $$("[data-vrm]").forEach(b => b.onclick = () => b.parentElement.remove());
    bindV();
    if (u) $("#exUc").onclick = async e => { fecharJanela(e.target); await excluir("ucs", u.id, `UC ${ucNum(u)}`); };
    if (await p || (id && !u)) await P3.refresh();
  }

  // ───────── Donos ─────────
  function donos(main, params) {
    if (params && params[0]) return donoPagina(main, params[0]);
    const D = db();
    const comp = P3.mesPadrao();
    const m = P3.calcMes(comp);
    main.innerHTML = `
      <div class="head"><div><p class="kicker">Cadastro</p><h1>Donos</h1><p>Quem construiu a usina com a P3 e recebe o arrendamento líquido.</p></div>
        <div class="actions"><button class="btn primary" id="novo">+ Novo dono</button></div></div>
      ${D.donos.length ? `<div class="table-wrap"><table><thead><tr><th>Dono</th><th>Contato</th><th>Usinas</th><th class="n">Líquido · ${esc(fmt.mes(comp))}</th><th></th></tr></thead><tbody>
      ${D.donos.map(d => `<tr class="clickable" data-go="${esc(rota("donos", d.id))}"><td><b>${ver.dono(d.id)}</b><small>${esc(d.documento || "")}</small></td><td>${esc([d.email, d.telefone].filter(Boolean).join(" · ") || "—")}<small>${d.pix ? "PIX " + esc(d.pix) : ""}</small></td>
        <td>${D.usinas.filter(u => u.dono_id === d.id).map(u => ver.usina(u.id)).join(", ") || "—"}</td>
        <td class="n">${fmt.brl(m.usinas.filter(u => u.dono_id === d.id).reduce((s, u) => s + u.liquidoDono, 0))}</td>
        <td class="right" style="white-space:nowrap"><a class="btn ghost sm" href="#/relatorios/dono/${encodeURIComponent(d.id)}/${comp}">Extrato</a><button class="btn ghost sm" data-ed="${esc(d.id)}">Editar</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty">Nenhum dono cadastrado.</div>`}`;
    $("#novo").onclick = () => editarDono(null);
    $$("[data-ed]", main).forEach(b => b.onclick = () => editarDono(db().by.donos.get(b.dataset.ed)));
  }
  // Página do dono: usinas, repasse de cada mês com os custos, notas, portal.
  function donoPagina(main, id) {
    const D = db(), d = D.by.donos.get(id);
    if (!d) return naoAchei(main, "Dono não encontrado.", "#/donos");
    const fim = P3.mesPadrao(), ix = M.index(D);
    const meses = P3.ultimosMeses(fim, 12).map(comp => {
      const us = M.calcMes(D, comp, ix).usinas.filter(u => u.dono_id === id), T = k => us.reduce((t, u) => t + (Number(u[k]) || 0), 0);
      return { competencia: comp, us, arr: T("arrendamento"), gestao: T("gestao"), custos: T("custosDono") + T("geradoraDono"), liq: T("liquidoDono") };
    });
    const S = k => meses.reduce((t, r) => t + r[k], 0), mes = meses[11];
    const usinasDele = D.usinas.filter(u => u.dono_id === id), ids = new Set(usinasDele.map(u => u.id));
    const lotes = (D.creditos_lotes || []).filter(l => l.dono_id === id || ids.has(l.usina_id));
    const notas = maisNovas(D.notasFiscais.filter(x => (x.emitente === "dono" || x.repasse_status) && usinasDaNota(x).some(u => ids.has(u))));
    const chaves = new Map(usinasDele.map(u => [u.id, chaveFechar(fim, c => c.usina_ids.includes(u.id))]));
    const extrato = comp => rota("relatorios", "dono", id, comp);
    main.innerHTML = `
      <div class="head"><div><p class="kicker"><a href="#/donos">Donos</a> ›</p><h1>${esc(d.nome)}</h1><p>${usinasDele.map(u => ver.usina(u.id)).join(", ") || "Nenhuma usina cadastrada"}</p></div>
        <div class="actions"><a class="btn primary" href="${esc(extrato(fim))}">Extrato de ${esc(fmt.mes(fim))}</a><a class="btn" href="${esc(rota("financeiro", "acerto", fim))}">Acerto do mês</a><button class="btn" id="edDono">Editar</button></div></div>
      <div class="kpis">
        ${kpi("Líquido em 12 meses", fmt.brl(S("liq")), "arrendamento − gestão − custos", "lead")}
        ${kpi(`Líquido em ${fmt.mes(fim)}`, fmt.brl(mes.liq), mes.us.length ? `${mes.us.length} usina(s)` : "sem movimento", "", extrato(fim))}
        ${kpi("Arrendamento em 12 meses", fmt.brl(S("arr")), `${fmt.brl(mes.arr)} em ${esc(fmt.mes(fim))}`)}
        ${kpi("Gestão P3 em 12 meses", fmt.brl(S("gestao")), S("arr") ? `${fmt.pct(S("gestao") / S("arr"))} do arrendamento` : "")}
        ${kpi("Custos em 12 meses", fmt.brl(S("custos")), "terreno, internet, geradora…", "", rota("financeiro", "acerto", fim))}
      </div>
      <div class="section grid2">
        <div class="card"><h2>Últimos 12 meses</h2><p class="sub">Arrendamento × líquido do dono. Clique no mês para ver o extrato.</p>
          ${chart(meses, [{ label: "Arrendamento", cls: "a", get: x => x.arr }, { label: "Líquido do dono", cls: "b", get: x => x.liq }], extrato)}</div>
        <div class="card"><h2>Contato e portal</h2>
          ${ficha([["CPF/CNPJ", esc(d.documento)], ["PIX para repasse", d.pix ? `<span class="mono">${esc(d.pix)}</span> <button class="btn ghost sm" id="copiaPix">Copiar</button>` : ""], ["E-mail", contato.email(d.email)], ["Telefone", contato.telefone(d.telefone)], ["Idioma do texto", d.idioma === "en" ? "Inglês" : "Português"], ["Relatório mensal", esc(REL[d.rel_atraso ?? ""] || "")], ["Observação", esc(d.obs)]])}
          <div id="portalCad"><span class="muted">Carregando portal e envios…</span></div></div>
      </div>
      ${secao("Usinas", "", "", usinasDele.length ? `<div class="table-wrap"><table><thead><tr><th>Usina</th><th class="n">Contrato</th><th class="n">Gestão P3</th><th>Quem recebe</th><th>Início</th><th>Situação</th><th class="n">Líquido em 12 meses</th></tr></thead><tbody>
        ${usinasDele.map(u => `<tr class="clickable" data-go="${esc(rota("usinas", u.id))}"><td><b>${ver.usina(u.id)}</b><small>${esc([u.potencia_kwp ? `${fmt.num(u.potencia_kwp, 2)} kWp` : "", u.cidade].filter(Boolean).join(" · "))}</small></td><td class="n">${Number(u.arrendamento_mensal) ? fmt.brl(u.arrendamento_mensal) : `<span class="muted">sem valor fixo</span>`}</td><td class="n">${u.gestao_modo === "valor" ? fmt.brl(u.gestao_valor) : fmt.pctN(u.gestao_pct)}</td>
          <td>${esc({ p3: "P3 (repassa)", dividido: "Dividido" }[u.arrendamento_recebe] || "Direto o dono")}</td><td>${esc(u.inicio_operacao ? fmt.mes(u.inicio_operacao) : "—")}</td><td>${badge(u.status === "inativa" ? "Inativa" : "Ativa", u.status === "inativa" ? "" : "ok")}</td><td class="n"><b>${fmt.brl(meses.reduce((t, r) => t + r.us.filter(x => x.usina_id === u.id).reduce((q, x) => q + x.liquidoDono, 0), 0))}</b></td></tr>`).join("")}</tbody></table></div>` : `<div class="empty">Nenhuma usina deste dono. <a href="#/usinas">Cadastrar usina</a></div>`)}
      ${secao("Repasse mês a mês", "Clique na linha para abrir o fechamento do mês.", "", `<div class="table-wrap"><table><thead><tr><th>Mês</th><th>Usina</th><th class="n">Arrendamento</th><th class="n">Gestão P3</th><th>Custos do dono</th><th class="n">Líquido</th><th>Situação</th><th></th></tr></thead><tbody>
        ${meses.slice().reverse().flatMap(r => r.us.map((x, i) => `<tr class="clickable" data-go="${esc(rota("fechar", r.competencia, chaves.get(x.usina_id)))}"><td>${i ? "" : `<b>${lk(rota("fechar", r.competencia, chaves.get(x.usina_id)), fmt.mes(r.competencia), "Abrir o fechamento do mês")}</b>`}</td><td>${ver.usina(x.usina_id)}</td><td class="n">${fmt.brl(x.arrendamento)}</td><td class="n">${fmt.brl(x.gestao)}</td>
          <td>${[...x.custos.map(k => [k.descricao, k.valor]), ...(x.geradoraDono ? [["Fatura da UC geradora", x.geradoraDono]] : [])].map(([t, v]) => `<div style="display:flex;justify-content:space-between;gap:12px"><span>${esc(t)}</span><span style="white-space:nowrap">${fmt.brl(v)}</span></div>`).join("") || "—"}</td>
          <td class="n"><b>${fmt.brl(x.liquidoDono)}</b></td><td>${P3.situacaoHtml(r.competencia, x.usina_id, x.status)}</td><td class="right">${i ? "" : `<a class="btn ghost sm" href="${esc(extrato(r.competencia))}">Extrato</a>`}</td></tr>`)).join("") || `<tr><td colspan="8" class="empty">Sem movimento nos últimos 12 meses.</td></tr>`}</tbody></table></div>`)}
      ${lotes.length ? secao("Créditos arrendados", "", "", `<div class="card">${lotes.map(l => `<p style="margin:0 0 6px">${lk(rota("creditos", l.id), l.nome || "Lote", "Abrir o lote")} · ${fmt.kwh(l.kwh_transferidos)}</p>`).join("")}</div>`) : ""}
      ${secao("Notas e boletos", "NFs do dono e cobranças que geram repasse para ele.", `<a class="btn" href="#/notas">Abrir NFs e cobranças</a>`, tabelaNotas(notas.slice(0, 12), "dono"))}
      <div class="section" id="relCad"><span class="muted">Carregando tarefas e propostas…</span></div>`;
    $("#edDono").onclick = () => editarDono(d, "#/donos");
    if ($("#copiaPix")) $("#copiaPix").onclick = async () => { try { await navigator.clipboard.writeText(d.pix); toast("PIX copiado.", "ok"); } catch (_) { toast("Não consegui copiar.", "bad"); } };
    depois("#portalCad", () => portalEEnvio("dono", id));
    depois("#relCad", () => relacionados(d.nome));
  }

  async function editarDono(d, voltar) {
    const v = d || {};
    const html = `<div class="grid-form">
      <label class="f wide">Nome<input name="nome" value="${esc(v.nome || "")}"></label>
      <label class="f">CPF/CNPJ<input name="documento" value="${esc(v.documento || "")}"></label>
      <label class="f">PIX para repasse<input name="pix" value="${esc(v.pix || "")}"></label>
      <label class="f">E-mail<input name="email" value="${esc(v.email || "")}"></label>
      <label class="f">Telefone<input name="telefone" value="${esc(v.telefone || "")}"></label>
      <label class="f">Relatório mensal<select name="rel_atraso">${opts([["", "Do mês anterior (padrão)"], ["2", "De 2 meses atrás"], ["0", "Do próprio mês"], ["-1", "Não recebe relatório"]], v.rel_atraso == null || v.rel_atraso === 1 ? "" : String(v.rel_atraso))}</select><small>De qual mês é o extrato que vai em cada envio</small></label>
      <label class="f">Idioma do texto<select name="idioma">${opts([["", "Português"], ["en", "Inglês"]], v.idioma === "en" ? "en" : "")}</select><small>Resumo do repasse no Fechamento</small></label>
      <label class="f wide">Observação<textarea name="obs">${esc(v.obs || "")}</textarea></label></div>
      ${d ? `<hr class="sep"><button class="btn danger sm" id="exDono">Excluir dono</button>` : ""}`;
    const p = modal(d ? `Editar ${d.nome}` : "Novo dono", html, { onSave: async bg => salvarEAtualizar("donos", formData(bg), d && d.id, "Dono salvo.") });
    if (d) $("#exDono").onclick = async e => { fecharJanela(e.target); await excluir("donos", d.id, d.nome, voltar); };
    if (await p) await P3.refresh();
  }

  window.P3_CADASTROS = { planoVinculos, terrenoVigente, mudancaTerreno, mudouContrato, mesmoNome };
  P3.register("usinas", { render: usinas });
  P3.register("clientes", { render: clientes });
  P3.register("donos", { render: donos });
})();

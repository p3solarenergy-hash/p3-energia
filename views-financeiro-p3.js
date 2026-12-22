// Financeiro P3: as contas da própria empresa, separadas das usinas. O que a P3 paga e recebe, de quem é cada
// despesa (da P3 ou paga por conta de outra operação, como a Uby) e o que ainda tem para cobrar de volta.
// Boletos em PDF entram direto: valor, vencimento, código de barras e Pix saem do próprio boleto (boleto.js).
(function () {
  "use strict";
  const { esc, $, $$, fmt, api, toast, opts, modal, confirmar, formData, kpi, badge, M } = window.P3;
  const r2 = v => Math.round(v * 100) / 100;
  const POR_CONTA = [["p3", "P3"], ["uby", "Uby"], ["usinas", "Usinas"], ["obras", "Obras"], ["outro", "Outro"]];
  const NOME_CONTA = Object.fromEntries(POR_CONTA);
  const CAT_PAGAR = ["Seguros", "Impostos", "Contador", "Pró-labore e salários", "Aluguel", "Internet e telefone", "Software e sistemas", "Veículos e combustível", "Tarifas bancárias", "Marketing", "Fornecedores", "Outros"];
  const CAT_RECEBER = ["Gestão de usinas", "Obras", "Serviços", "Reembolso", "Outros"];
  const FORMAS = ["Pix", "Boleto", "Transferência", "Cartão", "Débito automático", "Dinheiro"];
  const REEMB = { nao: "Não", a_cobrar: "A cobrar", cobrado: "Cobrado", recebido: "Recebido" };
  const ui = { ver: "aberto", conta: "", tipo: "", busca: "", f: "" };
  let contas = [];

  const hoje = () => (P3.state.db && P3.state.db.hoje) || P3.hoje();
  const dias = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 86400000);
  const somar = (arr, f) => r2(arr.reduce((s, x) => s + (Number(f ? f(x) : x.valor) || 0), 0));
  const novoGrupo = () => "g" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const copiar = async (txt, msg) => { try { await navigator.clipboard.writeText(txt); toast(msg || "Copiado.", "ok"); } catch (_) { toast("Não consegui copiar.", "bad"); } };

  function situacao(c) {
    if (c.status === "pago") return badge(c.tipo === "receber" ? "Recebido" : "Pago", "ok");
    if (c.status === "cancelado") return badge("Cancelado");
    if (!c.vencimento) return badge("Em aberto");
    const d = dias(c.vencimento, hoje());
    if (d < 0) return badge(`Vencido há ${-d} dia${d === -1 ? "" : "s"}`, "bad");
    if (d === 0) return badge("Vence hoje", "warn");
    if (d <= 7) return badge(`Vence em ${d} dia${d === 1 ? "" : "s"}`, "warn");
    return badge("Em aberto");
  }

  async function render(main) {
    const ainda = P3.vez();
    main.innerHTML = `<div class="loading">Carregando…</div>`;
    try { const cs = await api("p3_contas"); if (!ainda()) return; contas = cs; marcarMenu(); } catch (e) { if (ainda()) main.innerHTML = `<div class="note bad">${esc(e.message)}</div>`; return; }
    desenhar(main);
    // Link direto (#/financeiro-p3/<id>): abre a conta por cima da lista.
    const id = P3.idDoLink(); if (!id) return;
    const c = contas.find(x => x.id === id);
    if (c) editar(c); else toast("Esta conta não existe mais.", "bad");
  }
  // Depois de gravar: a pessoa pode já ter ido para outra tela.
  const redesenhar = () => P3.state.route === "financeiro-p3" ? render($("#main")) : null;

  const vencida = c => c.status === "aberto" && !!c.vencimento && c.vencimento < hoje();
  // Número no menu: contas a pagar vencidas ou vencendo hoje e recebimentos atrasados.
  function marcarMenu() {
    const el = $("#fpAlert"); if (!el) return;
    const q = contas.filter(c => vencida(c) || (c.status === "aberto" && c.tipo !== "receber" && c.vencimento === hoje())).length;
    el.hidden = !q; el.textContent = q;
  }
  P3.registrarAlerta(async () => { contas = await api("p3_contas"); marcarMenu(); });

  // Visão única do dinheiro: contas da empresa + custos das usinas que a P3 paga (as duas telas e o Painel usam esta lista).
  // { pagar, receber: [{ descricao, valor, vencimento, atrasado, origem: "empresa"|"usina", href }], semData, total }, com os vencidos incluídos.
  const juntar = (lista, dias) => window.P3_FINANCEIRO.proximos({ custos: P3.db().custos, custosFixos: P3.db().custosFixos, contas: lista, hoje: hoje(), dias });
  window.P3_FINANCAS = {
    proximos: async quantos => juntar(await api("p3_contas"), quantos || 30),
    kpi: (t, href) => kpi("A pagar nos próximos 30 dias (empresa + usinas)", fmt.brl(t.pagar), `${fmt.brl(t.pagarEmpresa)} da empresa · ${fmt.brl(t.pagarUsinas)} das usinas${t.pagarAtrasado ? ` · ${fmt.brl(t.pagarAtrasado)} já vencido` : ""}`, "lead", href)
  };

  // Total de um grupo de contas, dizendo o que é cada valor: pago não é "a pagar" e cancelada não soma.
  function resumo(cs) {
    const parte = (tipo, status, nome) => { const v = somar(cs.filter(c => (c.tipo === "receber") === (tipo === "receber") && c.status === status)); return v ? `${fmt.brl(v)} ${nome}` : ""; };
    const canc = cs.filter(c => c.status === "cancelado").length;
    return [parte("pagar", "aberto", "a pagar"), parte("pagar", "pago", "pago"), parte("receber", "aberto", "a receber"), parte("receber", "pago", "recebido"), canc ? `${canc} cancelada(s), fora da soma` : ""].filter(Boolean).join(" · ");
  }

  function desenhar(main) {
    const h = hoje(), mes = h.slice(0, 7), desde = M.addMonths(mes, -11), fim = new Date(Date.parse(h) + 29 * 86400000).toISOString().slice(0, 10);
    const pagar = c => c.tipo !== "receber", rec = c => c.tipo === "receber", aberta = c => c.status === "aberto", paga = c => c.status === "pago";
    const noPrazo = c => aberta(c) && c.vencimento && c.vencimento >= h && c.vencimento <= fim, noMes = c => paga(c) && String(c.pago_em || "").startsWith(mes);
    const deFora = c => pagar(c) && c.por_conta && c.por_conta !== "p3" && c.status !== "cancelado";
    const aDevolver = c => deFora(c) && paga(c) && (c.reembolso === "a_cobrar" || c.reembolso === "cobrado");
    const pago12 = c => pagar(c) && paga(c) && String(c.pago_em || "").slice(0, 7) >= desde;
    const catDe = c => c.categoria || "Outros";
    // Filtros rápidos: cada número da tela mostra na lista as contas que o formam. [título, quais, ordenar pelo pagamento]
    const [chave, alvo] = ui.f.split(":");
    const RAPIDOS = {
      vencidas: ["Contas vencidas", c => pagar(c) && vencida(c)], pagar30: ["A pagar nos próximos 30 dias", c => pagar(c) && noPrazo(c)],
      recvenc: ["Recebimentos atrasados", c => rec(c) && vencida(c)], rec30: ["A receber nos próximos 30 dias", c => rec(c) && noPrazo(c)],
      mes: [`Pago e recebido em ${fmt.mes(mes)}`, noMes, 1],
      fora: ["Pago por conta de outros", c => deFora(c) && paga(c), 1], devolver: ["Reembolsos que ainda não voltaram", aDevolver, 1],
      cat: [`${alvo} · pago nos últimos 12 meses`, c => pago12(c) && catDe(c) === alvo, 1],
      op: [`${NOME_CONTA[alvo] || ""} · tudo que a P3 paga`, c => pagar(c) && c.por_conta === alvo && c.status !== "cancelado"]
    };
    const rapido = RAPIDOS[chave], porPagamento = rapido ? !!rapido[2] : ui.ver === "pago";
    const S = f => somar(contas.filter(f)), Q = f => contas.filter(f).length;

    const lista = contas.filter(c => rapido ? rapido[1](c) : (ui.ver === "todos" || c.status === ui.ver) && (!ui.conta || c.por_conta === ui.conta) && (!ui.tipo || (c.tipo || "pagar") === ui.tipo)
      && (!ui.busca || [c.descricao, c.contraparte, c.categoria, c.documento].join(" ").toLowerCase().includes(ui.busca.toLowerCase())))
      .sort((a, b) => porPagamento ? String(b.pago_em || b.vencimento).localeCompare(String(a.pago_em || a.vencimento)) : String(a.vencimento || "9").localeCompare(String(b.vencimento || "9")));
    const porMes = new Map();
    for (const c of lista) { const k = String((porPagamento ? c.pago_em : c.vencimento) || "").slice(0, 7) || "sem data"; if (!porMes.has(k)) porMes.set(k, []); porMes.get(k).push(c); }

    // Resumo por "de quem é" e por categoria (o que já foi pago nos últimos 12 meses).
    const cats = [...new Set(contas.filter(pago12).map(catDe))].map(k => [k, S(c => pago12(c) && catDe(c) === k)]).sort((a, b) => b[1] - a[1]);
    const contasUsadas = POR_CONTA.filter(([k]) => contas.some(c => c.por_conta === k && c.tipo !== "receber"));
    const kf = (rot, v, sub, cls, f) => kpi(rot, v, sub, cls, "#/financeiro-p3").replace("<a ", `<a role="button" data-f="${f}" aria-pressed="${ui.f === f}" `);
    const semData = f => { const v = S(c => aberta(c) && !c.vencimento && f(c)); return v ? ` · ${fmt.brl(v)} sem data` : ""; };

    main.innerHTML = `
      <div class="head"><div><p class="kicker">Empresa P3</p><h1>Financeiro P3</h1><p>As contas da própria P3: o que ela paga e recebe, de quem é cada despesa e o que ainda falta cobrar de volta. Os custos das usinas ficam em ${P3.lk("#/financeiro", "Financeiro das usinas")}.</p></div>
        <div class="actions"><label class="btn" for="fpImp">Importar boletos (PDF)</label><input type="file" id="fpImp" accept="application/pdf,.pdf" multiple hidden>
          <button class="btn" id="fpParc">+ Serviço parcelado</button><button class="btn" id="fpRec">+ A receber</button><button class="btn primary" id="fpNova">+ Conta a pagar</button></div></div>
      <div style="margin-bottom:12px">${window.P3_FINANCAS.kpi(juntar(contas, 30).total, "#/financeiro")}</div>
      <div class="kpis">
        ${kf("Vencido", fmt.brl(S(RAPIDOS.vencidas[1])), Q(RAPIDOS.vencidas[1]) ? `<span style="color:var(--bad)">${Q(RAPIDOS.vencidas[1])} conta(s) em atraso</span>` : "nada em atraso", "", "vencidas")}
        ${kf("A pagar · 30 dias", fmt.brl(S(RAPIDOS.pagar30[1])), `${fmt.brl(S(c => aberta(c) && pagar(c)))} em aberto no total${semData(pagar)}`, "", "pagar30")}
        ${kf("Recebimento atrasado", fmt.brl(S(RAPIDOS.recvenc[1])), Q(RAPIDOS.recvenc[1]) ? `<span style="color:var(--bad)">${Q(RAPIDOS.recvenc[1])} para cobrar</span>` : "ninguém devendo", "", "recvenc")}
        ${kf("A receber · 30 dias", fmt.brl(S(RAPIDOS.rec30[1])), `${fmt.brl(S(c => aberta(c) && rec(c)))} em aberto no total${semData(rec)}`, "", "rec30")}
        ${kf(`Pago em ${fmt.mes(mes)}`, fmt.brl(S(c => pagar(c) && noMes(c))), `recebido ${fmt.brl(S(c => rec(c) && noMes(c)))}`, "", "mes")}
        ${Q(deFora) ? kf("Pago por conta de outros", fmt.brl(S(RAPIDOS.fora[1])), `${fmt.brl(S(c => deFora(c) && aberta(c)))} ainda a pagar`, "", "fora") : ""}
        ${Q(aDevolver) ? kf("Reembolso pendente", fmt.brl(S(aDevolver)), `${fmt.brl(S(c => aDevolver(c) && c.reembolso === "a_cobrar"))} a cobrar · ${fmt.brl(S(c => aDevolver(c) && c.reembolso === "cobrado"))} já cobrado`, "", "devolver") : ""}
      </div>
      ${parcelasUsinas()}
      <div class="card" style="margin-top:16px;scroll-margin-top:110px" id="fpLista">
        ${rapido ? `<div class="section-head"><div><h2>${esc(rapido[0])}</h2><p>${lista.length} conta(s)${lista.length ? ` · ${resumo(lista)}` : ""}</p></div><button class="btn ghost sm" id="fpLimpa">Limpar filtro</button></div>` : ""}
        <div class="inline" style="flex-wrap:wrap;gap:8px;margin-bottom:10px">
          <select id="fpVer" aria-label="Situação">${opts([["aberto", "Em aberto"], ["pago", "Pagos e recebidos"], ["cancelado", "Cancelados"], ["todos", "Todos"]], ui.ver)}</select>
          <select id="fpTipo" aria-label="Pagar ou receber">${opts([["pagar", "A pagar"], ["receber", "A receber"]], ui.tipo, "Pagar e receber")}</select>
          <select id="fpConta" aria-label="De quem é">${opts(POR_CONTA, ui.conta, "De quem: todos")}</select>
          <input id="fpBusca" aria-label="Buscar conta" placeholder="Buscar descrição, fornecedor, apólice…" value="${esc(ui.busca)}" style="flex:1;min-width:180px">
        </div>
        ${lista.length ? `<div class="table-wrap" style="box-shadow:none"><table><thead><tr><th>${porPagamento ? "Pago em" : "Vencimento"}</th><th>Conta</th><th>De quem</th><th class="n">Valor</th><th>Situação</th><th></th></tr></thead><tbody>
        ${[...porMes].map(([k, cs]) => `<tr class="grupo"><td colspan="6"><b>${k === "sem data" ? "Sem data" : esc(fmt.mesLongo(k))}</b> <span class="muted">· ${cs.length} conta(s) · ${resumo(cs)}</span></td></tr>
          ${cs.map(c => linha(c, porPagamento)).join("")}`).join("")}
        </tbody></table></div>` : `<div class="empty">${contas.length ? "Nada com esse filtro." : "Nenhuma conta ainda. Importe um boleto em PDF ou lance uma conta a pagar."}</div>`}
      </div>
      ${contas.length ? `<div class="grid2" style="margin-top:16px">
        <div class="card"><h2>De quem é cada despesa</h2><p class="sub">O que a P3 pagou e ainda vai pagar, separado pela operação a que a despesa pertence. Clique para ver as contas.</p>
          <div class="table-wrap" style="box-shadow:none"><table><thead><tr><th>Operação</th><th class="n">Pago</th><th class="n">A pagar</th><th class="n">Reembolso pendente</th></tr></thead><tbody>
          ${contasUsadas.map(([k, nome]) => { const da = f => c => pagar(c) && c.por_conta === k && f(c); return `<tr class="clickable" data-f="op:${k}"><td><b class="lk">${esc(nome)}</b></td><td class="n">${fmt.brl(S(da(paga)))}</td><td class="n">${fmt.brl(S(da(aberta)))}</td><td class="n">${k === "p3" ? "—" : fmt.brl(S(da(aDevolver)))}</td></tr>`; }).join("")}
          </tbody></table></div></div>
        <div class="card"><h2>Pago por categoria</h2><p class="sub">Últimos 12 meses. Clique para ver as contas.</p>
          ${cats.length ? `<div class="table-wrap" style="box-shadow:none"><table><tbody>${cats.map(([k, v]) => `<tr class="clickable" data-f="cat:${esc(k)}"><td><span class="lk">${esc(k)}</span></td><td class="n">${fmt.brl(v)}</td><td style="width:40%"><div style="height:8px;border-radius:4px;background:var(--brand-2);width:${Math.max(2, v / cats[0][1] * 100)}%"></div></td></tr>`).join("")}</tbody></table></div>` : `<p class="muted" style="margin:0">Nada pago ainda.</p>`}</div>
      </div>` : ""}`;

    $("#fpNova").onclick = () => editar(null, "pagar");
    $("#fpRec").onclick = () => editar(null, "receber");
    $("#fpParc").onclick = async () => { if (await P3.servicoParcelado()) redesenhar(); };
    $("#fpImp").onchange = e => { const fs = [...e.target.files]; e.target.value = ""; if (fs.length) importar(fs); };
    $("#fpVer").onchange = e => { ui.ver = e.target.value; ui.f = ""; desenhar(main); };
    $("#fpTipo").onchange = e => { ui.tipo = e.target.value; ui.f = ""; desenhar(main); };
    $("#fpConta").onchange = e => { ui.conta = e.target.value; ui.f = ""; desenhar(main); };
    $("#fpBusca").oninput = e => { ui.busca = e.target.value; ui.f = ""; clearTimeout(desenhar.t); desenhar.t = setTimeout(() => { if (!e.target.isConnected) return; desenhar(main); const b = $("#fpBusca"); b.focus(); b.setSelectionRange(b.value.length, b.value.length); }, 250); };
    if ($("#fpLimpa")) $("#fpLimpa").onclick = () => { ui.f = ""; desenhar(main); };
    // Clicar no número (ou na linha) filtra a lista; clicar de novo volta ao normal.
    $$("[data-f]", main).forEach(b => {
      b.onclick = e => { e.preventDefault(); ui.f = ui.f === b.dataset.f ? "" : b.dataset.f; desenhar(main); if (ui.f) $("#fpLista").scrollIntoView({ block: "start", behavior: "smooth" }); };
      if (b.tagName !== "A") { b.tabIndex = 0; b.onkeydown = e => { if (e.key === "Enter" || e.key === " ") b.onclick(e); }; }
    });
    const achar = id => contas.find(c => c.id === id);
    $$("[data-pagar]", main).forEach(b => b.onclick = () => registrarPagamento(achar(b.dataset.pagar)));
    $$("[data-ed]", main).forEach(b => b.onclick = () => editar(achar(b.dataset.ed)));
    $$("[data-cod]", main).forEach(b => b.onclick = () => copiar(achar(b.dataset.cod).codigo_barras.replace(/\D/g, ""), "Código de barras copiado."));
    $$("[data-pix]", main).forEach(b => b.onclick = () => copiar(achar(b.dataset.pix).pix, "Pix copia e cola copiado."));
    $$("[data-arq]", main).forEach(b => b.onclick = () => abrirArquivo(b.dataset.arq));
  }

  // Serviços parcelados que os donos das usinas ainda vão pagar (saem do repasse; ficam no financeiro das usinas).
  function parcelasUsinas() {
    const ps = window.P3_PARCELAS.aReceberDasUsinas(P3.state.db.custos);
    if (!ps.length) return "";
    return `<div class="card" style="margin-top:16px"><h2>A receber das usinas (serviços parcelados) · ${fmt.brl(somar(ps))}</h2><p class="sub">Cada parcela sai do repasse ao dono no mês dela e se quita quando o repasse é marcado no Fechamento. Se o dono pagar por fora, abra o mês e clique em “Recebi o reembolso”.</p>
      <div class="table-wrap" style="box-shadow:none"><table><tbody>${ps.map(c => `<tr class="clickable" data-go="${esc(P3.rota("financeiro", "custos", c.competencia, c.usina_id))}"><td><b>${P3.lk(P3.rota("financeiro", "custos", c.competencia, c.usina_id), fmt.mesLongo(c.competencia))}</b></td><td>${esc(c.descricao)}<small>${P3.ver.usina(c.usina_id)}</small></td><td class="n pos"><b>${fmt.brl(c.valor)}</b></td></tr>`).join("")}</tbody></table></div></div>`;
  }

  function linha(c, porPagamento) {
    const rec = c.tipo === "receber";
    const quando = c.status === "pago" && porPagamento ? c.pago_em : c.vencimento;
    const reemb = c.por_conta && c.por_conta !== "p3" && c.reembolso && c.reembolso !== "nao" ? `reembolso ${(REEMB[c.reembolso] || c.reembolso).toLowerCase()}${c.reembolso === "recebido" && c.reembolsado_em ? ` em ${fmt.data(c.reembolsado_em)}` : ""}` : "";
    return `<tr><td>${fmt.data(quando)}</td>
      <td><b>${esc(c.descricao)}</b>${c.parcela ? ` <span class="muted">${esc(c.parcela)}</span>` : ""}<small>${esc([rec ? "a receber" : "", c.contraparte, c.categoria, c.documento ? `doc. ${c.documento}` : ""].filter(Boolean).join(" · "))}${c.tarefa_id ? `${c.contraparte || c.categoria || c.documento || rec ? " · " : ""}veio da tarefa: ${P3.ver.tarefa(c.tarefa_id, "abrir")}` : ""}</small></td>
      <td>${esc(NOME_CONTA[c.por_conta] || "P3")}<small>${esc(reemb)}</small></td>
      <td class="n ${rec ? "pos" : ""}"><b>${fmt.brl(c.valor)}</b></td><td>${situacao(c)}</td>
      <td class="right" style="white-space:nowrap">${c.status === "aberto" ? `<button class="btn sm primary" data-pagar="${esc(c.id)}">${rec ? "Recebi" : "Paguei"}</button>` : ""}
        ${c.status === "aberto" && c.pix ? `<button class="btn ghost sm" data-pix="${esc(c.id)}" title="Copiar o Pix copia e cola">Pix</button>` : ""}
        ${c.status === "aberto" && c.codigo_barras ? `<button class="btn ghost sm" data-cod="${esc(c.id)}" title="Copiar o código de barras">Código</button>` : ""}
        ${c.anexo ? `<button class="btn ghost sm" data-arq="${esc(c.anexo)}" title="Abrir o boleto ou documento">PDF</button>` : ""}
        ${c.comprovante ? `<button class="btn ghost sm" data-arq="${esc(c.comprovante)}" title="Abrir o comprovante">Compr.</button>` : ""}
        <button class="btn ghost sm" data-ed="${esc(c.id)}">Editar</button></td></tr>`;
  }

  async function abrirArquivo(caminho) {
    const w = window.open("", "_blank");
    try { const r = await api(`anexo?caminho=${encodeURIComponent(caminho)}`); if (w) w.location = r.url; else location.href = r.url; }
    catch (e) { if (w) w.close(); toast(e.message, "bad"); }
  }
  const guardar = (file, pasta) => api("anexo", { method: "POST", raw: true, body: file, headers: { "X-Nome": encodeURIComponent(file.name || "arquivo.pdf"), "X-Conta": pasta } }).then(r => r.caminho);

  async function registrarPagamento(c) {
    const rec = c.tipo === "receber";
    const html = `<p><b>${esc(c.descricao)}</b>${c.parcela ? ` · ${esc(c.parcela)}` : ""} · ${fmt.brl(c.valor)}</p><div class="grid-form">
      <label class="f">${rec ? "Recebido em" : "Pago em"}<input name="pago_em" type="date" value="${esc(hoje())}"></label>
      <label class="f">Forma<select name="forma">${opts(FORMAS.map(x => [x, x]), c.forma || (c.pix ? "Pix" : c.codigo_barras ? "Boleto" : ""), "—")}</select></label>
      <label class="f">Valor ${rec ? "recebido" : "pago"}<input name="valor" inputmode="decimal" data-num="dinheiro" value="${esc(P3.num.campo(c.valor))}"><small>mude se houve juros ou desconto</small></label>
      <label class="f">Comprovante (opcional)<input type="file" id="fpComp" accept="application/pdf,image/*"></label></div>`;
    const ok = await modal(rec ? "Registrar recebimento" : "Registrar pagamento", html, {
      saveLabel: rec ? "Recebido" : "Pago",
      onSave: async bg => {
        const d = formData(bg), valor = r2(P3.num.valor(d.valor));
        if (!(valor > 0)) throw new Error(`Informe o valor ${rec ? "recebido" : "pago"}.`);
        const arq = $("#fpComp", bg).files[0];
        const comprovante = arq ? await guardar(arq, c.grupo || c.id) : c.comprovante;
        await P3.save("p3_contas", { status: "pago", pago_em: d.pago_em || hoje(), forma: d.forma || null, valor, comprovante: comprovante || null }, c.id);
      }
    });
    if (ok) { toast(rec ? "Recebimento registrado." : "Pagamento registrado.", "ok"); redesenhar(); }
  }

  async function editar(c, tipoNovo) {
    const v = c || { tipo: tipoNovo || "pagar", por_conta: "p3", status: "aberto", reembolso: "nao", vencimento: hoje() };
    const rec = v.tipo === "receber";
    const irmas = c && c.grupo ? contas.filter(x => x.grupo === c.grupo && x.id !== c.id) : [];
    const cats = (rec ? CAT_RECEBER : CAT_PAGAR).map(x => [x, x]);
    if (v.categoria && !cats.some(x => x[0] === v.categoria)) cats.push([v.categoria, v.categoria]);
    const html = `${v.tarefa_id ? `<p class="note" style="margin-top:0">Esta conta veio da tarefa concluída: ${P3.ver.tarefa(v.tarefa_id, "abrir a tarefa")}.</p>` : ""}<div class="grid-form">
      <label class="f wide">Descrição<input name="descricao" value="${esc(v.descricao || "")}" placeholder="${rec ? "Ex.: Gestão das usinas — outubro" : "Ex.: Seguro dos carregadores"}"></label>
      <label class="f">Valor${c ? "" : " (de cada parcela)"}<input name="valor" inputmode="decimal" data-num="dinheiro" value="${esc(P3.num.campo(v.valor))}"></label>
      <label class="f">${c ? "Vencimento" : "1º vencimento"}<input name="vencimento" type="date" value="${esc(v.vencimento || "")}"></label>
      ${c ? "" : `<label class="f">Parcelas / meses<input name="vezes" inputmode="numeric" data-num="dinheiro" value="1"><small>repete todo mês no mesmo dia</small></label>`}
      <label class="f">Categoria<select name="categoria">${opts(cats, v.categoria, "—")}</select></label>
      <label class="f">${rec ? "Quem paga" : "Fornecedor"}<input name="contraparte" value="${esc(v.contraparte || "")}"></label>
      <label class="f">De quem é<select name="por_conta" id="fpPc">${opts(POR_CONTA, v.por_conta || "p3")}</select><small>P3 = despesa da própria empresa</small></label>
      <label class="f" id="fpReembBox">Reembolso<select name="reembolso">${opts(Object.entries(REEMB), v.reembolso || "nao")}</select><small>se a operação vai devolver à P3</small></label>
      <label class="f">Documento<input name="documento" value="${esc(v.documento || "")}" placeholder="apólice, NF, contrato"></label>
      ${c ? `<label class="f">Situação<select name="status">${opts([["aberto", "Em aberto"], ["pago", rec ? "Recebido" : "Pago"], ["cancelado", "Cancelado"]], v.status)}</select></label>
      <label class="f">${rec ? "Recebido em" : "Pago em"}<input name="pago_em" type="date" value="${esc(v.pago_em || "")}"></label>` : ""}
      <label class="f wide">Código de barras<input name="codigo_barras" value="${esc(v.codigo_barras || "")}"></label>
      <label class="f wide">Pix copia e cola<input name="pix" value="${esc(v.pix || "")}"></label>
      <label class="f wide">Arquivo (boleto, contrato)${v.anexo ? " — já tem um; escolha outro para trocar" : ""}<input type="file" id="fpArq" accept="application/pdf,image/*"></label>
      <label class="f wide">Observação<textarea name="obs">${esc(v.obs || "")}</textarea></label></div>
      ${irmas.length ? `<label class="inline" style="font-size:13px;margin-top:6px"><input type="checkbox" id="fpTodas" checked> Aplicar descrição, categoria, fornecedor, de quem é e reembolso às outras ${irmas.length} parcela(s) (“cobrado” e “recebido” valem só para esta)</label>` : ""}
      ${c ? `<hr class="sep"><button class="btn danger sm" id="fpExc">Excluir esta conta</button>` : ""}`;
    let plano = null, gravadas = 0;
    const p = modal(c ? "Editar conta" : rec ? "Nova conta a receber" : "Nova conta a pagar", html, {
      wide: true,
      onSave: async bg => {
        const d = formData(bg);
        if (!String(d.descricao || "").trim()) throw new Error("Escreva a descrição.");
        const valor = r2(P3.num.valor(d.valor));
        if (!(valor > 0)) throw new Error("Informe o valor.");
        const base = { tipo: v.tipo, descricao: d.descricao.trim(), categoria: d.categoria || null, contraparte: d.contraparte || null, por_conta: d.por_conta || "p3",
          reembolso: d.por_conta === "p3" ? "nao" : d.reembolso || "nao", documento: d.documento || null, codigo_barras: d.codigo_barras || null, pix: d.pix || null, obs: d.obs || null };
        const arq = $("#fpArq", bg).files[0];
        if (c) {
          const anexo = arq ? await guardar(arq, c.grupo || c.id) : c.anexo;
          await P3.save("p3_contas", { ...base, valor, vencimento: d.vencimento || null, status: d.status, pago_em: d.status === "pago" ? (d.pago_em || hoje()) : null, anexo,
            reembolsado_em: base.reembolso === "recebido" ? (c.reembolsado_em || hoje()) : null }, c.id);
          if (irmas.length && $("#fpTodas", bg).checked) for (const x of irmas) await P3.save("p3_contas", { descricao: base.descricao, categoria: base.categoria, contraparte: base.contraparte, por_conta: base.por_conta, ...reembDaIrma(x, base) }, x.id);
          return;
        }
        if (!gravadas) {
          const vezes = Math.min(120, Math.max(1, Math.round(P3.num.valor(d.vezes)) || 1));
          const grupo = vezes > 1 || arq ? novoGrupo() : null;
          const anexo = arq ? await guardar(arq, grupo) : null;
          plano = Array.from({ length: vezes }, (_, i) => ({ ...base, valor, vencimento: d.vencimento ? mesmoDia(d.vencimento, i) : null, status: "aberto", grupo, parcela: vezes > 1 ? `${i + 1}/${vezes}` : null, anexo }));
        }
        await gravarPlano(plano, gravadas, k => { gravadas = k; });
      }
    });
    const reemb = () => { $("#fpReembBox").style.display = $("#fpPc").value === "p3" ? "none" : ""; };
    $("#fpPc").onchange = reemb; reemb();
    if (c) $("#fpExc").onclick = async () => {
      $("footer [data-x]", $$(".modal-bg").pop()).click(); // "Cancelar": fecha sem perguntar
      if (!await confirmar("Excluir conta", `${esc(c.descricao)}${c.parcela ? ` (${esc(c.parcela)})` : ""} sai do financeiro. Para só tirar da lista de abertas, prefira "Cancelado".`, "Excluir")) return;
      try { await P3.del("p3_contas", c.id); toast("Excluída.", "ok"); redesenhar(); } catch (e) { toast(e.message, "bad"); }
    };
    if (await p) { if (!c) ui.f = ""; toast("Salvo.", "ok"); redesenhar(); } else if (gravadas) redesenhar();
  }
  // Grava as parcelas uma a uma. Se a rede cair no meio, as gravadas ficam: tentar de novo continua da que faltou, sem duplicar.
  async function gravarPlano(linhas, feitas, contar) {
    for (let i = feitas; i < linhas.length; i++) {
      try { await P3.save("p3_contas", linhas[i]); }
      catch (e) { throw new Error(i ? `Gravei ${i} de ${linhas.length} (${e.message}). Clique de novo para continuar da que faltou.` : e.message); }
      contar(i + 1);
    }
  }
  // Reembolso nas outras parcelas: cobrado e recebido são de cada uma, então não se espalham nem se perdem.
  function reembDaIrma(x, base) {
    if (base.por_conta === "p3") return { reembolso: "nao", reembolsado_em: null };
    const dela = r => r === "cobrado" || r === "recebido";
    return dela(base.reembolso) || dela(x.reembolso) ? {} : { reembolso: base.reembolso };
  }
  // Mesmo dia nos meses seguintes (dia 31 vira o último dia do mês quando ele não existe).
  function mesmoDia(iso, mais) {
    const [a, m, d] = iso.split("-").map(Number);
    const alvo = new Date(Date.UTC(a, m - 1 + mais, 1));
    const ultimo = new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1, 0)).getUTCDate();
    return `${alvo.getUTCFullYear()}-${String(alvo.getUTCMonth() + 1).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
  }

  // ───────── importar boletos em PDF ─────────
  async function textoDoPdf(file) {
    const doc = await window.pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), verbosity: 0, isEvalSupported: false }).promise;
    const paginas = [];
    for (let i = 1; i <= doc.numPages; i++) paginas.push((await (await doc.getPage(i)).getTextContent()).items.map(x => x.str).filter(s => s && s.trim()).join("\n"));
    await doc.destroy();
    return paginas.join("\n");
  }

  async function importar(files) {
    for (const file of files) {
      let lido, texto;
      try { texto = await textoDoPdf(file); lido = window.P3_BOLETO.lerBoletos(texto, hoje()); }
      catch (e) { toast(`${file.name}: não consegui ler o PDF.`, "bad"); continue; }
      if (!lido.boletos.length) { toast(`${file.name}: não achei boleto (código de barras) neste PDF.`, "bad"); continue; }
      await conferirImportacao(file, lido, texto);
    }
  }

  async function conferirImportacao(file, lido, texto) {
    const jaTem = new Set(contas.map(c => String(c.codigo_barras || "").replace(/\D/g, "")).filter(Boolean));
    const seguro = /seguro|ap[óo]lice|endosso/i.test(texto);
    const html = `<p class="muted" style="margin-top:0">${esc(file.name)} · ${lido.boletos.length} boleto(s) encontrado(s). Valor, vencimento, código de barras e Pix vieram do próprio boleto; confira o resto.</p>
      <div class="grid-form">
      <label class="f wide">Descrição<input name="descricao" value="${esc(seguro ? `Seguro ${lido.beneficiario.replace(/\s*S\.?\s?A\.?$/, "")}`.trim() : lido.beneficiario || "")}"></label>
      <label class="f">Fornecedor<input name="contraparte" value="${esc(lido.beneficiario)}"></label>
      <label class="f">Categoria<select name="categoria">${opts(CAT_PAGAR.map(x => [x, x]), seguro ? "Seguros" : "", "—")}</select></label>
      <label class="f">De quem é<select name="por_conta" id="fiPc">${opts(POR_CONTA, "p3")}</select>${lido.pagador ? `<small>no boleto, o pagador é ${esc(lido.pagador)}</small>` : ""}</label>
      <label class="f" id="fiReemb">Reembolso<select name="reembolso">${opts(Object.entries(REEMB).filter(([k]) => k === "nao" || k === "a_cobrar"), "nao")}</select><small>se a operação vai devolver à P3</small></label>
      <label class="f">Documento<input name="documento" value="${esc(lido.documento)}" placeholder="apólice, NF, contrato"></label></div>
      <div class="table-wrap" style="box-shadow:none;margin-top:10px"><table><thead><tr><th></th><th>Parcela</th><th>Vencimento</th><th class="n">Valor</th><th>Pix</th></tr></thead><tbody>
      ${lido.boletos.map((b, i) => { const dup = jaTem.has(b.codigo.replace(/\D/g, "")); return `<tr><td><input type="checkbox" data-b="${i}" ${dup ? "" : "checked"}></td><td>${esc(b.parcela || "única")}${dup ? `<small class="neg">já lançado</small>` : ""}</td><td>${fmt.data(b.vencimento)}</td><td class="n">${fmt.brl(b.valor)}</td><td>${b.pix ? "sim" : "—"}</td></tr>`; }).join("")}
      </tbody><tfoot><tr><td></td><td>Total</td><td></td><td class="n">${fmt.brl(somar(lido.boletos))}</td><td></td></tr></tfoot></table></div>`;
    let plano = null, gravadas = 0;
    const p = modal("Importar boletos", html, {
      wide: true, saveLabel: "Lançar",
      onSave: async bg => {
        const d = formData(bg);
        const marcados = $$("[data-b]", bg).filter(x => x.checked).map(x => lido.boletos[Number(x.dataset.b)]);
        if (!marcados.length) throw new Error("Marque ao menos um boleto.");
        if (!String(d.descricao || "").trim()) throw new Error("Escreva a descrição.");
        if (!gravadas) {
          const grupo = novoGrupo(), anexo = await guardar(file, grupo);
          plano = marcados.map(b => ({
          tipo: "pagar", descricao: d.descricao.trim(), categoria: d.categoria || null, contraparte: d.contraparte || null, por_conta: d.por_conta || "p3",
          reembolso: d.por_conta === "p3" ? "nao" : d.reembolso || "nao", documento: d.documento || null, valor: b.valor, vencimento: b.vencimento,
          status: "aberto", grupo, parcela: b.parcela || null, codigo_barras: b.codigo, pix: b.pix || null, anexo,
          obs: lido.pagador ? `Pagador no boleto: ${lido.pagador}` : null
          }));
        }
        await gravarPlano(plano, gravadas, k => { gravadas = k; });
        return plano.length;
      }
    });
    const reemb = () => { $("#fiReemb").style.display = $("#fiPc").value === "p3" ? "none" : ""; };
    $("#fiPc").onchange = reemb; reemb();
    const feitos = await p;
    if (feitos) { toast(`${feitos} conta(s) lançada(s).`, "ok"); await redesenhar(); } else if (gravadas) await redesenhar();
  }

  P3.register("financeiro-p3", { render });
})();

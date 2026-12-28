/* Base das telas de fechamento (Envios e pagamentos, Fechamento, NFs e cobranças): um carregador só para os dados das
   três, os números do menu, o rateio por UC de cada usina e a janela "Ajustar mês". */
(function () {
  "use strict";
  const { api, fmt, esc, $, $$, kpi, opts, modal, toast, db, ver, rota, nomeCliente } = P3;
  const FC = window.P3_FECH_CARDS, L = window.P3_LINHA;

  // ───────── dados ─────────
  const dados = { regras: [], notas: [], envios: [], marcas: [], creditos: { lotes: [], movs: [] }, vistos: [], pubs: [], carregado: false };
  let pedido = 0, recebido = 0, emCurso = null, quando = 0;
  // Sempre busca de novo. Se duas buscas se cruzam, vale a mais nova.
  function carregar() {
    const meu = ++pedido;
    const p = emCurso = Promise.all([...["nf_regras", "notas_fiscais", "envios", "fechamento_marcas", "creditos_lotes", "creditos_mov", "envios_vistos"].map(t => api(t)), api("publicacoes").catch(() => dados.pubs)])
      .then(([regras, notas, envios, marcas, lotes, movs, vistos, pubs]) => {
        if (meu < recebido) return;
        recebido = meu; quando = Date.now();
        Object.assign(dados, { regras, notas, envios, marcas, creditos: { lotes, movs }, vistos, pubs, carregado: true });
        contar();
      }).finally(() => { if (emCurso === p) emCurso = null; });
    return p;
  }
  // Só busca se ainda não tem, ou se o que tem passou da idade máxima (em segundos).
  const garantir = idade => dados.carregado && !(idade && Date.now() - quando > idade * 1000) ? Promise.resolve() : emCurso || carregar();

  const cardsDo = comp => FC.montarCards(db(), comp, { ...dados, hoje: P3.hoje() });
  // Contatos de cobrança: [{ nome, cliente_id | dono_id }] guardados no banco (config "contatos_cobranca"), sem telefone.
  // Sem eles a tela funciona; só não diz de quem esperar cada envio.
  const contatos = () => { try { const l = JSON.parse((db().config || {}).contatos_cobranca || "[]"); return Array.isArray(l) ? l : []; } catch (_) { return []; } };
  const linha = () => L.montarLinha(db(), { ...dados, contatos: contatos() }, P3.hoje());
  const mesesAbertos = () => L.mesesAbertos(P3.hoje());

  // Números do menu: itens atrasados + sugestões, cards atrasados, e o que há para emitir ou repassar.
  function contar() {
    const pinta = (id, q) => { const el = $(id); if (el) { el.hidden = !q; el.textContent = q || ""; } };
    const l = linha();
    pinta("#lnAlert", l.grupos.atrasado.length + l.sugestoes.length);
    pinta("#fcAlert", mesesAbertos().reduce((s, m) => s + cardsDo(m).filter(c => c.estado === "atrasado").length, 0));
    pinta("#nfAlert", window.P3_NF.contar());
  }
  P3.registrarAlerta(() => garantir());

  // Mês em que o Fechamento abre: o mais antigo com cobrança em aberto; tudo fechado, o último com fatura.
  const mesInicial = () => mesesAbertos().find(m => cardsDo(m).some(c => c.tipo === "cobranca" && c.estado !== "fechado")) || P3.mesPadrao();

  // Cards com pendência, os atrasados primeiro. Usina só de acompanhamento entra quando algo dela passou do prazo.
  async function abertos() {
    await garantir(60);
    return mesesAbertos().flatMap(comp => cardsDo(comp).filter(c => c.estado === "atrasado" || (c.tipo === "cobranca" && c.estado !== "fechado")).map(c => {
      const p = FC.proximoPasso(c);
      return { chave: c.chave, titulo: c.titulo, comp, proximoPasso: p.rotulo, prazo: p.prazo || null, atrasado: c.estado === "atrasado", href: rota("fechar", comp, c.chave) };
    })).sort((a, b) => b.atrasado - a.atrasado || (a.prazo || "9999").localeCompare(b.prazo || "9999"));
  }
  // Quem recebe o relatório de "ref" e não está em nenhum card daquele mês (ex.: cliente com a regra pausada).
  const semCard = ref => window.P3_ENVIOS.doMes(ref).filter(l => !cardsDo(ref).some(c => c.passos.some(p =>
    l.tipo === "cliente" ? p.id === "envio_cliente" && c.cliente_id === l.id : (p.donos || []).includes(l.id))));
  // Os que ainda faltam no mês de envio corrente (cada um com o mês do relatório dele).
  const semCardHoje = () => window.P3_ENVIOS.linhas(P3.hoje().slice(0, 7)).filter(l => !l.enviado && semCard(l.ref).some(x => x.tipo === l.tipo && x.id === l.id));
  const semCardHtml = l => `<tr><td><b>${ver[l.tipo](l.id)}</b><small>${l.tipo === "cliente" ? "cliente" : "dono"}</small></td><td>Relatório de ${esc(fmt.mes(l.ref))}${l.enviado ? `<small>enviado ${fmt.data(l.enviado.enviado_em)}</small>` : ""}</td>
    <td class="right"><a class="btn ghost sm" href="${esc(rota("relatorios", l.tipo, l.id, l.ref))}">Abrir relatório</a> <button class="btn sm${l.enviado ? " ghost" : ""}" data-semcard="${esc(l.tipo)}|${esc(l.id)}|${l.ref}|${l.enviado ? "desfazer" : "marcar"}">${l.enviado ? "Desfazer envio" : "Marcar enviado"}</button></td></tr>`;
  // Endereço do card de uma regra no mês de referência (sem card, a tela de NFs).
  const hrefDaRegra = (regraId, ref) => { const c = cardsDo(ref).find(x => x.regras.some(r => r.id === regraId)); return c ? rota("fechar", ref, c.chave) : "#/notas"; };

  // ───────── rateio por UC de uma usina no mês ("r" é a linha dela no motor) ─────────
  // Situação do mês calculada pelos passos dos cards (não é gravada). Enquanto os dados dos cards não chegam, mostra a
  // que veio com a usina e corrige na própria tela quando chegarem.
  let cardsDaVez = new Map();
  function cardsJa(comp) {
    if (!cardsDaVez.size) setTimeout(() => { cardsDaVez = new Map(); }, 0);
    if (!cardsDaVez.has(comp)) cardsDaVez.set(comp, cardsDo(comp));
    return cardsDaVez.get(comp);
  }
  const situacaoDe = (comp, usinaId, gravada) => dados.carregado ? FC.situacaoDaUsina(cardsJa(comp), usinaId, gravada) : gravada || "aberto";
  // Usina sem card de cobrança no mês não tem passos: a situação dela continua sendo escolhida à mão.
  const semCobranca = (comp, usinaId) => dados.carregado && !cardsJa(comp).some(c => c.tipo === "cobranca" && c.usina_ids.includes(usinaId));
  const situacaoNoCard = (comp, us, gravada) => semCobranca(comp, us.id)
    ? `<select data-status="${esc(us.id)}" aria-label="Situação de ${esc(us.nome)}" style="width:auto">${opts(Object.entries(P3.STATUS).map(([k, [l]]) => [k, l]), gravada || "aberto")}</select>` : P3.situacaoHtml(comp, us.id, gravada);
  let esperando = false;
  P3.situacaoHtml = (comp, usinaId, gravada) => {
    if (!dados.carregado && !esperando) {
      esperando = true;
      garantir().then(() => $$("[data-situacao]").forEach(el => { const [c, id, g] = el.dataset.situacao.split("|"); el.innerHTML = P3.statusBadge(situacaoDe(c, id, g)); })).catch(() => {}).finally(() => { esperando = false; });
    }
    return `<span data-situacao="${esc(comp)}|${esc(usinaId)}|${esc(gravada || "aberto")}" title="Calculada pelos passos do Fechamento">${P3.statusBadge(situacaoDe(comp, usinaId, gravada))}</span>`;
  };
  function rateioHtml(us, r, comp) {
    const topo = `<div class="inline" style="justify-content:space-between;margin:10px 0 8px"><span><b>${ver.usina(us.id)}</b><small class="muted" style="display:block">${ver.dono(us.dono_id)} · contrato ${fmt.brl(us.arrendamento_mensal)}/mês · geradora ${esc({ cliente: "paga pelo cliente", dono: "paga pelo dono", p3: "paga pela P3" }[us.geradora_paga_por || "cliente"])}</small></span>
      <span class="inline" style="gap:6px">${r ? situacaoNoCard(comp, us, r.status) : ""}<button class="btn sm" data-ajustar="${esc(us.id)}">Ajustar mês</button></span></div>`;
    if (!r) return `${topo}<p class="muted" style="margin:0">Sem arrendamento nem faturas em ${esc(fmt.mes(comp))}.</p>`;
    const comGer = r.valorGeradora && r.geradoraPagaPor === "cliente";
    const fatura = x => {
      const f = db().faturas.find(y => y.uc_id === x.uc_id && y.competencia === comp);
      return f ? `<a class="badge ok" href="${esc(rota("faturas", f.id))}" title="Abrir a fatura">lançada</a>` : `<a class="badge bad" href="${esc(rota("faturas", "lista", comp, x.uc_id))}" title="Ver as faturas desta UC">falta</a>`;
    };
    return `${topo}<div class="kpis fc-kpis" style="grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:8px;margin-bottom:8px">
        ${kpi("Arrendamento", fmt.brl(r.arrendamento), r.arrendamentoOrigem === "mes" ? "ajustado neste mês" : "contratual")}
        ${kpi("Gestão P3", fmt.brl(r.gestao), r.gestaoModo === "pct" ? fmt.pctN(r.gestaoPct) : "valor fixo")}
        ${kpi("Custos do dono", fmt.brl(r.custosDono + r.geradoraDono), esc(r.custos.map(c => c.descricao).join(", ")) || (r.geradoraDono ? "fatura da geradora" : "nenhum"))}
        ${kpi("Líquido ao dono", fmt.brl(r.liquidoDono), "")}
        ${kpi("UC geradora", r.valorGeradora ? fmt.brl(r.valorGeradora) : "—", r.geracaoKwh ? `geração ${fmt.kwh(r.geracaoKwh)}` : "")}
      </div>
      ${r.avisos.length ? `<div class="note warn" style="margin-bottom:8px">${r.avisos.map(esc).join("<br>")}</div>` : ""}
      ${r.ucs.length ? `<div class="table-wrap" style="box-shadow:none"><table><thead><tr><th>UC · cliente</th><th class="n">% desta usina</th><th class="n">kWh recebidos</th><th class="n">Créditos na fatura</th><th class="n">Arrendamento</th>${comGer ? `<th class="n">Geradora</th>` : ""}<th>Fatura</th></tr></thead>
        <tbody>${r.ucs.map(x => { const uc = db().by.ucs.get(x.uc_id); return `<tr><td><b>${ver.uc(x.uc_id)}</b><small>${x.cliente_id ? ver.cliente(x.cliente_id) : esc(nomeCliente(x.cliente_id))}${uc && uc.descricao ? " · " + esc(uc.descricao) : ""}</small></td><td class="n">${fmt.pctN(x.pct)}${x.pct < 100 ? `<small>${x.fontePct === "copel" ? "pelo demonstrativo Copel" : "pelo cadastro"}</small>` : ""}</td><td class="n">${fmt.kwh(x.kwh)}</td><td class="n pos">${fmt.brl(x.creditos)}</td><td class="n"><b>${fmt.brl(x.arrendamento)}</b></td>${comGer ? `<td class="n">${fmt.brl(x.geradora)}</td>` : ""}<td>${fatura(x)}</td></tr>`; }).join("")}</tbody>
        <tfoot><tr><td colspan="2">Total</td><td class="n">${fmt.kwh(r.kwhCompensado)}</td><td class="n">${fmt.brl(r.creditosClientes)}</td><td class="n">${fmt.brl(r.arrendamento - r.naoAtribuido)}${r.naoAtribuido ? `<small class="neg">${fmt.brl(r.naoAtribuido)} sem cliente</small>` : ""}</td>${comGer ? `<td class="n">${fmt.brl(r.valorGeradora)}</td>` : ""}<td></td></tr></tfoot></table></div>` : `<p class="muted" style="margin:0">Nenhuma UC de cliente ligada a esta usina.</p>`}`;
  }

  // Janela "Ajustar mês". "aoSalvar" redesenha a tela de quem chamou; sem ele, recarrega tudo.
  async function editarFechamento(usinaId, comp, aoSalvar) {
    const D = db(), num = P3.num;
    const us = D.by.usinas.get(usinaId);
    const um = D.usinaMes.find(x => x.usina_id === usinaId && x.competencia === comp) || {};
    const custos = Array.isArray(um.custos) ? um.custos.slice() : [];
    const linhaMes = P3.calcMes(comp).usinas.find(x => x.usina_id === usinaId);
    const doFin = linhaMes ? linhaMes.custos.filter(c => c.origem !== "fechamento") : [];
    const linhaCusto = c => `<div class="inline" data-c style="margin-bottom:6px"><input placeholder="Descrição (ex.: arrendamento do terreno)" aria-label="Descrição do custo" value="${esc(c.descricao || "")}" data-cd style="flex:2"><input placeholder="Valor" aria-label="Valor do custo" inputmode="decimal" value="${esc(num.campo(c.valor))}" data-cv style="flex:1"><button type="button" class="btn ghost sm" data-crm aria-label="Tirar este custo">✕</button></div>`;
    const html = `<p class="muted" style="margin-top:0">${esc(us.nome)} · ${esc(fmt.mesLongo(comp))}. Deixe em branco para usar o valor do contrato da usina.</p>
      <div class="grid-form">
        <label class="f">Arrendamento cobrado (R$)<input name="arrendamento" data-num="dinheiro" inputmode="decimal" value="${esc(num.campo(um.arrendamento))}" placeholder="${esc(fmt.num(us.arrendamento_mensal, 2))} (contrato)"><small>0 = não houve cobrança neste mês</small></label>
        <label class="f">Gestão P3<select name="gestao_modo">${opts([["", `Igual à usina (${us.gestao_modo === "valor" ? fmt.brl(us.gestao_valor) : fmt.pctN(us.gestao_pct)})`], ["pct", "Percentual"], ["valor", "Valor fixo"]], um.gestao_modo || "")}</select></label>
        <label class="f">Gestão %<input name="gestao_pct" data-num="medida" inputmode="decimal" value="${esc(num.campo(um.gestao_pct))}"></label>
        <label class="f">Gestão valor fixo (R$)<input name="gestao_valor" data-num="dinheiro" inputmode="decimal" value="${esc(num.campo(um.gestao_valor))}"></label>
        <label class="f">Geração da usina (kWh)<input name="geracao_kwh" data-num="dinheiro" inputmode="decimal" value="${esc(num.campo(um.geracao_kwh))}"><small>vem do demonstrativo da Copel</small></label>
      </div>
      <hr class="sep"><b style="font-size:13px">Custos do dono neste mês</b><p class="muted" style="font-size:12.5px;margin:2px 0 8px">Saem do líquido do dono (manutenção, terreno, seguro…).</p>
      ${doFin.length ? `<div class="note" style="margin-bottom:8px"><b>Já entram sozinhos</b> (não precisa escrever aqui):${doFin.map(c => `<div class="linha-cat"><span>${esc(c.descricao)}${{ previsto: " · previsto pelo custo fixo", financeiro: " · do Financeiro", nf: " · da NF lançada", "nf-previsto": " · projetado pela regra da NF" }[c.origem] || ""}</span><b>${fmt.brl(c.valor)}</b></div>`).join("")}</div>` : ""}
      <div id="custos">${custos.map(linhaCusto).join("")}</div><button type="button" class="btn sm" id="addCusto">+ outro custo</button>
      <hr class="sep"><label class="f">Observação<textarea name="obs">${esc(um.obs || "")}</textarea></label>`;
    const p = modal("Ajustar mês", html, {
      onSave: async bg => {
        const d = P3.formData(bg);
        const lista = $$("[data-c]", bg).map(r => ({ descricao: $("[data-cd]", r).value.trim(), valor: num.dinheiro($("[data-cv]", r).value) })).filter(c => c.descricao || c.valor);
        const ruim = lista.find(c => Number.isNaN(c.valor));
        if (ruim) throw new Error(`Valor inválido no custo${ruim.descricao ? ` "${ruim.descricao}"` : ""}.`);
        await api("fechamento", { method: "PUT", body: { usina_id: usinaId, competencia: comp, ...d, gestao_modo: d.gestao_modo || null, custos: lista.map(c => ({ ...c, valor: c.valor || 0 })) } });
        toast("Fechamento salvo.", "ok");
      }
    });
    const caixa = $("#custos");
    caixa.onclick = e => { const b = e.target.closest("[data-crm]"); if (!b) return; b.parentElement.remove(); caixa.dispatchEvent(new Event("change", { bubbles: true })); };
    $("#addCusto").onclick = () => { caixa.insertAdjacentHTML("beforeend", linhaCusto({})); $("[data-c]:last-child [data-cd]", caixa).focus(); };
    if (await p) await (aoSalvar || P3.refresh)();
  }

  // Número que fica vermelho quando não é zero.
  const vermelho = q => q ? `<em class="neg" style="font-style:normal">${q}</em>` : "0";

  window.P3_FECHAR = { dados, carregar, garantir, cardsDo, linha, mesesAbertos, mesInicial, abertos, semCard, semCardHoje, semCardHtml, hrefDaRegra, rateioHtml, vermelho };
  P3.editarFechamento = editarFechamento;
})();

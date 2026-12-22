/* Relatórios, Auditoria e Base/backups. */
(function () {
  "use strict";
  const { api, fmt, esc, $, $$, badge, opts, modal, confirmar, toast, db, ver, lk, rota, M } = P3;
  const ui = { relTipo: "cliente", relAlvo: "", relDe: "", relAte: "", relAnon: false, audFiltro: null };

  // ───────── Relatórios ─────────
  // Endereço: #/relatorios/<tipo>/<quem>/<mês> (ou <mês>..<mês>). O consolidado não tem "quem".
  const TIPOS = ["cliente", "dono", "consolidado", "creditos"], PERIODO = /^(\d{4}-(?:0[1-9]|1[0-2]))(?:\.\.(\d{4}-(?:0[1-9]|1[0-2])))?$/;
  function lerEndereco(params) {
    const p = params || [];
    if (!TIPOS.includes(p[0])) return null;
    const per = p.slice(1).map(x => PERIODO.exec(x)).find(Boolean);
    const de = per && per[1], ate = per && (per[2] || per[1]);
    return { tipo: p[0], alvo: p.slice(1).find(x => x && !PERIODO.test(x)) || "", de: per ? [de, ate].sort()[0] : "", ate: per ? [de, ate].sort()[1] : "" };
  }
  const enderecoRel = () => rota("relatorios", ui.relTipo, ui.relTipo === "consolidado" ? "" : ui.relAlvo, ui.relDe === ui.relAte ? ui.relAte : `${ui.relDe}..${ui.relAte}`);
  function relatorios(main, params) {
    const D = db(), pedido = lerEndereco(params), irPara = () => P3.go(enderecoRel());
    if (pedido) { ui.relTipo = pedido.tipo; ui.relAlvo = pedido.alvo; if (pedido.ate) { ui.relDe = pedido.de; ui.relAte = pedido.ate; } }
    const comps = P3.competencias();
    if (!ui.relAte) ui.relAte = P3.mesPadrao();
    if (!ui.relDe) ui.relDe = ui.relAte;
    const alvos = ui.relTipo === "cliente" ? D.clientes.map(c => [c.id, c.nome]) : ui.relTipo === "dono" ? D.donos.map(d => [d.id, d.nome])
      : ui.relTipo === "creditos" ? [["", "Todas as usinas / lotes"], ...D.usinas.filter(u => (D.creditos_lotes || []).some(l => l.usina_id === u.id)).map(u => [u.id, u.nome])] : [];
    if (alvos.length && !alvos.some(a => a[0] === ui.relAlvo)) {
      // Link de quem não existe mais: avisa, para ninguém mandar o extrato de outra pessoa sem perceber.
      if (pedido && pedido.alvo) { ui.relAlvo = ""; main.innerHTML = `<div class="empty">${ui.relTipo === "creditos" ? "Esta usina não tem lote de créditos" : `${ui.relTipo === "dono" ? "Dono" : "Cliente"} não encontrado: o cadastro pode ter sido excluído`}. <a class="lk" href="#/relatorios/${esc(ui.relTipo)}">Escolher na lista</a></div>`; return; }
      ui.relAlvo = alvos[0][0];
    }
    const fim = [P3.mesAtual(), ui.relAte, ...comps].sort().pop();
    const ini = [comps[0] || M.addMonths(fim, -11), ui.relDe].filter(Boolean).sort()[0];
    const meses = M.monthRange(ini, fim).reverse();
    const q = () => { const o = { de: ui.relDe, ate: ui.relAte }; if (ui.relTipo === "cliente") o.cliente_id = ui.relAlvo; if (ui.relTipo === "dono") { o.dono_id = ui.relAlvo; if (ui.relAnon) o.anonimo = 1; } if (ui.relTipo === "creditos" && ui.relAlvo) o.usina_id = ui.relAlvo; return o; };
    const url = () => `/relatorio/${ui.relTipo}?${new URLSearchParams(q())}`;
    main.innerHTML = `
      <div class="head"><div><p class="kicker">PDF pronto para enviar</p><h1>Relatórios</h1><p>Escolha o relatório e o período. A prévia é exatamente o que sai no PDF; ao gerar o PDF, escolha <b>Salvar como PDF</b> na janela de impressão.</p></div>${ui.relTipo === "cliente" || ui.relTipo === "dono" ? `<div class="actions"><a class="btn" href="${esc(rota(ui.relTipo === "dono" ? "donos" : "clientes", ui.relAlvo))}">Abrir o ${ui.relTipo}</a>${ui.relDe === ui.relAte ? `<a class="btn" href="${esc(rota("fechar", ui.relAte))}">Fechamento de ${esc(fmt.mes(ui.relAte))}</a>` : ""}</div>` : ui.relTipo === "creditos" ? `<div class="actions"><a class="btn" href="#/creditos">Créditos arrendados</a></div>` : ""}</div>
      <div class="split">
        <div class="card stack">
          <label class="f">Relatório<select id="rTipo">${opts([["cliente", "Extrato do cliente (economia)"], ["dono", "Extrato do dono (repasse)"], ["consolidado", "Consolidado P3"], ["creditos", "Créditos arrendados (envios, recebimentos e pagamentos)"]], ui.relTipo)}</select></label>
          ${alvos.length ? `<label class="f">${ui.relTipo === "cliente" ? "Cliente" : ui.relTipo === "creditos" ? "Usina" : "Dono"}<select id="rAlvo">${opts(alvos, ui.relAlvo)}</select></label>` : ""}
          <div class="inline" style="flex-wrap:nowrap"><label class="f" style="flex:1">De<select id="rDe">${meses.map(m => `<option value="${m}"${m === ui.relDe ? " selected" : ""}>${esc(fmt.mes(m))}</option>`).join("")}</select></label>
            <label class="f" style="flex:1">Até<select id="rAte">${meses.map(m => `<option value="${m}"${m === ui.relAte ? " selected" : ""}>${esc(fmt.mes(m))}</option>`).join("")}</select></label></div>
          <div class="inline"><button class="btn sm" data-per="mes">Só o mês</button><button class="btn sm" data-per="ano">No ano</button><button class="btn sm" data-per="12">12 meses</button></div>
          ${ui.relTipo === "dono" ? `<label class="inline" style="font-size:13px"><input type="checkbox" id="rAnon" ${ui.relAnon ? "checked" : ""}> Mostrar clientes só pelas iniciais</label>` : ""}
          <hr class="sep" style="margin:4px 0">
          <button class="btn primary" id="gerar">Gerar PDF</button>
          ${!["consolidado", "creditos"].includes(ui.relTipo) ? `<button class="btn" id="publicar">Publicar no portal</button>` : ""}
          <div id="relEnvio"></div>
          <div id="gerados"></div>
          <hr class="sep" style="margin:4px 0">
          <p class="muted" style="font-size:12.5px;margin:0">Fim do mês: prepare de uma vez os extratos de todos. O navegador salva um PDF por vez: depois, clique em cada nome da lista para salvar.</p>
          <button class="btn" id="lote">Preparar todos de ${esc(fmt.mes(ui.relAte))} (clientes e donos)</button>
          <div id="geradosLote"></div>
        </div>
        <iframe class="preview" id="prev" title="Prévia do relatório" src="${esc(url())}"></iframe>
      </div>`;
    envioInfo();
    function envioInfo() {
      const E = window.P3_ENVIOS, el = $("#relEnvio");
      if (!E || !el || !["cliente", "dono"].includes(ui.relTipo) || !ui.relAlvo) return;
      const s = E.situacao(ui.relTipo, ui.relAlvo);
      if (!s) { if (!window.P3_FECHAR.dados.carregado) E.carregar().then(() => { if ($("#relEnvio") === el) envioInfo(); }).catch(() => {}); return; }
      const certo = ui.relDe === s.ref && ui.relAte === s.ref;
      el.innerHTML = `<div class="note ${s.enviado ? "ok" : certo ? "info" : "warn"}" style="font-size:12.5px">Este mês, o relatório de <b>${esc(s.nome)}</b> é o de <b>${esc(fmt.mesLongo(s.ref))}</b>${s.enviado ? ` — já enviado${s.enviado.enviado_em ? ` em ${esc(fmt.data(s.enviado.enviado_em))}` : ""}.` : "."}
        ${!certo ? `<div style="margin-top:6px"><button class="btn sm" id="relIrCerto">Ir para ${esc(fmt.mes(s.ref))}</button></div>` : !s.enviado ? `<div style="margin-top:6px"><button class="btn sm primary" id="relMarcar">Marcar como enviado</button></div>` : ""}</div>`;
      if ($("#relIrCerto")) $("#relIrCerto").onclick = () => { ui.relDe = ui.relAte = s.ref; irPara(); };
      if ($("#relMarcar")) $("#relMarcar").onclick = async () => {
        try { await E.marcar(s.tipo, s.id, s.ref); toast(`Marcado: relatório de ${fmt.mes(s.ref)} enviado a ${s.nome}.`, "ok"); envioInfo(); }
        catch (e) { toast(e.message, "bad"); }
      };
    }
    const set = (k, v) => { ui[k] = v; if (ui.relDe > ui.relAte) { if (k === "relDe") ui.relAte = v; else ui.relDe = v; } irPara(); };
    $("#rTipo").onchange = e => { ui.relTipo = e.target.value; ui.relAlvo = ""; irPara(); };
    if ($("#rAlvo")) $("#rAlvo").onchange = e => set("relAlvo", e.target.value);
    $("#rDe").onchange = e => set("relDe", e.target.value);
    $("#rAte").onchange = e => set("relAte", e.target.value);
    if ($("#rAnon")) $("#rAnon").onchange = e => { ui.relAnon = e.target.checked; relatorios(main); }; // só muda a prévia, não o endereço
    $$("[data-per]", main).forEach(b => b.onclick = () => {
      const a = ui.relAte;
      ui.relDe = b.dataset.per === "mes" ? a : b.dataset.per === "ano" ? `${a.slice(0, 4)}-01` : M.addMonths(a, -11);
      irPara();
    });
    $("#gerar").onclick = async () => {
      const b = $("#gerar"); b.disabled = true; b.textContent = "Gerando…";
      try { const r = await api("relatorio/pdf", { method: "POST", body: { tipo: ui.relTipo, ...q() } }); mostrarGerado([r]); window.P3_IMPRIMIR(r.caminho); }
      catch (e) { toast(e.message, "bad"); } finally { b.disabled = false; b.textContent = "Gerar PDF"; }
    };
    if ($("#publicar")) $("#publicar").onclick = async () => {
      if (!await confirmar("Publicar no portal", "Este relatório fica disponível no portal para a pessoa (se ela tiver login). Se já houver um do mesmo período, ele é substituído.", "Publicar")) return;
      try { const r = await api("publicar", { method: "POST", body: { tipo: ui.relTipo, ...q() } }); toast("Publicado: " + r.titulo, "ok"); }
      catch (e) { toast(e.message, "bad"); }
    };
    $("#lote").onclick = async () => {
      const mes = ui.relAte;
      const m = P3.calcMes(mes);
      const clientes = [...new Set(m.ucs.filter(u => u.temFatura && u.cliente_id).map(u => u.cliente_id))];
      const donos = [...new Set(m.usinas.filter(u => u.arrendamento > 0).map(u => u.dono_id))].filter(Boolean);
      const jobs = [...clientes.map(id => ({ tipo: "cliente", cliente_id: id })), ...donos.map(id => ({ tipo: "dono", dono_id: id })), { tipo: "consolidado" }];
      if (!await confirmar("Gerar relatórios do mês", `Vou preparar ${jobs.length} relatório(s) de ${esc(fmt.mesLongo(mes))}: ${clientes.length} extrato(s) de cliente, ${donos.length} de dono e o consolidado P3.</p><p>Cada PDF é salvo um a um: no fim aparece a lista, e você clica em cada nome para salvar.`, "Preparar")) return;
      const b = $("#lote"); b.disabled = true;
      const feitos = [], falhas = [];
      for (const [i, j] of jobs.entries()) {
        if (!b.isConnected) return; // saiu da tela: para de preparar
        b.textContent = `Preparando ${i + 1} de ${jobs.length}…`;
        try { feitos.push(await api("relatorio/pdf", { method: "POST", body: { ...j, de: mes, ate: mes } })); } catch (e) { falhas.push(`${j.cliente_id ? P3.nomeCliente(j.cliente_id) : j.dono_id ? P3.nomeDono(j.dono_id) : "Consolidado"}: ${e.message}`); }
      }
      if (!b.isConnected) return;
      b.disabled = false; b.textContent = `Preparar todos de ${fmt.mes(mes)} (clientes e donos)`;
      mostrarGerado(feitos, falhas);
      toast(`${feitos.length} relatório(s) pronto(s): clique em cada nome para salvar o PDF.${falhas.length ? ` ${falhas.length} não saiu(ram).` : ""}`, falhas.length ? "bad" : "ok");
    };
  }
  // Sem "falhas" é um relatório só; com "falhas" (mesmo vazia) é a lista do mês inteiro.
  function mostrarGerado(lista, falhas) {
    const el = $(falhas ? "#geradosLote" : "#gerados"); if (!el) return;
    el.innerHTML = `${lista.length ? `<div class="note ok" style="font-size:12.5px">${falhas ? "<b>Clique em cada nome para salvar o PDF:</b>" : "Se a janela de impressão não abriu, clique no nome:"}${lista.map(r => `<div><a href="/api/relatorio/arquivo?caminho=${encodeURIComponent(r.caminho)}" target="_blank" rel="noopener">${esc(r.nome)}</a></div>`).join("")}</div>` : ""}${(falhas || []).length ? `<div class="note bad" style="font-size:12.5px;margin-top:8px"><b>Não saíram:</b>${falhas.map(f => `<div>${esc(f)}</div>`).join("")}</div>` : ""}`;
  }

  // ───────── Auditoria ─────────
  // Endereços: #/auditoria (conferência) · #/auditoria/historico
  async function auditoria(main, params) {
    const ainda = P3.vez(), aba = params && params[0] === "historico" ? "historico" : "conferencia";
    main.innerHTML = `
      <div class="head"><div><p class="kicker">Controle</p><h1>Auditoria</h1><p>A conferência procura o que pode deixar um número errado: clique num achado para abrir o que precisa de correção. O histórico mostra cada alteração na base, com o valor anterior e o novo.</p></div>
        <div class="actions"><button class="btn" id="reler">Reler todos os PDFs arquivados</button></div></div>
      <div class="tabs"><button data-a="" class="${aba === "conferencia" ? "on" : ""}">Conferência</button><button data-a="historico" class="${aba === "historico" ? "on" : ""}">Histórico de alterações</button></div>
      <div id="audBody"><div class="loading">Carregando…</div></div>`;
    $$(".tabs button", main).forEach(b => b.onclick = () => P3.go(rota("auditoria", b.dataset.a)));
    $("#reler").onclick = async () => {
      const b = $("#reler"); b.disabled = true; b.textContent = "Relendo…";
      try {
        const r = await api("conferir-arquivo", { method: "POST", body: {} });
        if (!ainda()) return toast(`Releitura dos PDFs: ${r.conferidas} fatura(s), ${r.problemas.length} diferença(s). Abra a Auditoria para ver de novo.`, r.problemas.length ? "bad" : "ok");
        const nome = id => { const f = db().faturas.find(x => x.id === id); return f ? ver.fatura(id, `${P3.ucLabel(f.uc_id)} · ${fmt.mes(f.referencia)}`) : "Fatura"; };
        await modal("Releitura dos PDFs", r.problemas.length ? `<p>${r.conferidas} fatura(s) relida(s). Diferenças:</p><ul>${r.problemas.map(p => `<li>${nome(p.fatura_id)}: ${esc(p.problema)}</li>`).join("")}</ul>` : `<div class="note ok">${r.conferidas} fatura(s) relida(s) dos PDFs originais: todos os valores gravados conferem.</div>`);
      } catch (e) { toast(e.message, "bad"); } finally { b.disabled = false; b.textContent = "Reler todos os PDFs arquivados"; }
    };
    const el = $("#audBody");
    try {
      const dados = await api(aba === "historico" ? "auditoria?limit=400" : "conferencia");
      if (ainda()) (aba === "historico" ? historico : conferencia)(el, dados);
    } catch (e) { if (ainda()) el.innerHTML = `<div class="note bad">Não consegui carregar: ${esc(e.message)} <button class="btn sm" onclick="P3.refresh()">Tentar de novo</button></div>`; }
  }
  // Onde se corrige cada achado: a fatura, o fechamento do mês, a UC ou a usina.
  const destinoDoAchado = a => (a.fatura_id ? [rota("faturas", a.fatura_id), "abrir fatura"] : a.competencia ? [rota("fechar", a.competencia), `fechamento de ${fmt.mes(a.competencia)}`]
    : a.uc_id ? [rota("clientes", "uc", a.uc_id), "abrir UC"] : a.usina_id ? [rota("usinas", a.usina_id), "abrir usina"] : null);
  function conferencia(el, c) {
    const escolhido = ui.audFiltro !== null && (!ui.audFiltro || c.resumo[ui.audFiltro]);
    const filtro = escolhido ? ui.audFiltro : ["erro", "atencao", "info"].find(k => c.resumo[k]) || "";
    const grupos = [["erro", "Erros", "bad"], ["atencao", "Atenção", "warn"], ["info", "Observações", "info"]];
    const lista = c.achados.filter(a => !filtro || a.gravidade === filtro);
    el.innerHTML = `<div class="inline" style="margin-bottom:12px">${grupos.map(([k, l, cls]) => `<button class="btn ${filtro === k ? "primary" : ""}" data-f="${k}">${l} ${badge(c.resumo[k], cls)}</button>`).join("")}<button class="btn ${!filtro ? "primary" : ""}" data-f="">Todos</button></div>
      <div class="card" style="padding:4px 6px">${lista.map(a => { const d = destinoDoAchado(a); return `<div class="achado"${d ? ` data-go="${esc(d[0])}" style="cursor:pointer"` : ""}>${badge(a.gravidade === "erro" ? "Erro" : a.gravidade === "atencao" ? "Atenção" : "Info", a.gravidade === "erro" ? "bad" : a.gravidade === "atencao" ? "warn" : "info")}<div>${esc(a.texto)}<small class="muted" style="display:block">${esc(a.area)}${a.competencia && a.usina_id ? ` · ${ver.usina(a.usina_id)}` : ""}</small></div>
        <div>${d ? `<a class="btn ghost sm" href="${esc(d[0])}">${esc(d[1])}</a>` : ""}</div></div>`; }).join("") || `<div class="note ok" style="margin:10px">Nada aqui.</div>`}</div>`;
    $$("[data-f]", el).forEach(b => b.onclick = () => { ui.audFiltro = b.dataset.f; conferencia(el, c); });
  }
  // Nome da tabela em português e a tela onde o registro abre ("x" é o registro como ficou depois da alteração).
  const REGISTRO = {
    donos: ["dono", (id, D) => D.by.donos.has(id) && rota("donos", id)], clientes: ["cliente", (id, D) => D.by.clientes.has(id) && rota("clientes", id)],
    usinas: ["usina", (id, D) => D.by.usinas.has(id) && rota("usinas", id)], ucs: ["UC", (id, D) => D.by.ucs.has(id) && rota("clientes", "uc", id)],
    faturas: ["fatura", (id, D) => D.faturas.some(f => f.id === id) && rota("faturas", id)],
    vinculos: ["vínculo de UC", (id, D, x) => D.by.ucs.has(x.uc_id) && rota("clientes", "uc", x.uc_id)],
    usina_mes: ["fechamento", (id, D, x) => { const c = x.competencia || ((D.usinaMes || []).find(m => m.id === id) || {}).competencia; return c && rota("fechar", c); }],
    custos: ["custo", (id, D, x) => { const c = (D.custos || []).find(k => k.id === id) || x; return c.competencia && c.usina_id && rota("financeiro", "custos", c.competencia, c.usina_id); }],
    custos_fixos: ["custo fixo", () => "#/financeiro/fixos"], notas_fiscais: ["NF ou boleto", (id, D) => (D.notasFiscais || []).some(n => n.id === id) && rota("notas", id)],
    creditos_lotes: ["lote de créditos", id => rota("creditos", id)], creditos_mov: ["mês de créditos", (id, D, x) => rota("creditos", x.lote_id)],
    obras: ["obra", id => rota("obras", id)], propostas: ["proposta", id => rota("propostas", id)], laudos: ["relatório técnico", id => rota("laudos", id)], tarefas: ["tarefa", id => rota("tarefas", id)],
    p3_contas: ["conta da P3", id => rota("financeiro-p3", id)], cerebro_fichas: ["ficha do Cérebro", id => rota("cerebro", "ficha", id)], publicacoes: ["portal", () => "#/acessos"],
    documentos: ["PDF"], scee: ["demonstrativo Copel"], config: ["configuração"], nf_regras: ["regra de NF"], google_ponte: ["Google"]
  };
  function historico(el, linhas) {
    const D = db();
    const ACAO = { criar: ["criou", "ok"], alterar: ["alterou", "info"], excluir: ["excluiu", "bad"], arquivar: ["arquivou PDF", ""], importar: ["importou", "warn"], restaurar: ["restaurou", "warn"], backup: ["backup", ""], relatorio: ["gerou PDF", ""], publicar: ["publicou", "ok"] };
    const diff = (a, d) => {
      if (!a || !d) return "";
      const ks = Object.keys({ ...a, ...d }).filter(k => !["atualizado_em", "criado_em", "itens"].includes(k) && JSON.stringify(a[k]) !== JSON.stringify(d[k]));
      // Fotos e listas grandes viram um resumo: uma obra com fotos deixava a página com milhares de telas de altura.
      const valor = v => { const x = v == null || v === "" ? "vazio" : typeof v === "string" ? v : JSON.stringify(v); return esc(x.startsWith("data:") ? "(arquivo)" : x.length > 160 ? `${x.slice(0, 160)}…` : x); };
      const linhasDe = l => `<div class="diff">${l.map(k => `<span class="k">${esc(k)}</span><span class="a">${valor(a[k])}</span><span class="d">${valor(d[k])}</span>`).join("")}</div>`;
      return ks.length > 6 ? `<details><summary class="muted" style="cursor:pointer;font-size:12.5px">Ver os ${ks.length} campos que mudaram</summary>${linhasDe(ks)}</details>` : ks.length ? linhasDe(ks) : "";
    };
    // Registro excluído não tem mais o que abrir.
    const abre = l => { const r = REGISTRO[l.tabela]; return l.acao !== "excluir" && l.registro_id && r && r[1] ? r[1](l.registro_id, D, l.depois || {}) || "" : ""; };
    const VISIVEIS = 60, linha = l => { const [t, k] = ACAO[l.acao] || [l.acao, ""], h = abre(l), nome = l.resumo || (REGISTRO[l.tabela] || [l.tabela || "—"])[0]; return `<tr><td style="white-space:nowrap">${fmt.dataHora(l.em)}</td><td>${esc(l.usuario || "")}</td><td>${badge(t, k)}<small>${esc((REGISTRO[l.tabela] || [l.tabela || ""])[0])}</small></td><td>${h ? lk(h, nome, "Abrir") : esc(nome)}${l.acao === "alterar" ? diff(l.antes, l.depois) : ""}</td></tr>`; };
    el.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>O quê</th></tr></thead><tbody id="audLinhas">
      ${linhas.slice(0, VISIVEIS).map(linha).join("") || `<tr><td colspan="4" class="empty">Nenhuma alteração registrada.</td></tr>`}
      </tbody></table></div>${linhas.length > VISIVEIS ? `<p style="margin:10px 0 0"><button class="btn sm" id="audMais">Mostrar mais ${linhas.length - VISIVEIS}</button></p>` : ""}<p class="muted" style="font-size:12.5px">Aqui aparecem as 400 alterações mais recentes. Nada é apagado deste histórico.</p>`;
    if ($("#audMais", el)) $("#audMais", el).onclick = e => { $("#audLinhas", el).insertAdjacentHTML("beforeend", linhas.slice(VISIVEIS).map(linha).join("")); e.target.parentElement.remove(); };
  }

  // ───────── Base e backups ─────────
  const TIPO_COPIA = { periodico: ["Automático", ""], manual: ["Manual", "ok"], "antes-de-restaurar": ["Antes de restaurar", "warn"] };
  // O nome do arquivo guarda a hora em UTC (p3-20260102-153000-manual.json); a tela mostra a de Brasília.
  function lerCopia(b) {
    const m = /^p3-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})-(.+)\.json$/.exec(b.nome);
    const d = new Date(m ? Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6]) : b.em);
    return { quando: Number.isNaN(d.getTime()) ? b.nome : d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }), tipo: TIPO_COPIA[m && m[7]] || ["Outra", ""] };
  }
  // Sem resposta do servidor não dá para saber se a restauração terminou. Com resposta de erro, o banco desfaz tudo.
  const semResposta = msg => /fetch|network|load failed|gateway|upstream|50[234]/i.test(msg || "");
  async function sistema(main) {
    const ainda = P3.vez();
    main.innerHTML = `
      <div class="head"><div><p class="kicker">Tudo salvo na nuvem</p><h1>Base e backups</h1>
        <p>A base fica guardada na nuvem. A cada 6 horas de uso é feita uma cópia automática; antes de restaurar também.</p></div>
        <div class="actions"><button class="btn primary" id="bkNow">Fazer backup agora</button></div></div>
      <div id="bkAviso"></div>
      <div class="grid2">
        <div class="card"><h2>Backups</h2><div id="bkLista"><p class="muted">Carregando as cópias…</p></div></div>
        <div class="stack">
          <div class="card"><h2>O que a cópia guarda</h2><p class="sub">Cadastros, faturas, fechamentos, custos, notas, obras, propostas, tarefas, agenda e o financeiro.</p>
            <p class="sub" style="margin:0"><b>Não entram na cópia:</b> os arquivos (PDFs das faturas, notas e comprovantes), as conversas do WhatsApp e os logins do portal. Eles continuam guardados na nuvem, mas restaurar uma cópia não traz de volta um arquivo, uma conversa ou um login apagado.</p></div>
          <div class="card"><h2>Números da base</h2><p class="sub" id="bkNumeros" style="margin:0"></p></div>
        </div>
      </div>`;
    const numeros = () => { const D = db(), el = $("#bkNumeros"); if (ainda() && el) el.innerHTML = `${[["donos", D.donos.length, "donos"], ["usinas", D.usinas.length, "usinas"], ["clientes", D.clientes.length, "clientes"], ["clientes", D.ucs.length, "UCs"], ["faturas/lista//", D.faturas.length, "faturas"]].map(([r, n, t]) => lk(`#/${r}`, `${n} ${t}`)).join(" · ")} (${D.faturas.filter(f => f.origem === "pdf").length} com PDF) · ${D.documentos.length} PDFs arquivados`; };
    numeros();
    const avisar = (tipo, html) => { const el = $("#bkAviso"); if (ainda() && el) el.innerHTML = `<div class="note ${tipo}" role="status" style="margin-bottom:12px">${html}</div>`; };
    async function listar() {
      let bks;
      try { bks = await api("backups"); } catch (e) { if (ainda()) $("#bkLista").innerHTML = `<div class="note bad">Não consegui listar as cópias: ${esc(e.message)}</div>`; return; }
      if (!ainda()) return;
      const copias = bks.map(b => ({ ...b, ...lerCopia(b) }));
      $("#bkLista").innerHTML = `<p class="sub">${copias.length} cópia(s), no horário de Brasília. Restaurar troca a base inteira pela cópia (a base atual é guardada antes).</p>
        <div class="table-wrap" style="max-height:420px;overflow:auto;box-shadow:none"><table><thead><tr><th>Cópia</th><th>Tipo</th><th class="n">Tamanho</th><th></th></tr></thead><tbody>
        ${copias.map(b => `<tr><td title="${esc(b.nome)}"><b>${esc(b.quando)}</b></td><td>${badge(b.tipo[0], b.tipo[1])}</td><td class="n">${fmt.num(b.tamanho / 1024)} KB</td><td class="right"><button class="btn ghost sm" data-rest="${esc(b.nome)}">Restaurar</button></td></tr>`).join("") || `<tr><td colspan="4" class="empty">Nenhum backup ainda.</td></tr>`}
        </tbody></table></div>`;
      $$("[data-rest]", main).forEach(b => b.onclick = () => restaurar(copias.find(c => c.nome === b.dataset.rest)));
    }
    async function restaurar(c) {
      if (!await confirmar("Restaurar backup", `A base vai voltar a ser a cópia de <b>${esc(c.quando)}</b> (${esc(c.tipo[0].toLowerCase())}). Tudo o que foi lançado depois disso sai da base.</p><p>A base de agora é guardada num backup antes, então dá para desfazer. PDFs, conversas do WhatsApp e logins não mudam.`, "Restaurar")) return;
      const botoes = $$("[data-rest], #bkNow", main); botoes.forEach(b => { b.disabled = true; });
      avisar("info", `Restaurando a cópia de ${esc(c.quando)}… não feche a página.`);
      try {
        const r = await api("backups/restaurar", { method: "POST", body: { nome: c.nome } });
        // A base voltou: se só o recarregamento falhar, não é falha da restauração.
        await P3.load().catch(() => toast("Restaurado. Recarregue a página para ver os dados.", "bad"));
        numeros();
        avisar("ok", `Base restaurada para a cópia de ${esc(c.quando)}. A base anterior ficou guardada na cópia "Antes de restaurar" de ${esc(lerCopia({ nome: r.anterior }).quando)}.`);
      } catch (e) {
        avisar("bad", semResposta(e.message) ? `<b>Não sei se a restauração terminou:</b> a conexão caiu antes da resposta. Recarregue a página e confira a base antes de tentar de novo.` : `<b>A restauração não foi feita: nada foi alterado na base.</b> O servidor respondeu: ${esc(e.message)}`);
      }
      if (!ainda()) return;
      botoes.forEach(b => { b.disabled = false; });
      await listar(); // a cópia "antes de restaurar" pode ter sido criada mesmo quando a restauração falhou
    }
    $("#bkNow").onclick = async () => {
      const b = $("#bkNow"); b.disabled = true;
      try { const r = await api("backups", { method: "POST", body: {} }); toast(`Backup criado: ${lerCopia({ nome: r.nome }).quando}.`, "ok"); if (ainda()) await listar(); } catch (e) { toast(e.message, "bad"); } finally { b.disabled = false; }
    };
    await listar();
  }

  P3.register("relatorios", { render: relatorios });
  P3.register("auditoria", { render: auditoria });
  P3.destinoDoAchado = destinoDoAchado; // o Painel usa o mesmo caminho
  P3.register("sistema", { render: sistema });
})();

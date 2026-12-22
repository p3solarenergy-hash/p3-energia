/* Relatórios, Auditoria e Base/backups. */
(function () {
  "use strict";
  const { api, fmt, esc, $, $$, kpi, badge, opts, statusBadge, modal, confirmar, toast, chart, db, nomeUsina, nomeCliente, nomeDono, ucNum, M } = P3;
  const ui = { relTipo: "cliente", relAlvo: "", relDe: "", relAte: "", relAnon: false, audAba: "conferencia", audFiltro: "erro" };

  // ───────── Relatórios ─────────
  function relatorios(main, params) {
    const D = db();
    if (params && params[0]) { ui.relTipo = params[0]; ui.relAlvo = params[1] || ""; if (params[2]) { ui.relDe = params[2]; ui.relAte = params[2]; } }
    const comps = P3.competencias();
    if (!ui.relAte) ui.relAte = P3.mesPadrao();
    if (!ui.relDe) ui.relDe = ui.relAte;
    const alvos = ui.relTipo === "cliente" ? D.clientes.map(c => [c.id, c.nome]) : ui.relTipo === "dono" ? D.donos.map(d => [d.id, d.nome])
      : ui.relTipo === "creditos" ? [["", "Todas as usinas / lotes"], ...D.usinas.filter(u => (D.creditos_lotes || []).some(l => l.usina_id === u.id)).map(u => [u.id, u.nome])] : [];
    if (alvos.length && !alvos.some(a => a[0] === ui.relAlvo)) ui.relAlvo = alvos[0][0];
    const fim = [P3.mesAtual(), ...comps].sort().pop();
    const ini = [comps[0] || M.addMonths(fim, -11), ui.relDe].filter(Boolean).sort()[0];
    const meses = M.monthRange(ini, fim).reverse();
    const q = () => { const o = { de: ui.relDe, ate: ui.relAte }; if (ui.relTipo === "cliente") o.cliente_id = ui.relAlvo; if (ui.relTipo === "dono") { o.dono_id = ui.relAlvo; if (ui.relAnon) o.anonimo = 1; } if (ui.relTipo === "creditos" && ui.relAlvo) o.usina_id = ui.relAlvo; return o; };
    const url = () => `/relatorio/${ui.relTipo}?${new URLSearchParams(q())}`;
    main.innerHTML = `
      <div class="head"><div><p class="kicker">PDF pronto para enviar</p><h1>Relatórios</h1><p>Escolha o relatório e o período. A prévia é exatamente o que sai no PDF; ao gerar o PDF, escolha <b>Salvar como PDF</b> na janela de impressão.</p></div></div>
      <div class="split">
        <div class="card stack">
          <label class="f">Relatório<select id="rTipo">${opts([["cliente", "Extrato do cliente (economia)"], ["dono", "Extrato do dono (repasse)"], ["consolidado", "Consolidado P3"], ["creditos", "Créditos arrendados (envios, recebimentos e pagamentos)"]], ui.relTipo)}</select></label>
          ${alvos.length ? `<label class="f">${ui.relTipo === "cliente" ? "Cliente" : ui.relTipo === "creditos" ? "Usina" : "Dono"}<select id="rAlvo">${opts(alvos, ui.relAlvo)}</select></label>` : ""}
          <div class="inline" style="flex-wrap:nowrap"><label class="f" style="flex:1">De<select id="rDe">${meses.map(m => `<option value="${m}"${m === ui.relDe ? " selected" : ""}>${esc(fmt.mes(m))}</option>`).join("")}</select></label>
            <label class="f" style="flex:1">Até<select id="rAte">${meses.map(m => `<option value="${m}"${m === ui.relAte ? " selected" : ""}>${esc(fmt.mes(m))}</option>`).join("")}</select></label></div>
          <div class="inline"><button class="btn sm" data-per="mes">Só o mês</button><button class="btn sm" data-per="ano">No ano</button><button class="btn sm" data-per="12">12 meses</button></div>
          ${ui.relTipo === "dono" ? `<label class="inline" style="font-size:13px"><input type="checkbox" id="rAnon" ${ui.relAnon ? "checked" : ""}> Mostrar clientes só pelas iniciais</label>` : ""}
          <hr class="sep" style="margin:4px 0">
          <button class="btn primary" id="gerar">Gerar PDF</button>${!["consolidado", "creditos"].includes(ui.relTipo) ? `<button class="btn" id="publicar">Publicar no portal</button>` : ""}
          
          <div id="relEnvio"></div>
          <div id="gerados"></div>
          <hr class="sep" style="margin:4px 0">
          <p class="muted" style="font-size:12.5px;margin:0">Fim do mês: gere de uma vez os extratos de todos.</p>
          <button class="btn" id="lote">Gerar todos de ${esc(fmt.mes(ui.relAte))} (clientes e donos)</button>
          
        </div>
        <iframe class="preview" id="prev" title="Prévia do relatório" src="${esc(url())}"></iframe>
      </div>`;
    envioInfo();
    function envioInfo() {
      const E = window.P3_ENVIOS, el = $("#relEnvio");
      if (!E || !el || !["cliente", "dono"].includes(ui.relTipo) || !ui.relAlvo) return;
      const s = E.situacao(ui.relTipo, ui.relAlvo);
      if (!s) { E.carregar().then(() => { if ($("#relEnvio") === el) envioInfo(); }).catch(() => {}); return; }
      const certo = ui.relDe === s.ref && ui.relAte === s.ref;
      el.innerHTML = `<div class="note ${s.enviado ? "ok" : certo ? "info" : "warn"}" style="font-size:12.5px">Este mês, o relatório de <b>${esc(s.nome)}</b> é o de <b>${esc(fmt.mesLongo(s.ref))}</b>${s.enviado ? ` — já enviado${s.enviado.enviado_em ? ` em ${esc(fmt.data(s.enviado.enviado_em))}` : ""}.` : "."}
        ${!certo ? `<div style="margin-top:6px"><button class="btn sm" id="relIrCerto">Ir para ${esc(fmt.mes(s.ref))}</button></div>` : !s.enviado ? `<div style="margin-top:6px"><button class="btn sm primary" id="relMarcar">Marcar como enviado</button></div>` : ""}</div>`;
      if ($("#relIrCerto")) $("#relIrCerto").onclick = () => { ui.relDe = ui.relAte = s.ref; relatorios(main); };
      if ($("#relMarcar")) $("#relMarcar").onclick = async () => {
        try { await E.marcar(s.tipo, s.id, s.ref); toast(`Marcado: relatório de ${fmt.mes(s.ref)} enviado a ${s.nome}.`, "ok"); envioInfo(); }
        catch (e) { toast(e.message, "bad"); }
      };
    }
    const set = (k, v) => { ui[k] = v; if (ui.relDe > ui.relAte) { if (k === "relDe") ui.relAte = v; else ui.relDe = v; } relatorios(main); };
    $("#rTipo").onchange = e => { ui.relTipo = e.target.value; ui.relAlvo = ""; relatorios(main); };
    if ($("#rAlvo")) $("#rAlvo").onchange = e => set("relAlvo", e.target.value);
    $("#rDe").onchange = e => set("relDe", e.target.value);
    $("#rAte").onchange = e => set("relAte", e.target.value);
    if ($("#rAnon")) $("#rAnon").onchange = e => set("relAnon", e.target.checked);
    $$("[data-per]", main).forEach(b => b.onclick = () => {
      const a = ui.relAte;
      ui.relDe = b.dataset.per === "mes" ? a : b.dataset.per === "ano" ? `${a.slice(0, 4)}-01` : M.addMonths(a, -11);
      relatorios(main);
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
      if (!await confirmar("Gerar relatórios do mês", `Vou preparar ${jobs.length} PDF(s) de ${esc(fmt.mesLongo(mes))}: ${clientes.length} extrato(s) de cliente, ${donos.length} de dono e o consolidado P3.`, "Gerar")) return;
      const b = $("#lote"); b.disabled = true;
      const feitos = [];
      for (const [i, j] of jobs.entries()) {
        b.textContent = `Gerando ${i + 1} de ${jobs.length}…`;
        try { feitos.push(await api("relatorio/pdf", { method: "POST", body: { ...j, de: mes, ate: mes } })); } catch (e) { toast(`${j.tipo}: ${e.message}`, "bad"); }
      }
      b.disabled = false; b.textContent = `Gerar todos de ${fmt.mes(mes)} (clientes e donos)`;
      mostrarGerado(feitos);
      toast(`${feitos.length} PDF(s) gerado(s).`, "ok");
    };
  }
  function mostrarGerado(lista) {
    const el = $("#gerados"); if (!el) return;
    el.innerHTML = `<div class="note ok" style="font-size:12.5px">${lista.map(r => `<div><a href="/api/relatorio/arquivo?caminho=${encodeURIComponent(r.caminho)}" target="_blank" rel="noopener">${esc(r.nome)}</a></div>`).join("")}</div>`;
  }

  // ───────── Auditoria ─────────
  async function auditoria(main) {
    main.innerHTML = `
      <div class="head"><div><p class="kicker">Controle</p><h1>Auditoria</h1><p>A conferência procura o que pode deixar um número errado. O histórico mostra cada alteração na base, com o valor anterior e o novo.</p></div>
        <div class="actions"><button class="btn" id="reler">Reler todos os PDFs arquivados</button></div></div>
      <div class="tabs"><button data-a="conferencia" class="${ui.audAba === "conferencia" ? "on" : ""}">Conferência</button><button data-a="historico" class="${ui.audAba === "historico" ? "on" : ""}">Histórico de alterações</button></div>
      <div id="audBody"><div class="loading">Carregando…</div></div>`;
    $$(".tabs button", main).forEach(b => b.onclick = () => { ui.audAba = b.dataset.a; auditoria(main); });
    $("#reler").onclick = async () => {
      const b = $("#reler"); b.disabled = true; b.textContent = "Relendo…";
      try {
        const r = await api("conferir-arquivo", { method: "POST", body: {} });
        await modal("Releitura dos PDFs", r.problemas.length ? `<p>${r.conferidas} fatura(s) relida(s). Diferenças:</p><ul>${r.problemas.map(p => `<li>${esc(P3.ucLabel((db().faturas.find(f => f.id === p.fatura_id) || {}).uc_id))}: ${esc(p.problema)}</li>`).join("")}</ul>` : `<div class="note ok">${r.conferidas} fatura(s) relida(s) dos PDFs originais: todos os valores gravados conferem.</div>`);
      } catch (e) { toast(e.message, "bad"); } finally { b.disabled = false; b.textContent = "Reler todos os PDFs arquivados"; }
    };
    const el = $("#audBody");
    if (ui.audAba === "historico") return historico(el);
    const c = await api("conferencia");
    if (!ui.audEscolhido) ui.audFiltro = ["erro", "atencao", "info"].find(k => c.resumo[k]) || "";
    const grupos = [["erro", "Erros", "bad"], ["atencao", "Atenção", "warn"], ["info", "Observações", "info"]];
    const lista = c.achados.filter(a => !ui.audFiltro || a.gravidade === ui.audFiltro);
    el.innerHTML = `<div class="inline" style="margin-bottom:12px">${grupos.map(([k, l, cls]) => `<button class="btn ${ui.audFiltro === k ? "primary" : ""}" data-f="${k}">${l} ${badge(c.resumo[k], cls)}</button>`).join("")}<button class="btn ${!ui.audFiltro ? "primary" : ""}" data-f="">Todos</button></div>
      <div class="card" style="padding:4px 6px">${lista.map(a => `<div class="achado">${badge(a.gravidade === "erro" ? "Erro" : a.gravidade === "atencao" ? "Atenção" : "Info", a.gravidade === "erro" ? "bad" : a.gravidade === "atencao" ? "warn" : "info")}<div>${esc(a.texto)}<small class="muted" style="display:block">${esc(a.area)}</small></div>
        <div>${a.fatura_id ? `<button class="btn ghost sm" data-fat="${esc(a.fatura_id)}">abrir fatura</button>` : a.usina_id && a.competencia ? `<a class="btn ghost sm" href="#/fechamento" data-comp="${esc(a.competencia)}">fechamento</a>` : a.usina_id ? `<a class="btn ghost sm" href="#/usinas/${encodeURIComponent(a.usina_id)}">usina</a>` : a.uc_id ? `<a class="btn ghost sm" href="#/clientes">UC</a>` : ""}</div></div>`).join("") || `<div class="note ok" style="margin:10px">Nada aqui.</div>`}</div>`;
    $$("[data-f]", el).forEach(b => b.onclick = () => { ui.audFiltro = b.dataset.f; ui.audEscolhido = true; auditoria(main); });
    $$("[data-fat]", el).forEach(b => b.onclick = () => P3.editarFatura(db().faturas.find(f => f.id === b.dataset.fat)));
    $$("[data-comp]", el).forEach(a => a.onclick = () => { P3.state.mes.comp = a.dataset.comp; });
  }
  async function historico(el) {
    const linhas = await api("auditoria?limit=400");
    const ACAO = { criar: ["criou", "ok"], alterar: ["alterou", "info"], excluir: ["excluiu", "bad"], arquivar: ["arquivou PDF", ""], importar: ["importou", "warn"], restaurar: ["restaurou", "warn"], backup: ["backup", ""], relatorio: ["gerou PDF", ""] };
    const diff = (a, d) => {
      if (!a || !d) return "";
      const ks = Object.keys({ ...a, ...d }).filter(k => !["atualizado_em", "criado_em", "itens"].includes(k) && JSON.stringify(a[k]) !== JSON.stringify(d[k]));
      return ks.length ? `<div class="diff">${ks.map(k => `<span class="k">${esc(k)}</span><span class="a">${esc(JSON.stringify(a[k]))}</span><span class="d">${esc(JSON.stringify(d[k]))}</span>`).join("")}</div>` : "";
    };
    el.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Quando</th><th>Quem</th><th>Ação</th><th>O quê</th></tr></thead><tbody>
      ${linhas.map(l => { const [t, k] = ACAO[l.acao] || [l.acao, ""]; return `<tr><td style="white-space:nowrap">${fmt.dataHora(l.em)}</td><td>${esc(l.usuario || "")}</td><td>${badge(t, k)}<small>${esc(l.tabela || "")}</small></td><td>${esc(l.resumo || "")}${l.acao === "alterar" ? diff(l.antes, l.depois) : ""}</td></tr>`; }).join("")}
      </tbody></table></div><p class="muted" style="font-size:12.5px">Mostrando as 400 alterações mais recentes. Nada é apagado deste histórico.</p>`;
  }

  // ───────── Base e backups ─────────
  async function sistema(main) {
    const [bks, info] = await Promise.all([api("backups"), api("info")]);
    const D = db();
    main.innerHTML = `
      <div class="head"><div><p class="kicker">Tudo salvo na nuvem</p><h1>Base e backups</h1>
        <p>A base fica guardada na nuvem. A cada 6 horas de uso é feita uma cópia automática; antes de restaurar também.</p></div>
        <div class="actions"><button class="btn primary" id="bkNow">Fazer backup agora</button></div></div>
      <div class="grid2">
        <div class="card"><h2>Backups</h2><p class="sub">${bks.length} cópia(s). Restaurar troca a base inteira pela cópia (a base atual é guardada antes).</p>
          <div class="table-wrap" style="max-height:420px;overflow:auto;box-shadow:none"><table><thead><tr><th>Cópia</th><th class="n">Tamanho</th><th></th></tr></thead><tbody>
          ${bks.map(b => `<tr><td class="mono">${esc(b.nome)}</td><td class="n">${fmt.num(b.tamanho / 1024)} KB</td><td class="right"><button class="btn ghost sm" data-rest="${esc(b.nome)}">Restaurar</button></td></tr>`).join("") || `<tr><td colspan="3" class="empty">Nenhum backup ainda.</td></tr>`}
          </tbody></table></div></div>
        <div class="stack">
                    <div class="card"><h2>Quem está usando</h2><p class="sub">Nome que aparece na auditoria.</p>
            <div class="inline"><input id="usuario" value="${esc(D.config.usuario || "")}" placeholder="Seu nome"><button class="btn" id="salvarUsuario">Salvar</button></div></div>
          <div class="card"><h2>Números da base</h2><p class="sub">${D.donos.length} donos · ${D.usinas.length} usinas · ${D.clientes.length} clientes · ${D.ucs.length} UCs · ${D.faturas.length} faturas (${D.faturas.filter(f => f.origem === "pdf").length} com PDF) · ${D.documentos.length} PDFs arquivados</p>
            <p class="sub" style="margin:0">PDF dos relatórios: pela impressão do navegador.</p></div>
        </div>
      </div>`;
    $("#bkNow").onclick = async () => { try { const r = await api("backups", { method: "POST", body: {} }); toast(`Backup criado: ${r.nome}`, "ok"); sistema(main); } catch (e) { toast(e.message, "bad"); } };
    $$("[data-rest]", main).forEach(b => b.onclick = async () => {
      if (!await confirmar("Restaurar backup", `A base vai voltar a ser a cópia <b>${esc(b.dataset.rest)}</b>. A base de agora é guardada num backup antes, então dá para desfazer.`, "Restaurar")) return;
      try { const r = await api("backups/restaurar", { method: "POST", body: { nome: b.dataset.rest } }); toast(`Restaurado. A base anterior ficou em ${r.anterior}.`, "ok"); await P3.refresh(); } catch (e) { toast(e.message, "bad"); }
    });
    $("#salvarUsuario").onclick = async () => { try { await api("config", { method: "PUT", body: { usuario: $("#usuario").value.trim() } }); toast("Salvo.", "ok"); await P3.load(); } catch (e) { toast(e.message, "bad"); } };
  }

  P3.register("relatorios", { render: relatorios });
  P3.register("auditoria", { render: auditoria });
  P3.register("sistema", { render: sistema });
})();

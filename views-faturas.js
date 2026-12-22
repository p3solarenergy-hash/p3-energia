/* Faturas Copel: subir vários PDFs de uma vez, conferir e lançar; lista, cobertura e lançamento manual. */
(function () {
  "use strict";
  const { api, fmt, esc, $, $$, badge, opts, modal, confirmar, formData, toast, db, nomeUsina, nomeCliente, ucNum, ver, lk, rota, M } = P3;
  const N = P3.num;
  // Fila da leitura (fica na memória enquanto a tela estiver aberta).
  // filtroComp: null = mês mais recente, "" = todos os meses. filtroAlvo = id de um cliente, usina ou UC.
  const ui = { fila: [], lendo: false, filtroComp: null, filtroAlvo: "", aba: "subir" };
  // Situação que vale para lançar: a fatura que falhou volta com o que ela era antes (UC nova, substituir…).
  const situacao = it => (it.status === "falhou" ? it.antes : it.status);
  const lancavel = it => it.ok && !["lancada", "repetida"].includes(situacao(it));

  const STATUS = {
    ok: ["Pronta", "ok"], "sem-usina": ["UC sem usina", "warn"], "uc-nova": ["UC nova", "info"], repetida: ["Já lançada", ""],
    substituir: ["Já existe (diferente)", "warn"], demonstrativo: ["Demonstrativo SCEE", "info"], erro: ["Não li", "bad"], lendo: ["Lendo…", ""],
    lancada: ["Lançada", "ok"], falhou: ["Falhou", "bad"]
  };

  // Endereços: #/faturas (última aba usada) · #/faturas/subir · #/faturas/lista/<mes>/<cliente, usina ou UC> (mês vazio = todos) · #/faturas/cobertura · #/faturas/<id>
  function render(main, params) {
    const p = params || [];
    let abrir = null;
    if (p[0] === "cobertura" || p[0] === "subir") ui.aba = p[0];
    else if (p[0] === "lista") { ui.aba = "lista"; if (p.length > 1) { ui.filtroComp = p[1]; ui.filtroAlvo = p[2] || ""; } }
    else if (p[0]) {
      const id = P3.idDoLink(); abrir = db().faturas.find(f => f.id === id);
      if (abrir) { ui.aba = "lista"; ui.filtroComp = abrir.competencia; ui.filtroAlvo = ""; } else toast("Fatura não encontrada: ela pode ter sido excluída.", "bad");
    }
    main.innerHTML = `
      <div class="head"><div><p class="kicker">Leitura automática</p><h1>Faturas Copel</h1>
        <p>Arraste quantos PDFs quiser (faturas de 1ª/2ª via e demonstrativos de micro/minigeração). A plataforma lê cada um, reconhece a UC, o cliente e a usina, e você confere antes de lançar.</p></div>
        <div class="actions"><button class="btn" id="btnManual">+ Lançar à mão</button></div></div>
      <div class="tabs" role="tablist">
        <button data-aba="subir" class="${ui.aba === "subir" ? "on" : ""}">Subir PDFs</button>
        <button data-aba="lista" class="${ui.aba === "lista" ? "on" : ""}">Faturas lançadas</button>
        <button data-aba="cobertura" class="${ui.aba === "cobertura" ? "on" : ""}">O que falta</button>
      </div>
      <div id="aba"></div>`;
    $$(".tabs button", main).forEach(b => b.onclick = () => { ui.aba = b.dataset.aba; P3.go(ui.aba === "subir" ? "#/faturas/subir" : ui.aba === "lista" ? enderecoLista() : "#/faturas/cobertura"); });
    $("#btnManual").onclick = () => editarFatura(null);
    if (abrir) setTimeout(() => editarFatura(abrir));
    const el = $("#aba", main);
    if (ui.aba === "lista") return lista(el);
    if (ui.aba === "cobertura") return cobertura(el);
    subir(el);
  }

  // ───────── Subir e conferir ─────────
  function subir(el) {
    el.innerHTML = `
      <label class="drop" id="drop" tabindex="0">
        <div class="big">⇪</div><b>Solte aqui os PDFs da Copel</b>
        <p>ou clique para escolher · pode selecionar 10, 50 de uma vez</p>
        <input type="file" id="files" accept="application/pdf,.pdf" multiple hidden>
        <div class="progress" id="prog" hidden><i style="width:0"></i></div>
      </label>
      <div id="review" class="section"></div>`;
    const drop = $("#drop"), input = $("#files");
    input.onchange = () => { adicionar([...input.files]); input.value = ""; };
    drop.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); } });
    ["dragenter", "dragover"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add("over"); }));
    ["dragleave", "drop"].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove("over"); }));
    drop.addEventListener("drop", e => adicionar([...e.dataTransfer.files].filter(f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name))));
    desenharFila();
  }

  async function adicionar(files) {
    if (!files.length) return toast("Nenhum PDF nesses arquivos.", "bad");
    for (const f of files) ui.fila.push({ file: f, nome: f.name, status: "lendo", incluir: false });
    desenharFila();
    if (ui.lendo) return;
    ui.lendo = true;
    // Lê 3 por vez: rápido sem travar o computador.
    const pendentes = () => ui.fila.filter(i => i.status === "lendo" && !i.emLeitura);
    const worker = async () => {
      let it;
      while ((it = pendentes()[0])) {
        it.emLeitura = true;
        try {
          const r = await api("ler-pdf", { method: "POST", body: it.file, raw: true, headers: { "X-Nome": encodeURIComponent(it.nome) } });
          Object.assign(it, r);
          if (!r.ok) it.status = "erro";
          else if (r.tipo === "demonstrativo") it.status = "demonstrativo";
          prepararItem(it);
        } catch (e) { it.status = "erro"; it.erro = e.message; }
        desenharFila();
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    ui.lendo = false;
    marcarDuplicadosNaFila();
    desenharFila();
  }

  function prepararItem(it) {
    it.incluir = ["ok", "sem-usina", "demonstrativo"].includes(it.status) || (it.status === "uc-nova");
    if (it.status === "uc-nova" && it.sugestao) {
      const s = it.sugestao;
      it.novaUc = { numero: s.numero, numero_conces: s.numero_conces, descricao: s.descricao, endereco: s.endereco, cliente_id: s.cliente_id || "", novoCliente: s.novoCliente, usina_id: s.usina_id || "", usina_geradora_id: s.usina_geradora_id || "", percentual: 100, defasagem: 0 };
      it.modoUc = s.usina_geradora_id ? "geradora" : "cliente";
    }
  }

  // Dois PDFs iguais na mesma leva (mesma UC e referência): fica só o primeiro.
  function marcarDuplicadosNaFila() {
    const vistos = new Set();
    for (const it of ui.fila) {
      if (!it.ok || it.tipo !== "fatura" || ["lancada", "falhou"].includes(it.status)) continue;
      const k = `${it.campos.uc || it.campos.ucConces}|${it.campos.referencia}`;
      if (vistos.has(k)) { it.incluir = false; it.duplicadoNaFila = true; } else vistos.add(k);
    }
  }

  function linhaFatura(it, i) {
    const f = it.campos || {};
    const [stl, stk] = STATUS[it.status] || [it.status, ""];
    const usinas = it.geradoraDe ? ver.usina(it.geradoraDe.id, `Geradora · ${it.geradoraDe.nome}`) : (it.usinas || []).map(u => `${ver.usina(u.id, u.nome)}${u.percentual < 100 ? ` (${fmt.pctN(u.percentual)})` : ""}`).join(", ");
    const quem = it.cliente ? ver.cliente(it.cliente.id, it.cliente.nome) : it.geradoraDe ? "—" : situacao(it) === "uc-nova" ? `<span class="muted">${esc(f.titular || "")}</span>` : "—";
    const podeIncluir = lancavel(it), nova = situacao(it) === "uc-nova";
    return `<tr data-i="${i}" class="${nova ? "ucnova" : ""}">
      <td><input type="checkbox" data-inc ${it.incluir ? "checked" : ""} ${podeIncluir ? "" : "disabled"} aria-label="Incluir ${esc(it.nome)}"></td>
      <td>${badge(stl, stk)}${it.duplicadoNaFila ? `<small>repetido nesta leva</small>` : ""}${situacao(it) === "substituir" && it.duplicada ? `<small>já há ${ver.fatura(it.duplicada.id, fmt.brl(it.duplicada.total))} (${esc(it.duplicada.origem)}); marcada, substitui</small>` : ""}${it.status === "falhou" ? `<small class="neg">${esc(it.erro)}</small>` : ""}${it.fatura_id ? `<small>${ver.fatura(it.fatura_id, "abrir")}</small>` : ""}</td>
      <td><b>${it.uc_id ? ver.uc(it.uc_id, fmt.uc(f.uc || f.ucConces)) : esc(fmt.uc(f.uc || f.ucConces))}</b><small title="${esc(it.nome)}">${esc(it.ucDescricao || f.endereco || it.nome)}</small></td>
      <td>${quem}<small>${usinas}</small></td>
      <td>${esc(fmt.mes(f.referencia))}${it.competencia && it.competencia !== f.referencia ? `<small>entra em ${esc(fmt.mes(it.competencia))}</small>` : ""}</td>
      <td class="n">${fmt.kwh(f.consumoKwh)}<small>${fmt.kwh(f.compensadoKwh)} comp.</small></td>
      <td class="n">${fmt.brl(f.total)}<small>sem usina ${fmt.brl(f.semUsina)}</small></td>
      <td class="n pos">${fmt.brl(f.valorCreditos)}</td>
      <td>${(it.avisos || []).length || it.alertaGeradora ? `<span class="badge warn" title="${esc([...(it.avisos || []), it.alertaGeradora].filter(Boolean).join("\n"))}">${(it.avisos || []).length + (it.alertaGeradora ? 1 : 0)} aviso(s)</span>` : ""} <button class="btn ghost sm" data-itens>itens</button></td>
    </tr>
    ${nova && podeIncluir ? formUcNova(it, i) : ""}
    ${it.verItens ? `<tr><td></td><td colspan="8">${tabelaItens(it)}</td></tr>` : ""}`;
  }

  function tabelaItens(it) {
    const f = it.campos;
    return `<table class="itens"><thead><tr><th>Item da fatura</th><th class="n">Qtd</th><th class="n">Tarifa c/ tributos</th><th class="n">Valor</th></tr></thead>
      <tbody>${(f.itens || []).map(x => `<tr><td>${esc(x.desc)}</td><td class="n">${fmt.num(x.qtd)} ${esc(x.unidade)}</td><td class="n">${fmt.num(x.tarifa, 6)}</td><td class="n ${x.valor < 0 ? "pos" : ""}">${fmt.brl(x.valor)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td colspan="3">Total da fatura${Math.abs(f.somaItens - f.total) > 0.05 ? ` <span class="badge bad">itens somam ${fmt.brl(f.somaItens)}</span>` : ""}</td><td class="n">${fmt.brl(f.total)}</td></tr></tfoot></table>
      <p class="muted" style="font-size:12px;margin:4px 0">${[f.titular, f.documento, f.classe, f.bandeiras && `Bandeiras: ${f.bandeiras}`, f.saldoCreditosKwh != null && `Saldo de créditos: ${fmt.kwh(f.saldoCreditosKwh)}`, f.geradoraConces && `Geradora: UC ${f.geradoraConces}`, f.vencimento && `Vence ${fmt.data(f.vencimento)}`].filter(Boolean).map(esc).join(" · ")}</p>
      ${(it.avisos || []).length || it.alertaGeradora ? `<div class="note warn">${[...(it.avisos || []), it.alertaGeradora].filter(Boolean).map(esc).join("<br>")}</div>` : ""}`;
  }

  function formUcNova(it, i) {
    const n = it.novaUc || {};
    const D = db();
    const cliOpts = [["", n.novoCliente && n.novoCliente.nome ? `Novo cliente: ${n.novoCliente.nome}` : "Novo cliente"], ...D.clientes.map(c => [c.id, c.nome])];
    const usOpts = D.usinas.map(u => [u.id, u.nome]);
    return `<tr class="ucnova" data-form="${i}"><td></td><td colspan="8">
      <div class="inline" style="gap:14px;margin-bottom:2px">
        <label class="inline"><input type="radio" name="modo${i}" value="cliente" ${it.modoUc !== "geradora" ? "checked" : ""} data-modo> UC de cliente (recebe créditos)</label>
        <label class="inline"><input type="radio" name="modo${i}" value="geradora" ${it.modoUc === "geradora" ? "checked" : ""} data-modo> UC geradora de uma usina</label>
      </div>
      <div class="mini-form">
        ${it.modoUc === "geradora" ? `<label class="f">Usina<select data-k="usina_geradora_id">${P3.opts(usOpts, n.usina_geradora_id, "Escolha…")}</select></label>` : `
        <label class="f">Cliente<select data-k="cliente_id">${P3.opts(cliOpts, n.cliente_id || "")}</select></label>
        ${!n.cliente_id ? `<label class="f">Nome do novo cliente<input data-k="novoNome" value="${esc((n.novoCliente || {}).nome || "")}"></label>` : ""}
        <label class="f">Recebe créditos da usina<select data-k="usina_id">${P3.opts(usOpts, n.usina_id, "Escolha…")}</select>${it.campos.geradoraConces ? `<small>A fatura diz: geradora UC ${esc(it.campos.geradoraConces)}</small>` : ""}</label>
        <label class="f">% dos créditos desta usina<input data-k="percentual" inputmode="decimal" value="${esc(N.campo(n.percentual))}"></label>`}
        <label class="f">Apelido da UC<input data-k="descricao" value="${esc(n.descricao || "")}"></label>
      </div></td></tr>`;
  }

  function desenharFila() {
    const el = $("#review");
    if (!el) return;
    const fila = ui.fila;
    const prog = $("#prog");
    const lidos = fila.filter(i => i.status !== "lendo").length;
    if (prog) { prog.hidden = !fila.length || lidos === fila.length; $("i", prog).style.width = `${fila.length ? lidos / fila.length * 100 : 0}%`; }
    if (!fila.length) { el.innerHTML = ""; return; }
    const sel = fila.filter(i => i.incluir && lancavel(i));
    const faturas = fila.filter(i => i.ok && i.tipo === "fatura");
    const demos = fila.filter(i => i.tipo === "demonstrativo");
    const erros = fila.filter(i => i.status === "erro");
    el.innerHTML = `
      <div class="section-head"><div><h2>Conferência · ${fila.length} arquivo(s)</h2>
        <p>${lidos < fila.length ? `Lendo ${lidos + 1} de ${fila.length}…` : `${faturas.length} fatura(s), ${demos.length} demonstrativo(s)${erros.length ? `, ${erros.length} sem leitura` : ""}. Desmarque o que não quiser lançar.`}</p></div>
        <div class="actions"><button class="btn ghost" id="limpar">Limpar lista</button><button class="btn primary" id="lancar" ${sel.length && lidos === fila.length ? "" : "disabled"}>Lançar ${sel.length} selecionado(s)</button></div></div>
      ${faturas.length || fila.some(i => i.status === "lendo") ? `<div class="table-wrap"><table class="review"><thead><tr><th></th><th>Situação</th><th>UC</th><th>Cliente · usina</th><th>Referência</th><th class="n">Consumo</th><th class="n">Copel</th><th class="n">Créditos da usina</th><th></th></tr></thead>
        <tbody>${fila.map((it, i) => it.tipo === "fatura" ? linhaFatura(it, i) : it.status === "lendo" ? `<tr><td></td><td>${badge("Lendo…")}</td><td colspan="7" class="muted">${esc(it.nome)}</td></tr>` : "").join("")}</tbody></table></div>` : ""}
      ${demos.length ? `<div class="section"><h2 style="font-size:15px">Demonstrativos de créditos (SCEE)</h2><div class="table-wrap"><table><thead><tr><th></th><th>Arquivo</th><th>UCs no demonstrativo</th></tr></thead><tbody>
        ${fila.map((it, i) => it.tipo !== "demonstrativo" ? "" : `<tr data-i="${i}"><td><input type="checkbox" data-inc ${it.incluir ? "checked" : ""} ${it.status === "lancada" ? "disabled" : ""}></td><td>${esc(it.nome)} ${it.status === "lancada" ? badge("Lançado", "ok") : it.status === "falhou" ? `${badge("Falhou", "bad")}<small class="neg">${esc(it.erro)}</small>` : ""}${(it.avisos || []).length ? `<div class="note warn" style="margin-top:6px;font-size:12.5px">${it.avisos.map(esc).join("<br>")}</div>` : ""}</td>
          <td>${(it.demonstrativoUcs || []).map(u => `<div>${badge(u.papel === "geradora" ? "Geradora" : "Beneficiária", u.papel === "geradora" ? "info" : "")} ${u.uc_id ? ver.uc(u.uc_id, fmt.uc(u.uc || u.ucConces)) : esc(fmt.uc(u.uc || u.ucConces))} · ${esc(u.nome)} ${u.usinaNome ? `→ <b>${ver.usina(u.usina_id, u.usinaNome)}</b>` : u.uc_id ? "" : `<span class="muted">(UC não cadastrada)</span>`} <span class="muted">· ${u.meses} meses</span></div>`).join("")}</td></tr>`).join("")}
        </tbody></table></div><p class="muted" style="font-size:12.5px">O demonstrativo guarda a geração da usina (energia injetada) e os créditos usados por UC, para conferir com as faturas.</p></div>` : ""}
      ${erros.length ? `<div class="section"><div class="note bad">${erros.map(i => `<b>${esc(i.nome)}</b>: ${esc(i.erro)}`).join("<br>")}</div></div>` : ""}`;

    $("#limpar").onclick = () => { ui.fila = ui.fila.filter(i => i.status === "lendo"); desenharFila(); };
    $("#lancar").onclick = lancar;
    $$("tr[data-i]", el).forEach(tr => {
      const it = ui.fila[Number(tr.dataset.i)];
      const cb = $("[data-inc]", tr); if (cb) cb.onchange = () => { it.incluir = cb.checked; desenharFila(); };
      const bi = $("[data-itens]", tr); if (bi) bi.onclick = () => { it.verItens = !it.verItens; desenharFila(); };
    });
    $$("tr[data-form]", el).forEach(tr => {
      const it = ui.fila[Number(tr.dataset.form)];
      $$("[data-modo]", tr).forEach(r => r.onchange = () => { it.modoUc = r.value; desenharFila(); });
      $$("[data-k]", tr).forEach(inp => inp.onchange = () => {
        const k = inp.dataset.k, v = inp.value;
        if (k === "novoNome") it.novaUc.novoCliente = { ...(it.novaUc.novoCliente || {}), nome: v };
        else it.novaUc[k] = v;
        if (k === "cliente_id") desenharFila();
      });
    });
  }

  // Procura de novo a UC e a fatura na base (depois de um lançamento, o que era novo pode já existir).
  function recasar(it) {
    const D = db(), c = it.campos, nums = [c.uc, c.ucConces].filter(Boolean);
    const uc = D.ucs.find(u => (it.uc_id ? u.id === it.uc_id : nums.includes(u.numero) || nums.includes(u.numero_conces)));
    if (!uc) return;
    // A UC foi criada, mas a ligação com a usina falhou: continua como UC nova, para a próxima tentativa ligar a usina escolhida.
    if (it.status === "falhou" && situacao(it) === "uc-nova" && it.novaUc.usina_id && !uc.usina_geradora_id && !P3.usinasDaUc(uc.id).length) return;
    const muda = s => { if (it.status === "falhou") it.antes = s; else it.status = s; };
    it.uc_id = uc.id; it.cliente = D.by.clientes.get(uc.cliente_id) || null; it.geradoraDe = D.by.usinas.get(uc.usina_geradora_id) || null; it.ucDescricao = uc.descricao || uc.endereco || "";
    it.usinas = P3.usinasDaUc(uc.id).map(v => ({ id: v.usina_id, nome: nomeUsina(v.usina_id), percentual: v.percentual })); it.competencia = M.addMonths(c.referencia, uc.defasagem || 0);
    if (situacao(it) === "uc-nova") muda(it.usinas.length || it.geradoraDe ? "ok" : "sem-usina");
    const dup = D.faturas.find(f => f.uc_id === uc.id && f.referencia === c.referencia);
    if (dup && situacao(it) !== "substituir") {
      it.duplicada = dup; it.incluir = false; // só substitui se a pessoa marcar
      if (Math.abs(Number(dup.total) - c.total) < 0.005 && dup.origem === "pdf") { it.status = "repetida"; it.fatura_id = dup.id; } else muda("substituir");
    }
  }

  async function lancar() {
    const sel = ui.fila.filter(i => i.incluir && lancavel(i));
    for (const it of sel) {
      if (situacao(it) !== "uc-nova") continue;
      const n = it.novaUc;
      if (it.modoUc === "geradora" ? !n.usina_geradora_id : (!n.cliente_id && !(n.novoCliente && n.novoCliente.nome))) return toast(`Complete o cadastro da UC ${fmt.uc(it.campos.uc || it.campos.ucConces)} (cliente/usina) antes de lançar.`, "bad");
      const pct = N.medida(n.percentual);
      if (it.modoUc !== "geradora" && n.usina_id && !(pct > 0 && pct <= 100)) return toast(`UC ${fmt.uc(it.campos.uc || it.campos.ucConces)}: o % dos créditos vai de 1 a 100.`, "bad");
    }
    const itens = sel.map(it => ({
      sha: it.sha, tipo: it.tipo, campos: it.campos, avisos: it.avisos, uc_id: it.uc_id || null,
      substituir: situacao(it) === "substituir",
      novaUc: situacao(it) === "uc-nova" ? (it.modoUc === "geradora" ? { ...it.novaUc, percentual: 100, cliente_id: null, usina_id: null } : { ...it.novaUc, percentual: N.medida(it.novaUc.percentual) || 100, usina_geradora_id: null, cliente_id: it.novaUc.cliente_id || null }) : null
    }));
    const btn = $("#lancar"); btn.disabled = true; btn.textContent = "Lançando…";
    try {
      const r = await api("lancar", { method: "POST", body: { itens } });
      let ok = 0, falhas = 0;
      for (const res of r.resultados) {
        const it = ui.fila.find(i => i.sha === res.sha);
        if (!it) continue;
        // O erro do lançamento fica só na tela: em "avisos" ele seria gravado na fatura quando ela entrasse.
        if (res.ok) { it.status = "lancada"; it.incluir = false; it.erro = ""; it.fatura_id = res.fatura_id; it.uc_id = res.uc_id || it.uc_id; ok++; } else { it.antes = situacao(it); it.status = "falhou"; it.erro = res.erro; falhas++; }
      }
      toast(`${ok} lançado(s)${falhas ? `, ${falhas} com problema` : ""}.`, falhas ? "bad" : "ok");
      await P3.load();
      // Depois de cadastrar UCs novas, as outras faturas da mesma UC na leva passam a reconhecer a UC.
      ui.fila.filter(i => i.ok && i.tipo === "fatura" && ["uc-nova", "falhou"].includes(i.status)).forEach(recasar);
    } catch (e) { toast(e.message, "bad"); }
    desenharFila();
  }

  // ───────── Lista de faturas ─────────
  const enderecoLista = () => (ui.filtroComp === null && !ui.filtroAlvo ? "#/faturas/lista" : `#/faturas/lista/${encodeURIComponent(ui.filtroComp ?? (P3.competencias().pop() || ""))}${ui.filtroAlvo ? `/${encodeURIComponent(ui.filtroAlvo)}` : ""}`);
  // UCs do que foi escolhido no filtro: o cliente, a usina (quem recebe dela e a geradora) ou uma UC só.
  function ucsDoFiltro(D, id) {
    if (D.by.ucs.has(id)) return new Set([id]);
    if (D.by.usinas.has(id)) return new Set([...D.vinculos.filter(v => v.usina_id === id).map(v => v.uc_id), ...D.ucs.filter(u => u.usina_geradora_id === id).map(u => u.id)]);
    return new Set(D.ucs.filter(u => u.cliente_id === id).map(u => u.id));
  }
  const donoDaUc = uc => (uc.usina_geradora_id ? `Geradora · ${nomeUsina(uc.usina_geradora_id)}` : nomeCliente(uc.cliente_id));
  function lista(el) {
    const D = db();
    const comps = P3.competencias().slice().reverse();
    if (ui.filtroComp === null) ui.filtroComp = comps[0] || "";
    if (ui.filtroAlvo && ![D.by.ucs, D.by.usinas, D.by.clientes].some(m => m.has(ui.filtroAlvo))) ui.filtroAlvo = "";
    const ids = ui.filtroAlvo ? ucsDoFiltro(D, ui.filtroAlvo) : null, quem = f => donoDaUc(D.by.ucs.get(f.uc_id) || {});
    const fs = D.faturas.filter(f => (!ui.filtroComp || f.competencia === ui.filtroComp) && (!ids || ids.has(f.uc_id)))
      .sort((a, b) => String(b.competencia).localeCompare(String(a.competencia)) || quem(a).localeCompare(quem(b)));
    if (ui.filtroComp && !comps.includes(ui.filtroComp)) comps.unshift(ui.filtroComp);
    const grupo = (rotulo, l) => `<optgroup label="${rotulo}">${opts(l, ui.filtroAlvo)}</optgroup>`;
    const T = k => fs.reduce((s, f) => s + (Number(f[k]) || 0), 0);
    el.innerHTML = `
      <div class="inline" style="margin-bottom:12px">
        <label class="f">Competência<select id="fComp">${opts([["", "Todas"], ...comps.map(c => [c, fmt.mesLongo(c)])], ui.filtroComp)}</select></label>
        <label class="f">Cliente, usina ou UC<select id="fAlvo"><option value="">Todos</option>${grupo("Clientes", D.clientes.map(c => [c.id, c.nome]))}${grupo("Usinas", D.usinas.map(u => [u.id, u.nome]))}${grupo("UCs", D.ucs.map(u => [u.id, `${ucNum(u)} · ${u.descricao || donoDaUc(u)}`]))}</select></label>${ui.filtroAlvo || !ui.filtroComp ? `<button class="btn ghost sm" id="fLimpar" style="align-self:flex-end">Limpar filtros</button>` : ""}
      </div>
      ${fs.length ? `<div class="table-wrap"><table><thead><tr><th>UC</th><th>Cliente</th><th>Ref. → comp.</th><th class="n">Consumo</th><th class="n">Compensado</th><th class="n">Copel (com usina)</th><th class="n">Créditos</th><th class="n">Sem usina</th><th>Origem</th><th></th></tr></thead>
        <tbody>${fs.map(f => { const uc = D.by.ucs.get(f.uc_id) || {}; return `<tr class="clickable" data-fat="${esc(f.id)}">
          <td><b class="mono">${ver.uc(uc.id)}</b><small>${esc(uc.descricao || "")}</small></td>
          <td>${uc.usina_geradora_id ? ver.usina(uc.usina_geradora_id, donoDaUc(uc)) : `${ver.cliente(uc.cliente_id)}<small>${P3.usinasDaUc(uc.id).map(v => ver.usina(v.usina_id)).join(", ")}</small>`}</td>
          <td>${esc(fmt.mes(f.referencia))}${f.competencia !== f.referencia ? ` → ${lk(rota("fechar", f.competencia), fmt.mes(f.competencia), "Abrir o fechamento do mês")}` : ""}<small>vence ${fmt.data(f.vencimento)}</small></td>
          <td class="n">${fmt.kwh(f.consumo_kwh)}</td><td class="n">${fmt.kwh(f.compensado_kwh)}</td>
          <td class="n">${fmt.brl(f.total)}</td><td class="n pos">${fmt.brl(f.valor_creditos)}</td><td class="n">${fmt.brl(Number(f.total) + Number(f.valor_creditos))}</td>
          <td>${f.origem === "pdf" ? badge("PDF", "ok") : badge(f.origem === "p3-importado" ? "P3 antiga" : "Manual", "warn")}${(f.avisos || []).length ? ` <span class="badge warn" title="${esc(f.avisos.join("\n"))}">${f.avisos.length} aviso(s)</span>` : ""}</td>
          <td class="right" style="white-space:nowrap">${f.documento_id ? `<a class="btn ghost sm" href="/api/documento/${encodeURIComponent(f.documento_id)}" target="_blank" rel="noopener">PDF</a>` : ""}<button class="btn ghost sm" data-ed="${esc(f.id)}">Editar</button></td></tr>`; }).join("")}</tbody>
        <tfoot><tr><td colspan="3">${fs.length} fatura(s)</td><td class="n">${fmt.kwh(T("consumo_kwh"))}</td><td class="n">${fmt.kwh(T("compensado_kwh"))}</td><td class="n">${fmt.brl(T("total"))}</td><td class="n">${fmt.brl(T("valor_creditos"))}</td><td class="n">${fmt.brl(T("total") + T("valor_creditos"))}</td><td colspan="2"></td></tr></tfoot></table></div>`
        : `<div class="empty">Nenhuma fatura ${ui.filtroComp ? `em ${esc(fmt.mesLongo(ui.filtroComp))}` : "lançada"}${ui.filtroAlvo ? " com este filtro" : ""}. Suba os PDFs na aba "Subir PDFs".</div>`}`;
    const filtrar = () => P3.go(enderecoLista()); // o filtro fica no endereço: voltar e recarregar mantêm
    $("#fComp").onchange = e => { ui.filtroComp = e.target.value; filtrar(); };
    $("#fAlvo").onchange = e => { ui.filtroAlvo = e.target.value; filtrar(); };
    if ($("#fLimpar")) $("#fLimpar").onclick = () => { ui.filtroComp = null; ui.filtroAlvo = ""; filtrar(); };
    $$("tr[data-fat]", el).forEach(tr => tr.onclick = e => { if (!e.target.closest("a,button") && !String(window.getSelection() || "").trim()) editarFatura(D.faturas.find(f => f.id === tr.dataset.fat)); });
    $$("[data-ed]", el).forEach(b => b.onclick = () => editarFatura(D.faturas.find(f => f.id === b.dataset.ed)));
  }

  // Sem fatura (null) = lançar à mão; undefined = quem chamou não achou a fatura.
  async function editarFatura(f) {
    if (f === undefined) return toast("Fatura não encontrada: ela pode ter sido excluída.", "bad");
    const D = db(), ucDaFat = f && D.by.ucs.get(f.uc_id);
    const atalhos = ucDaFat ? [ver.uc(ucDaFat.id, `UC ${ucNum(ucDaFat)}`), ucDaFat.cliente_id && ver.cliente(ucDaFat.cliente_id), ucDaFat.usina_geradora_id && ver.usina(ucDaFat.usina_geradora_id), ...P3.usinasDaUc(ucDaFat.id).map(v => ver.usina(v.usina_id)), lk(rota("fechar", f.competencia), `Fechamento de ${fmt.mes(f.competencia)}`), f.documento_id && `<a class="lk" href="/api/documento/${encodeURIComponent(f.documento_id)}" target="_blank" rel="noopener">PDF</a>`].filter(Boolean) : [];
    const ucOpts = D.ucs.map(u => [u.id, `${ucNum(u)} · ${u.usina_geradora_id ? "Geradora " + nomeUsina(u.usina_geradora_id) : nomeCliente(u.cliente_id)}${u.descricao ? " · " + u.descricao : ""}`]);
    const v = f || { referencia: P3.mesPadrao(), total: "", valor_creditos: 0, consumo_kwh: 0, compensado_kwh: 0 };
    const html = `${atalhos.length ? `<p class="sub" style="margin:0 0 12px">Ir para: ${atalhos.join(" · ")}</p>` : ""}${f && (f.avisos || []).length ? `<div class="note warn" style="margin-bottom:12px">${f.avisos.map(esc).join("<br>")}</div>` : ""}${f && f.origem === "pdf" ? `<div class="note warn" style="margin-bottom:12px">Esta fatura veio do PDF. Só altere se a leitura estiver errada — a mudança fica na auditoria com o valor anterior.</div>` : ""}
      <div class="grid-form">
        <label class="f wide">UC<select name="uc_id">${opts(ucOpts, v.uc_id, "Escolha a UC…")}</select></label>
        <label class="f">Mês de referência<input type="month" name="referencia" value="${esc(v.referencia)}" required></label>
        <label class="f">Vencimento<input type="date" name="vencimento" value="${esc(v.vencimento || "")}"></label>
        <label class="f">Total da fatura (R$)<input name="total" data-num="dinheiro" inputmode="decimal" value="${esc(N.campo(v.total))}"></label>
        <label class="f">Créditos da usina (R$)<input name="valor_creditos" data-num="dinheiro" inputmode="decimal" value="${esc(N.campo(v.valor_creditos))}"><small>soma das linhas "Energia injetada", em valor positivo</small></label>
        <label class="f">Consumo (kWh)<input name="consumo_kwh" data-num="dinheiro" inputmode="decimal" value="${esc(N.campo(v.consumo_kwh))}"></label>
        <label class="f">Compensado (kWh)<input name="compensado_kwh" data-num="dinheiro" inputmode="decimal" value="${esc(N.campo(v.compensado_kwh))}"></label>
        <label class="f">Carregador EV no medidor (kWh)<input name="kwh_carregador" data-num="dinheiro" inputmode="decimal" value="${esc(N.campo(v.kwh_carregador))}" placeholder="vazio = sem carregador"><small>recargas da Uby no período de leitura; separa posto e carregador no extrato · <a href="#" id="fatCarUby">buscar na Uby</a> <span id="fatCarMsg"></span></small></label>
        <label class="f wide">Observação<textarea name="obs">${esc(v.obs || "")}</textarea></label>
      </div>
      ${f ? `<hr class="sep"><button class="btn danger sm" id="excluirFat">Excluir esta fatura</button>` : ""}`;
    const p = modal(f ? "Editar fatura" : "Lançar fatura à mão", html, {
      onSave: async bg => {
        const d = formData(bg);
        if (f) await P3.save("faturas", d, f.id); else await P3.save("faturas", d);
        toast("Fatura salva.", "ok");
      }
    });
    // kWh do carregador: lê na Uby as recargas do período de leitura desta fatura (mesma UC).
    const car = $("#fatCarUby");
    if (car) car.onclick = async e => {
      e.preventDefault();
      const bg = car.closest(".modal-bg") || document, msg = $("#fatCarMsg", bg), inp = $("[name=kwh_carregador]", bg);
      const uc = D.by.ucs.get($("[name=uc_id]", bg).value);
      if (!uc || !uc.numero) { msg.textContent = "Escolha a UC."; return; }
      if (!f || !f.leitura_atual) { msg.textContent = "Esta fatura não tem a data da leitura; preencha o kWh à mão."; return; }
      msg.textContent = "Lendo na Uby…";
      try {
        const r = await api("ponte-uby-creditos", { method: "POST", body: { uc: uc.numero } });
        if (!r.ativa) throw new Error(r.erro || "Leitura da Uby desligada.");
        const x = (r.meses || []).find(y => y.leitura_fim === f.leitura_atual || (y.leitura_inicio && y.leitura_inicio === f.leitura_anterior));
        if (!x) { msg.textContent = `A Uby não tem esta fatura (leitura até ${fmt.data(f.leitura_atual)}) com recargas.`; return; }
        inp.value = N.campo(x.kwh); inp.dispatchEvent(new Event("input", { bubbles: true })); msg.textContent = `Uby: ${fmt.kwh(x.kwh)} de ${fmt.data(x.leitura_inicio)} a ${fmt.data(x.leitura_fim)}.`;
      } catch (err) { msg.textContent = err.message; }
    };
    const ex = $("#excluirFat");
    if (ex) ex.onclick = async e => {
      if (!await confirmar("Excluir fatura", "A fatura sai dos cálculos. O registro completo fica guardado na auditoria e o PDF continua arquivado.", "Excluir")) return;
      try { await P3.del("faturas", f.id); toast("Fatura excluída.", "ok"); $("footer [data-x]", e.target.closest(".modal-bg")).click(); await P3.refresh(); } catch (err) { toast(err.message, "bad"); }
    };
    if (await p) await P3.refresh();
  }

  // ───────── Cobertura: UC × mês ─────────
  function cobertura(el) {
    const D = db();
    const fim = [P3.mesAtual(), ...P3.competencias()].sort().pop();
    const meses = P3.ultimosMeses(M.addMonths(fim, 0), 9);
    const tem = new Map(D.faturas.map(f => [`${f.uc_id}|${f.competencia}`, f]));
    const grupos = D.usinas.map(u => ({ u, ucs: D.vinculos.filter(v => v.usina_id === u.id).map(v => D.by.ucs.get(v.uc_id)).filter(Boolean), ger: D.ucs.filter(x => x.usina_geradora_id === u.id) }));
    const semUsina = D.ucs.filter(u => !u.usina_geradora_id && !D.vinculos.some(v => v.uc_id === u.id));
    const ativa = (u, m) => m < P3.mesAtual() && u.inicio_operacao && m >= u.inicio_operacao && (!u.fim_operacao || m <= u.fim_operacao);
    const cel = (uc, m, esperado) => {
      const f = tem.get(`${uc.id}|${m}`);
      if (f) return `<td class="c has"><a href="${esc(rota("faturas", f.id))}" style="display:block;color:inherit;text-decoration:none" title="${esc(fmt.brl(f.total))}: abrir a fatura" aria-label="${esc(fmt.mesLongo(m))}: lançada, abrir a fatura">✓</a></td>`;
      return esperado && uc.ativa !== 0 ? `<td class="c miss"><a href="#/faturas/subir" style="display:block;color:inherit;text-decoration:none" title="Falta a fatura: subir o PDF" aria-label="${esc(fmt.mesLongo(m))}: falta a fatura, subir o PDF">✕</a></td>` : `<td class="c na">·</td>`;
    };
    el.innerHTML = `<p class="muted" style="margin-top:0">✓ fatura lançada · <span class="neg">✕</span> falta (usina em operação no mês; o mês atual ainda não conta) · clique no ✓ para abrir a fatura e no ✕ para subir o PDF · competência = mês em que a fatura entra no cálculo.</p>
      <div class="table-wrap"><table class="cov"><thead><tr><th>UC</th>${meses.map(m => `<th class="c">${esc(fmt.mes(m))}</th>`).join("")}</tr></thead><tbody>
      ${grupos.map(g => `<tr class="grp"><td colspan="${meses.length + 1}">${ver.usina(g.u.id)} <span class="muted">· ${ver.dono(g.u.dono_id)}</span></td></tr>
        ${g.ger.map(uc => `<tr><td>${ver.uc(uc.id)}<small>UC geradora${uc.ativa === 0 ? " · inativa" : ""}</small></td>${meses.map(m => cel(uc, m, ativa(g.u, m) && g.u.geradora_paga_por !== "p3")).join("")}</tr>`).join("")}
        ${g.ucs.map(uc => `<tr><td>${ver.uc(uc.id)}<small>${ver.cliente(uc.cliente_id)}${uc.descricao ? " · " + esc(uc.descricao) : ""}${uc.ativa === 0 ? " · inativa" : ""}</small></td>${meses.map(m => cel(uc, m, ativa(g.u, m))).join("")}</tr>`).join("")}`).join("")}
      ${semUsina.length ? `<tr class="grp"><td colspan="${meses.length + 1}">UCs sem usina vinculada</td></tr>${semUsina.map(uc => `<tr><td>${ver.uc(uc.id)}<small>${ver.cliente(uc.cliente_id)}</small></td>${meses.map(m => cel(uc, m, false)).join("")}</tr>`).join("")}` : ""}
      </tbody></table></div>`;
  }

  P3.register("faturas", { render });
  P3.editarFatura = editarFatura;
})();

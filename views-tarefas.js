// Tarefas da P3: o que está em aberto, com prazo, responsável e categoria. Mesmo jeito da visão do Financeiro:
// números do momento, calendário dos próximos 30 dias, quem está com o quê e a lista (atrasadas primeiro).
// Cada tarefa com prazo tem o link para criar o evento no Google Agenda já preenchido.
(function () {
  "use strict";
  const { api, fmt, esc, $, $$, kpi, badge, opts, modal, confirmar, formData, toast, hoje, rota, lk } = window.P3;
  const A = () => window.P3_AGENDA_DADOS; // contas puras, as mesmas da Agenda e do Cérebro (agenda.js)
  const ui = { aba: "boards", resp: "", cat: "", situacao: "abertas", quando: "", busca: "", semanas: 0, board: "", boardResp: "" };
  const RESPONSAVEIS = ["Eduardo", "Rafael", "Alan"];
  // Quem está usando: a tarefa nova já nasce no nome da pessoa. Sem nome conhecido, fica Eduardo.
  const eu = () => { const n = String(window.P3_USUARIO || "").trim().split(/[\s@.]+/)[0].toLowerCase(); return RESPONSAVEIS.find(r => r.toLowerCase() === n) || "Eduardo"; };
  const curto = (x, max) => (x.length > max ? `${x.slice(0, max).trimEnd()}…` : x); // na lista; o texto inteiro está na janela da tarefa
  const conta = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  // Cada categoria é um board, com cor e ícone próprios para bater o olho e saber o que é o quê.
  const BOARDS = [
    { nome: "Vistoria", ic: "🔍", cor: "#2f7fc1", desc: "Visitas técnicas, inspeções e laudos" },
    { nome: "Obras", ic: "🏗️", cor: "#d9771f", desc: "Instalação e montagem de usinas" },
    { nome: "Manutenção", ic: "🔧", cor: "#c2413a", desc: "Corretivas, preventivas e limpeza" },
    { nome: "Usinas", ic: "☀️", cor: "#b89b12", desc: "Operação e monitoramento" },
    { nome: "Comercial", ic: "🤝", cor: "#7a4fc0", desc: "Propostas, clientes e visitas" },
    { nome: "Financeiro", ic: "💰", cor: "#2c8a50", desc: "Pagamentos, custos e acertos" },
    { nome: "Fechamento", ic: "📆", cor: "#a0522d", desc: "Todo mês: relatórios, NFs e boletos de cada cliente" },
    { nome: "NFs e cobranças", ic: "🧾", cor: "#178a8a", desc: "Notas fiscais e boletos" },
    { nome: "Investidores", ic: "📈", cor: "#4b5fc4", desc: "Donos e investidores" },
    { nome: "Outros", ic: "📌", cor: "#6c7a71", desc: "O que não se encaixa nos outros" }
  ];
  const SEM_BOARD = { nome: "", ic: "❔", cor: "#8b998f", desc: "Tarefas sem categoria" };
  const boardDe = nome => BOARDS.find(b => b.nome === nome) || (nome ? { nome, ic: "📌", cor: "#6c7a71", desc: "" } : SEM_BOARD);
  const CATEGORIAS = BOARDS.map(b => b.nome);
  const chipCat = c => c ? `<span class="tf-chip" style="--c:${boardDe(c).cor}">${boardDe(c).ic} ${esc(c)}</span>` : "";
  const PRIORIDADE = { alta: ["Alta", "bad"], media: ["Média", "warn"], baixa: ["Baixa", ""] };
  const SITUACAO = { aberta: ["Aberta", ""], andamento: ["Em andamento", "info"], entregue: ["Entregue (aguardando aceite)", "warn"], concluida: ["Concluída", "ok"] };
  const somaDias = (iso, n) => A().somaDias(iso, n);
  const aberta = t => t.status !== "concluida";
  const atrasada = t => A().tarefaAtrasada(t, hoje());
  const linkAgenda = t => A().linkGoogle(t);
  let tarefas = [], lidas = false;
  const todosResp = () => [...new Set([...RESPONSAVEIS, ...tarefas.map(t => t.responsavel).filter(Boolean)])];

  // De onde a tarefa saiu, com o caminho para lá.
  const NOME_ORIGEM = { obra: "Obra", proposta: "Proposta", laudo: "Relatório técnico" };
  function origemDe(t) {
    if (!t.origem_tipo || !t.origem_id) return "";
    if (t.origem_tipo === "fechamento") { const mes = A().mesDoFechamento(t, window.P3.db()); return mes ? lk(rota("fechar", mes), `Fechamento de ${fmt.mes(mes)}`, "Abrir o fechamento deste mês") : ""; }
    return NOME_ORIGEM[t.origem_tipo] ? window.P3.ver[t.origem_tipo](t.origem_id, NOME_ORIGEM[t.origem_tipo]) : "";
  }
  const cobrancaDe = t => (t.cobranca_id ? window.P3.ver.conta(t.cobranca_id, "Cobrança") : "");
  // Pedido da engenharia: quem pediu, o que foi respondido e o arquivo entregue.
  const linkEntrega = t => (/^https?:\/\//i.test(t.entrega_link || "") ? `<a class="lk" href="${esc(t.entrega_link)}" target="_blank" rel="noopener">Abrir o que foi entregue</a>` : esc(t.entrega_link || ""));
  function entregaDe(t, max) {
    const resp = String(t.resposta || ""), txt = max && resp.length > max ? `${resp.slice(0, max)}…` : resp;
    return [t.solicitante && `Pedido por ${esc(t.solicitante)}`, txt && `Entrega: ${esc(txt)}`, linkEntrega(t)].filter(Boolean);
  }

  // Concluir ou reabrir: o mesmo caminho para Tarefas, Agenda e Cérebro. Devolve a tarefa como ficou; erro sobe para quem chamou.
  async function concluir(id, feito) {
    const campos = { status: feito ? "concluida" : "aberta", concluida_em: feito ? hoje() : null };
    const r = await api(`tarefas/${encodeURIComponent(id)}`, { method: "PUT", body: campos });
    const i = tarefas.findIndex(t => t.id === id), nova = { ...(tarefas[i] || {}), ...campos, ...(r && r.id ? r : {}), id };
    if (i >= 0) tarefas[i] = nova;
    marcarMenu();
    toast(feito ? "Tarefa concluída." : "Tarefa reaberta.", "ok");
    return nova;
  }

  // ───────── Agenda do Google (endereço secreto iCal) ─────────
  // A função "agenda-google" devolve o .ics de cada agenda cadastrada; aqui ele vira a lista de compromissos,
  // com os eventos repetidos (diário, semanal com dias da semana, mensal, anual) expandidos na janela visível.
  // É o único leitor do Google: a Agenda do Cérebro usa o mesmo, só com as agendas de trabalho. O que nasceu aqui e já
  // aparece como tarefa não volta como compromisso.
  let agendasInfo = [], doGoogle = [], googleTarefas = [];
  const cacheGoogle = new Map();
  async function google({ trabalho = false, forcar = false } = {}) {
    const c = cacheGoogle.get(trabalho);
    if (!forcar && c && Date.now() - c.em < 5 * 60 * 1000) return c;
    const r = await api(trabalho ? "agenda-google?trabalho=1" : "agenda-google"), h = hoje();
    const agendas = ((r && r.agendas) || []).filter(a => !trabalho || a.trabalho !== false);
    const novo = { agendas, em: Date.now(), ocorrencias: window.P3_ICAL.expandir(agendas, somaDias(h, -60), somaDias(h, 180)).filter(e => !A().daPlataforma(e.descricao)) };
    cacheGoogle.set(trabalho, novo);
    return novo;
  }
  // Ponte que grava no Google: pergunta uma vez só por visita.
  let pontePedido = null;
  const ponte = () => pontePedido || (pontePedido = api("google-ponte").catch(e => { pontePedido = null; throw e; }));

  // Compromissos do Google para o calendário desta tela. Se falhar, ficam os que já estavam.
  let googleEm = 0;
  async function carregarAgenda(forcar) {
    if (!forcar && Date.now() - googleEm < 5 * 60 * 1000) return false;
    try { const g = await google({ forcar }); agendasInfo = g.agendas; doGoogle = g.ocorrencias; googleEm = Date.now(); }
    catch (e) { agendasInfo = [...agendasInfo.filter(a => !a.semLeitura), { nome: "Agenda do Google", erro: e.message, semLeitura: true }]; }
    // Google Tarefas não vem no endereço iCal: lê pela ponte, quando conectada.
    try {
      if ((await ponte()).conectado) {
        const r = await window.P3_GOOGLE.enviar({ acao: "listar", de: somaDias(hoje(), -60), ate: somaDias(hoje(), 180) });
        googleTarefas = (r.tarefas || []).filter(g => !A().daPlataforma(g.notas)).map(g => ({ gid: g.id, agenda: `Google Tarefas · ${g.lista}`, titulo: `○ ${g.titulo}`, dia: g.dia, hora: null, horaFim: null, ateDia: null, local: "", descricao: g.notas }));
      } else googleTarefas = [];
    } catch (e) { console.warn("Google Tarefas:", e.message); }
    return true;
  }
  // As tarefas que nasceram aqui saem da lista do Google na hora de desenhar, com a lista de tarefas já lida.
  function eventos() {
    const daqui = new Set(tarefas.map(t => t.google_id).filter(Boolean));
    return [...doGoogle, ...googleTarefas.filter(g => !daqui.has(g.gid))].sort((a, b) => (a.dia + (a.hora || "00:00")).localeCompare(b.dia + (b.hora || "00:00")));
  }
  const noDia = (e, d) => e.dia === d || (!e.hora && !!e.ateDia && e.dia <= d && d <= e.ateDia);

  // Só as tarefas: nada aqui espera o Google.
  async function carregar() { tarefas = await api("tarefas") || []; lidas = true; marcarMenu(); return tarefas; }
  // Para o Painel: { atrasadas, hoje, semana } a partir das tarefas já lidas (chame carregar() antes, se preciso).
  const resumo = () => A().resumoTarefas(tarefas, hoje());
  function marcarMenu() {
    const el = $("#tfAlert"); if (!el) return;
    const { atrasadas, hoje: deHoje } = resumo(), q = atrasadas.length + deHoje.length;
    el.hidden = !q; el.textContent = q;
  }
  const PESO = { alta: 0, media: 1, baixa: 2 };
  const ordem = (a, b) => (atrasada(b) - atrasada(a)) || String(a.prazo || "9999").localeCompare(String(b.prazo || "9999")) || ((PESO[a.prioridade] ?? 1) - (PESO[b.prioridade] ?? 1));

  async function render(main) {
    const ainda = window.P3.vez();
    main.innerHTML = `<div class="loading">Carregando as tarefas…</div>`;
    try { await carregar(); } catch (e) { if (ainda()) main.innerHTML = `<div class="note bad">Não consegui ler as tarefas: ${esc(e.message)}. <button type="button" class="btn sm" onclick="P3.refresh()">Tentar de novo</button></div>`; return; }
    if (!ainda()) return;
    desenhar(main);
    // #/tarefas/<id>: a janela da tarefa por cima da lista.
    const id = window.P3.idDoLink();
    if (id) { const t = tarefas.find(x => x.id === id); if (t) editar(main, t); else toast("Esta tarefa não existe mais.", "bad"); }
    // O Google vem depois e só mexe no que é dele.
    carregarAgenda().then(mudou => { if (mudou && ainda()) mostrarGoogle(main); }).catch(e => console.warn("Google:", e.message));
  }
  function mostrarGoogle(main) {
    const b = $("#tfAgendas", main), n = agendasInfo.filter(a => a.ics).length;
    if (b) b.textContent = `Agendas do Google${n ? ` · ${n}` : ""}`;
    if (ui.aba === "visao" && $("#tfAba", main)) visao($("#tfAba", main), main);
  }

  function desenhar(main) {
    const resp = todosResp(), rolagem = ($(".tf-quadro", main) || {}).scrollLeft || 0;
    main.innerHTML = `
      <div class="head"><div><p class="kicker">Rotina</p><h1>Tarefas</h1><p>O que está em aberto, com prazo e responsável. Cada tarefa com prazo vai para o Google Agenda com um toque.</p></div>
        <div class="actions"><button class="btn" id="tfFech">📆 Fechamento do mês</button><button class="btn" id="tfGravar">Gravar no Google</button><button class="btn" id="tfAgendas">Agendas do Google${agendasInfo.some(a => a.ics) ? ` · ${agendasInfo.filter(a => a.ics).length}` : ""}</button><a class="btn" href="https://calendar.google.com/calendar/r" target="_blank" rel="noopener">Abrir Google Agenda</a><button class="btn primary" id="tfNova">+ Nova tarefa</button></div></div>
      <form class="inline" id="tfRapida" style="margin-bottom:14px;align-items:flex-end;flex-wrap:wrap">
        <label class="f" style="flex:1 1 260px">Anotar rápido<input name="titulo" placeholder="Ex.: Ligar para a oficina sobre a manutenção" autocomplete="off"></label>
        <label class="f">Responsável<select name="responsavel">${opts(resp.map(r => [r, r]), eu())}</select></label>
        <label class="f">Prazo<input type="date" name="prazo"></label>
        <label class="f">Categoria<select name="categoria">${opts(CATEGORIAS.map(c => [c, c]), "", "—")}</select></label>
        <button class="btn" type="submit">Adicionar</button>
      </form>
      ${fechamentoGerado(mesFechamento()) ? "" : `<div class="note warn" style="margin-bottom:12px;display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span><b>Fechamento de ${esc(fmt.mesLongo(mesFechamento()))}</b>: as tarefas do mês (relatórios até o dia 5, NFs e boletos) ainda não foram criadas.</span><button type="button" class="btn sm primary" id="tfFechAviso">Criar agora</button></div>`}
      <div class="tabs">${[["boards", "Boards"], ["visao", "Visão geral"], ["lista", "Todas as tarefas"]].map(([k, l]) => `<button data-aba="${k}" class="${ui.aba === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <div id="tfAba"></div>`;
    $$(".tabs button", main).forEach(b => b.onclick = () => { ui.aba = b.dataset.aba; desenhar(main); });
    $("#tfNova", main).onclick = () => editar(main, { responsavel: eu(), prioridade: "media", status: "aberta" });
    $("#tfAgendas", main).onclick = () => agendas(main);
    $("#tfGravar", main).onclick = () => conectarGoogle();
    $("#tfFech", main).onclick = () => fechamentoDoMes(main, mesFechamento());
    if ($("#tfFechAviso", main)) $("#tfFechAviso", main).onclick = () => fechamentoDoMes(main, mesFechamento());
    $("#tfRapida", main).onsubmit = async e => {
      e.preventDefault();
      const f = formData(e.target);
      if (!f.titulo.trim()) return;
      try { await api("tarefas", { method: "POST", body: { ...f, prazo: f.prazo || null, categoria: f.categoria || null, status: "aberta", prioridade: "media" } }); toast("Tarefa anotada.", "ok"); await recarregar(main); }
      catch (err) { toast(err.message, "bad"); }
    };
    ({ boards, visao, lista }[ui.aba] || boards)($("#tfAba", main), main);
    if (rolagem && $(".tf-quadro", main)) $(".tf-quadro", main).scrollLeft = rolagem;
  }
  // Números e barras levam à lista já filtrada.
  function irLista(main, filtro) {
    Object.assign(ui, { aba: "lista", situacao: "abertas", resp: "", cat: "", quando: "", busca: "" }, filtro);
    desenhar(main);
    $("#tfAba", main).scrollIntoView({ block: "nearest" });
  }
  const seguir = (a, fn) => { if (a) a.onclick = e => { if (e.ctrlKey || e.metaKey) return; e.preventDefault(); fn(); }; };
  // O título da tarefa é um link (#/tarefas/<id>); dentro desta tela abre a janela na hora, sem recarregar a lista.
  function ligarTitulos(el, main, antes) {
    $$('a[href^="#/tarefas/"]', el).forEach(a => seguir(a, () => { const id = decodeURIComponent(a.getAttribute("href").slice(10)), t = tarefas.find(x => x.id === id); if (antes) antes(); if (t) editar(main, t); }));
  }
  // A edição também abre de fora (Agenda do Cérebro): sem a tela de Tarefas aberta, só relê a lista.
  async function recarregar(main) { await carregar(); if (main && main.isConnected && window.P3.state.route === "tarefas") desenhar(main); }

  // ───────── Boards (um por tipo de serviço) ─────────
  // Em cima, um bloco colorido por board com o que está em aberto. Escolhendo "Todos", cada board vira uma coluna
  // (arrastar um cartão de coluna troca a categoria). Escolhendo um board, ele abre em A fazer / Em andamento / Concluída
  // (arrastar troca a situação).
  const iniciais = n => String(n || "?").trim().split(/\s+/).map(p => p[0]).slice(0, 2).join("").toUpperCase();
  function cartao(t) {
    const b = boardDe(t.categoria), h = hoje();
    const prazo = t.prazo ? `<span class="tf-prazo ${atrasada(t) ? "atr" : t.prazo === h && aberta(t) ? "hj" : ""}">📅 ${atrasada(t) ? "atrasada · " : t.prazo === h && aberta(t) ? "hoje · " : ""}${fmt.data(t.prazo)}${t.hora ? ` ${esc(t.hora)}` : ""}</span>` : `<span class="tf-prazo sem">sem prazo</span>`;
    const prox = t.status === "aberta" ? ["andamento", "▶ Começar"] : (t.status === "andamento" || t.status === "entregue") ? ["concluida", t.status === "entregue" ? "✓ Aceitar entrega" : "✓ Concluir"] : null;
    const liga = [origemDe(t), cobrancaDe(t)].filter(Boolean).join(" · "), entrega = entregaDe(t, 120);
    return `<article class="tf-card ${t.status === "concluida" ? "feita" : ""} ${atrasada(t) ? "atrasada" : ""}" draggable="true" data-card="${esc(t.id)}" style="--c:${b.cor}" tabindex="0" aria-label="${esc(t.titulo)}">
      <div class="tf-card-top"><span class="tf-pri ${esc(t.prioridade || "media")}" title="Prioridade ${esc((PRIORIDADE[t.prioridade] || PRIORIDADE.media)[0])}"></span><b>${esc(t.titulo)}</b></div>
      ${t.cliente || t.descricao ? `<p>${esc([t.cliente, t.descricao].filter(Boolean).join(" · ").slice(0, 120))}</p>` : ""}
      ${entrega.length ? `<p>${entrega.join("<br>")}</p>` : ""}
      ${liga ? `<p>${liga}</p>` : ""}
      <div class="tf-card-pe">${prazo}${t.status === "andamento" && !ui.board ? `<span class="badge info">em andamento</span>` : ""}<span class="tf-av" title="${esc(t.responsavel || "Sem responsável")}">${esc(iniciais(t.responsavel))}</span></div>
      ${prox ? `<button type="button" class="tf-mover" data-mover="${esc(t.id)}" data-para="${prox[0]}">${prox[1]}</button>` : ""}
    </article>`;
  }
  function boards(el, main) {
    const h = hoje(), daResp = t => !ui.boardResp || t.responsavel === ui.boardResp;
    const abertas = tarefas.filter(t => aberta(t) && daResp(t));
    const extras = [...new Set(tarefas.map(t => t.categoria).filter(c => c && !CATEGORIAS.includes(c)))].map(boardDe);
    const todos = [...BOARDS, ...extras, ...(tarefas.some(t => !t.categoria) ? [SEM_BOARD] : [])];
    if (ui.board && !todos.some(b => b.nome === ui.board)) ui.board = "";
    const resp = todosResp();
    const tile = b => {
      const lst = abertas.filter(t => (t.categoria || "") === b.nome), atr = lst.filter(atrasada).length, and = lst.filter(t => t.status === "andamento").length;
      const on = ui.board === (b.nome || "__sem");
      return `<button type="button" class="tf-tile ${on ? "on" : ""} ${lst.length ? "" : "vazio"}" data-board="${esc(b.nome || "__sem")}" style="--c:${b.cor}" title="${esc(b.desc)}">
        <span class="tf-tile-ic">${b.ic}</span><span class="tf-tile-txt"><b>${esc(b.nome || "Sem categoria")}</b><small>${lst.length ? `${lst.length} em aberto${and ? ` · ${and} andando` : ""}` : "nada em aberto"}</small></span>
        ${atr ? `<em title="${conta(atr, "atrasada", "atrasadas")}">${atr}</em>` : ""}</button>`;
    };
    el.innerHTML = `
      <div class="tf-tiles">
        <button type="button" class="tf-tile todos ${ui.board === "" ? "on" : ""}" data-board="" style="--c:var(--brand-2)"><span class="tf-tile-ic">🗂️</span><span class="tf-tile-txt"><b>Todos</b><small>${abertas.length} em aberto</small></span>${abertas.filter(atrasada).length ? `<em>${abertas.filter(atrasada).length}</em>` : ""}</button>
        ${todos.map(tile).join("")}
      </div>
      <div class="inline" style="margin:4px 0 12px;justify-content:space-between">
        <div class="tf-pessoas">${["", ...resp].map(r => `<button type="button" data-bresp="${esc(r)}" class="${ui.boardResp === r ? "on" : ""}">${r ? `<span class="tf-av">${esc(iniciais(r))}</span>${esc(r)}` : "Todos"}</button>`).join("")}</div>
        <span class="muted" style="font-size:12px">Arraste os cartões para ${ui.board === "" ? "trocar de board" : "mudar a situação"}.</span>
      </div>
      <div id="tfQuadro"></div>`;
    const quadro = $("#tfQuadro", el);
    if (ui.board === "") {
      // Todas as colunas: os boards principais sempre aparecem; os outros só quando têm tarefa.
      const fixos = ["Vistoria", "Obras", "Manutenção"];
      const cols = todos.filter(b => fixos.includes(b.nome) || abertas.some(t => (t.categoria || "") === b.nome));
      quadro.innerHTML = `<div class="tf-quadro">${cols.map(b => {
        const lst = abertas.filter(t => (t.categoria || "") === b.nome).sort(ordem);
        return `<section class="tf-col" data-col-cat="${esc(b.nome || "__sem")}" style="--c:${b.cor}">
          <header><span>${b.ic}</span><div><b>${esc(b.nome || "Sem categoria")}</b><small>${lst.length} em aberto</small></div><button type="button" class="tf-add" data-novo-cat="${esc(b.nome)}" title="Nova tarefa em ${esc(b.nome || "sem categoria")}">+</button></header>
          <div class="tf-lista">${lst.map(cartao).join("") || `<div class="tf-vazio">Nada aqui.<br>Solte um cartão ou toque em +</div>`}</div></section>`;
      }).join("")}</div>`;
    } else {
      const nome = ui.board === "__sem" ? "" : ui.board, b = boardDe(nome);
      const doBoard = tarefas.filter(t => (t.categoria || "") === nome && daResp(t));
      const limite = somaDias(h, -30);
      const colunas = [["aberta", "A fazer", "📋"], ["andamento", "Em andamento", "⚙️"], ...(doBoard.some(t => t.status === "entregue") ? [["entregue", "Entregue · aguardando aceite", "📦"]] : []), ["concluida", "Concluída", "✅"]];
      const atr = doBoard.filter(atrasada).length, feitas = doBoard.filter(t => t.status === "concluida" && String(t.concluida_em || "") >= limite);
      quadro.innerHTML = `
        <div class="tf-board-head" style="--c:${b.cor}"><span class="tf-tile-ic">${b.ic}</span><div><h2>${esc(nome || "Sem categoria")}</h2><p>${esc(b.desc)}</p></div>
          <div class="tf-board-nums"><span><b>${doBoard.filter(aberta).length}</b>em aberto</span><span class="${atr ? "neg" : ""}"><b>${atr}</b>${atr === 1 ? "atrasada" : "atrasadas"}</span><span><b>${feitas.length}</b>${feitas.length === 1 ? "feita" : "feitas"} em 30 dias</span></div>
          <button type="button" class="btn primary" data-novo-cat="${esc(nome)}">+ Nova${nome ? ` · ${esc(nome)}` : ""}</button></div>
        <div class="tf-quadro tres">${colunas.map(([st, rot, ic]) => {
          const lst = (st === "concluida" ? feitas.sort((a, b) => String(b.concluida_em || "").localeCompare(String(a.concluida_em || ""))) : doBoard.filter(t => t.status === st).sort(ordem));
          return `<section class="tf-col st-${st}" data-col-st="${st}" style="--c:${b.cor}">
            <header><span>${ic}</span><div><b>${rot}</b><small>${lst.length}${st === "concluida" ? " nos últimos 30 dias" : ""}</small></div></header>
            <div class="tf-lista">${lst.map(cartao).join("") || `<div class="tf-vazio">${st === "concluida" ? "Nada concluído ainda." : "Vazio. Solte um cartão aqui."}</div>`}</div></section>`;
        }).join("")}</div>`;
    }
    $$("[data-board]", el).forEach(x => x.onclick = () => { ui.board = x.dataset.board; boards(el, main); });
    $$("[data-bresp]", el).forEach(x => x.onclick = () => { ui.boardResp = x.dataset.bresp; boards(el, main); });
    $$("[data-novo-cat]", el).forEach(x => x.onclick = () => editar(main, { categoria: x.dataset.novoCat || null, responsavel: ui.boardResp || eu(), prioridade: "media", status: "aberta" }));
    const salvar = async (id, campos, msg) => {
      try { await api(`tarefas/${encodeURIComponent(id)}`, { method: "PUT", body: campos }); toast(msg, "ok"); await recarregar(main); }
      catch (e) { toast(e.message, "bad"); }
    };
    const mudarSituacao = async (id, st) => {
      const antes = (tarefas.find(t => t.id === id) || {}).status;
      if (st === "andamento" || st === "entregue" || (st === "aberta" && antes !== "concluida"))
        return salvar(id, { status: st, concluida_em: null }, { andamento: "Tarefa em andamento.", entregue: "Tarefa entregue, aguardando aceite.", aberta: "Tarefa voltou para A fazer." }[st]);
      try { await concluir(id, st === "concluida"); await recarregar(main); } catch (e) { toast(e.message, "bad"); }
    };
    $$("[data-card]", el).forEach(c => {
      const t = tarefas.find(x => x.id === c.dataset.card);
      c.onclick = e => { if (!e.target.closest("a, button")) editar(main, t); };
      c.onkeydown = e => { if (e.target === c && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); editar(main, t); } };
      c.ondragstart = e => { e.dataTransfer.setData("text/plain", t.id); e.dataTransfer.effectAllowed = "move"; c.classList.add("arrastando"); };
      c.ondragend = () => c.classList.remove("arrastando");
    });
    $$("[data-mover]", el).forEach(x => x.onclick = () => mudarSituacao(x.dataset.mover, x.dataset.para));
    $$(".tf-col", el).forEach(col => {
      col.ondragover = e => { e.preventDefault(); col.classList.add("alvo"); };
      col.ondragleave = e => { if (!col.contains(e.relatedTarget)) col.classList.remove("alvo"); };
      col.ondrop = e => {
        e.preventDefault(); col.classList.remove("alvo");
        const t = tarefas.find(x => x.id === e.dataTransfer.getData("text/plain")); if (!t) return;
        if (col.dataset.colSt) { if (t.status !== col.dataset.colSt) mudarSituacao(t.id, col.dataset.colSt); return; }
        const cat = col.dataset.colCat === "__sem" ? null : col.dataset.colCat;
        if ((t.categoria || null) !== cat) salvar(t.id, { categoria: cat }, `Movida para ${cat || "sem categoria"}.`);
      };
    });
  }

  // ───────── Visão geral ─────────
  function visao(el, main) {
    const h = hoje(), abertas = tarefas.filter(aberta), evsTodos = eventos();
    const domingo = A().domingoDe(h);
    const semana = abertas.filter(t => t.prazo && t.prazo >= h && t.prazo <= domingo);
    const atrasadas = abertas.filter(atrasada);
    const semPrazo = abertas.filter(t => !t.prazo);
    const limite = somaDias(h, 28), proximas = abertas.filter(t => t.prazo && t.prazo <= limite), depois = abertas.length - proximas.length - semPrazo.length;
    const mes = h.slice(0, 7), concluidasMes = tarefas.filter(t => t.status === "concluida" && String(t.concluida_em || "").startsWith(mes));
    // Calendário: 5 semanas a partir da segunda-feira desta semana (as setas andam de 4 em 4 semanas).
    const segunda = somaDias(h, -((new Date(h + "T12:00:00").getDay() + 6) % 7) + ui.semanas * 7);
    const dias = Array.from({ length: 35 }, (_, i) => somaDias(segunda, i));
    const porDia = d => abertas.filter(t => t.prazo === d);
    const max = Math.max(1, ...dias.map(d => porDia(d).length));
    const celula = d => {
      const lst = porDia(d), evs = evsTodos.filter(e => noDia(e, d)), forca = Math.round(18 + lst.length / max * 72);
      const dica = [fmt.data(d), ...lst.map(t => `• ${t.titulo}${t.responsavel ? ` (${t.responsavel})` : ""}`), ...evs.map(e => `◦ ${e.hora ? e.hora + " " : ""}${e.titulo}`)].join("\n");
      return `<button type="button" class="d ${lst.length ? "tem" : ""} ${lst.length && forca > 55 ? "forte" : ""} ${d === h ? "hoje" : ""} ${d < h ? "passado" : ""}" data-dia="${d}" style="--forca:${forca}%" title="${esc(dica)}">${Number(d.slice(8))}${Number(d.slice(8)) === 1 ? `<small>${esc(fmt.mes(d.slice(0, 7)))}</small>` : ""}${lst.length ? `<b>${lst.length} tarefa${lst.length > 1 ? "s" : ""}</b>` : ""}${evs.length ? `<i class="ag">${evs.length} na agenda</i>` : ""}</button>`;
    };
    const erros = agendasInfo.filter(a => a.erro);
    const proxEventos = evsTodos.filter(e => (e.ateDia || e.dia) >= h && e.dia <= somaDias(h, 6));
    const porCampo = chave => { const m = new Map(); abertas.forEach(t => { const k = t[chave] || ""; m.set(k, (m.get(k) || 0) + 1); }); return [...m].sort((a, b) => b[1] - a[1]); };
    const barras = (campo, vazio) => { const lst = porCampo(campo), mx = Math.max(1, ...lst.map(x => x[1])); return lst.map(([k, q]) => `<a href="#/tarefas" data-filtra="${campo}" data-valor="${esc(k || "__sem")}" title="Ver estas tarefas na lista" style="display:block;color:inherit;text-decoration:none"><div class="linha-cat"><span>${esc(k || vazio)}</span><b>${q}</b></div><div class="barra"><i style="width:${q / mx * 100}%"></i></div></a>`).join("") || `<p class="muted" style="margin:0">Nada em aberto.</p>`; };
    el.innerHTML = `
      ${erros.length ? `<div class="note bad" style="margin-bottom:12px">${erros.map(a => `${esc(a.nome)}: ${esc(a.erro)}`).join("<br>")}</div>` : ""}
      ${semPrazo.length ? `<div class="note warn" style="margin-bottom:12px"><a class="lk" href="#/tarefas" data-sem-prazo>${conta(semPrazo.length, "tarefa sem prazo", "tarefas sem prazo")}</a> fora do calendário. Dê um prazo para não ${semPrazo.length === 1 ? "ficar esquecida" : "ficarem esquecidas"}.</div>` : ""}
      <div class="kpis">
        ${kpi("Em aberto", String(abertas.length), semPrazo.length ? `${semPrazo.length} sem prazo` : "todas com prazo", "lead", "#/tarefas")}
        ${kpi("Vence esta semana", String(semana.length), "até domingo", "", "#/tarefas")}
        ${kpi("Atrasadas", String(atrasadas.length), atrasadas.length ? `<span class="neg">${atrasadas.length === 1 ? "passou" : "passaram"} do prazo</span>` : "nada atrasado", "", "#/tarefas")}
        ${kpi("Concluídas no mês", String(concluidasMes.length), esc(fmt.mesLongo(mes)), "", "#/tarefas")}
      </div>
      <div class="section grid2">
        <div class="card"><div style="display:flex;justify-content:space-between;align-items:flex-start;gap:8px"><div><h2>Calendário</h2><p class="sub">Toque num dia para ver as tarefas e a agenda dele</p></div>
            <div style="display:flex;gap:4px;align-items:center"><button type="button" class="btn ghost sm" id="tfAntes" aria-label="Semanas anteriores">‹</button>${ui.semanas ? `<button type="button" class="btn ghost sm" id="tfHoje">Hoje</button>` : ""}<button type="button" class="btn ghost sm" id="tfDepois" aria-label="Próximas semanas">›</button></div></div>
          <div class="cal cal-dias">${["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map(d => `<div class="wd">${d}</div>`).join("")}${dias.map(celula).join("")}</div>
          <p class="muted" style="font-size:11.5px;margin:8px 0 0">${fmt.data(dias[0])} a ${fmt.data(dias[34])} · cor = tarefas com prazo no dia${agendasInfo.some(a => a.ics) ? " · ◦ compromissos da agenda do Google" : ""}</p></div>
        <div class="stack">
          <div class="card"><h2>Por responsável</h2><p class="sub">Tarefas em aberto</p>${barras("responsavel", "Sem responsável")}</div>
          <div class="card"><h2>Por categoria</h2><p class="sub">Tarefas em aberto</p>${barras("categoria", "Sem categoria")}</div>
        </div>
      </div>
      ${proxEventos.length ? `<div class="section"><div class="section-head"><div><h2>Agenda dos próximos 7 dias</h2><p>Compromissos que vieram do Google Agenda.</p></div></div>
        <div class="table-wrap"><table><tbody>${proxEventos.map((e, k) => linhaEvento(e, true, k)).join("")}</tbody></table></div></div>` : ""}
      <div class="section"><div class="section-head"><div><h2>Próximas 4 semanas</h2><p>Atrasadas primeiro, depois as que vencem até ${fmt.data(limite)}.</p></div></div>
        ${tabela(proximas.sort(ordem), abertas.length ? "Nada atrasado nem vencendo nas próximas 4 semanas." : "Nenhuma tarefa em aberto. Anote a próxima no campo acima.")}
        ${depois || semPrazo.length ? `<p class="muted" style="font-size:12.5px;margin:8px 0 0">Fora desta lista: ${[depois ? conta(depois, "tarefa com prazo mais longe", "tarefas com prazo mais longe") : "", semPrazo.length ? conta(semPrazo.length, "sem prazo", "sem prazo") : ""].filter(Boolean).join(" e ")}. <a class="lk" href="#/tarefas" data-todas>Ver todas</a></p>` : ""}</div>`;
    ligar(el, main);
    [{}, { quando: "semana" }, { quando: "atrasadas" }, { situacao: "concluidas", quando: "mes" }].forEach((f, i) => seguir($$("a.kpi", el)[i], () => irLista(main, f)));
    seguir($("[data-sem-prazo]", el), () => irLista(main, { quando: "sem" }));
    seguir($("[data-todas]", el), () => irLista(main, {}));
    $$("[data-filtra]", el).forEach(a => seguir(a, () => irLista(main, { [a.dataset.filtra === "responsavel" ? "resp" : "cat"]: a.dataset.valor })));
    $$("[data-dia]", el).forEach(b => b.onclick = () => abrirDia(main, b.dataset.dia));
    $("#tfAntes", el).onclick = () => { ui.semanas -= 4; desenhar(main); };
    $("#tfDepois", el).onclick = () => { ui.semanas += 4; desenhar(main); };
    if ($("#tfHoje", el)) $("#tfHoje", el).onclick = () => { ui.semanas = 0; desenhar(main); };
    ligarEventos(el, main, proxEventos);
  }

  // Um compromisso da agenda numa linha de tabela, com o botão de virar tarefa.
  // O número da linha vale para a lista que foi desenhada, não para a que chegar depois.
  const linhaEvento = (e, comDia, k) => `<tr>
      <td style="white-space:nowrap;width:1%">${comDia ? `${esc(fmt.data(e.dia))} ` : ""}<b>${e.hora ? `${esc(e.hora)}${e.horaFim ? `–${esc(e.horaFim)}` : ""}` : "dia todo"}</b>${e.ateDia ? `<small>até ${fmt.data(e.ateDia)}</small>` : ""}</td>
      <td><b>${esc(e.titulo)}</b><small>${esc([e.agenda, e.local].filter(Boolean).join(" · "))}</small></td>
      <td class="right"><button type="button" class="btn ghost sm" data-virar="${k}">Virar tarefa</button></td></tr>`;
  // Fecha a janela sem perguntar (o que ela tinha para gravar já foi gravado).
  const fecharJanela = bg => { const b = $('[data-x]:not([data-x="topo"])', bg) || $("[data-x]", bg); if (b) b.click(); };
  function ligarEventos(el, main, lst) {
    $$("[data-virar]", el).forEach(b => b.onclick = () => {
      const e = lst[Number(b.dataset.virar)]; if (!e) return;
      const janela = b.closest(".modal-bg"); if (janela) fecharJanela(janela);
      editar(main, { titulo: e.titulo.replace(/^○ /, ""), prazo: e.dia, hora: e.hora || null, responsavel: RESPONSAVEIS.find(r => r === e.dono) || (/rafael/i.test(e.agenda || "") ? "Rafael" : eu()), prioridade: "media", status: "aberta",
        descricao: [e.local && `Local: ${e.local}`, e.descricao].filter(Boolean).join("\n").slice(0, 800) || null });
    });
  }

  // Tudo de um dia: compromissos da agenda e tarefas com prazo nele, e o atalho para criar uma tarefa naquele dia.
  function abrirDia(main, dia) {
    const evs = eventos().filter(e => noDia(e, dia)), lst = tarefas.filter(t => t.prazo === dia).sort((a, b) => String(a.hora || "99").localeCompare(String(b.hora || "99")));
    const [a, m, d] = dia.split("-").map(Number), sem = new Date(a, m - 1, d).toLocaleDateString("pt-BR", { weekday: "long" });
    const html = `
      <p class="muted" style="margin:0 0 12px;text-transform:capitalize">${esc(sem)}${dia === hoje() ? " · hoje" : dia < hoje() ? " · já passou" : ""}</p>
      <h3 style="margin:0 0 6px;font-size:14px">Agenda do Google</h3>
      ${evs.length ? `<div class="table-wrap"><table><tbody>${evs.map((e, k) => linhaEvento(e, false, k)).join("")}</tbody></table></div>` : `<p class="muted" style="margin:0 0 4px">${agendasInfo.some(x => x.ics) ? "Nada na agenda neste dia." : "Nenhuma agenda do Google ligada ainda (botão \"Agendas do Google\")."}</p>`}
      <h3 style="margin:16px 0 6px;font-size:14px">Tarefas</h3>
      ${lst.length ? `<div class="table-wrap"><table><tbody>${lst.map(t => `<tr>
          <td style="width:1%"><input type="checkbox" data-dfeito="${esc(t.id)}" ${t.status === "concluida" ? "checked" : ""} aria-label="Concluir ${esc(t.titulo)}" style="width:18px;height:18px"></td>
          <td><b style="${t.status === "concluida" ? "text-decoration:line-through;opacity:.6" : ""}">${t.hora ? `${esc(t.hora)} · ` : ""}${window.P3.ver.tarefa(t.id, t.titulo)}</b><small>${[esc([t.responsavel, t.categoria].filter(Boolean).join(" · ")), origemDe(t)].filter(Boolean).join(" · ")}</small></td>
          <td>${badge(...(PRIORIDADE[t.prioridade] || PRIORIDADE.media))}</td>
          <td class="right" style="white-space:nowrap">${aberta(t) ? `<a class="btn ghost sm" href="${esc(linkAgenda(t))}" target="_blank" rel="noopener">📅</a>` : ""}<button type="button" class="btn ghost sm" data-ded="${esc(t.id)}">Editar</button></td></tr>`).join("")}</tbody></table></div>` : `<p class="muted" style="margin:0">Nenhuma tarefa com prazo neste dia.</p>`}
      <p style="margin:14px 0 0"><button type="button" class="btn sm primary" id="tfNoDia">+ Tarefa neste dia</button></p>`;
    modal(fmt.data(dia), html);
    const bgs = document.querySelectorAll(".modal-bg"), bg = bgs[bgs.length - 1];
    const fechar = () => fecharJanela(bg);
    ligarEventos(bg, main, evs);
    ligarTitulos(bg, main, fechar);
    $("#tfNoDia", bg).onclick = () => { fechar(); editar(main, { prazo: dia, responsavel: eu(), prioridade: "media", status: "aberta" }); };
    $$("[data-ded]", bg).forEach(b => b.onclick = () => { fechar(); editar(main, tarefas.find(t => t.id === b.dataset.ded)); });
    $$("[data-dfeito]", bg).forEach(c => c.onchange = async () => {
      const feito = c.checked;
      try { await concluir(c.dataset.dfeito, feito); fechar(); await recarregar(main); abrirDia(main, dia); }
      catch (e) { c.checked = !feito; toast(e.message, "bad"); }
    });
  }

  // Cadastro das agendas do Google (endereço secreto no formato iCal).
  async function agendas(main) {
    let lista = [];
    try { lista = await api("agendas_google"); } catch (e) { return toast(e.message, "bad"); }
    const html = `
      <div class="note" style="margin-bottom:12px;font-size:13px">No Google Agenda (pelo computador): <b>⚙ Configurações → clique na sua agenda (à esquerda) → "Integrar agenda" → "Endereço secreto no formato iCal"</b>. Copie e cole aqui. A plataforma só <b>lê</b> a agenda; o endereço fica guardado só para o admin.</div>
      ${lista.length ? `<div class="table-wrap"><table><tbody>${lista.map(a => `<tr><td><b>${esc(a.nome)}</b><small>…${esc(String(a.url).slice(-24))}</small></td><td>${a.ativo === 0 ? badge("Desligada", "") : badge("Ligada", "ok")} ${a.trabalho === false ? badge("Pessoal", "") : badge("Trabalho", "ok")}</td>
        <td><select class="sm" data-dono="${esc(a.id)}" aria-label="De quem é esta agenda">${opts([["", "Os dois"], ["Eduardo", "Eduardo"], ["Rafael", "Rafael"]], a.dono || "")}</select></td>
        <td class="right" style="white-space:nowrap"><button type="button" class="btn ghost sm" data-trab="${esc(a.id)}">${a.trabalho === false ? "É de trabalho" : "É pessoal"}</button><button type="button" class="btn ghost sm" data-liga="${esc(a.id)}">${a.ativo === 0 ? "Ligar" : "Desligar"}</button><button type="button" class="btn ghost sm danger" data-tira="${esc(a.id)}">Tirar</button></td></tr>`).join("")}</tbody></table></div>` : `<p class="muted">Nenhuma agenda ligada ainda.</p>`}
      <div class="grid-form" style="margin-top:12px"><label class="f">Nome<input name="nome" placeholder="Ex.: Eduardo" value="${lista.length ? "" : "Eduardo"}"></label>
        <label class="f wide">Endereço secreto no formato iCal<input name="url" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" autocomplete="off"></label>
        <label class="f">É de trabalho?<select name="trabalho">${opts([["1", "Sim"], ["0", "Não, é pessoal"]], "1")}</select></label>
        <label class="f">De quem?<select name="dono">${opts([["", "Os dois"], ["Eduardo", "Eduardo"], ["Rafael", "Rafael"]], "")}</select></label></div>
      <p class="muted" style="font-size:12.5px;margin:8px 0 0">Agendas pessoais ficam fora da Agenda do Cérebro.</p>`;
    const salvo = modal("Agendas do Google", html, {
      saveLabel: "Ligar agenda",
      onSave: async el => {
        const f = formData(el);
        if (!f.nome.trim() || !f.url.trim()) throw new Error("Preencha o nome e o endereço.");
        await api("agendas_google", { method: "POST", body: { nome: f.nome.trim(), url: f.url.trim(), ativo: 1, trabalho: f.trabalho !== "0", dono: f.dono || null } });
      }
    });
    const bgs = document.querySelectorAll(".modal-bg"), bg = bgs[bgs.length - 1];
    const naTela = () => main.isConnected && window.P3.state.route === "tarefas";
    const refazer = async () => { fecharJanela(bg); cacheGoogle.clear(); await carregarAgenda(true); if (!naTela()) return; desenhar(main); agendas(main); };
    $$("[data-liga]", bg).forEach(b => b.onclick = async () => { const a = lista.find(x => x.id === b.dataset.liga); try { await api(`agendas_google/${encodeURIComponent(a.id)}`, { method: "PUT", body: { ativo: a.ativo === 0 ? 1 : 0 } }); await refazer(); } catch (e) { toast(e.message, "bad"); } });
    $$("[data-trab]", bg).forEach(b => b.onclick = async () => { const a = lista.find(x => x.id === b.dataset.trab); try { await api(`agendas_google/${encodeURIComponent(a.id)}`, { method: "PUT", body: { trabalho: a.trabalho === false } }); await refazer(); } catch (e) { toast(e.message, "bad"); } });
    $$("[data-dono]", bg).forEach(s => s.onchange = async () => { try { await api(`agendas_google/${encodeURIComponent(s.dataset.dono)}`, { method: "PUT", body: { dono: s.value || null } }); await refazer(); } catch (e) { toast(e.message, "bad"); } });
    $$("[data-tira]", bg).forEach(b => b.onclick = async () => { if (!await confirmar("Tirar agenda", "A plataforma para de ler esta agenda (nada muda no Google).", "Tirar")) return; try { await api(`agendas_google/${encodeURIComponent(b.dataset.tira)}`, { method: "DELETE" }); await refazer(); } catch (e) { toast(e.message, "bad"); } });
    if (await salvo) { toast("Agenda ligada. Lendo os compromissos…", "ok"); cacheGoogle.clear(); await carregarAgenda(true); if (naTela()) desenhar(main); }
  }

  // Conectar para GRAVAR no Google: o usuário publica o script (com o segredo gerado aqui) e cola o endereço.
  async function conectarGoogle() {
    let est; try { est = await ponte(); } catch (e) { return toast(`Não consegui ver se o Google está conectado: ${e.message}`, "bad"); }
    const segredo = [...crypto.getRandomValues(new Uint8Array(24))].map(b => b.toString(16).padStart(2, "0")).join("");
    const codigo = window.P3_PONTE_GOOGLE(segredo);
    const html = `${est.conectado ? `<div class="note" style="margin-bottom:10px">Conectado${est.conta ? ` a <b>${esc(est.conta)}</b>` : ""}. Para trocar, refaça os passos. <button type="button" class="btn ghost sm danger" id="gpSair">Desconectar</button></div>` : ""}
      <ol style="font-size:13.5px;padding-left:18px;margin:0 0 10px">
        <li>Abra <b>script.google.com</b> → <b>Novo projeto</b>. Apague o que tiver e cole o código abaixo.</li>
        <li>À esquerda, em <b>Serviços +</b>, adicione <b>Google Tasks API</b>.</li>
        <li><b>Implantar → Nova implantação → App da Web</b>. Executar como: <b>Eu</b>. Quem pode acessar: <b>Qualquer pessoa</b>. Autorize.</li>
        <li>Copie o <b>URL do app da Web</b> (termina em /exec) e cole aqui.</li></ol>
      <button type="button" class="btn sm" id="gpCopiar">Copiar o código</button>
      <textarea readonly rows="5" style="width:100%;font:12px monospace;margin-top:6px">${esc(codigo)}</textarea>
      <label class="f wide" style="margin-top:8px">URL do app da Web<input name="url" placeholder="https://script.google.com/macros/s/…/exec" autocomplete="off"></label>`;
    const p = modal("Gravar no Google automaticamente", html, {
      saveLabel: "Testar e conectar",
      onSave: async el => { const f = formData(el); if (!f.url.trim()) throw new Error("Cole o URL do app da Web."); const r = await api("google-ponte", { method: "POST", body: { url: f.url.trim(), segredo } }); pontePedido = null; return r; }
    });
    const bg = [...document.querySelectorAll(".modal-bg")].pop();
    if ($("#gpSair", bg)) $("#gpSair", bg).onclick = async () => {
      if (!await confirmar("Desconectar o Google", "As tarefas param de ir para o Google. O que já está lá continua, e nada muda nas tarefas daqui. Para voltar, é preciso refazer os passos.", "Desconectar")) return;
      try { await api("google-ponte", { method: "DELETE" }); pontePedido = null; googleTarefas = []; fecharJanela(bg); toast("Google desconectado.", "ok"); }
      catch (e) { toast(e.message, "bad"); }
    };
    $("#gpCopiar").onclick = async () => { try { await navigator.clipboard.writeText(codigo); toast("Código copiado.", "ok"); } catch (_) { toast("Não consegui copiar.", "bad"); } };
    const r = await p;
    if (r) toast(`Google conectado${r.conta ? ` (${r.conta})` : ""}. Tarefas e eventos vão sozinhos para lá.`, "ok");
  }

  // ───────── Fechamento do mês ─────────
  // Todo mês, as mesmas tarefas para cada cliente: relatório até o dia 5 (quem recebe vem de Envios e pagamentos),
  // NF e/ou boleto no dia da regra (NFs e cobranças). Ex.: Delta = relatório + NF + boleto; Verde = relatório + NFs.
  // Cada tarefa leva a chave mês|tipo|id em origem_id, para não criar a mesma duas vezes.
  const DIA_RELATORIO = 5;
  // A partir do dia 20, o fechamento da vez já é o do mês que vem (para estar pronto antes do dia 5).
  const mesFechamento = () => { const h = hoje(); return Number(h.slice(8)) >= 20 ? window.P3.M.addMonths(h.slice(0, 7), 1) : h.slice(0, 7); };
  const fechamentoGerado = mes => tarefas.some(t => t.origem_tipo === "fechamento" && String(t.origem_id || "").startsWith(mes + "|"));
  const diaNoMes = (mes, dia) => { const [a, m] = mes.split("-").map(Number); return `${mes}-${String(Math.min(Number(dia) || DIA_RELATORIO, new Date(a, m, 0).getDate())).padStart(2, "0")}`; };
  async function fechamentoDoMes(main, mesInicial) {
    const P = window.P3;
    let regras, notas, marcas;
    try { [regras, notas, marcas] = await Promise.all([api("nf_regras"), api("notas_fiscais"), api("fechamento_marcas"), window.P3_ENVIOS ? window.P3_ENVIOS.carregar(true) : null]); }
    catch (e) { return toast(e.message, "bad"); }
    const alvo = r => [r.cliente_id ? P.nomeCliente(r.cliente_id) : "", (Array.isArray(r.usina_ids) && r.usina_ids.length ? r.usina_ids : r.usina_id ? [r.usina_id] : []).map(P.nomeUsina).join(" + ")].filter(Boolean)[0] || "—";
    // O boleto da NF é marcado à mão no cartão do Fechamento (passo boleto_nf): quem sabe se está feito é o cartão.
    const boletoDaNf = (r, mes) => {
      const FC = window.P3_FECH_CARDS; if (!FC) return false;
      const comp = P.M.addMonths(mes, -FC.atrasoNf(r.cliente_id ? P.db().by.clientes.get(r.cliente_id) : null));
      return FC.montarCards(P.db(), comp, { regras, notas, marcas, hoje: hoje() }).some(c => c.passos.some(p => (p.itens || []).some(i => i.regra_id === r.id && i.rotulo === "Boleto da NF" && i.feito)));
    };
    const itens = mes => {
      const out = [];
      for (const l of window.P3_ENVIOS ? window.P3_ENVIOS.linhas(mes) : []) out.push({
        chave: `${mes}|rel|${l.tipo}|${l.id}`, grupo: l.tipo === "cliente" ? 0 : 1, titulo: `Relatório de ${fmt.mes(l.ref)} · ${l.nome}`, prazo: diaNoMes(mes, DIA_RELATORIO), cliente: l.nome,
        o: l.tipo === "cliente" ? "Relatório do cliente" : "Relatório do dono", feito: !!l.enviado,
        descricao: `Gerar e enviar o extrato ${l.tipo === "cliente" ? "de economia" : "de repasse"} de ${fmt.mesLongo(l.ref)} até o dia ${DIA_RELATORIO}. Depois, marcar o envio no Fechamento de ${fmt.mesLongo(l.ref)}.` });
      for (const r of regras.filter(x => x.ativo !== 0)) {
        const FC = window.P3_FECH_CARDS, atraso = FC ? FC.atrasoRegra(r, r.cliente_id ? P.db().by.clientes.get(r.cliente_id) : null) : 0;
        const nome = alvo(r), prazo = diaNoMes(mes, r.dia), feito = FC ? !!FC.notaDoMes(notas, r, P.M.addMonths(mes, -atraso), atraso) : notas.some(x => x.regra_id === r.id && x.competencia === mes && x.status !== "cancelada");
        const base = { prazo, cliente: nome, feito, grupo: 0 };
        if (r.tipo === "boleto") out.push({ ...base, chave: `${mes}|boleto|${r.id}`, titulo: `Gerar boleto · ${nome}`, o: "Boleto", descricao: `${r.descricao || "Boleto sem NF"}. Valor projetado em NFs e cobranças; lançar o boleto lá com o arquivo.` });
        else {
          out.push({ ...base, chave: `${mes}|nf|${r.id}`, titulo: `${r.emitente === "dono" ? "Pegar a NF do dono" : "Emitir NF"} · ${nome}`, o: r.emitente === "dono" ? "NF do dono" : "NF da P3",
            descricao: `${r.descricao || "NF ao cliente"}. ${r.emitente === "dono" ? "Pedir a cópia ao dono e guardar" : "Texto para o contador e lançamento"} em NFs e cobranças.` });
          if (Number(r.com_boleto)) out.push({ ...base, feito: boletoDaNf(r, mes), chave: `${mes}|nfboleto|${r.id}`, titulo: `Gerar boleto da NF · ${nome}`, o: "Boleto da NF", descricao: `Boleto para cobrar a NF de ${fmt.mesLongo(mes)}, com o mesmo valor da NF.` });
        }
      }
      return out.map(i => ({ ...i, existe: tarefas.some(t => t.origem_tipo === "fechamento" && t.origem_id === i.chave) }))
        .sort((a, b) => a.grupo - b.grupo || a.cliente.localeCompare(b.cliente) || a.prazo.localeCompare(b.prazo));
    };
    let mes = mesInicial, lst = [];
    const criadas = new Set();
    const html = `<div class="inline" style="margin-bottom:10px;align-items:flex-end"><label class="f">Mês<input type="month" id="fcMes" value="${esc(mes)}"></label></div>
      <p class="muted" style="margin:0 0 10px;font-size:12.5px">Relatórios até o dia ${DIA_RELATORIO}; NF e boleto no dia de cada regra. Quem recebe relatório vem do cadastro de clientes e donos, e o que se emite vem das regras de NFs e cobranças (lá dá para marcar "também gerar o boleto").</p>
      <div id="fcLista"></div>`;
    const salvo = modal("Tarefas do fechamento", html, {
      saveLabel: "Criar tarefas",
      onSave: async el => {
        const marcadas = $$("[data-fc]", el).filter(c => c.checked && !c.disabled).map(c => lst[Number(c.dataset.fc)]);
        if (!marcadas.length) throw new Error("Nenhuma tarefa marcada.");
        // Se a internet cair no meio, tentar de novo não repete as que já entraram.
        for (const i of marcadas) if (!criadas.has(i.chave)) { await api("tarefas", { method: "POST", body: { titulo: i.titulo, descricao: i.descricao, responsavel: eu(), categoria: "Fechamento", prioridade: "media", status: "aberta", tipo: "tarefa", prazo: i.prazo, cliente: i.cliente, origem_tipo: "fechamento", origem_id: i.chave } }); criadas.add(i.chave); }
        return marcadas.length;
      }
    });
    const bgs = document.querySelectorAll(".modal-bg"), bg = bgs[bgs.length - 1];
    const desenharLista = () => {
      lst = itens(mes);
      $("#fcLista", bg).innerHTML = lst.length ? `<div class="table-wrap"><table><tbody>${lst.map((i, k) => `<tr>
          <td style="width:1%"><input type="checkbox" data-fc="${k}" ${i.existe ? "checked disabled" : i.feito ? "" : "checked"} style="width:18px;height:18px" aria-label="${esc(i.titulo)}"></td>
          <td><b>${esc(i.titulo)}</b><small>${esc(i.o)}</small></td>
          <td style="white-space:nowrap">${fmt.data(i.prazo)}</td>
          <td>${i.existe ? badge("Já criada", "ok") : i.feito ? badge("Já feito no sistema", "ok") : ""}</td></tr>`).join("")}</tbody></table></div>`
        : `<div class="empty">Nada para este mês: cadastre as regras em NFs e cobranças e o relatório mensal no cadastro do cliente.</div>`;
    };
    $("#fcMes", bg).onchange = e => { if (e.target.value) { mes = e.target.value; desenharLista(); } };
    desenharLista();
    const q = await salvo;
    if (q) { toast(conta(q, "tarefa do fechamento criada.", "tarefas do fechamento criadas."), "ok"); ui.board = "Fechamento"; ui.aba = "boards"; await recarregar(main); }
  }

  // ───────── Todas as tarefas (com filtros) ─────────
  function lista(el, main) {
    const resp = todosResp(), h = hoje(), domingo = A().domingoDe(h);
    const cats = [...new Set([...CATEGORIAS, ...tarefas.map(t => t.categoria).filter(Boolean)])];
    const busca = ui.busca.trim().toLowerCase();
    const bate = (filtro, valor) => !filtro || (filtro === "__sem" ? !valor : valor === filtro);
    const QUANDO = { atrasadas: atrasada, hoje: t => t.prazo === h, semana: t => t.prazo && t.prazo >= h && t.prazo <= domingo, sem: t => !t.prazo, mes: t => t.status === "concluida" && String(t.concluida_em || "").startsWith(h.slice(0, 7)) };
    const lst = tarefas.filter(t => (ui.situacao === "todas" || (ui.situacao === "abertas" ? aberta(t) : t.status === "concluida"))
      && bate(ui.resp, t.responsavel) && bate(ui.cat, t.categoria) && (!QUANDO[ui.quando] || QUANDO[ui.quando](t))
      && (!busca || `${t.titulo} ${t.descricao || ""} ${t.cliente || ""} ${t.responsavel || ""}`.toLowerCase().includes(busca)))
      .sort(ui.situacao === "concluidas" ? (a, b) => String(b.concluida_em || "").localeCompare(String(a.concluida_em || "")) : ordem);
    el.innerHTML = `
      <div class="inline" style="margin-bottom:12px;align-items:flex-end;flex-wrap:wrap">
        <label class="f">Situação<select id="tfSit">${opts([["abertas", "Em aberto"], ["concluidas", "Concluídas"], ["todas", "Todas"]], ui.situacao)}</select></label>
        <label class="f">Responsável<select id="tfResp">${opts([...resp.map(r => [r, r]), ["__sem", "Sem responsável"]], ui.resp, "Todos")}</select></label>
        <label class="f">Quando<select id="tfQuando">${opts([["atrasadas", "Atrasadas"], ["hoje", "Vence hoje"], ["semana", "Vence até domingo"], ["sem", "Sem prazo"], ["mes", "Concluídas neste mês"]], ui.quando, "Qualquer data")}</select></label>
        <label class="f">Categoria<select id="tfCat">${opts([...cats.map(c => [c, c]), ["__sem", "Sem categoria"]], ui.cat, "Todas")}</select></label>
        <label class="f" style="flex:1 1 200px">Buscar<input id="tfBusca" value="${esc(ui.busca)}" placeholder="nome do cliente, assunto…"></label>
      </div>
      <p class="muted" style="margin:0 0 8px;font-size:12.5px">${conta(lst.length, "tarefa", "tarefas")}</p>
      <div id="tfTabela">${tabela(lst, "Nenhuma tarefa com esse filtro.")}</div>`;
    $("#tfSit", el).onchange = e => { ui.situacao = e.target.value; if (ui.quando === "mes" && ui.situacao === "abertas") ui.quando = ""; lista(el, main); };
    // "Concluídas neste mês" só existe entre as concluídas; as outras datas, entre as em aberto.
    $("#tfQuando", el).onchange = e => { ui.quando = e.target.value; if (ui.quando === "mes") ui.situacao = "concluidas"; else if (ui.quando && ui.situacao === "concluidas") ui.situacao = "abertas"; lista(el, main); };
    $("#tfResp", el).onchange = e => { ui.resp = e.target.value; lista(el, main); };
    $("#tfCat", el).onchange = e => { ui.cat = e.target.value; lista(el, main); };
    $("#tfBusca", el).oninput = e => { ui.busca = e.target.value; clearTimeout(lista.t); lista.t = setTimeout(() => { lista(el, main); const i = $("#tfBusca", el); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 300); };
    ligar(el, main);
  }

  function tabela(lst, vazio) {
    if (!lst.length) return `<div class="empty">${esc(vazio)}</div>`;
    return `<div class="table-wrap"><table><thead><tr><th style="width:34px"></th><th>Prazo</th><th>Tarefa</th><th>Responsável</th><th>Prioridade</th><th>Situação</th><th></th></tr></thead><tbody>
      ${lst.map(t => `<tr>
        <td><input type="checkbox" data-feito="${esc(t.id)}" ${t.status === "concluida" ? "checked" : ""} aria-label="Concluir ${esc(t.titulo)}" style="width:18px;height:18px"></td>
        <td style="white-space:nowrap">${t.prazo ? `${fmt.data(t.prazo)}${t.hora ? ` ${esc(t.hora)}` : ""}` : `<span class="muted">sem prazo</span>`}${atrasada(t) ? `<small class="neg">atrasada</small>` : t.prazo === hoje() && aberta(t) ? `<small class="neg">hoje</small>` : ""}</td>
        <td><b style="${t.status === "concluida" ? "text-decoration:line-through;opacity:.6" : ""}">${window.P3.ver.tarefa(t.id, t.titulo)}</b><small>${chipCat(t.categoria)}${esc(curto([t.cliente, t.descricao].filter(Boolean).join(" · "), 160))}${t.status === "concluida" && t.concluida_em ? ` · concluída em ${fmt.data(t.concluida_em)}` : ""}${t.tipo === "evento" ? " · evento" : ""}</small>${[...entregaDe(t, 160), origemDe(t), cobrancaDe(t)].filter(Boolean).map(x => `<small>${x}</small>`).join("")}${t.google_erro ? `<small class="neg" title="${esc(t.google_erro)}">não foi para o Google</small>` : ""}</td>
        <td>${esc(t.responsavel || "—")}</td>
        <td>${badge(...(PRIORIDADE[t.prioridade] || PRIORIDADE.media))}</td>
        <td>${badge(...(SITUACAO[t.status] || SITUACAO.aberta))}</td>
        <td class="right" style="white-space:nowrap">${t.prazo && aberta(t) ? `<a class="btn ghost sm" href="${esc(linkAgenda(t))}" target="_blank" rel="noopener" title="Criar o evento no Google Agenda">📅 Agenda</a>` : ""}<button class="btn ghost sm" data-ed="${esc(t.id)}">Editar</button></td></tr>`).join("")}
      </tbody></table></div>`;
  }
  function ligar(el, main) {
    $$("[data-feito]", el).forEach(c => c.onchange = async () => {
      const feito = c.checked;
      try { await concluir(c.dataset.feito, feito); await recarregar(main); }
      catch (e) { c.checked = !feito; toast(e.message, "bad"); }
    });
    $$("[data-ed]", el).forEach(b => b.onclick = () => editar(main, tarefas.find(t => t.id === b.dataset.ed)));
    ligarTitulos(el, main);
  }

  // Obras, propostas e relatórios técnicos a que uma tarefa pode se ligar. Lista que não veio é dita, não vira "apagada".
  const DURACOES = [30, 60, 90, 120, 180, 240, 480];
  const ST_OBRA = { estudo: "em estudo", orcamento: "em orçamento", andamento: "em andamento" };
  async function lerOrigens(origemAtual) {
    const falhou = [], ler = t => api(t).catch(() => { falhou.push(t); return []; });
    const [obras, propostas, laudos] = await Promise.all([ler("obras"), ler("propostas"), ler("laudos")]);
    const lst = [
      ...obras.filter(o => ST_OBRA[o.status] || origemAtual === `obra:${o.id}`).sort((a, b) => String(a.nome || "").localeCompare(String(b.nome || "")))
        .map(o => [`obra:${o.id}`, `Obra ${o.nome}${ST_OBRA[o.status] ? ` · ${ST_OBRA[o.status]}` : ""}`, { cliente: o.nome, obra: true }]),
      ...propostas.map(p => [`proposta:${p.id}`, `Proposta ${p.numero || ""} · ${p.cliente || ""}${p.valor_total ? ` · ${fmt.brl(p.valor_total)}` : ""}`, p]),
      ...laudos.map(l => [`laudo:${l.id}`, `Relatório ${l.numero || ""} · ${l.cliente || ""}`, l])
    ];
    return { lst, falhou };
  }

  // A janela abre na hora; "Vinculado a" e o link do Google chegam depois, sem segurar quem digita.
  async function editar(main, orig) {
    const t = { ...orig };
    // Pipeline: de qual obra, relatório técnico ou proposta esta tarefa saiu (para virar cobrança quando concluir).
    const origemAtual = t.origem_tipo && t.origem_id ? `${t.origem_tipo}:${t.origem_id}` : "";
    const partesOrigem = v => { const i = String(v || "").indexOf(":"); return i > 0 ? { origem_tipo: v.slice(0, i), origem_id: v.slice(i + 1) } : { origem_tipo: null, origem_id: null }; };
    const mesFech = A().mesDoFechamento(t, window.P3.db());
    const rotuloAtual = t.origem_tipo === "fechamento" ? `Fechamento do mês${mesFech ? ` (${fmt.mes(mesFech)})` : ""}` : `${NOME_ORIGEM[t.origem_tipo] || "Origem"} (lendo…)`;
    let origens = origemAtual ? [[origemAtual, rotuloAtual, {}]] : [];
    const resp = todosResp(), entrega = entregaDe(t);
    const html = `${entrega.length ? `<div class="note info" style="margin-bottom:12px;white-space:pre-wrap">${entrega.join("\n")}</div>` : ""}<div class="grid-form">
        <label class="f wide">Lançar como<select name="tipo" id="tfTipo">${opts([["tarefa", "Tarefa (Google Tarefas)"], ["evento", "Evento (Google Agenda)"]], t.tipo || "tarefa")}</select></label>
        <label class="f wide">Tarefa<input name="titulo" value="${esc(t.titulo || "")}" autocomplete="off"></label>
        <label class="f">Responsável<input name="responsavel" list="tfResps" value="${esc(t.responsavel || "")}"><datalist id="tfResps">${resp.map(r => `<option value="${esc(r)}">`).join("")}</datalist></label>
        <label class="f">Categoria<select name="categoria">${opts([...new Set([...CATEGORIAS, ...(t.categoria ? [t.categoria] : [])])].map(c => [c, c]), t.categoria, "—")}</select></label>
        <label class="f">Prazo<input type="date" name="prazo" value="${esc(t.prazo || "")}"></label>
        <label class="f">Hora (opcional)<input type="time" name="hora" value="${esc(t.hora || "")}"></label>
        <label class="f" id="tfDurBox">Duração<select name="duracao">${opts([[30, "30 min"], [60, "1 hora"], [90, "1h30"], [120, "2 horas"], [180, "3 horas"], [240, "4 horas"], [480, "8 horas"]].concat(DURACOES.includes(Number(t.duracao || 60)) ? [] : [[t.duracao, `${t.duracao} min`]]), t.duracao || 60)}</select></label>
        <label class="f">Prioridade<select name="prioridade">${opts(Object.entries(PRIORIDADE).map(([k, [l]]) => [k, l]), t.prioridade || "media")}</select></label>
        <label class="f">Situação<select name="status">${opts(Object.entries(SITUACAO).map(([k, [l]]) => [k, l]), t.status || "aberta")}</select></label>
        <label class="f wide">Vinculado a<select name="origem" id="tfOrigem">${opts(origens.map(o => [o[0], o[1]]), origemAtual, "Nada (tarefa avulsa)")}</select><small id="tfOrigemDica">obra, relatório técnico ou proposta de onde saiu este serviço</small></label>
        <label class="f">Cliente<input name="cliente" value="${esc(t.cliente || "")}"></label>
        <label class="f">Cobrar ao concluir (R$)<input name="cobrar_valor" data-num="dinheiro" inputmode="decimal" value="${t.cobrar_valor ? esc(window.P3.num.campo(t.cobrar_valor)) : ""}" placeholder="vazio = não cobra"></label>
        <label class="f">Vence em (dias)<input name="cobrar_dias" inputmode="numeric" value="${esc(t.cobrar_dias ?? 7)}"></label>
        ${t.cobranca_id ? `<p class="f wide muted" style="margin:0;font-size:12.5px">✓ ${window.P3.ver.conta(t.cobranca_id, "Cobrança já criada no Financeiro P3")}.</p>` : ""}
        <label class="f wide">Detalhes<textarea name="descricao" rows="3" style="width:100%;font:inherit">${esc(t.descricao || "")}</textarea></label>
      </div>
      ${t.google_erro ? `<div class="note bad" style="margin-top:10px;font-size:13px">Não foi para o Google: ${esc(t.google_erro)}. Salvar de novo tenta outra vez.</div>` : t.google_id ? `<p class="muted" style="margin:10px 0 0;font-size:12.5px">✓ Já está no Google ${t.google_tipo === "evento" ? "Agenda" : "Tarefas"}; o que mudar aqui muda lá.</p>` : ""}
      <p style="margin:12px 0 0;display:flex;gap:8px;flex-wrap:wrap"><a class="btn sm" id="tfAgenda" target="_blank" rel="noopener" hidden>📅 Adicionar ao Google Agenda</a>${t.id ? `<button type="button" class="btn ghost sm danger" id="tfExcluir">Excluir</button>` : ""}</p>`;
    let chegou = false, lendoOrigens = null;
    const salvo = modal(t.id ? "Tarefa" : "Nova tarefa", html, {
      onSave: async el => {
        const f = formData(el);
        if (!f.titulo.trim() && !(t._preencher && !chegou)) throw new Error("Escreva a tarefa.");
        // Salvou antes de a proposta chegar: espera e mostra o que veio, para o valor a cobrar não se perder.
        if (t._preencher && !chegou) { await lendoOrigens; throw new Error("Trouxe agora os dados da origem. Confira e salve."); }
        if (typeof f.cobrar_valor === "string" && f.cobrar_valor.trim() || f.cobrar_valor < 0) throw new Error("O valor a cobrar não é um número. Escreva como 1.500,00.");
        if (!/^\s*\d{0,4}\s*$/.test(f.cobrar_dias)) throw new Error("Em \"Vence em (dias)\", escreva só o número de dias.");
        f.cobrar_dias = f.cobrar_dias.trim() === "" ? null : Number(f.cobrar_dias); // 0 = vence no dia em que concluir
        for (const k of ["prazo", "hora", "categoria", "responsavel", "descricao", "cliente", "cobrar_valor"]) if (!f[k]) f[k] = null;
        Object.assign(f, partesOrigem(f.origem)); delete f.origem;
        f.concluida_em = f.status === "concluida" ? (t.status === "concluida" && t.concluida_em ? t.concluida_em : hoje()) : null;
        return t.id ? api(`tarefas/${encodeURIComponent(t.id)}`, { method: "PUT", body: f }) : api("tarefas", { method: "POST", body: f });
      }
    });
    const bgs = document.querySelectorAll(".modal-bg"), bg = bgs[bgs.length - 1];
    // O link da agenda acompanha o que está no formulário.
    // Com o Google conectado, tudo vai sozinho ao salvar; sem ele, aparece o link para criar à mão.
    const ag = $("#tfAgenda", bg);
    ponte().then(p => { ag.hidden = !!p.conectado; }).catch(() => { ag.hidden = false; });
    const atualizar = () => {
      const f = formData(bg);
      $("#tfDurBox", bg).style.display = f.tipo === "evento" && f.hora ? "" : "none";
      const l = linkAgenda(f); ag.href = l || "#"; ag.style.opacity = l ? "" : ".45"; ag.title = l ? "Abre o evento já preenchido no Google Agenda" : "Coloque um prazo para mandar para a agenda";
    };
    // Debaixo da escolha, o caminho para abrir o que está ligado.
    const sel = $("#tfOrigem", bg);
    const mostrarOrigem = () => { $("#tfOrigemDica", bg).innerHTML = origemDe({ ...t, ...partesOrigem(sel.value) }) || "obra, relatório técnico ou proposta de onde saiu este serviço"; };
    // Ao escolher a origem, traz cliente e valor da proposta (só preenche o que estiver vazio).
    const preencher = () => {
      const o = origens.find(x => x[0] === sel.value); if (!o) return;
      const cli = $('[name="cliente"]', bg), val = $('[name="cobrar_valor"]', bg), tit = $('[name="titulo"]', bg);
      if (!cli.value && o[2].cliente) cli.value = o[2].cliente;
      if (!val.value && o[2].valor_total) val.value = window.P3.num.campo(o[2].valor_total);
      if (!tit.value && !o[2].obra) tit.value = `${sel.value.startsWith("laudo") ? "Executar serviço do relatório" : "Executar proposta"} ${o[2].numero || ""} · ${o[2].cliente || ""}`.trim();
    };
    sel.onchange = () => { mostrarOrigem(); preencher(); };
    mostrarOrigem();
    lendoOrigens = lerOrigens(origemAtual).then(({ lst, falhou }) => {
      chegou = true;
      if (!bg.isConnected) return;
      const escolhida = sel.value; // o que está marcado agora vale mais do que o que veio no começo
      if (origemAtual && !lst.some(o => o[0] === origemAtual)) {
        const sumiu = NOME_ORIGEM[t.origem_tipo] && !falhou.includes(`${t.origem_tipo}s`);
        lst.push([origemAtual, t.origem_tipo === "fechamento" ? rotuloAtual : sumiu ? "Origem apagada" : NOME_ORIGEM[t.origem_tipo] || "Origem", {}]);
      }
      origens = lst;
      sel.innerHTML = opts(lst.map(o => [o[0], o[1]]), escolhida, "Nada (tarefa avulsa)");
      if (falhou.length) $("#tfOrigemDica", bg).textContent = "Não consegui ler todas as obras, propostas e relatórios agora.";
      if (t._preencher) { preencher(); atualizar(); }
    });
    ag.onclick = e => { if (!$('[name="prazo"]', bg).value) { e.preventDefault(); toast("Coloque um prazo para mandar para a agenda.", "bad"); } };
    $$("[name]", bg).forEach(i => { i.addEventListener("input", atualizar); i.addEventListener("change", atualizar); }); atualizar();
    const exc = $("#tfExcluir", bg);
    if (exc) exc.onclick = async () => {
      if (!await confirmar("Excluir tarefa", `Excluir "${esc(t.titulo)}"?`, "Excluir")) return;
      try { await api(`tarefas/${encodeURIComponent(t.id)}`, { method: "DELETE" }); fecharJanela(bg); toast("Tarefa excluída.", "ok"); await recarregar(main); }
      catch (e) { toast(e.message, "bad"); }
    };
    if (await salvo) { toast("Tarefa salva.", "ok"); await recarregar(main); return true; }
    return false;
  }

  // Vindo do relatório técnico ou da proposta: a janela da nova tarefa, já ligada ao item, por cima da tela em que se está.
  const agendar = (origemTipo, origemId) => abrir({ origem_tipo: origemTipo, origem_id: origemId, tipo: "evento", responsavel: eu(), prioridade: "media", status: "aberta", cobrar_dias: 7, _preencher: true });
  // Abrir a tarefa (ou uma nova) de qualquer tela, sem ir para Tarefas. Resolve quando a janela fecha.
  function abrir(t) { return editar(null, t); }
  window.P3_TAREFAS = { linkAgenda, carregar, resumo, concluir, agendar, abrir, google, eu };
  window.P3.register("tarefas", { render });
  // Número no menu (atrasadas + vencendo hoje), depois da primeira tela e sem esperar o Google.
  window.P3.registrarAlerta(async () => { if (!lidas) await carregar(); });
})();

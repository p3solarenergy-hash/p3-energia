// Agenda viva (aba do Cérebro): liga as pontas. Carrega as fontes, assina o Realtime e roda os relógios;
// a montagem dos itens é de agenda.js (P3_AGENDA_DADOS) e o desenho, de agenda-telas.js (P3_AGENDA_TELAS).
// Tempo sempre em Brasília. Só uma agenda viva por vez: render() para a anterior, parar() desliga tudo.
(function () {
  "use strict";
  const { api, esc, fmt, toast, modal, confirmar, hoje } = window.P3;
  const A = () => window.P3_AGENDA_DADOS, T = () => window.P3_AGENDA_TELAS;
  const MIN = 60000;
  const TABELAS = { agenda_eventos: "eventos", tarefas: "tarefas", p3_contas: "contas", custos: "custos", obras: "obras", laudos: "laudos", cerebro_fichas: "fichas" };
  const ROTAS = { eventos: "agenda_eventos", tarefas: "tarefas", contas: "p3_contas", custos: "custos", obras: "obras", laudos: "laudos", fichas: "cerebro/fichas", concluidas: "cerebro/concluidas", usinas: "usinas" };
  const FALHA = { eventos: "Compromissos do WhatsApp", tarefas: "Tarefas", contas: "Financeiro P3", custos: "Custos", obras: "Obras", laudos: "Laudos", fichas: "Fichas", concluidas: "Fichas concluídas", usinas: "Usinas", google: "Google Agenda", fechamento: "Fechamento" };
  const FECH_TABELAS = ["nf_regras", "notas_fiscais", "envios", "fechamento_marcas", "creditos_lotes", "creditos_mov"];

  // Visão, filtro e dia ficam em memória enquanto a tela está aberta.
  const ui = { visao: "hoje", quem: "todos", dia: null, tudo: false };
  const somaDias = (dia, n) => A().somaDias(dia, n);
  const somaMeses = (dia, n) => { const d = new Date(dia.slice(0, 7) + "-01T12:00:00Z"); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 10); };
  let hojeVisto = null;

  // Estado de uma sessão viva. "vez" muda a cada render/parar: o que chega de uma sessão velha é ignorado.
  let vez = 0, el = null, fontes = {}, itens = [], googleRaw = new Map(), grupos = new Map(), falhas = new Set(), googleProblemas = [];
  let aoVivo = "caido", desassinar = null, canal = 0, relogios = [], redesenho = null;
  // "pronta": a primeira carga da sessão chegou (antes disso nada é desenhado por cima do "Abrindo a agenda…").
  // "carga": a carga em andamento ({ v, deNovo, fila }); o que o Realtime manda no meio vai para a fila.
  let pronta = false, carga = null;
  const novos = new Set();

  function parar() {
    vez++;
    pronta = false; carga = null;
    relogios.forEach(clearInterval); relogios = [];
    clearTimeout(redesenho); redesenho = null;
    if (desassinar) { const d = desassinar; desassinar = null; try { d(); } catch (_) {} }
  }
  const viva = v => v === vez && el && el.isConnected && window.P3.state.route === "cerebro";

  // ----- carregar -----
  const tentar = async (nome, f) => { try { const r = await f(); falhas.delete(nome); return r; } catch (e) { console.error(e); falhas.add(nome); return null; } };

  // O leitor do Google é o mesmo da tela Tarefas (views-tarefas.js), só com as agendas de trabalho.
  async function lerGoogle(forcar) {
    // Um .ics ruim também cai aqui dentro: vira o aviso do Google e fica o que já estava na tela.
    const oc = await tentar("google", async () => {
      const g = await window.P3_TAREFAS.google({ trabalho: true, forcar });
      googleProblemas = g.agendas.filter(x => x.erro).map(x => x.nome || "agenda");
      return g.ocorrencias;
    });
    if (!oc) return fontes.google || [];
    googleRaw = new Map();
    for (const g of oc) { const id = `google:${g.uid}:${g.dia}:${g.hora || ""}`; if (!googleRaw.has(id)) googleRaw.set(id, g); }
    return oc;
  }

  // Fechamento: competências do mês anterior e do mês atual (Brasília), com o mesmo "extra" da tela Fechamento.
  // Se a montagem falhar, tentar() marca o aviso e fica o fechamento que já estava na tela.
  async function lerFechamento() {
    const FC = window.P3_FECH_CARDS;
    if (!FC) return [];
    const r = await tentar("fechamento", async () => {
      const [regras, notas, envios, marcas, lotes, movs] = await Promise.all(FECH_TABELAS.map(t => api(t)));
      const h = hoje(), atual = h.slice(0, 7), anterior = somaMeses(h, -1).slice(0, 7);
      const extra = { regras, notas, envios, marcas, creditos: { lotes, movs }, hoje: h };
      const cards = [];
      // O mês vai junto em cada cartão: é ele que leva ao lugar certo no Fechamento.
      for (const comp of [anterior, atual]) cards.push(...FC.montarCards(window.P3.db(), comp, extra).map(c => ({ ...c, comp })));
      return cards;
    });
    return r || fontes.fechamento || [];
  }

  // Uma carga por sessão de cada vez: quem chama no meio só pede mais uma volta, que roda logo depois.
  // Cada volta que chega desenha sozinha. soTabelas: relê só as tabelas do Realtime (Google, fechamento e
  // usinas ficam com a primeira carga e os relógios).
  async function carregarTudo(v, soTabelas = false) {
    if (carga && carga.v === v) { carga.deNovo = true; if (!soTabelas) carga.tudo = true; return; }
    const c = carga = { v, deNovo: true, tudo: !soTabelas, fila: [] };
    try {
      while (c.deNovo && v === vez) {
        const tudo = c.tudo;
        c.deNovo = false; c.tudo = false;
        if (!await carregarUmaVez(v, c, tudo)) return;
        pronta = true;
        if (viva(v)) desenhar();
      }
    } finally { if (carga === c) carga = null; }
  }

  async function carregarUmaVez(v, c, tudo) {
    const listas = tudo ? Object.keys(ROTAS) : Object.values(TABELAS);
    const [lidas, google, fechamento] = await Promise.all([
      Promise.all(listas.map(k => tentar(k, () => api(ROTAS[k])))),
      tudo ? lerGoogle(false) : null, tudo ? lerFechamento() : null,
      !tudo || grupos.size ? null : api("cerebro/grupos").then(gs => { grupos = new Map((gs || []).map(g => [g.jid, g.nome])); }).catch(() => {})
    ]);
    if (v !== vez) return false;
    listas.forEach((k, i) => { fontes[k] = lidas[i] || fontes[k] || (k === "concluidas" ? {} : []); });
    if (tudo) Object.assign(fontes, { google, fechamento });
    for (const [k, ev] of c.fila) fontes[k] = aplicar(fontes[k], ev); // o que mudou enquanto as listas vinham
    c.fila = [];
    montar();
    return true;
  }

  function montar() {
    const { tarefas, eventos, contas, custos, obras, laudos, fichas, google, fechamento, usinas, concluidas } = fontes;
    itens = A().montar({ tarefas, eventos, contas, custos, obras, laudos, fichas, google, fechamento, usinas, concluidas });
  }

  // ----- desenhar -----
  // O redesenho troca o HTML inteiro: quem está no teclado volta para o mesmo item (que pode aparecer em mais de um lugar).
  function focoAtual() {
    const a = document.activeElement; if (!a || !el.contains(a)) return null;
    const attr = [...a.attributes].find(x => x.name.startsWith("data-ag-")); if (!attr) return null;
    const iguais = () => [...el.querySelectorAll(`[${attr.name}]`)].filter(x => x.getAttribute(attr.name) === attr.value);
    const n = iguais().indexOf(a), dono = a.closest("[data-ag-item]"), item = dono && dono.dataset.agItem;
    return () => {
      const lst = iguais(), alvo = lst[n] || lst[0] || (item && [...el.querySelectorAll("[data-ag-item]")].find(x => x.dataset.agItem === item));
      if (alvo) alvo.focus({ preventScroll: true });
    };
  }
  function desenhar() {
    if (!el || !pronta) return;
    const ctx = { visao: ui.visao, dia: ui.dia, agoraMs: Date.now(), quem: ui.quem, esc, aoVivo, novos, tudo: ui.tudo };
    const avisos = [...falhas].map(f => `${FALHA[f] || f} fora do ar agora`), partes = [];
    if (avisos.length) partes.push(`${avisos.join(" · ")}. A agenda abriu sem ${avisos.length > 1 ? "essas partes" : "essa parte"}.`);
    if (googleProblemas.length && !falhas.has("google")) partes.push(`Google Agenda: ${googleProblemas.join(", ")} com problema.`);
    const aviso = partes.length ? `<div class="note warn" style="margin-bottom:10px;font-size:13px">${esc(partes.join(" "))}</div>` : "";
    const voltarFoco = focoAtual();
    el.innerHTML = aviso + T().topo(ctx) + T()[ui.visao](itens, ctx);
    if (voltarFoco) voltarFoco();
  }
  const pedirDesenho = v => { clearTimeout(redesenho); redesenho = setTimeout(() => { if (viva(v)) { montar(); desenhar(); } }, 150); };

  // ----- ao vivo -----
  function aplicar(lista, ev) {
    const novo = ev.new && ev.new.id ? ev.new : null, velho = ev.old && ev.old.id ? ev.old : null;
    const out = (lista || []).slice();
    if (ev.eventType === "DELETE") return velho ? out.filter(x => x.id !== velho.id) : out;
    if (!novo) return out;
    const i = out.findIndex(x => x.id === novo.id);
    if (i >= 0) out[i] = Object.assign({}, out[i], novo); else out.push(novo);
    return out;
  }

  function avisarNovo(e) {
    const id = `whatsapp:${e.id}`;
    novos.add(id); setTimeout(() => novos.delete(id), 10000);
    const quem = e.responsavel === "Eduardo" ? "Eduardo" : e.responsavel === "Rafael" ? "Rafael" : "Eduardo e do Rafa";
    const grupo = grupos.get(e.grupo_jid) || "grupo";
    toast(`WhatsApp · ${grupo}: "${e.trecho || e.titulo || ""}" → entrou na agenda do ${quem}`, "ok");
  }

  function assinar(v) {
    const vivo = window.P3_AO_VIVO;
    if (!vivo) return;
    const meu = ++canal; // antes de desligar o velho: o "caido" que ele avisa ao sair já não vale
    if (desassinar) { const d = desassinar; desassinar = null; try { d(); } catch (_) {} }
    desassinar = vivo.assinar(Object.keys(TABELAS), (tabela, ev) => {
      if (!viva(v) || meu !== canal) return;
      const k = TABELAS[tabela]; if (!k) return;
      fontes[k] = aplicar(fontes[k], ev);
      if (carga && carga.v === v) carga.fila.push([k, ev]); // a carga em andamento traz listas de antes disto
      if (tabela === "agenda_eventos" && ev.eventType === "INSERT" && ev.new && ev.new.origem === "whatsapp") avisarNovo(ev.new);
      pedirDesenho(v);
    }, estado => {
      if (v !== vez || meu !== canal) return;
      const antes = aoVivo; aoVivo = estado;
      if (!viva(v)) return;
      // Ligou (inclusive a primeira vez): relê as tabelas, porque o que mudou antes do canal abrir não chega por ele.
      if (estado === "ligado" && antes === "caido") carregarTudo(v, true).catch(e => console.error(e));
      if (estado !== antes) desenhar();
    });
  }

  // ----- relógios -----
  function virarDia() {
    const h = hoje();
    if (hojeVisto && h !== hojeVisto && ui.dia === hojeVisto) ui.dia = h;
    hojeVisto = h;
  }
  function relogio(v, ms, f) { relogios.push(setInterval(() => { if (!viva(v)) { if (v === vez) parar(); return; } f(); }, ms)); }
  function ligarRelogios(v) {
    relogio(v, 30 * 1000, () => {
      virarDia();
      if (aoVivo === "caido") assinar(v); // o canal caiu e não voltou sozinho: assina de novo
      desenhar();
    });
    relogio(v, 5 * MIN, async () => { const g = await lerGoogle(true); if (!viva(v)) return; fontes.google = g; montar(); desenhar(); });
    relogio(v, 10 * MIN, async () => { const f = await lerFechamento(); if (!viva(v)) return; fontes.fechamento = f; montar(); desenhar(); });
  }

  // ----- cliques -----
  const linhaDe = id => (fontes.eventos || []).find(e => `whatsapp:${e.id}` === id);
  const quando = (dia, hora, dur) => `${fmt.data(dia)}${hora ? ` às ${hora}` : ""}${hora && dur ? ` (${dur} min)` : ""}`;
  const quemTxt = r => (r === "Eduardo" || r === "Rafael" ? r : "Eduardo e Rafa");

  async function mudarEvento(id, status) {
    const e = linhaDe(id); if (!e) return;
    if (status === "removido" && !await confirmar("Tirar da agenda", `Tirar <b>${esc(e.titulo)}</b> da agenda? A mensagem continua no grupo.`, "Tirar")) return;
    try {
      const r = await api(`agenda_eventos/${encodeURIComponent(e.id)}`, { method: "PUT", body: { status } });
      fontes.eventos = aplicar(fontes.eventos, { eventType: "UPDATE", new: r && r.id ? r : { ...e, status } });
      toast(status === "feito" ? "Marcado como feito." : "Tirado da agenda.", "ok");
      montar(); desenhar();
    } catch (err) { toast(err.message, "bad"); }
  }
  function abrirConversa(id) {
    const e = linhaDe(id);
    if (e && e.grupo_jid) window.P3.go(window.P3.rota("cerebro", "grupo", e.grupo_jid));
    else toast("Este compromisso não tem grupo ligado.");
  }

  // Painel do WhatsApp: no celular o bloco pode ser curto demais para os botões; aqui eles sempre aparecem.
  function painelWhatsapp(id) {
    const e = linhaDe(id); if (!e) return;
    const grupo = grupos.get(e.grupo_jid) || "";
    const html = `<p style="margin:0 0 6px"><b>${esc(quando(e.dia, e.hora, e.duracao_min))}</b> · ${esc(quemTxt(e.responsavel))}${e.status === "feito" ? " · feito" : ""}</p>`
      + (e.local ? `<p style="margin:0 0 6px">📍 ${esc(e.local)}</p>` : "")
      + (grupo ? `<p class="muted" style="margin:0 0 6px">WhatsApp · ${esc(grupo)}</p>` : "")
      + (e.trecho ? `<blockquote class="note" style="margin:0 0 10px">"${esc(e.trecho)}"</blockquote>` : "")
      + `<div class="inline" style="gap:8px;flex-wrap:wrap">${e.status === "feito" ? "" : `<button type="button" class="btn primary sm" data-p="feito">✓ Feito</button>`}`
      + `<button type="button" class="btn sm" data-p="remover">✕ Tirar da agenda</button>`
      + (e.grupo_jid ? `<button type="button" class="btn ghost sm" data-p="conversa">💬 Abrir conversa</button>` : "") + `</div>`;
    modal(e.titulo, html);
    const bg = [...document.querySelectorAll(".modal-bg")].pop(); if (!bg) return;
    const fechar = () => { const x = bg.querySelector("[data-x]"); if (x) x.click(); };
    bg.querySelectorAll("[data-p]").forEach(b => b.onclick = () => {
      fechar();
      if (b.dataset.p === "feito") mudarEvento(id, "feito");
      else if (b.dataset.p === "remover") mudarEvento(id, "removido");
      else abrirConversa(id);
    });
  }

  function balaoGoogle(id) {
    const g = googleRaw.get(id), i = itens.find(x => x.id === id);
    if (!g && !i) return;
    const titulo = (g && g.titulo) || (i && i.titulo) || "Compromisso";
    const dia = (g && g.dia) || i.dia, hora = (g && g.hora) || (i && i.hora);
    const html = `<p style="margin:0 0 6px"><b>${esc(quando(dia, hora))}</b>${g && g.horaFim ? ` até ${esc(g.horaFim)}` : ""}${g && g.agenda ? ` · <span class="muted">${esc(g.agenda)}</span>` : ""}</p>`
      + `<p style="margin:0 0 6px">📍 ${g && g.local ? esc(g.local) : `<span class="muted">Sem local.</span>`}</p>`
      + (g && g.descricao ? `<p style="margin:0;white-space:pre-wrap">${esc(g.descricao)}</p>` : `<p class="muted" style="margin:0">Sem descrição.</p>`);
    modal(titulo, html);
  }

  // ----- tarefas: concluir, reabrir, editar e criar sem sair da agenda -----
  const tarefaDe = id => (fontes.tarefas || []).find(t => `tarefa:${t.id}` === id);
  async function concluirTarefa(id, feito) {
    const t = tarefaDe(id); if (!t) return;
    const trocar = nova => { fontes.tarefas = aplicar(fontes.tarefas, { eventType: "UPDATE", new: nova }); montar(); desenhar(); };
    trocar({ ...t, status: feito ? "concluida" : "aberta", concluida_em: feito ? hoje() : null }); // risca na hora
    try { trocar(await window.P3_TAREFAS.concluir(t.id, feito)); }
    catch (err) { trocar(t); toast(err.message, "bad"); }
  }
  async function abrirTarefa(t) {
    if (!window.P3_TAREFAS || !window.P3_TAREFAS.abrir) return toast("Tarefas ainda não carregou. Recarregue a página.", "bad");
    const v = vez;
    await window.P3_TAREFAS.abrir(t);
    if (viva(v)) carregarTudo(v, true).catch(e => console.error(e)); // pega o que mudou (inclusive exclusão) mesmo sem o ao vivo
  }
  function editarTarefa(id) { const t = tarefaDe(id); if (t) abrirTarefa(t); }
  function novaTarefa(dia) {
    const resp = ui.quem === "Eduardo" || ui.quem === "Rafael" ? ui.quem : window.P3_TAREFAS.eu();
    abrirTarefa({ prazo: dia || ui.dia, responsavel: resp, prioridade: "media", status: "aberta" });
  }

  function abrirItem(id) {
    const i = itens.find(x => x.id === id); if (!i) return;
    if (i.fonte === "whatsapp") return painelWhatsapp(id);
    if (i.fonte === "tarefa") return editarTarefa(id);
    const h = A().endereco(i.link);
    if (h) window.P3.go(h);
  }

  function irDia(dia) { ui.dia = dia; ui.visao = "hoje"; desenhar(); }
  function andar(n) {
    ui.dia = ui.visao === "mes" ? somaMeses(ui.dia, n) : somaDias(ui.dia, ui.visao === "semana" ? 7 * n : n);
    desenhar();
  }

  function aoClicar(ev) {
    const alvo = ev.target.closest("[data-ag-concluir],[data-ag-reabrir],[data-ag-editar],[data-ag-nova],[data-ag-feito],[data-ag-remover],[data-ag-conversa],[data-ag-visao],[data-ag-quem],[data-ag-andar],[data-ag-hoje],[data-ag-dia],[data-ag-tudo],[data-ag-info],[data-ag-item]");
    if (!alvo || !el.contains(alvo)) return;
    const d = alvo.dataset;
    if (d.agConcluir) return concluirTarefa(d.agConcluir, true);
    if (d.agReabrir) return concluirTarefa(d.agReabrir, false);
    if (d.agEditar) return editarTarefa(d.agEditar);
    if (d.agNova) return novaTarefa(d.agNova);
    if (d.agFeito) return mudarEvento(d.agFeito, "feito");
    if (d.agRemover) return mudarEvento(d.agRemover, "removido");
    if (d.agConversa) return abrirConversa(d.agConversa);
    if (d.agVisao) { ui.visao = d.agVisao; return desenhar(); }
    if (d.agQuem) { ui.quem = d.agQuem; return desenhar(); }
    if (d.agAndar) return andar(Number(d.agAndar));
    if (alvo.hasAttribute("data-ag-hoje")) { ui.dia = hoje(); return desenhar(); }
    if (d.agDia) return irDia(d.agDia);
    if (alvo.hasAttribute("data-ag-tudo")) { ui.tudo = !!d.agTudo; return desenhar(); }
    if (d.agInfo) return balaoGoogle(d.agInfo);
    if (d.agItem) return abrirItem(d.agItem);
  }
  function aoTeclar(ev) {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    // Só o próprio item: os botões dentro dele já respondem ao teclado sozinhos.
    const c = ev.target;
    if (!c.matches || !c.matches('[role="button"][tabindex]') || !el.contains(c)) return;
    ev.preventDefault(); c.click();
  }

  // ----- entrada -----
  async function render(alvo) {
    parar();
    const v = vez;
    el = alvo; falhas = new Set(); googleProblemas = []; aoVivo = "caido";
    virarDia();
    if (!ui.dia) ui.dia = hoje();
    if (!A() || !T() || !window.P3_ICAL) { el.innerHTML = `<div class="note warn">A agenda ainda não está pronta neste aparelho. Recarregue a página.</div>`; return; }
    // Já abriu antes nesta visita: mostra o que tinha e atualiza por cima.
    if (fontes.tarefas) { pronta = true; montar(); desenhar(); }
    else el.innerHTML = `<div class="loading">Abrindo a agenda…</div>`;
    el.onclick = aoClicar; el.onkeydown = aoTeclar;
    // Assina antes de carregar: o que mudar durante a carga entra na fila e é reaplicado por cima.
    assinar(v);
    ligarRelogios(v);
    await carregarTudo(v);
  }

  // Saiu do Cérebro: desliga relógios e canal (os relógios também conferem sozinhos a cada volta).
  window.addEventListener("hashchange", () => { if (location.hash.replace(/^#\/?/, "").split("/")[0] !== "cerebro") parar(); });

  window.P3_AGENDA = { render, parar };
})();

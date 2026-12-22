// Cérebro: tudo o que passa nos grupos de trabalho do WhatsApp, num lugar só.
// Resumo do dia e fichas vivas (montados pelo Claude a partir das conversas), busca em mensagens e áudios
// transcritos, e a conversa de cada grupo com fotos, PDFs e áudios. Só leitura: nada daqui vai para o WhatsApp.
// Endereços: #/cerebro/<aba> · #/cerebro/ficha/<id> · #/cerebro/grupo/<jid>[/<data e hora>] · #/cerebro/busca/<texto>.
// Voltar, recarregar e mandar o link funcionam: a aba aberta está sempre no endereço.
(function () {
  "use strict";
  const { api, fmt, esc, $, $$, kpi, badge, toast, confirmar, hoje: hojeISO, rota, lk, ver, go } = window.P3;
  const ABAS = [["agenda", "Agenda"], ["hoje", "Resumo do dia"], ["fichas", "Fichas"], ["grupos", "Grupos"], ["busca", "Busca"]];
  const ui = { aba: "agenda", busca: "", grupo: null, ate: "", filtroGrupo: "", ficha: "", fichaId: "" };
  // semTarefas: a lista de tarefas não veio, então "atrasadas" não pode aparecer como zero.
  let dados = { grupos: [], fichas: [], resumos: [], tarefas: [], concluidas: {}, semTarefas: false }, lidoEm = 0;
  const conta = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
  const naTela = () => window.P3.state.route === "cerebro" && !!document.getElementById("cbAba");
  const linkFicha = (id, nome) => lk(rota("cerebro", "ficha", id), nome, "Abrir a ficha");
  const linkGrupo = (jid, nome, ate) => lk(rota("cerebro", "grupo", jid, ate), nome, ate ? "Abrir a conversa nesta data" : "Abrir a conversa");
  // Ficha concluída (obra entregue, assunto resolvido) sai das ativas e vai para "Concluídas", embaixo.
  const concluida = x => !!(dados.concluidas || {})[x.id];
  const ativas = () => dados.fichas.filter(x => !concluida(x));
  // Fichas minimizadas ficam guardadas neste aparelho.
  const MIN = "p3_fichas_minimizadas";
  const minimizadas = new Set((() => { try { return JSON.parse(localStorage.getItem(MIN) || "[]"); } catch (_) { return []; } })());
  const guardarMin = () => { try { localStorage.setItem(MIN, JSON.stringify([...minimizadas])); } catch (_) {} };

  const quando = iso => {
    if (!iso) return "—";
    const d = new Date(iso), h = new Date();
    const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    if (d.toDateString() === h.toDateString()) return `hoje ${hora}`;
    const ontem = new Date(h); ontem.setDate(h.getDate() - 1);
    if (d.toDateString() === ontem.toDateString()) return `ontem ${hora}`;
    return `${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} ${hora}`;
  };
  const autor = m => m.autor === "eu" ? "Eduardo" : (m.autor_nome || m.autor || "").replace(/@.*/, "") || "—";
  const TIPO = { imagem: "📷 Foto", documento: "📄 Documento", audio: "🎤 Áudio", video: "🎬 Vídeo", local: "📍 Local", contato: "👤 Contato" };
  const marca = (txt, q) => {
    const s = esc(txt || "");
    const ps = String(q || "").split(/\s+/).filter(w => w.length > 2).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    return ps.length ? s.replace(new RegExp(`(${ps.join("|")})`, "gi"), "<mark>$1</mark>") : s;
  };
  // Lista de itens das fichas: [{data, texto}] ou textos soltos.
  const itens = (lst, vazio) => (lst && lst.length)
    ? `<ul class="cb-itens">${lst.map(i => typeof i === "string" ? `<li>${esc(i)}</li>` : `<li>${i.data ? `<small>${esc(fmt.data(i.data))}</small> ` : ""}${esc(i.texto || "")}${i.valor ? ` <b>${esc(i.valor)}</b>` : ""}</li>`).join("")}</ul>`
    : `<p class="muted" style="margin:0">${vazio}</p>`;

  // Cruzamento: datas sempre contadas a partir de hoje (Brasília), nunca do texto escrito às 7h.
  const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);
  const ddmm = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
  function seloPeriodo(p) {
    if (!p || !p.fim) return "";
    const h = hojeISO(), ini = p.inicio || p.fim;
    if (h < ini) { const n = dias(h, ini); return badge(n === 1 ? "começa amanhã" : `começa em ${n} dias`, "info"); }
    if (h <= p.fim) return badge(h === p.fim ? (ini === p.fim ? "é hoje" : "último dia") : `em andamento até ${ddmm(p.fim)}`, "warn");
    const n = dias(p.fim, h);
    return badge(n === 1 ? "terminou ontem" : `terminou há ${n} dias`, "");
  }
  // Situação de uma tarefa ligada: feita, atrasada, vence hoje ou prazo futuro.
  function estadoTarefa(t) {
    if (!t) return null;
    if (t.status === "concluida") return { tom: "ok", txt: "feita", feita: true };
    if (t.status === "entregue") return { tom: "info", txt: "entregue, aguardando aceite" };
    if (!t.prazo) return { tom: "", txt: "sem prazo" };
    const n = dias(t.prazo.slice(0, 10), hojeISO());
    if (n > 0) return { tom: "bad", txt: n === 1 ? "atrasada 1 dia" : `atrasada ${n} dias`, atraso: n };
    if (n === 0) return { tom: "warn", txt: "vence hoje" };
    return { tom: "", txt: `prazo ${ddmm(t.prazo)}` };
  }
  const tarefaDe = id => id && dados.tarefas.find(t => t.id === id);
  function pendencias(lst) {
    if (!lst || !lst.length) return `<p class="muted" style="margin:0">Nada pendente.</p>`;
    return `<ul class="cb-itens">${lst.map(i => {
      if (typeof i === "string") return `<li>${esc(i)}</li>`;
      const t = tarefaDe(i.tarefa_id), e = estadoTarefa(t);
      const tag = e ? ` ${badge(e.txt, e.tom)}${t.responsavel ? ` <small>${esc(t.responsavel)}</small>` : ""}` : (i.tarefa_id ? ` <small>${dados.semTarefas ? "tarefa não lida agora" : "tarefa não encontrada"}</small>` : ` <small>sem tarefa</small>`);
      const tique = t ? `<input type="checkbox" class="cb-prazo-ok cb-pend-ok" data-tarefa-tique="${esc(t.id)}" ${e.feita ? "checked" : ""} aria-label="${e.feita ? "Reabrir" : "Marcar como feito"}: ${esc(i.texto || t.titulo)}" title="${e.feita ? "Feita. Desmarque para reabrir" : "Marcar como feito"}">` : "";
      return `<li class="${e && e.feita ? "cb-feita" : ""}"${t ? ` title="Tarefa: ${esc(t.titulo)}"` : ""}>${tique}${t ? ver.tarefa(t.id, i.texto || t.titulo) : esc(i.texto || "")}${tag}${i.nota ? `<br><small>${esc(i.nota)}</small>` : ""}</li>`;
    }).join("")}</ul>`;
  }
  const atrasadas = x => (x.pendencias || []).filter(i => { const e = estadoTarefa(tarefaDe(i && i.tarefa_id)); return e && e.atraso; }).length;

  function mensagem(m, q, comGrupo) {
    const corpo = m.tipo === "audio"
      ? (m.transcricao ? `<span class="cb-audio">🎤</span> ${marca(m.transcricao, q)}` : `<span class="muted">🎤 Áudio${m.transcricao === "" ? " (sem fala)" : " — transcrevendo…"}</span>`)
      : (m.texto ? marca(m.texto, q).replace(/\n/g, "<br>") : `<span class="muted">${TIPO[m.tipo] || esc(m.tipo || "")}</span>`);
    const anexo = m.midia ? ` <button type="button" class="btn ghost sm" data-midia="${esc(m.midia)}">${m.tipo === "audio" ? "Ouvir" : "Abrir"} ${esc((TIPO[m.tipo] || "arquivo").replace(/^\S+\s/, "").toLowerCase())}</button>` : "";
    return `<div class="cb-msg ${m.autor === "eu" ? "eu" : ""}" data-em="${esc(m.enviado_em || "")}"><div class="cb-meta"><b>${esc(autor(m))}</b>${comGrupo ? ` · ${linkGrupo(m.grupo_jid, m.grupo || "grupo", m.enviado_em)}` : ""} · ${esc(quando(m.enviado_em))}</div><div class="cb-txt">${corpo}${anexo}</div></div>`;
  }

  // Estado das pontes (celular do Eduardo e do Rafael): o programa no PC avisa a cada 30 s.
  // Sem aviso há mais de 3 minutos = ponte desligada. Se o celular precisa ler o QR, ele aparece aqui.
  const PONTE_VELHA_MS = 3 * 60 * 1000;
  let pontes = [], pontesTimer = null;
  const estadoPonte = p => {
    const sinal = Date.now() - new Date(p.atualizado_em).getTime();
    if (sinal > PONTE_VELHA_MS) return { tom: "bad", rotulo: "Desligada", msg: `Sem sinal desde ${quando(p.atualizado_em)}. O programa da ponte não está rodando no computador do escritório: abra o INICIAR PONTE WHATSAPP.` };
    if (!p.conectado) return { tom: "warn", rotulo: p.qr ? "Precisa reconectar" : "Reconectando…", msg: p.qr ? "No celular: WhatsApp → ⋮ → Aparelhos conectados → Conectar um aparelho, e aponte para o código abaixo." : (p.erro ? esc(p.erro) : "Tentando reconectar sozinha. Se demorar, o código aparece aqui.") };
    // Conectada mas sem conseguir abrir as mensagens (chaves fora de sincronia): parece ligada, mas está cega.
    // A ponte avisa quando está conectada mas travada (atrasadas que não terminam ou mensagens que não abrem).
    if (p.erro) return { tom: "bad", rotulo: "Ligada, mas travada", msg: `${esc(p.erro)} Peça ao Claude para olhar a ponte no computador do escritório.` };
    return { tom: "ok", rotulo: "Ligada", msg: `Recebendo mensagens (sinal ${quando(p.atualizado_em)}).` };
  };
  function painelPonte() {
    if (!pontes.length) return `<div class="note warn" style="margin-bottom:14px">Ponte do WhatsApp: nenhum sinal recebido ainda.</div>`;
    return `<div class="section" style="margin-bottom:14px"><div style="display:flex;flex-wrap:wrap;gap:10px">${pontes.map(p => {
      const e = estadoPonte(p);
      const qr = e.tom === "warn" && p.qr ? `<div style="margin-top:8px"><img src="${esc(p.qr)}" width="220" height="220" alt="QR Code para reconectar" style="background:#fff;padding:6px;border-radius:8px"></div>` : "";
      return `<div class="note ${e.tom}" style="flex:1 1 260px"><b>Ponte de ${esc(p.nome || p.perfil)}</b> · ${badge(e.rotulo, e.tom)}<div style="margin-top:4px">${e.msg}</div>${qr}</div>`;
    }).join("")}</div></div>`;
  }
  async function atualizarPonte() {
    try { pontes = await api("cerebro/ponte") || []; } catch { return; }
    const el = document.getElementById("cbPonte");
    if (el && window.P3.state.route === "cerebro") el.innerHTML = painelPonte();
    else if (!el) clearInterval(pontesTimer);
  }

  // Tudo de uma vez, sem um esperar o outro.
  async function carregar() {
    let semTarefas = false;
    const [pt, grupos, fichas, resumos, tarefas, concluidas] = await Promise.all([
      api("cerebro/ponte").catch(() => pontes), api("cerebro/grupos"), api("cerebro/fichas"), api("cerebro/resumos"),
      api("tarefas").catch(() => { semTarefas = true; return dados.tarefas; }), api("cerebro/concluidas").catch(() => dados.concluidas)
    ]);
    pontes = pt || [];
    dados = { grupos: grupos || [], fichas: fichas || [], resumos: resumos || [], tarefas: tarefas || [], concluidas: concluidas || {}, semTarefas };
    lidoEm = Date.now();
  }

  // As tarefas mudam fora desta tela (outro computador, tela Tarefas, o resumo das 7h). Reler a cada 60 s e ao
  // voltar para a janela; só redesenha se algo mudou, para não atrapalhar quem está digitando ou rolando.
  const assinatura = lst => (lst || []).map(t => `${t.id}|${t.status}|${t.prazo}|${t.responsavel}|${t.titulo}`).join("\n");
  async function atualizarTarefas() {
    const main = document.getElementById("main");
    if (!main || window.P3.state.route !== "cerebro" || document.hidden || !document.getElementById("cbAba")) return;
    if (document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && document.activeElement.type !== "checkbox") return;
    let novas; try { novas = await api("tarefas"); } catch { return; }
    if (!novas || window.P3.state.route !== "cerebro" || (!dados.semTarefas && assinatura(novas) === assinatura(dados.tarefas))) return;
    dados.tarefas = novas; dados.semTarefas = false;
    if (ui.aba === "hoje" || ui.aba === "fichas") desenharAba();
  }
  let tarefasTimer = null;
  document.addEventListener("visibilitychange", () => { if (!document.hidden) atualizarTarefas(); });
  window.addEventListener("focus", atualizarTarefas);

  // Lê do endereço qual aba abrir.
  function lerEndereco(params) {
    const [a, b, c] = params || [];
    Object.assign(ui, { aba: "agenda", grupo: null, ate: "", fichaId: "" });
    if (a === "ficha" && b) Object.assign(ui, { aba: "fichas", fichaId: b });
    else if (a === "grupo" && b) Object.assign(ui, { aba: "grupos", grupo: b, ate: c || "" });
    else if (ABAS.some(([k]) => k === a)) { ui.aba = a; if (a === "busca" && b) ui.busca = b; }
  }

  // A moldura e a Agenda aparecem na hora; o resto entra quando a leitura chega. Trocar de aba não lê tudo de novo:
  // mostra o que já tem e, se passou de um minuto, atualiza por trás.
  async function render(main, params) {
    const ainda = window.P3.vez();
    lerEndereco(params);
    const primeira = !lidoEm;
    desenhar(main);
    // Link para uma ficha ou uma conversa: a página já desce até ela (o núcleo volta ao topo ao trocar de endereço, por isso o tempinho).
    const descer = () => { if (ui.fichaId || ui.grupo) setTimeout(() => { const t = $(".tabs", main); if (ainda() && t) { t.style.scrollMarginTop = "70px"; t.scrollIntoView({ block: "start" }); } }, 80); };
    if (!primeira) descer();
    if (!primeira && Date.now() - lidoEm < 60000) return;
    if (primeira) { await lerEDesenhar(main, ainda, true); descer(); }
    else lerEDesenhar(main, ainda, false); // não segura a tela: o que já estava lido está à vista
  }
  async function lerEDesenhar(main, ainda, primeira) {
    try { await carregar(); }
    catch (e) {
      if (!ainda()) return;
      if (primeira && ui.aba !== "agenda") $("#cbAba", main).innerHTML = `<div class="note bad">${esc(e.message)}</div>`;
      else toast(`Cérebro: não consegui atualizar (${e.message}).`, "bad");
      return;
    }
    if (!ainda()) return;
    desenharTopo();
    // Conversa e busca já abertas não são redesenhadas por cima de quem está lendo.
    const digitando = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && document.activeElement.type !== "checkbox";
    if (primeira ? ui.aba !== "agenda" : (ui.aba === "hoje" || ui.aba === "fichas") && !digitando) desenharAba();
  }

  function kpisTopo() {
    if (!lidoEm) return ABAS.slice(1).map(([, l]) => kpi(l === "Busca" ? "Última mensagem" : l, "…", "lendo")).join("");
    const ativos = dados.grupos.filter(g => g.n7 > 0), msgs7 = ativos.reduce((s, g) => s + Number(g.n7 || 0), 0);
    const ultima = dados.grupos.find(g => g.ultima), fim = dados.fichas.length - ativas().length;
    return kpi("Grupos de trabalho", String(dados.grupos.length), `${ativos.length} com conversa na semana`, "lead", rota("cerebro", "grupos"))
      + kpi("Mensagens na semana", fmt.num(msgs7, 0), "últimos 7 dias", "", rota("cerebro", "grupos"))
      + kpi("Fichas vivas", String(ativas().length), fim ? conta(fim, "concluída", "concluídas") : "usinas, obras e temas", "", rota("cerebro", "fichas"))
      + kpi("Última mensagem", ultima ? esc(quando(ultima.ultima)) : "—", ultima ? esc(ultima.nome) : "ponte desligada?", "", ultima ? rota("cerebro", "grupo", ultima.jid) : "");
  }
  function desenharTopo() {
    const a = document.getElementById("cbPonte"), k = document.getElementById("cbKpis");
    if (a) a.innerHTML = lidoEm ? painelPonte() : "";
    if (k) k.innerHTML = kpisTopo();
  }

  function desenhar(main) {
    main.innerHTML = `
      <div class="head"><div><p class="kicker">WhatsApp</p><h1>Cérebro</h1><p>Tudo o que passa nos grupos de trabalho: resumo do dia, fichas de cada usina e obra, busca em mensagens e áudios.</p></div></div>
      <div id="cbPonte"></div>
      <form class="inline" id="cbBusca" style="margin-bottom:14px;align-items:flex-end">
        <label class="f" style="flex:1 1 320px">Buscar em tudo (mensagens e áudios)<input name="q" value="${esc(ui.busca)}" placeholder="Ex.: garantia do inversor, visita técnica, kWh" autocomplete="off"></label>
        <button class="btn primary" type="submit">Buscar</button>
      </form>
      <div class="kpis" id="cbKpis"></div>
      <div class="tabs section">${ABAS.map(([k, l]) => `<button data-aba="${k}" class="${ui.aba === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <div id="cbAba"></div>`;
    desenharTopo();
    clearInterval(pontesTimer); pontesTimer = setInterval(atualizarPonte, 15000);
    clearInterval(tarefasTimer); tarefasTimer = setInterval(atualizarTarefas, 60000);
    $$(".tabs button", main).forEach(b => b.onclick = () => go(rota("cerebro", b.dataset.aba, b.dataset.aba === "busca" ? ui.busca : "")));
    $("#cbBusca", main).onsubmit = e => { e.preventDefault(); ui.busca = e.target.q.value.trim(); go(rota("cerebro", "busca", ui.busca)); };
    desenharAba();
  }
  function desenharAba() {
    const el = document.getElementById("cbAba"); if (!el) return;
    // A agenda viva (relógios e canal ao vivo) só roda com a aba Agenda na tela.
    if (window.P3_AGENDA) window.P3_AGENDA.parar();
    if (!lidoEm && ui.aba !== "agenda") { el.innerHTML = `<div class="loading">Abrindo o cérebro…</div>`; return; }
    ({ agenda: abaAgenda, hoje: abaHoje, fichas: abaFichas, grupos: abaGrupos, busca: abaBusca })[ui.aba](el);
    if (ui.aba === "hoje" || ui.aba === "fichas") ligar(el);
  }

  // Botões comuns: tique de feito, abrir mídia e abrir a tarefa.
  function ligar(raiz) {
    // Marcar conclui; desmarcar uma já feita reabre. É a mesma função da tela Tarefas.
    $$("[data-tarefa-tique]", raiz).forEach(c => c.onchange = async () => {
      const t = tarefaDe(c.dataset.tarefaTique); if (!t) return;
      const feito = c.checked;
      c.disabled = true;
      try { Object.assign(t, await window.P3_TAREFAS.concluir(t.id, feito)); if (naTela()) desenharAba(); }
      catch (e) { c.checked = !feito; c.disabled = false; toast(e.message, "bad"); }
    });
    $$("[data-midia]", raiz).forEach(b => b.onclick = async e => {
      e.preventDefault();
      try { const r = await api(`cerebro/midia?caminho=${encodeURIComponent(b.dataset.midia)}`); window.open(r.url, "_blank", "noopener"); }
      catch (err) { toast(err.message, "bad"); }
    });
    // A tarefa abre em janela por cima, sem sair do Cérebro; com Ctrl, o link abre a tela Tarefas em outra guia.
    $$('a[href^="#/tarefas/"]', raiz).forEach(a => a.onclick = async e => {
      if (e.ctrlKey || e.metaKey) return;
      const t = tarefaDe(decodeURIComponent(a.getAttribute("href").slice(10))); if (!t) return;
      e.preventDefault();
      await window.P3_TAREFAS.abrir(t);
      atualizarTarefas();
    });
  }

  // Resumo do dia em painel: números do dia no topo, o texto em blocos curtos, prazos agrupados e alertas por ficha.
  function abaHoje(el) {
    const r = dados.resumos[0];
    if (!r) { el.innerHTML = `<div class="note">Ainda não há resumo. Todo dia às 7h o Claude lê o que entrou nos grupos, cria as tarefas e deixa o resumo aqui.</div>`; return; }
    const p = prazos(), alertas = alertasPorFicha();
    const nAlertas = alertas.reduce((s, a) => s + a.itens.length, 0);
    const urg = r.urgentes || [], nt = dados.semTarefas;
    const grupoDe = nome => { const g = dados.grupos.find(x => x.nome === nome || x.jid === nome); return g ? linkGrupo(g.jid, g.nome) : esc(nome); };
    el.innerHTML = `
      ${nt ? `<div class="note warn" style="margin-bottom:12px">Não consegui ler as tarefas agora: os prazos ${dados.tarefas.length ? "são os da última leitura" : "não aparecem"}. Tento de novo sozinho em um minuto.</div>` : ""}
      <div class="cb-numeros">
        ${numero("Atrasadas", nt && !dados.tarefas.length ? "—" : p.atrasadas.length, "tarefas com prazo vencido", p.atrasadas.length ? "bad" : nt ? "" : "ok", "cbPrazos")}
        ${numero("Vencem hoje", nt && !dados.tarefas.length ? "—" : p.hoje.length, fmt.data(hojeISO()), p.hoje.length ? "warn" : "", "cbPrazos")}
        ${numero("Próximos 3 dias", nt && !dados.tarefas.length ? "—" : p.breve.length, "prazos chegando", "", "cbPrazos")}
        ${numero("Alertas", nAlertas, "do cruzamento entre fichas", nAlertas ? "warn" : "ok", "cbAlertas")}
      </div>
      <div class="cb-hoje">
        <div class="card"><div class="cb-card-top"><h2>Resumo de ${esc(fmt.data(r.dia))}</h2><span class="muted">conversas e áudios</span></div>${blocos(r.texto)}</div>
        <div class="stack">
          <div class="card"><h2>Urgente</h2>${urg.length ? `<ol class="cb-urgentes">${urg.map(u => { const t = typeof u === "string" ? u : u.texto || ""; const g = typeof u === "string" ? "" : u.grupo || ""; return `<li><span>${esc(t)}</span>${g ? `<em>${grupoDe(g)}</em>` : ""}</li>`; }).join("")}</ol>` : `<p class="muted" style="margin:0">Nada urgente.</p>`}</div>
          <div class="card" id="cbPrazos"><h2>Prazos</h2>${listaPrazos(p)}</div>
        </div>
      </div>
      ${alertas.length ? `<div class="card section" id="cbAlertas"><div class="cb-card-top"><h2>Cruzamentos</h2><span class="muted">o que só aparece juntando as fichas</span></div>
        <div class="cb-alertas">${alertas.map(a => `<div class="cb-alerta-ficha">
          <div class="cb-alerta-top">${linkFicha(a.ficha.id, a.ficha.nome)}${a.selo}</div>
          ${a.itens.length ? `<ul>${a.itens.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}</div>`).join("")}</div></div>` : ""}
      ${dados.resumos.length > 1 ? `<div class="card section"><h2>Dias anteriores</h2>${dados.resumos.slice(1).map(x => `<details class="cb-dia"><summary>${esc(fmt.data(x.dia))}</summary>${blocos(x.texto)}</details>`).join("")}</div>` : ""}`;
    $$("[data-ir]", el).forEach(b => b.onclick = () => { const alvo = document.getElementById(b.dataset.ir); if (alvo) alvo.scrollIntoView({ behavior: "smooth", block: "start" }); });
  }
  const numero = (rotulo, n, sub, tom, alvo) => `<button type="button" class="cb-numero ${tom}" data-ir="${alvo}"><small>${esc(rotulo)}</small><b>${n}</b><span>${esc(sub)}</span></button>`;

  // Todas as tarefas abertas com prazo, separadas em atrasadas, hoje e próximos 3 dias, com a ficha a que pertencem.
  function prazos() {
    const h = hojeISO(), fichaDe = {};
    // A ficha dona do assunto (usina, obra, cliente) ganha da ficha de pessoa.
    [...dados.fichas].sort((a, b) => (a.tipo === "pessoa") - (b.tipo === "pessoa"))
      .forEach(x => (x.pendencias || []).forEach(i => { if (i && i.tarefa_id && !fichaDe[i.tarefa_id]) fichaDe[i.tarefa_id] = x; }));
    const p = { atrasadas: [], hoje: [], breve: [] };
    dados.tarefas.filter(t => t.status !== "concluida" && t.status !== "entregue" && t.prazo).forEach(t => {
      const n = dias(t.prazo.slice(0, 10), h), item = { t, n, ficha: fichaDe[t.id] };
      if (n > 0) p.atrasadas.push(item); else if (n === 0) p.hoje.push(item); else if (n >= -3) p.breve.push(item);
    });
    p.atrasadas.sort((a, b) => b.n - a.n); p.breve.sort((a, b) => b.n - a.n);
    return p;
  }
  function listaPrazos(p) {
    const linha = ({ t, n, ficha }) => `<li><input type="checkbox" class="cb-prazo-ok" data-tarefa-tique="${esc(t.id)}" aria-label="Marcar como feito: ${esc(t.titulo)}" title="Marcar como feito"><span class="cb-prazo-dia ${n > 0 ? "bad" : n === 0 ? "warn" : ""}">${n > 0 ? `${n} d` : n === 0 ? "hoje" : ddmm(t.prazo)}</span><span class="cb-prazo-txt">${ver.tarefa(t.id, t.titulo)}${ficha ? `<small>${linkFicha(ficha.id, ficha.nome)}</small>` : ""}</span><em>${esc(t.responsavel || "")}</em></li>`;
    const grupo = (titulo, lst, max) => lst.length ? `<details class="cb-prazos" open><summary>${titulo} <span class="muted">(${lst.length})</span></summary><ul>${lst.slice(0, max || 99).map(linha).join("")}</ul>${max && lst.length > max ? `<details class="cb-mais"><summary>ver mais ${lst.length - max}</summary><ul>${lst.slice(max).map(linha).join("")}</ul></details>` : ""}</details>` : "";
    const html = grupo("Vencem hoje", p.hoje) + grupo("Próximos 3 dias", p.breve) + grupo("Atrasadas", p.atrasadas, 6);
    return html || `<p class="muted" style="margin:0">Nenhum prazo nos próximos dias.</p>`;
  }
  // Alertas gravados nas fichas + datas de período perto de hoje, um quadro por ficha.
  function alertasPorFicha() {
    return ativas().map(x => {
      const d = x.periodo && x.periodo.fim ? dias(x.periodo.fim, hojeISO()) : null;
      const selo = d !== null && d >= -7 && d <= 3 ? seloPeriodo(x.periodo) : "";
      const itens = (x.alertas || []).map(a => typeof a === "string" ? a : a.texto || "").filter(Boolean);
      return { ficha: x, selo, itens };
    }).filter(a => a.itens.length || a.selo);
  }
  // Texto do resumo em blocos: cada parágrafo que começa com **Título.** vira um bloco com título e cor.
  const negrito = s => s.replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  function blocos(t) {
    return `<div class="cb-resumo">${esc(t || "").split(/\n{2,}/).map(bloco => {
      const linhas = bloco.split("\n");
      if (linhas.every(l => /^\s*[-•]/.test(l))) return `<ul class="cb-itens">${linhas.map(l => `<li>${negrito(l.replace(/^\s*[-•]\s*/, ""))}</li>`).join("")}</ul>`;
      const corpo = s => negrito(s).replace(/\s\((\d{1,2})\)\s/g, "<br>($1) ").replace(/\n/g, "<br>");
      const m = bloco.match(/^\*\*(.+?)\*\*\s*([\s\S]*)$/);
      if (!m) return `<p>${corpo(bloco)}</p>`;
      const titulo = m[1].replace(/[.:—–-]\s*$/, "").trim();
      const tom = /sem mensagens|captura|parad|desligad/i.test(titulo) ? "bad" : /cruzamento/i.test(titulo) ? "info" : /vencid|vencendo|urgent|prazo/i.test(titulo) ? "warn" : "";
      return `<section class="cb-bloco ${tom}"><h3>${negrito(titulo)}</h3>${m[2].trim() ? `<p>${corpo(m[2])}</p>` : ""}</section>`;
    }).join("")}</div>`;
  }

  function abaFichas(el) {
    const tipos = { usina: "Usina", obra: "Obra", cliente: "Cliente", fornecedor: "Fornecedor", tema: "Tema", pessoa: "Pessoa" };
    const f = ui.ficha.toLowerCase();
    // Fichas que pedem atenção (alerta do cruzamento ou tarefa atrasada) vêm primeiro; as concluídas ficam numa seção embaixo.
    const peso = x => (x.alertas || []).length * 2 + atrasadas(x);
    const uma = ui.fichaId ? dados.fichas.find(x => x.id === ui.fichaId) : null;
    if (ui.fichaId && !uma) { el.innerHTML = `<div class="note warn">Esta ficha não existe mais. ${lk(rota("cerebro", "fichas"), "Ver todas as fichas")}</div>`; return; }
    const filtradas = uma ? [uma] : dados.fichas.filter(x => !f || `${x.nome} ${x.situacao || ""}`.toLowerCase().includes(f));
    const lista = filtradas.filter(x => !concluida(x))
      .map((x, i) => [x, i]).sort((a, b) => peso(b[0]) - peso(a[0]) || a[1] - b[1]).map(a => a[0]);
    const feitas = filtradas.filter(concluida).sort((a, b) => String(dados.concluidas[b.id]).localeCompare(String(dados.concluidas[a.id])));
    const nomeFicha = id => (dados.fichas.find(z => z.id === id) || {}).nome;
    const cartao = x => {
      const fim = concluida(x), min = !uma && (fim || minimizadas.has(x.id));
      const atr = fim ? 0 : atrasadas(x), lig = (x.ligacoes || []).filter(l => nomeFicha(l.id));
      const resumo = String(x.situacao || "").split(/(?<=\.)\s/)[0].slice(0, 160);
      return `
        <div class="card cb-ficha ${min ? "min" : ""} ${fim ? "feita" : ""}">
          <div class="cb-ficha-top">
            ${uma ? "" : `<button type="button" class="cb-min" data-min="${esc(x.id)}" aria-expanded="${!min}" title="${min ? "Abrir a ficha" : "Minimizar a ficha"}">${min ? "▸" : "▾"}</button>`}
            <h2>${uma ? esc(x.nome) : linkFicha(x.id, x.nome)}</h2>
            <span class="cb-selos">${fim ? badge(`✓ Concluída ${ddmm(String(dados.concluidas[x.id]).slice(0, 10))}`, "ok") : `${seloPeriodo(x.periodo)}${atr ? badge(`${atr} atrasada${atr > 1 ? "s" : ""}`, "bad") : ""}${(x.alertas || []).length ? badge(`⚠ ${x.alertas.length}`, "warn") : ""}`}${badge(tipos[x.tipo] || x.tipo, x.tipo === "obra" ? "info" : x.tipo === "usina" ? "ok" : "")}</span></div>
          <p class="cb-sit-curta">${esc(resumo || "Sem situação registrada.")}</p>
          <div class="cb-ficha-corpo">
          ${x.periodo && x.periodo.fim ? `<p class="muted cb-periodo">${esc(x.periodo.texto || "Período")}: ${x.periodo.inicio && x.periodo.inicio !== x.periodo.fim ? `${ddmm(x.periodo.inicio)} a ` : ""}${ddmm(x.periodo.fim)}</p>` : ""}
          <p class="cb-sit">${esc(x.situacao || "Sem situação registrada.")}</p>
          ${(x.alertas || []).map(a => `<div class="note warn cb-alerta">${esc(typeof a === "string" ? a : a.texto || "")}</div>`).join("")}
          <details open><summary>Pendências (${(x.pendencias || []).length})</summary>${pendencias(x.pendencias)}</details>
          ${lig.length ? `<details open><summary>Ligada a (${lig.length})</summary><ul class="cb-itens">${lig.map(l => `<li>${linkFicha(l.id, nomeFicha(l.id))}${l.motivo ? ` <small>· ${esc(l.motivo)}</small>` : ""}</li>`).join("")}</ul></details>` : ""}
          <details><summary>Decisões (${(x.decisoes || []).length})</summary>${itens(x.decisoes, "Nenhuma decisão registrada.")}</details>
          ${(x.valores || []).length ? `<details><summary>Valores combinados (${x.valores.length})</summary>${itens(x.valores, "")}</details>` : ""}
          ${(x.documentos || []).length ? `<details><summary>Documentos (${x.documentos.length})</summary><ul class="cb-itens">${x.documentos.map(d => `<li>${d.midia ? `<a href="#" data-midia="${esc(d.midia)}">${esc(d.nome || "arquivo")}</a>` : esc(d.nome || "")}${d.data ? ` <small class="muted">${esc(fmt.data(d.data))}</small>` : ""}</li>`).join("")}</ul></details>` : ""}
          ${(x.contatos || []).length ? `<details><summary>Contatos</summary>${itens(x.contatos.map(c => typeof c === "string" ? c : `${c.nome || ""}${c.papel ? " — " + c.papel : ""}${c.telefone ? " · " + c.telefone : ""}`), "")}</details>` : ""}
          ${x.usina_id || x.obra_id ? `<p class="cb-rodape">No cadastro: ${[x.usina_id && ver.usina(x.usina_id), x.obra_id && ver.obra(x.obra_id, "abrir a obra")].filter(Boolean).join(" · ")}</p>` : ""}
          <p class="muted cb-rodape">${(x.grupos || []).map(g => { const gr = dados.grupos.find(z => z.jid === g || z.nome === g); return gr ? linkGrupo(gr.jid, gr.nome) : esc(g); }).join(" · ")}${(x.grupos || []).length ? " · " : ""}atualizada ${esc(quando(x.atualizado_em))}</p>
          </div>
          <div class="cb-ficha-acoes">${fim
            ? `<button type="button" class="btn ghost sm" data-reabrir="${esc(x.id)}">↺ Reabrir</button>`
            : `<button type="button" class="btn sm cb-concluir" data-concluir="${esc(x.id)}">✓ Concluir ficha</button>`}</div>
        </div>`;
    };
    el.innerHTML = uma ? `<p style="margin:0 0 12px"><a class="btn ghost sm" href="${esc(rota("cerebro", "fichas"))}">‹ Todas as fichas</a></p><div class="cb-fichas" style="grid-template-columns:minmax(0,1fr)">${cartao(uma)}</div>` : `
      <form class="inline" id="cbFiltroFicha" style="margin-bottom:12px;align-items:flex-end"><label class="f" style="flex:1 1 260px">Filtrar fichas<input name="f" value="${esc(ui.ficha)}" placeholder="Nome da usina, obra, cliente…" autocomplete="off"></label>${ui.ficha ? `<button type="button" class="btn ghost sm" id="cbLimpaFicha">Ver todas</button>` : ""}
        ${lista.length ? `<button type="button" class="btn ghost sm" id="cbMinTodas">${lista.every(x => minimizadas.has(x.id)) ? "▾ Abrir todas" : "▸ Minimizar todas"}</button>` : ""}</form>
      ${lista.length ? `<div class="cb-fichas">${lista.map(cartao).join("")}</div>` : `<div class="note">${dados.fichas.length ? (feitas.length ? "Nenhuma ficha ativa com esse nome." : "Nenhuma ficha com esse nome.") : "As fichas vivas aparecem aqui conforme o Claude lê as conversas."}</div>`}
      ${feitas.length ? `<details class="cb-concluidas section" ${ui.ficha || ui.verConcluidas ? "open" : ""}><summary>✓ Concluídas <span class="badge ok">${feitas.length}</span> <small>obras entregues e assuntos resolvidos</small></summary>
        <div class="cb-fichas">${feitas.map(cartao).join("")}</div></details>` : ""}`;
    const redesenhar = () => { abaFichas(el); ligar(el); };
    // Minimizar: nas ativas fica guardado no aparelho; nas concluídas só abre para olhar.
    $$("[data-min]", el).forEach(b => b.onclick = () => {
      const id = b.dataset.min, c = b.closest(".cb-ficha");
      if (uma || c.classList.contains("feita")) { c.classList.toggle("min"); b.textContent = c.classList.contains("min") ? "▸" : "▾"; return; }
      minimizadas.has(id) ? minimizadas.delete(id) : minimizadas.add(id); guardarMin(); redesenhar();
    });
    const todas = $("#cbMinTodas", el);
    if (todas) todas.onclick = () => { const fechar = !lista.every(x => minimizadas.has(x.id)); lista.forEach(x => fechar ? minimizadas.add(x.id) : minimizadas.delete(x.id)); guardarMin(); redesenhar(); };
    const det = $(".cb-concluidas", el);
    if (det) det.ontoggle = () => { ui.verConcluidas = det.open; };
    const marcar = async (id, sim) => {
      const x = dados.fichas.find(z => z.id === id) || { nome: id };
      if (sim && !await confirmar("Concluir ficha", `Marcar <b>${esc(x.nome)}</b> como concluída? Ela sai das fichas ativas e do Resumo do dia e fica guardada em Concluídas, lá embaixo. Dá para reabrir quando quiser.`, "Concluir")) return;
      try { dados.concluidas = await api("cerebro/concluidas", { method: "PUT", body: { id, nome: x.nome, concluida: sim } }) || {}; toast(sim ? "Ficha concluída. Está em Concluídas, lá embaixo." : "Ficha reaberta.", "ok"); if (!naTela()) return; const y = window.scrollY; desenharTopo(); if (ui.aba === "fichas") desenharAba(); window.scrollTo(0, y); }
      catch (e) { toast(e.message, "bad"); }
    };
    $$("[data-concluir]", el).forEach(b => b.onclick = () => marcar(b.dataset.concluir, true));
    $$("[data-reabrir]", el).forEach(b => b.onclick = () => marcar(b.dataset.reabrir, false));
    const limpa = $("#cbLimpaFicha", el);
    if (limpa) limpa.onclick = () => { ui.ficha = ""; redesenhar(); };
    const fm = $("#cbFiltroFicha", el); if (!fm) return;
    fm.f.oninput = () => { ui.ficha = fm.f.value; const pos = fm.f.selectionStart; redesenhar(); const i = $("#cbFiltroFicha", el).f; i.focus(); i.setSelectionRange(pos, pos); };
    fm.onsubmit = e => e.preventDefault();
  }

  // Agenda viva: a tela fica em views-agenda.js.
  function abaAgenda(el) {
    if (!window.P3_AGENDA) { el.innerHTML = `<div class="note">A agenda ainda não está pronta neste aparelho. Recarregue a página.</div>`; return; }
    window.P3_AGENDA.render(el).catch(e => toast(e.message, "bad"));
  }

  async function abaGrupos(el) {
    if (ui.grupo) return conversa(el, ui.grupo, ui.ate);
    const f = ui.filtroGrupo.toLowerCase();
    const lista = dados.grupos.filter(g => !f || (g.nome || "").toLowerCase().includes(f));
    el.innerHTML = `
      <form class="inline" id="cbFiltroGrupo" style="margin-bottom:12px"><label class="f" style="flex:1 1 260px">Filtrar grupos<input name="f" value="${esc(ui.filtroGrupo)}" placeholder="Ex.: nome do cliente, da usina ou da obra" autocomplete="off"></label></form>
      <div class="table-wrap"><table><thead><tr><th>Grupo</th><th class="n">Últimos 7 dias</th><th class="n">Total</th><th>Última mensagem</th></tr></thead><tbody>
        ${lista.slice(0, 400).map(g => `<tr class="clickable" data-go="${esc(rota("cerebro", "grupo", g.jid))}"><td>${esc(g.nome || g.jid)}</td><td class="n">${g.n7 ? `<b>${g.n7}</b>` : "—"}</td><td class="n">${fmt.num(g.total || 0, 0)}</td><td>${esc(quando(g.ultima))}</td></tr>`).join("")}
      </tbody></table></div>`;
    const fm = $("#cbFiltroGrupo", el);
    fm.f.oninput = () => { ui.filtroGrupo = fm.f.value; const pos = fm.f.selectionStart; abaGrupos(el); const i = $("#cbFiltroGrupo", el).f; i.focus(); i.setSelectionRange(pos, pos); };
    fm.onsubmit = e => e.preventDefault();
  }

  // Com "ate" (data e hora de uma mensagem achada na busca), abre a conversa em volta dela: até 6 horas depois; se o
  // grupo falou tanto que a mensagem ficou de fora, vai só até ela.
  async function conversa(el, jid, ate) {
    const g = dados.grupos.find(x => x.jid === jid) || { nome: jid }, ainda = window.P3.vez();
    el.innerHTML = `<div class="loading">Abrindo a conversa…</div>`;
    const alvo = ate ? Date.parse(ate) : NaN, ehAlvo = m => Date.parse(m.enviado_em) === alvo;
    const ler = quandoIso => api(`cerebro/conversa?jid=${encodeURIComponent(jid)}${quandoIso ? `&ate=${encodeURIComponent(quandoIso)}` : ""}`);
    let msgs;
    try {
      msgs = await ler(alvo ? new Date(alvo + 6 * 3600000).toISOString() : "");
      if (alvo && !msgs.some(ehAlvo)) msgs = await ler(ate);
    } catch (e) { if (ainda()) el.innerHTML = `<div class="note bad">${esc(e.message)}</div>`; return; }
    if (!ainda()) return;
    const ficha = dados.fichas.find(x => (x.grupos || []).some(z => z === jid || z === g.nome));
    const cadastro = [g.usina_id && ver.usina(g.usina_id), g.obra_id && ver.obra(g.obra_id, "abrir a obra")].filter(Boolean);
    el.innerHTML = `
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:12px;flex-wrap:wrap"><a class="btn ghost sm" href="${esc(rota("cerebro", "grupos"))}">‹ Grupos</a><h2 style="margin:0">${esc(g.nome)}</h2>${ficha ? `<span class="muted">· ficha: ${linkFicha(ficha.id, ficha.nome)}</span>` : ""}${cadastro.length ? `<span class="muted">· ${cadastro.join(" · ")}</span>` : ""}</div>
      ${alvo ? `<div class="note info" style="margin-bottom:12px">Conversa em volta de ${esc(quando(ate))}. ${linkGrupo(jid, "Ver as mais recentes")}</div>` : ""}
      ${ficha && !alvo ? `<div class="note" style="margin-bottom:12px"><b>Situação:</b> ${esc(ficha.situacao || "—")}</div>` : ""}
      <div class="card cb-conversa">${msgs.length ? msgs.map(m => mensagem(m)).join("") : `<p class="muted">Nenhuma mensagem ainda.</p>`}</div>
      <p class="muted" style="font-size:11.5px">Mostrando ${conta(msgs.length, "mensagem", "mensagens")}${alvo ? "" : ", as mais recentes"}.</p>`;
    ligar(el);
    const c = $(".cb-conversa", el), achada = alvo ? $$(".cb-msg", c).find(x => Date.parse(x.dataset.em) === alvo) : null;
    if (achada) { achada.style.outline = "2px solid var(--brand-2)"; achada.style.outlineOffset = "2px"; c.scrollTop = achada.offsetTop - c.offsetTop - c.clientHeight / 3; }
    else c.scrollTop = c.scrollHeight;
  }

  async function abaBusca(el) {
    if (!ui.busca) { el.innerHTML = `<div class="note">Escreva acima o que procura: nome de cliente, usina, equipamento, valor… A busca olha as mensagens e o texto dos áudios.</div>`; return; }
    const ainda = window.P3.vez();
    el.innerHTML = `<div class="loading">Buscando…</div>`;
    let r;
    try { r = await api(`cerebro/buscar?q=${encodeURIComponent(ui.busca)}`); } catch (e) { if (ainda()) el.innerHTML = `<div class="note bad">${esc(e.message)}</div>`; return; }
    if (!ainda()) return;
    el.innerHTML = r.length
      ? `<p class="muted">${conta(r.length, "resultado", "resultados")} para "${esc(ui.busca)}". Os que têm todas as palavras vêm primeiro; toque no nome do grupo para abrir a conversa naquela data.</p><div class="card cb-conversa cb-busca">${r.map(m => mensagem(m, ui.busca, true)).join("")}</div>`
      : `<div class="note">Nada encontrado para "${esc(ui.busca)}".</div>`;
    ligar(el);
  }

  window.P3.register("cerebro", { render });
})();

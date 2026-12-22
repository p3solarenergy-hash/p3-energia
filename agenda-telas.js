/*
  Agenda viva — desenho das visões (Dia, Semana e Mês) em HTML puro, a partir dos itens de agenda.js.
  Só devolve strings; quem liga cliques, Realtime e relógios é a tela (views-agenda.js).

  ctx = { visao, dia: "AAAA-MM-DD", agoraMs, quem: "todos"|"Eduardo"|"Rafael", esc, aoVivo: "ligado"|"caido", novos: Set<id>, tudo: true mostra todos os atrasados }
  Cada visão recebe todos os itens e aplica o filtro de ctx.quem. Todo texto passa por ctx.esc.
  Datas por conta em UTC e hora de Brasília por conta explícita (-3 h): nada depende do fuso do aparelho.
*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./agenda"));
  else root.P3_AGENDA_TELAS = factory(root.P3_AGENDA_DADOS);
})(typeof self !== "undefined" ? self : this, function (A) {
  "use strict";
  const DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  const SEMANA = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
  const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  const FONTE = { tarefa: "Tarefa", google: "Google", whatsapp: "WhatsApp", ficha: "Ficha", fechamento: "Fechamento", financeiro: "Financeiro",
    custo: "Custo", parcela: "Parcela", obra: "Obra", laudo: "Laudo" };
  const LEGENDA = [["tarefa", "Tarefa"], ["google", "Google"], ["whatsapp", "WhatsApp e fichas"], ["fechamento", "Fechamento"],
    ["financeiro", "Financeiro"], ["parcela", "Parcela"], ["obra", "Obra e laudo"]];
  const MARCOS_MES = ["fechamento", "financeiro", "parcela"];
  const INICIO_DIA = 7 * 60, FIM_DIA = 20 * 60, DURACAO_PADRAO = 60;

  const p2 = v => String(v).padStart(2, "0");
  const somaDias = (dia, n) => { const d = new Date(dia + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const diaSemana = dia => new Date(dia + "T12:00:00Z").getUTCDay();
  const segunda = dia => somaDias(dia, -((diaSemana(dia) + 6) % 7));
  const ddmm = dia => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
  const minutos = h => { const [a, b] = h.split(":").map(Number); return a * 60 + b; };
  const hhmm = m => `${p2(Math.floor(m / 60))}:${p2(m % 60)}`;
  const hh = h => { const m = minutos(h); return `${Math.floor(m / 60)}h${m % 60 ? p2(m % 60) : ""}`; };
  const curto = q => (q === "Eduardo" ? "Edu" : q === "Rafael" ? "Rafa" : "");
  const duracao = i => (Number(i.duracao) > 0 ? Number(i.duracao) : DURACAO_PADRAO);
  const pct = v => Math.round(v * 100) / 100;
  const pessoas = ctx => (ctx.quem === "Eduardo" || ctx.quem === "Rafael" ? [ctx.quem] : ["Eduardo", "Rafael"]);

  // Conflitos do dia, só das pessoas que estão na tela (o filtro deixa passar "os dois", que geram conflito da outra pessoa).
  const conflitosDe = (itens, dia, ctx) => A.conflitos(itens, dia).filter(c => pessoas(ctx).includes(c.quem));
  const textoConflito = c => `${curto(c.quem)} em ${c.titulos.length} lugares às ${hh(c.hora)}`;

  function classes(i, ctx, extra) {
    const c = [extra, `ag-f-${i.fonte}`, `ag-${A.estado(i, ctx.agoraMs)}`];
    if (i.quem == null) c.push("ag-ambos");
    if (ctx.novos && ctx.novos.has(i.id)) c.push("ag-novo");
    return c.join(" ");
  }
  // Item com link abre a tela dele; Google (sem link) abre só um balão com local e descrição.
  const TECLA = ` role="button" tabindex="0"`; // Enter e espaço funcionam como o clique
  const clique = (i, esc) => (i.link ? ` data-ag-item="${esc(i.id)}"${TECLA}` : i.fonte === "google" ? ` data-ag-info="${esc(i.id)}"${TECLA}` : "");
  const ponto = i => `<span class="ag-ponto ag-f-${i.fonte}"></span>`;
  function acoes(i, esc) {
    const id = esc(i.id);
    // Tarefa: concluir (ou reabrir) e editar ali mesmo, sem ir para a tela de Tarefas.
    if (i.fonte === "tarefa")
      return `<span class="ag-acoes">${i.feito ? `<button type="button" class="ag-acao" data-ag-reabrir="${id}" title="Reabrir" aria-label="Reabrir">↺</button>`
        : `<button type="button" class="ag-acao" data-ag-concluir="${id}" title="Concluir" aria-label="Concluir">✓</button>`}`
        + `<button type="button" class="ag-acao" data-ag-editar="${id}" title="Editar" aria-label="Editar">✎</button></span>`;
    if (i.fonte !== "whatsapp") return "";
    return `<span class="ag-acoes">${i.feito ? "" : `<button type="button" class="ag-acao" data-ag-feito="${id}" title="Marcar como feito" aria-label="Marcar como feito">✓</button>`}`
      + `<button type="button" class="ag-acao" data-ag-remover="${id}" title="Tirar da agenda" aria-label="Tirar da agenda">✕</button>`
      + `<button type="button" class="ag-acao" data-ag-conversa="${id}" title="Abrir a conversa" aria-label="Abrir a conversa">💬</button></span>`;
  }

  function periodo(ctx) {
    const hoje = A.hojeBrasilia(ctx.agoraMs);
    if (ctx.visao === "semana") {
      const ini = segunda(ctx.dia), fim = somaDias(ini, 6);
      return ini.slice(5, 7) === fim.slice(5, 7) ? `${ini.slice(8, 10)} a ${ddmm(fim)}` : `${ddmm(ini)} a ${ddmm(fim)}`;
    }
    if (ctx.visao === "mes") return `${MESES[Number(ctx.dia.slice(5, 7)) - 1]} ${ctx.dia.slice(0, 4)}`;
    return `${DIAS[diaSemana(ctx.dia)]} ${ddmm(ctx.dia)}${ctx.dia === hoje ? " · hoje" : ""}`;
  }

  function topo(ctx) {
    const pill = (attr, valor, rotulo, on) => `<button type="button" class="ag-pill${on ? " on" : ""}" ${attr}="${valor}">${rotulo}</button>`;
    const visoes = [["hoje", "Dia"], ["semana", "Semana"], ["mes", "Mês"]].map(([v, r]) => pill("data-ag-visao", v, r, ctx.visao === v)).join("");
    const quem = [["todos", "Os dois"], ["Eduardo", "Eduardo"], ["Rafael", "Rafa"]].map(([v, r]) => pill("data-ag-quem", v, r, (ctx.quem || "todos") === v)).join("");
    const legenda = LEGENDA.map(([f, r]) => `<span><i class="ag-f-${f}"></i>${r}</span>`).join("");
    const vivo = ctx.aoVivo === "caido" ? `<span class="ag-vivo caido">reconectando…</span>` : `<span class="ag-vivo">ao vivo ●</span>`;
    return `<div class="ag-topo"><div class="ag-grupo">${visoes}</div><div class="ag-grupo">${quem}</div>`
      + `<div class="ag-grupo ag-nav"><button type="button" class="ag-seta" data-ag-andar="-1" title="Anterior" aria-label="Anterior">‹</button>`
      + `<span class="ag-periodo">${ctx.esc(periodo(ctx))}</span><button type="button" class="ag-seta" data-ag-andar="1" title="Próximo" aria-label="Próximo">›</button>`
      + `<button type="button" class="ag-pill" data-ag-hoje>Hoje</button></div>`
      + `<button type="button" class="ag-pill ag-nova" data-ag-nova="${ctx.dia}">+ Tarefa</button><div class="ag-legenda">${legenda}</div>${vivo}</div>`;
  }

  // ----- Hoje -----
  function painelAgora(itens, ctx) {
    const esc = ctx.esc, hoje = A.hojeBrasilia(ctx.agoraMs);
    // Inclui o que começou ontem e passou da meia-noite.
    const agora = itens.filter(i => i.hora && A.estado(i, ctx.agoraMs) === "acontecendo");
    const cartoes = agora.map(i => {
      const ini = Date.parse(`${i.dia}T${i.hora}:00-03:00`), dur = duracao(i);
      const feito = Math.min(100, Math.max(0, Math.round((ctx.agoraMs - ini) / 600 / dur)));
      const fim = hhmm((minutos(i.hora) + dur) % 1440);
      const quem = i.quem ? `${esc(i.quem)} · ` : "";
      return `<div class="${classes(i, ctx, "ag-grande")}"${clique(i, esc)}><b>${esc(i.titulo)}</b>`
        + `<span>${quem}${i.hora}–${fim} · ${FONTE[i.fonte] || ""}</span><div class="ag-barra"><i style="width:${feito}%"></i></div>${acoes(i, esc)}</div>`;
    }).join("");

    const at = A.atencao(itens, ctx.agoraMs, ctx.tudo ? Infinity : undefined);
    const mais = (texto, cls) => `<div class="ag-li${cls}" data-ag-tudo="${ctx.tudo ? "" : "1"}"${TECLA}><span>${texto}</span></div>`;
    const linhas = [];
    for (const i of at.atrasados) {
      const quando = i.hora && i.dia === hoje ? `atrasado desde ${hh(i.hora)}` : `venceu ${ddmm(i.dia)}`;
      linhas.push(`<div class="ag-li ag-li-atrasado"${clique(i, esc)}>${ponto(i)}<span>${esc(i.titulo)}${i.quem ? ` (${curto(i.quem)})` : ""} · ${quando}</span>${acoes(i, esc)}</div>`);
    }
    if (at.maisAtrasados) linhas.push(mais(`+${at.maisAtrasados} ${at.maisAtrasados > 1 ? "atrasados" : "atrasado"} · ver todos`, " ag-li-atrasado"));
    for (const c of conflitosDe(itens, ctx.dia, ctx))
      linhas.push(`<div class="ag-li ag-li-conflito">⚠ <span>${ctx.dia === hoje ? "" : `${DIAS[diaSemana(ctx.dia)]} ${ddmm(ctx.dia)}: `}${esc(textoConflito(c))}</span></div>`);
    for (const i of at.marcos) linhas.push(`<div class="ag-li"${clique(i, esc)}>${ponto(i)}<span>${esc(i.titulo)} · hoje</span></div>`);
    if (at.maisMarcos) linhas.push(mais(`+${at.maisMarcos} para hoje · ver todos`, ""));
    if (ctx.tudo && (at.atrasados.length > 8 || at.marcos.length > 8)) linhas.push(mais("mostrar menos", ""));

    const prox = A.proximas(itens, ctx.agoraMs).map(i => `<div class="ag-li"${clique(i, esc)}>${ponto(i)}`
      + `<span>${i.dia === hoje ? "" : "amanhã "}${i.hora} ${esc(i.titulo)}${i.quem ? ` · ${curto(i.quem)}` : ""}</span><span class="ag-conta">${esc(A.contagem(i.faltaMin))}</span>${acoes(i, esc)}</div>`).join("");

    return `<div class="ag-lado"><section class="ag-box"><h4>Acontecendo agora</h4>${cartoes || `<p class="ag-vazio-txt">Nada agora.</p>`}</section>`
      + `<section class="ag-box${linhas.length ? " ag-box-alerta" : ""}"><h4>Precisa de atenção</h4>${linhas.join("") || `<p class="ag-vazio-txt">Tudo em dia.</p>`}</section>`
      + `<section class="ag-box"><h4>Próximas</h4>${prox || `<p class="ag-vazio-txt">Nada marcado para hoje e amanhã.</p>`}</section></div>`;
  }

  // Coloca lado a lado os itens que se cruzam na mesma faixa.
  function colunas(lista) {
    const out = [];
    let grupo = [], fimGrupo = -1;
    const fecha = () => { const n = Math.max(1, ...grupo.map(g => g.col + 1)); grupo.forEach(g => { g.n = n; }); };
    for (const x of lista) {
      if (grupo.length && x.ini >= fimGrupo) { fecha(); grupo = []; }
      const ocupadas = grupo.filter(g => g.fim > x.ini).map(g => g.col);
      let col = 0; while (ocupadas.includes(col)) col++;
      const y = Object.assign({}, x, { col });
      grupo.push(y); out.push(y); fimGrupo = Math.max(fimGrupo, x.fim);
    }
    if (grupo.length) fecha();
    return out;
  }

  function hoje(itens, ctx) {
    const esc = ctx.esc, lista = A.filtrar(itens, ctx.quem), dia = A.doDia(lista, ctx.dia);
    const comHora = dia.filter(i => i.hora).map(i => { const ini = minutos(i.hora); return { i, ini, fim: Math.min(ini + duracao(i), 1440) }; });
    let ini = INICIO_DIA, fim = FIM_DIA;
    for (const x of comHora) { ini = Math.min(ini, Math.floor(x.ini / 60) * 60); fim = Math.max(fim, Math.ceil(x.fim / 60) * 60); }
    const total = fim - ini, horas = total / 60;
    const ehHoje = ctx.dia === A.hojeBrasilia(ctx.agoraMs);
    const agoraMin = Math.floor(((ctx.agoraMs - 3 * 3600000) % 86400000 + 86400000) % 86400000 / 60000);
    const linhaAgora = ehHoje && agoraMin >= ini && agoraMin <= fim ? pct((agoraMin - ini) / total * 100) : null;

    const rotulos = [];
    for (let h = ini; h < fim; h += 60) rotulos.push(`<span style="top:${pct((h - ini) / total * 100)}%">${p2(h / 60)}h</span>`);
    if (linhaAgora != null) rotulos.push(`<span class="ag-agora-hora" style="top:${linhaAgora}%">${hhmm(agoraMin)}</span>`);

    const faixas = pessoas(ctx).map(p => {
      const dele = colunas(comHora.filter(x => x.i.quem == null || x.i.quem === p));
      const blocos = dele.map(x => {
        const top = pct((x.ini - ini) / total * 100), alt = pct((x.fim - x.ini) / total * 100), larg = pct(100 / x.n);
        const est = A.estado(x.i, ctx.agoraMs), nota = { feito: " · feito", acontecendo: " · acontecendo", em_breve: " · em breve", atrasado: " · atrasado" }[est] || "";
        return `<div class="${classes(x.i, ctx, "ag-item")}"${clique(x.i, esc)} style="top:${top}%;height:${alt}%;left:${pct(x.col * larg)}%;width:${larg}%">`
          + `<b>${x.i.hora} ${esc(x.i.titulo)}</b><small>${FONTE[x.i.fonte] || ""}${nota}</small>${acoes(x.i, esc)}</div>`;
      }).join("");
      const linha = linhaAgora != null ? `<div class="ag-agora-linha" style="top:${linhaAgora}%"></div>` : "";
      return `<div class="ag-coluna"><div class="ag-nome">${p === "Rafael" ? "Rafa" : "Eduardo"}</div><div class="ag-faixa">${blocos}${linha}</div></div>`;
    }).join("");

    const inteiro = dia.filter(i => !i.hora).map(i => `<div class="${classes(i, ctx, "ag-chip")}"${clique(i, esc)}>`
      + `<span class="ag-tit">${esc(i.titulo)}</span>${acoes(i, esc)}</div>`).join("");

    return `<div class="ag-hoje">${painelAgora(lista, ctx)}<div class="ag-dia">`
      + (inteiro ? `<div class="ag-diainteiro">${inteiro}</div>` : "")
      + `<div class="ag-pistas" style="--ag-horas:${horas}"><div class="ag-coluna ag-col-horas"><div class="ag-nome">&nbsp;</div><div class="ag-horas">${rotulos.join("")}</div></div>${faixas}</div>`
      + `</div></div>`;
  }

  // ----- Semana -----
  function semana(itens, ctx) {
    const esc = ctx.esc, lista = A.filtrar(itens, ctx.quem), hoje = A.hojeBrasilia(ctx.agoraMs), ini = segunda(ctx.dia);
    const cartoes = [];
    for (let k = 0; k < 7; k++) {
      const d = somaDias(ini, k), doDia = A.doDia(lista, d), oc = A.ocupacao(lista, d);
      const cls = ["ag-diacard", d === hoje ? "ag-hojecard" : "", oc.nivel === "cheio" ? "ag-cheio" : "", doDia.length ? "" : "ag-semitem"].filter(Boolean).join(" ");
      const chips = doDia.map(i => `<div class="${classes(i, ctx, "ag-chip")}"${clique(i, esc)}><b>${i.hora || "—"}</b>`
        + `<span class="ag-tit">${esc(i.titulo)}</span>${i.quem ? `<span class="ag-marca">${i.quem === "Eduardo" ? "E" : "R"}</span>` : ""}${acoes(i, esc)}</div>`).join("");
      const avisos = conflitosDe(lista, d, ctx).map(c => `<div class="ag-aviso" data-ag-dia="${d}"${TECLA}>⚠ ${esc(textoConflito(c))}</div>`).join("");
      cartoes.push(`<div class="${cls}"><h5 data-ag-dia="${d}"${TECLA} title="Abrir o dia">${SEMANA[k]} ${Number(d.slice(8, 10))}${d === hoje ? ` <span class="ag-selo-hoje">hoje</span>` : ""}<button type="button" class="ag-mais-dia" data-ag-nova="${d}" title="Nova tarefa neste dia" aria-label="Nova tarefa neste dia">+</button></h5>`
        + `<div class="ag-carga ag-carga-${oc.nivel}"><i style="width:${Math.min(100, oc.n * 12.5)}%"></i></div>${chips}${avisos}</div>`);
    }
    return `<div class="ag-semana">${cartoes.join("")}</div>`;
  }

  // ----- Mês -----
  function mes(itens, ctx) {
    const esc = ctx.esc, lista = A.filtrar(itens, ctx.quem), hoje = A.hojeBrasilia(ctx.agoraMs);
    const m = ctx.dia.slice(0, 7), primeiro = `${m}-01`;
    const ultimo = somaDias(somaDias(primeiro, 32).slice(0, 7) + "-01", -1);
    const fim = somaDias(segunda(ultimo), 6), calor = A.calor(lista, m);
    const celulas = SEMANA.map(s => `<div class="ag-sem">${s}</div>`);
    for (let d = segunda(primeiro); d <= fim; d = somaDias(d, 1)) {
      const n = Number(d.slice(8, 10));
      if (!d.startsWith(m)) { celulas.push(`<div class="ag-mdia ag-fora"><span class="ag-n">${n}</span></div>`); continue; }
      const doDia = A.doDia(lista, d), qtd = calor[d] || 0;
      const nivel = qtd === 0 ? 0 : qtd <= 2 ? 1 : qtd <= 4 ? 2 : qtd <= 6 ? 3 : 4;
      const marcos = doDia.filter(i => MARCOS_MES.includes(i.fonte)), outros = doDia.filter(i => !MARCOS_MES.includes(i.fonte));
      const tags = marcos.slice(0, 2).map(i => `<span class="ag-tag ag-f-${i.fonte}${i.feito ? " ag-feito" : ""}">${esc(i.titulo)}</span>`).join("")
        + (marcos.length > 2 ? `<span class="ag-mais">+${marcos.length - 2}</span>` : "");
      const pontos = outros.slice(0, 6).map(ponto).join("") + (outros.length > 6 ? `<span class="ag-mais">+${outros.length - 6}</span>` : "");
      const cls = ["ag-mdia", nivel ? `ag-calor-${nivel}` : "", d === hoje ? "ag-hojecard" : ""].filter(Boolean).join(" ");
      celulas.push(`<div class="${cls}" data-ag-dia="${d}" role="button" tabindex="0" title="${qtd ? `${qtd} ${qtd === 1 ? "item" : "itens"}` : "Livre"}">`
        + `<span class="ag-n">${n}</span>${tags}${pontos ? `<div class="ag-pontos">${pontos}</div>` : ""}</div>`);
    }
    return `<div class="ag-mes">${celulas.join("")}</div>`;
  }

  return { topo, hoje, semana, mes };
});

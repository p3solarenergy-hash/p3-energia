/*
  Agenda viva — contas puras: as fontes (tarefas, WhatsApp, Google, fechamento, financeiro, custos, obras, laudos,
  fichas) viram uma lista única de itens, e daí saem os estados, o dia, os conflitos e as contagens da tela.

  Tempo sempre em Brasília por conta explícita (-03:00; o Brasil não tem horário de verão desde 2019), nunca pelo
  fuso do aparelho. Datas AAAA-MM-DD são somadas em UTC, então o resultado não depende do fuso da máquina.
  Compromisso sem duração vale 60 min. Item de "os dois" tem quem = null.

  Aqui também ficam as contas de tarefa que mais de uma tela usa (atrasada, resumo, link do Google, mês do fechamento).
*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.P3_AGENDA_DADOS = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const FUSO = "-03:00", DURACAO_PADRAO = 60, MIN = 60000;
  const p2 = v => String(v).padStart(2, "0");
  const lista = v => (Array.isArray(v) ? v : []);
  const dataDe = v => { const s = String(v == null ? "" : v).slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null; };
  const horaDe = v => { const m = String(v == null ? "" : v).match(/^(\d{1,2}):(\d{2})/); return m ? `${p2(m[1])}:${m[2]}` : null; };
  const minutos = h => { const [a, b] = h.split(":").map(Number); return a * 60 + b; };
  const somaDias = (dia, n) => { const d = new Date(dia + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const cancelado = s => /^cancelad/.test(String(s || ""));
  const quemDe = v => (/^eduardo\b/i.test(String(v || "").trim()) ? "Eduardo" : /^rafael\b/i.test(String(v || "").trim()) ? "Rafael" : null);
  const reais = v => {
    if (v == null || v === "" || !isFinite(Number(v))) return "";
    const n = Number(v), inteiro = Number.isInteger(n);
    return ` R$ ${n.toLocaleString("pt-BR", { minimumFractionDigits: inteiro ? 0 : 2, maximumFractionDigits: 2 })}`;
  };
  // Evento do Google que nasceu aqui (pela ponte ou pelo link): já aparece como tarefa, não entra de novo.
  const MARCA_P3 = ["Plataforma P3 Energy", "Tarefa do sistema P3 Energy"];
  const daPlataforma = desc => MARCA_P3.some(m => String(desc || "").includes(m));
  const entreDias = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 86400000);

  // Endereço da tela de um item: { rota, id } ou { rota, partes: [...] }.
  const endereco = link => (link && link.rota ? `#/${[link.rota, ...(link.partes || [link.id])].filter(x => x != null && x !== "").map(encodeURIComponent).join("/")}` : "");

  function item(c) {
    const i = { id: c.id, fonte: c.fonte, titulo: c.titulo, dia: c.dia, ateDia: c.ateDia && c.ateDia > c.dia ? c.ateDia : null, hora: c.hora || null,
      duracao: c.duracao == null || c.duracao === "" ? null : Number(c.duracao), quem: c.quem || null, tipo: c.tipo, feito: !!c.feito, link: c.link === undefined ? null : c.link };
    if (c.entregue) i.entregue = true; // entregue, esperando o aceite: não atrasa
    return i;
  }

  // A tarefa criada pelo "Fechamento do mês" e o passo do cartão são o mesmo item quando têm o mesmo mês de envio e
  // o mesmo cliente ou regra. Na agenda fica um só: a tarefa. Exceção: tarefa concluída com o passo ainda pendente no
  // fechamento deixa à vista o pendente. Nada é apagado, só não se desenha duas vezes.
  const tipoEmissao = i => (i.rotulo === "Boleto da NF" ? "nfboleto" : i.rotulo === "Boleto" ? "boleto" : "nf");
  function semRepetir(tarefas, cards) {
    const porChave = new Map(), escondidas = new Set();
    for (const t of tarefas) if (t.origem_tipo === "fechamento" && t.origem_id && !cancelado(t.status) && dataDe(t.prazo)) porChave.set(String(t.origem_id), t);
    if (!porChave.size) return { escondidas, cards };
    const temTarefa = (chave, feito) => {
      const t = porChave.get(chave); if (!t) return false;
      if (t.status === "concluida" && !feito) { escondidas.add(t.id); return false; }
      return true;
    };
    const passos = card => lista(card.passos).flatMap(p => {
      const dia = dataDe(p.prazo), mes = dia && dia.slice(0, 7);
      if (!mes) return [p];
      if (p.id === "envio_cliente") return temTarefa(`${mes}|rel|cliente|${card.cliente_id}`, p.feito) ? [] : [p];
      if (p.id !== "emissao" || !lista(p.itens).length) return [p];
      const sobra = p.itens.filter(i => !temTarefa(`${mes}|${tipoEmissao(i)}|${i.regra_id}`, i.feito));
      if (sobra.length === p.itens.length) return [p];
      return sobra.length ? [Object.assign({}, p, { rotulo: sobra.map(i => i.rotulo).join(" + "), feito: sobra.every(i => i.feito) })] : [];
    });
    return { cards: cards.map(c => Object.assign({}, c, { passos: passos(c) })), escondidas };
  }

  function montar(fontes) {
    const f = fontes || {}, out = [];
    const add = c => { if (c.dia) out.push(item(c)); };

    const unico = semRepetir(lista(f.tarefas), lista(f.fechamento));

    for (const t of lista(f.tarefas)) {
      if (cancelado(t.status) || unico.escondidas.has(t.id)) continue;
      add({ id: `tarefa:${t.id}`, fonte: "tarefa", titulo: t.titulo || "", dia: dataDe(t.prazo), hora: horaDe(t.hora), duracao: t.duracao, quem: quemDe(t.responsavel),
        tipo: t.tipo === "evento" ? "compromisso" : "prazo", feito: t.status === "concluida", entregue: t.status === "entregue", link: { rota: "tarefas", id: t.id } });
    }

    for (const e of lista(f.eventos)) {
      if (e.status === "removido") continue;
      add({ id: `whatsapp:${e.id}`, fonte: "whatsapp", titulo: e.titulo || "", dia: dataDe(e.dia), hora: horaDe(e.hora), duracao: e.duracao_min, quem: quemDe(e.responsavel),
        tipo: "compromisso", feito: e.status === "feito", link: { rota: "cerebro", partes: e.grupo_jid ? ["grupo", e.grupo_jid] : ["grupos"] } });
    }

    for (const c of lista(f.contas)) {
      if (cancelado(c.status)) continue;
      const parcela = c.grupo != null && c.grupo !== "" && c.parcela != null && c.parcela !== "";
      const fonte = parcela ? "parcela" : "financeiro";
      const titulo = parcela ? `Parcela ${c.parcela} · ${c.descricao || ""}` : `${c.tipo === "receber" ? "Receber:" : "Pagar:"} ${c.descricao || ""}`;
      add({ id: `${fonte}:${c.id}`, fonte, titulo: titulo + reais(c.valor), dia: dataDe(c.vencimento), tipo: "prazo", feito: c.status === "pago", link: { rota: "financeiro-p3", id: c.id } });
    }

    const usinas = new Map(lista(f.usinas).map(u => [u.id, u.nome]));
    for (const c of lista(f.custos)) {
      if (cancelado(c.status)) continue;
      const usina = usinas.get(c.usina_id);
      add({ id: `custo:${c.id}`, fonte: "custo", titulo: `${c.descricao || ""}${usina ? ` · ${usina}` : ""}${reais(c.valor)}`, dia: dataDe(c.vencimento), tipo: "prazo",
        feito: c.status === "pago", link: { rota: "financeiro", partes: c.competencia ? ["custos", c.competencia, c.usina_id] : ["custos"] } });
    }

    for (const o of lista(f.obras)) {
      if (cancelado(o.status) || o.status === "orcamento" || o.status === "estudo") continue; // estudo e orçamento são proposta, não obra marcada
      add({ id: `obra:${o.id}`, fonte: "obra", titulo: `Obra ${o.nome || ""}`, dia: dataDe(o.data_inicio) || dataDe(o.data_fim), ateDia: dataDe(o.data_fim), tipo: "compromisso",
        feito: (o.status || "concluida") === "concluida", link: { rota: "obras", id: o.id } });
    }

    for (const l of lista(f.laudos)) {
      if (cancelado(l.status)) continue;
      add({ id: `laudo:${l.id}`, fonte: "laudo", titulo: `Laudo ${l.numero || ""}${l.cliente ? ` · ${l.cliente}` : ""}`, dia: dataDe(l.data), tipo: "compromisso",
        feito: l.status === "entregue", link: { rota: "laudos", id: l.id } });
    }

    const concluidas = f.concluidas || {};
    for (const fi of lista(f.fichas)) {
      if (concluidas[fi.id]) continue; // ficha concluída sai da agenda, como sai das fichas ativas
      const periodos = Array.isArray(fi.periodo) ? fi.periodo : fi.periodo && typeof fi.periodo === "object" ? [fi.periodo] : [];
      periodos.forEach((p, i) => {
        if (!p) return;
        add({ id: `ficha:${fi.id}:${i}`, fonte: "ficha", titulo: [fi.nome, p.texto].filter(Boolean).join(" · "), dia: dataDe(p.inicio) || dataDe(p.fim), ateDia: dataDe(p.fim), tipo: "compromisso", feito: false,
          link: { rota: "cerebro", partes: ["ficha", fi.id] } });
      });
    }

    // Google: o mesmo uid + dia + hora em mais de uma agenda vira um item só; quem é o dono comum, ou "os dois".
    const google = new Map();
    for (const g of lista(f.google)) {
      if (daPlataforma(g.descricao)) continue;
      const dia = dataDe(g.dia); if (!dia) continue;
      const hora = horaDe(g.hora), id = `google:${g.uid}:${dia}:${hora || ""}`;
      const dono = quemDe(g.dono), ja = google.get(id);
      if (ja) { if (ja.quem !== dono) ja.quem = null; continue; }
      const novo = { id, fonte: "google", titulo: g.titulo || "", dia, ateDia: dataDe(g.ateDia), hora, duracao: null, quem: dono, tipo: "compromisso", feito: false, link: null };
      if (hora) {
        const fim = horaDe(g.horaFim), dias = novo.ateDia ? Math.max(0, entreDias(dia, novo.ateDia)) : 0;
        const dur = fim ? dias * 1440 + minutos(fim) - minutos(hora) : 0;
        if (dur <= 1440) { novo.duracao = dur > 0 ? dur : DURACAO_PADRAO; novo.ateDia = null; } // passa da meia-noite: fica no dia em que começa
        else { // vários dias: faixa de dias, com a hora do começo no título
          novo.titulo = `${hora} · ${novo.titulo}`; novo.hora = null;
          if (fim === "00:00") novo.ateDia = somaDias(novo.ateDia, -1);
        }
      }
      google.set(id, novo);
    }
    google.forEach(add);

    // Fechamento: passos com prazo, juntos por card e dia (o mesmo card pode vir de duas competências).
    const fech = new Map();
    for (const card of unico.cards) {
      for (const p of lista(card.passos)) {
        const dia = dataDe(p.prazo); if (!dia) continue;
        const id = `fechamento:${card.chave}:${dia}`;
        const g = fech.get(id) || { id, titulo: card.titulo, chave: card.chave, comp: card.comp, dia, passos: new Map() };
        if (!p.feito && !g.pendente) { g.pendente = true; g.comp = card.comp || g.comp; } // abre o mês que ainda tem o que fazer
        const chave = p.id || p.rotulo;
        const ja = g.passos.get(chave);
        g.passos.set(chave, { rotulo: p.rotulo, feito: ja ? ja.feito && !!p.feito : !!p.feito });
        fech.set(id, g);
      }
    }
    for (const g of fech.values()) {
      const ps = [...g.passos.values()];
      const rotulos = [...new Set(ps.map(p => p.rotulo))];
      add({ id: g.id, fonte: "fechamento", titulo: `Fechamento ${g.titulo}: ${rotulos.join(" + ")}`, dia: g.dia, tipo: "prazo", feito: ps.every(p => p.feito), link: { rota: "fechar", partes: g.comp ? [g.comp, g.chave] : [] } });
    }

    return out;
  }

  // Data de hoje em Brasília.
  const hojeBrasilia = agoraMs => new Date(agoraMs - 3 * 3600 * 1000).toISOString().slice(0, 10);
  const instante = (dia, hora) => Date.parse(`${dia}T${hora}:00${FUSO}`);
  const fimDoDia = dia => Date.parse(`${dia}T23:59:59${FUSO}`);
  const duracaoDe = i => (Number(i.duracao) > 0 ? Number(i.duracao) : DURACAO_PADRAO);

  function estado(i, agoraMs) {
    if (i.feito) return "feito";
    if (i.entregue) return fimDoDia(i.dia) < agoraMs ? "passou" : "proximo";
    const ini = i.hora ? instante(i.dia, i.hora) : null;
    if (i.tipo === "prazo" && (ini != null ? ini : fimDoDia(i.ateDia || i.dia)) <= agoraMs) return "atrasado";
    if (ini != null) {
      const fim = ini + duracaoDe(i) * MIN;
      if (agoraMs >= ini && agoraMs < fim) return "acontecendo";
      if (agoraMs >= fim) return "passou";
      if (ini - agoraMs <= 60 * MIN) return "em_breve";
      return "proximo";
    }
    return fimDoDia(i.ateDia || i.dia) < agoraMs ? "passou" : "proximo";
  }

  const vale = (i, dia) => i.dia <= dia && dia <= (i.ateDia || i.dia);
  function doDia(itens, dia) {
    return lista(itens).filter(i => vale(i, dia))
      .sort((a, b) => (a.hora ? 1 : 0) - (b.hora ? 1 : 0) || (a.hora || "").localeCompare(b.hora || ""));
  }

  const filtrar = (itens, quem) => (quem === "Eduardo" || quem === "Rafael" ? lista(itens).filter(i => i.quem == null || i.quem === quem) : lista(itens).slice());

  // Itens com hora, não feitos, que se cruzam para a mesma pessoa. Cada grupo encadeado vira um conflito.
  function conflitos(itens, dia) {
    const comHora = doDia(itens, dia).filter(i => i.hora && !i.feito);
    const out = [];
    for (const quem of ["Eduardo", "Rafael"]) {
      const dele = comHora.filter(i => i.quem == null || i.quem === quem).map(i => ({ i, ini: minutos(i.hora), fim: minutos(i.hora) + duracaoDe(i) }))
        .sort((a, b) => a.ini - b.ini);
      let grupo = [], fim = -1;
      const fecha = () => { if (grupo.length > 1) out.push({ quem, hora: grupo[0].i.hora, titulos: grupo.map(g => g.i.titulo) }); };
      for (const x of dele) {
        if (grupo.length && x.ini < fim) { grupo.push(x); fim = Math.max(fim, x.fim); }
        else { fecha(); grupo = [x]; fim = x.fim; }
      }
      fecha();
    }
    return out;
  }

  function ocupacao(itens, dia) {
    const n = doDia(itens, dia).length;
    return { n, nivel: n <= 3 ? "leve" : n <= 6 ? "medio" : "cheio" };
  }

  const MARCOS = ["fechamento", "financeiro", "parcela", "custo"];
  const ordem = i => i.dia + (i.hora || "");
  // Atrasados (os mais antigos primeiro) e marcos de hoje: no máximo "max" de cada; os que ficaram de fora são contados.
  function atencao(itens, agoraMs, max = 8) {
    const hoje = hojeBrasilia(agoraMs), todos = lista(itens);
    const atrasados = todos.filter(i => i.tipo === "prazo" && i.dia <= hoje && estado(i, agoraMs) === "atrasado")
      .sort((a, b) => ordem(a).localeCompare(ordem(b)));
    const marcos = doDia(todos, hoje).filter(i => !i.hora && !i.feito && MARCOS.includes(i.fonte));
    const fora = l => Math.max(0, l.length - max);
    return { atrasados: atrasados.slice(0, max), maisAtrasados: fora(atrasados), marcos: marcos.slice(0, max), maisMarcos: fora(marcos), conflitos: conflitos(todos, hoje) };
  }

  function proximas(itens, agoraMs, n = 5) {
    const hoje = hojeBrasilia(agoraMs), amanha = somaDias(hoje, 1);
    return lista(itens).filter(i => i.hora && (i.dia === hoje || i.dia === amanha) && ["proximo", "em_breve"].includes(estado(i, agoraMs)))
      .map(i => Object.assign({}, i, { faltaMin: Math.ceil((instante(i.dia, i.hora) - agoraMs) / MIN) }))
      .sort((a, b) => a.faltaMin - b.faltaMin)
      .slice(0, n);
  }

  function contagem(min) {
    if (min < 1) return "agora";
    if (min < 60) return `em ${Math.floor(min)} min`;
    if (min < 1440) { const h = Math.floor(min / 60), m = Math.floor(min % 60); return m ? `em ${h}h${p2(m)}` : `em ${h}h`; }
    const d = Math.floor(min / 1440);
    return d === 1 ? "em 1 dia" : `em ${d} dias`;
  }

  // Quantos itens caem em cada dia do mês (dias sem item ficam de fora).
  function calor(itens, mes) {
    const out = {}, ini = `${mes}-01`;
    for (let dia = ini; dia.startsWith(mes); dia = somaDias(dia, 1)) {
      const n = lista(itens).filter(i => vale(i, dia)).length;
      if (n) out[dia] = n;
    }
    return out;
  }

  // ----- contas de tarefa (telas Tarefas, Agenda, Cérebro e Painel) -----
  const tarefaAberta = t => t.status !== "concluida";
  // Passou do prazo e ainda depende de quem faz. Entregue espera o aceite: não é atraso.
  const tarefaAtrasada = (t, hoje) => tarefaAberta(t) && t.status !== "entregue" && !!t.prazo && dataDe(t.prazo) < hoje;
  const PESO = { alta: 0, media: 1, baixa: 2 };
  const peso = t => (PESO[t.prioridade] == null ? 1 : PESO[t.prioridade]);
  const domingoDe = hoje => somaDias(hoje, (7 - new Date(hoje + "T12:00:00Z").getUTCDay()) % 7);
  // Três listas sem repetir tarefa: atrasadas, vencem hoje, vencem de amanhã até domingo.
  function resumoTarefas(tarefas, hoje) {
    const vivas = lista(tarefas).filter(t => tarefaAberta(t) && !cancelado(t.status) && dataDe(t.prazo))
      .sort((a, b) => dataDe(a.prazo).localeCompare(dataDe(b.prazo)) || peso(a) - peso(b) || String(a.hora || "99").localeCompare(String(b.hora || "99")));
    const domingo = domingoDe(hoje);
    return { atrasadas: vivas.filter(t => tarefaAtrasada(t, hoje)), hoje: vivas.filter(t => dataDe(t.prazo) === hoje),
      semana: vivas.filter(t => dataDe(t.prazo) > hoje && dataDe(t.prazo) <= domingo) };
  }

  // Google Agenda: abre o evento já preenchido (dia inteiro, ou a partir da hora marcada pela duração escolhida).
  function linkGoogle(t) {
    const dia = dataDe(t.prazo), hora = horaDe(t.hora); if (!dia) return "";
    const junto = d => d.replace(/-/g, "");
    let datas = `${junto(dia)}/${junto(somaDias(dia, 1))}`;
    if (hora) {
      const fim = minutos(hora) + (t.tipo === "evento" && Number(t.duracao) > 0 ? Number(t.duracao) : DURACAO_PADRAO);
      datas = `${junto(dia)}T${hora.replace(":", "")}00/${junto(somaDias(dia, Math.floor(fim / 1440)))}T${p2(Math.floor(fim % 1440 / 60))}${p2(fim % 60)}00`;
    }
    const detalhes = [t.descricao, t.responsavel && `Responsável: ${t.responsavel}`, t.categoria && `Categoria: ${t.categoria}`, MARCA_P3[1]].filter(Boolean).join("\n");
    return `https://calendar.google.com/calendar/render?${new URLSearchParams({ action: "TEMPLATE", text: t.titulo || "Tarefa P3", dates: datas, details: detalhes, ctz: "America/Sao_Paulo" })}`;
  }

  // Mês de referência (o da tela Fechamento) de uma tarefa do fechamento: a chave guarda o mês do ENVIO; volta o
  // atraso de quem recebe (rel_atraso do cadastro, padrão 1). A NF segue o cliente, com atraso mínimo de 1; o boleto
  // sem NF sai no próprio mês.
  function mesDoFechamento(t, base) {
    const [mes, tipo, quem, id] = String((t && t.origem_tipo === "fechamento" && t.origem_id) || "").split("|");
    if (!/^\d{4}-\d{2}$/.test(mes)) return null;
    const atraso = x => (x && x.rel_atraso != null && x.rel_atraso !== "" ? Number(x.rel_atraso) || 0 : 1);
    const cli = lista(base && base.clientes);
    const n = tipo === "rel" ? atraso(quem === "dono" ? lista(base && base.donos).find(d => d.id === id) : cli.find(c => c.id === id))
      : tipo === "boleto" ? 0 : Math.max(1, atraso(cli.find(c => c.nome === t.cliente)));
    const [a, m] = mes.split("-").map(Number);
    return new Date(Date.UTC(a, m - 1 - n, 1, 12)).toISOString().slice(0, 7);
  }

  return { montar, endereco, daPlataforma, hojeBrasilia, estado, doDia, filtrar, conflitos, ocupacao, atencao, proximas, contagem, calor,
    tarefaAberta, tarefaAtrasada, resumoTarefas, domingoDe, linkGoogle, mesDoFechamento, somaDias };
});

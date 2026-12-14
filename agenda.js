/*
  Agenda viva — contas puras: as fontes (tarefas, WhatsApp, Google, fechamento, financeiro, custos, obras, laudos,
  fichas) viram uma lista única de itens, e daí saem os estados, o dia, os conflitos e as contagens da tela.

  Tempo sempre em Brasília por conta explícita (-03:00; o Brasil não tem horário de verão desde 2019), nunca pelo
  fuso do aparelho. Datas AAAA-MM-DD são somadas em UTC, então o resultado não depende do fuso da máquina.
  Compromisso sem duração vale 60 min. Item de "os dois" tem quem = null.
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
  const MARCA_P3 = ["Plataforma P3 Energy", "Tarefa do sistema P3 Energy"];

  function item(c) {
    return { id: c.id, fonte: c.fonte, titulo: c.titulo, dia: c.dia, ateDia: c.ateDia && c.ateDia > c.dia ? c.ateDia : null, hora: c.hora || null,
      duracao: c.duracao == null || c.duracao === "" ? null : Number(c.duracao), quem: c.quem || null, tipo: c.tipo, feito: !!c.feito, link: c.link === undefined ? null : c.link };
  }

  function montar(fontes) {
    const f = fontes || {}, out = [];
    const add = c => { if (c.dia) out.push(item(c)); };

    for (const t of lista(f.tarefas)) {
      if (cancelado(t.status)) continue;
      add({ id: `tarefa:${t.id}`, fonte: "tarefa", titulo: t.titulo || "", dia: dataDe(t.prazo), hora: horaDe(t.hora), duracao: t.duracao, quem: quemDe(t.responsavel),
        tipo: t.tipo === "evento" ? "compromisso" : "prazo", feito: t.status === "concluida", link: { rota: "tarefas", id: t.id } });
    }

    for (const e of lista(f.eventos)) {
      if (e.status === "removido") continue;
      add({ id: `whatsapp:${e.id}`, fonte: "whatsapp", titulo: e.titulo || "", dia: dataDe(e.dia), hora: horaDe(e.hora), duracao: e.duracao_min, quem: quemDe(e.responsavel),
        tipo: "compromisso", feito: e.status === "feito", link: { rota: "cerebro", grupo: e.grupo_jid } });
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
        feito: c.status === "pago", link: { rota: "financeiro" } });
    }

    for (const o of lista(f.obras)) {
      if (cancelado(o.status) || o.status === "orcamento") continue; // orçamento é proposta, não obra marcada
      add({ id: `obra:${o.id}`, fonte: "obra", titulo: `Obra ${o.nome || ""}`, dia: dataDe(o.data_inicio) || dataDe(o.data_fim), ateDia: dataDe(o.data_fim), tipo: "compromisso",
        feito: (o.status || "concluida") === "concluida", link: { rota: "obras", id: o.id } });
    }

    for (const l of lista(f.laudos)) {
      if (cancelado(l.status)) continue;
      add({ id: `laudo:${l.id}`, fonte: "laudo", titulo: `Laudo ${l.numero || ""}${l.cliente ? ` · ${l.cliente}` : ""}`, dia: dataDe(l.data), tipo: "compromisso",
        feito: l.status === "entregue", link: { rota: "laudos", id: l.id } });
    }

    for (const fi of lista(f.fichas)) {
      const periodos = Array.isArray(fi.periodo) ? fi.periodo : fi.periodo && typeof fi.periodo === "object" ? [fi.periodo] : [];
      periodos.forEach((p, i) => {
        if (!p) return;
        add({ id: `ficha:${fi.id}:${i}`, fonte: "ficha", titulo: p.texto || "", dia: dataDe(p.inicio), ateDia: dataDe(p.fim), tipo: "compromisso", feito: false, link: { rota: "cerebro" } });
      });
    }

    // Google: o mesmo uid + dia + hora em mais de uma agenda vira um item só; quem é o dono comum, ou "os dois".
    const google = new Map();
    for (const g of lista(f.google)) {
      const desc = String(g.descricao || "");
      if (MARCA_P3.some(m => desc.includes(m))) continue;
      const dia = dataDe(g.dia); if (!dia) continue;
      const hora = horaDe(g.hora), id = `google:${g.uid}:${dia}:${hora || ""}`;
      const dono = quemDe(g.dono), ja = google.get(id);
      if (ja) { if (ja.quem !== dono) ja.quem = null; continue; }
      const fim = horaDe(g.horaFim), dur = hora && fim && minutos(fim) > minutos(hora) ? minutos(fim) - minutos(hora) : DURACAO_PADRAO;
      google.set(id, { id, fonte: "google", titulo: g.titulo || "", dia, ateDia: dataDe(g.ateDia), hora, duracao: hora ? dur : null, quem: dono, tipo: "compromisso", feito: false, link: null });
    }
    google.forEach(add);

    // Fechamento: passos com prazo, juntos por card e dia (o mesmo card pode vir de duas competências).
    const fech = new Map();
    for (const card of lista(f.fechamento)) {
      for (const p of lista(card.passos)) {
        const dia = dataDe(p.prazo); if (!dia) continue;
        const id = `fechamento:${card.chave}:${dia}`;
        const g = fech.get(id) || { id, titulo: card.titulo, dia, passos: new Map() };
        const chave = p.id || p.rotulo;
        const ja = g.passos.get(chave);
        g.passos.set(chave, { rotulo: p.rotulo, feito: ja ? ja.feito && !!p.feito : !!p.feito });
        fech.set(id, g);
      }
    }
    for (const g of fech.values()) {
      const ps = [...g.passos.values()];
      const rotulos = [...new Set(ps.map(p => p.rotulo))];
      add({ id: g.id, fonte: "fechamento", titulo: `Fechamento ${g.titulo}: ${rotulos.join(" + ")}`, dia: g.dia, tipo: "prazo", feito: ps.every(p => p.feito), link: { rota: "fechar" } });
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

  return { montar, hojeBrasilia, estado, doDia, filtrar, conflitos, ocupacao, atencao, proximas, contagem, calor };
});

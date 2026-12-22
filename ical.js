/*
  Leitor de iCal (Google Agenda): .ics -> eventos -> ocorrências por dia, já em horário de Brasília.

  Horário com "Z" (UTC) vira Brasília por conta explícita (-03:00; o Brasil não tem horário de verão desde 2019),
  nunca pelo fuso do aparelho. Horário com TZID ou sem fuso é tomado como já sendo de Brasília. Dia inteiro tem hora null.
  Repetições (diário, semanal com dias da semana, mensal por dia ou por semana, anual), EXDATE, RECURRENCE-ID e STATUS:CANCELLED são tratados.
  Todas as contas de data usam UTC, então o resultado não depende do fuso da máquina.
*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.P3_ICAL = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const p2 = v => String(v).padStart(2, "0");
  const txtIcs = s => String(s || "").replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1").trim();
  // Datas AAAA-MM-DD como UTC ao meio-dia: sem surpresa de fuso do aparelho.
  const paraData = iso => new Date(iso + "T12:00:00Z");
  const iso = d => `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
  const somaDias = (dia, n) => { const d = paraData(dia); d.setUTCDate(d.getUTCDate() + n); return iso(d); };

  function dataIcs(v) {
    const m = String(v || "").match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{2}(Z)?)?/);
    if (!m) return null;
    if (!m[4]) return { dia: `${m[1]}-${m[2]}-${m[3]}`, hora: null };
    if (m[6]) { const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 3, +m[5])); return { dia: iso(d), hora: `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}` }; }
    return { dia: `${m[1]}-${m[2]}-${m[3]}`, hora: `${m[4]}:${m[5]}` };
  }

  function lerIcs(ics) {
    const linhas = String(ics).replace(/\r?\n[ \t]/g, "").split(/\r?\n/);
    const out = []; let ev = null, dentro = 0; // dentro: blocos dentro do evento (alarme), que não são do evento
    for (const l of linhas) {
      if (l === "BEGIN:VEVENT") { ev = { exdate: [] }; dentro = 0; continue; }
      if (l === "END:VEVENT") { if (ev) out.push(ev); ev = null; continue; }
      if (!ev) continue;
      if (l.startsWith("BEGIN:")) { dentro++; continue; }
      if (l.startsWith("END:")) { dentro = Math.max(0, dentro - 1); continue; }
      if (dentro) continue;
      const i = l.indexOf(":"); if (i < 0) continue;
      const nome = l.slice(0, i).split(";")[0], val = l.slice(i + 1);
      if (nome === "EXDATE") val.split(",").forEach(v => { const d = dataIcs(v); if (d) ev.exdate.push(d.dia); });
      else if (nome === "DTSTART") ev.inicio = dataIcs(val);
      else if (nome === "DTEND") ev.fim = dataIcs(val);
      else if (nome === "RECURRENCE-ID") ev.recId = dataIcs(val);
      else if (nome === "SUMMARY") ev.titulo = txtIcs(val);
      else if (nome === "LOCATION") ev.local = txtIcs(val);
      else if (nome === "DESCRIPTION") ev.descricao = txtIcs(val).replace(/<[^>]+>/g, " ").replace(/[ \t]+/g, " ").trim();
      else if (nome === "UID") ev.uid = val;
      else if (nome === "RRULE") ev.rrule = Object.fromEntries(val.split(";").map(x => x.split("=")));
      else if (nome === "STATUS") ev.status = val;
    }
    return out.filter(e => e.inicio);
  }

  const DIAS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"];
  const entre = (a, b) => Math.round((paraData(b) - paraData(a)) / 864e5);
  // Dias do mês (de "base", dia 1) em que uma regra mensal ou anual cai, em ordem.
  function diasDoMes(r, base, diaInicio) {
    const ultimo = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0, 12)).getUTCDate();
    // Ex.: 2TU = segunda terça do mês; -1FR = última sexta.
    const semanas = String(r.BYDAY || "").split(",").map(x => x.match(/^([+-]?\d)(MO|TU|WE|TH|FR|SA|SU)$/)).filter(Boolean);
    const porDia = String(r.BYMONTHDAY || "").split(",").map(Number).filter(Boolean);
    const lst = semanas.length ? semanas.map(([, n, dia]) => {
      const wd = DIAS.indexOf(dia), nth = Number(n), primeiro = 1 + ((wd - base.getUTCDay() + 7) % 7);
      return nth > 0 ? primeiro + (nth - 1) * 7 : primeiro + (Math.floor((ultimo - primeiro) / 7) + 1 + nth) * 7;
    }) : porDia.length ? porDia.map(d => d > 0 ? d : ultimo + 1 + d) : [diaInicio];
    return [...new Set(lst)].filter(d => d >= 1 && d <= ultimo).sort((a, b) => a - b);
  }
  // Datas (AAAA-MM-DD) em que o evento acontece entre "de" e "ate".
  function ocorrencias(ev, de, ate) {
    const ini = ev.inicio.dia, r = ev.rrule;
    if (!r) return ini >= de && ini <= ate ? [ini] : [];
    const passo = Math.max(1, Number(r.INTERVAL) || 1), limite = Number(r.COUNT) || Infinity;
    // Sem COUNT não é preciso contar desde o começo: pula direto para perto da janela.
    const pular = dias => (limite === Infinity && ini < de ? Math.max(0, Math.floor(entre(ini, de) / dias) - 1) : 0);
    const ateRegra = r.UNTIL ? dataIcs(r.UNTIL).dia : "9999-12-31";
    const fim = ateRegra < ate ? ateRegra : ate;
    const d0 = paraData(ini), out = [];
    let n = 0;
    const conta = dia => { if (dia < ini || dia > ateRegra) return true; n++; if (n > limite) return false; if (dia >= de && dia <= fim) out.push(dia); return true; };
    if (r.FREQ === "DAILY") {
      for (let dia = somaDias(ini, pular(passo) * passo); dia <= fim; dia = somaDias(dia, passo)) if (!conta(dia)) break;
    } else if (r.FREQ === "WEEKLY") {
      const pedidos = String(r.BYDAY || "").split(",").map(x => DIAS.indexOf(x.slice(-2))).filter(x => x >= 0).sort();
      const dias = pedidos.length ? pedidos : [d0.getUTCDay()];
      const semana = new Date(d0); semana.setUTCDate(semana.getUTCDate() - semana.getUTCDay() + pular(7 * passo) * 7 * passo);
      outer: for (;; semana.setUTCDate(semana.getUTCDate() + 7 * passo)) {
        for (const wd of dias) { const d = new Date(semana); d.setUTCDate(d.getUTCDate() + wd); const dia = iso(d); if (dia > fim) break outer; if (!conta(dia)) break outer; }
      }
    } else if (r.FREQ === "MONTHLY" || r.FREQ === "YEARLY") {
      meses: for (let k = 0; k < 1200; k++) {
        const base = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), 1, 12));
        if (r.FREQ === "MONTHLY") base.setUTCMonth(base.getUTCMonth() + k * passo); else base.setUTCFullYear(base.getUTCFullYear() + k * passo);
        if (iso(base) > fim) break;
        for (const d of diasDoMes(r, base, d0.getUTCDate())) { const dia = `${iso(base).slice(0, 8)}${p2(d)}`; if (dia > fim || !conta(dia)) break meses; }
      }
    } else if (ini >= de && ini <= ate) out.push(ini);
    return out.filter(x => !ev.exdate.includes(x));
  }

  // Todas as agendas {id, nome, cor, dono?, ics?} viram uma lista única de ocorrências entre "de" e "ate", por dia e hora.
  // Agenda sem ics (com erro, por exemplo) é ignorada.
  function expandir(agendas, de, ate) {
    const out = [];
    for (const a of agendas || []) {
      if (!a.ics) continue;
      const evs = lerIcs(a.ics);
      const trocados = new Set(evs.filter(e => e.recId).map(e => `${e.uid}|${e.recId.dia}`));
      for (const e of evs) {
        if (e.status === "CANCELLED") continue;
        const dur = e.fim ? Math.max(0, entre(e.inicio.dia, e.fim.dia) - (e.inicio.hora ? 0 : 1)) : 0;
        // Evento de vários dias que começou antes da janela ainda conta nela.
        for (const dia of ocorrencias(e, somaDias(de, -dur), ate)) {
          if (!e.recId && trocados.has(`${e.uid}|${dia}`)) continue;
          out.push({ agenda: a.nome, agendaId: a.id, cor: a.cor, dono: a.dono ?? null, uid: e.uid, titulo: e.titulo || "(sem título)", dia, hora: e.inicio.hora, horaFim: e.fim && e.fim.hora, ateDia: dur > 0 ? somaDias(dia, dur) : null, local: e.local || "", descricao: e.descricao || "" });
        }
      }
    }
    return out.sort((a, b) => (a.dia + (a.hora || "00:00")).localeCompare(b.dia + (b.hora || "00:00")));
  }

  return { lerIcs, ocorrencias, expandir };
});

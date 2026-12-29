/*
  Fechamento em cards — contas puras: um card por cobrança (cliente + usinas), os passos do mês e o que falta.

  Card de cobrança = regras ativas de NF/boleto do mesmo cliente e mesmas usinas (Norte = SA 4 + SA 2), ou,
  sem regra, o cliente com UCs vinculadas a usinas (Posto Leste → Renato). Usina que não entra em nenhum card de
  cobrança vira card de acompanhamento (só faturas, arrendamento e custos).

  Mês do card = mês de referência (competência das faturas e do fechamento da usina).
    atraso do cliente = rel_atraso (padrão 1): quantos meses depois do mês de referência ele é cobrado
                        (a Delta paga 2 meses depois: a nota de dez é do mês de out)
    nota do card     = da regra, com referencia = mês; sem referencia, competencia = mês + atraso
    prazo de emissão = dia da regra no mês da emissão (NF: mês + atraso; boleto sem NF: o próprio mês; ou a competência da nota)
    prazo relatório  = dia 5 de (mês + rel_atraso do cliente; padrão 1); o do dono, com o rel_atraso dele
  Números: só do motor (calcMes) e da conta de cobrança abaixo, a mesma das NFs e cobranças.
*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./motor"), require("./financeiro"), require("./numeros"));
  else root.P3_FECH_CARDS = factory(root.P3_MOTOR, root.P3_FINANCEIRO, root.P3_NUM);
})(typeof self !== "undefined" ? self : this, function (motor, fin, num) {
  "use strict";
  const n = v => Number(v) || 0;
  const r2 = motor.r2;
  const ativa = r => r.ativo !== 0 && r.ativo !== "0";
  const usinasDe = x => (Array.isArray(x.usina_ids) && x.usina_ids.length ? x.usina_ids : x.usina_id ? [x.usina_id] : []);
  const ehBoleto = x => x && x.tipo === "boleto";
  const vazio = v => v == null || v === "";
  const incluiUc = x => x.incluir_uc == null ? ehBoleto(x) : !!Number(x.incluir_uc);
  const dia = (comp, d) => { const [a, m] = comp.split("-").map(Number); const ult = new Date(Date.UTC(a, m, 0)).getUTCDate(); return `${comp}-${String(Math.min(n(d) || 1, ult)).padStart(2, "0")}`; };

  // Conta da cobrança (a mesma de "NFs e cobranças"): parte do cliente no arrendamento das usinas, custos da UC
  // geradora se entram, e o repasse ao dono = cobrado − custos da UC − gestão − custos do dono, na proporção do
  // arrendamento que coube ao cliente em cada usina. "m" é o calcMes do mês de referência.
  function cobranca(m, x) {
    const escolhidas = usinasDe(x), comUc = incluiUc(x);
    const porUsina = new Map();
    if (x.cliente_id) {
      for (const row of m.ucs.filter(r => r.cliente_id === x.cliente_id)) {
        for (const p of row.partes) {
          if (escolhidas.length && !escolhidas.includes(p.usina_id)) continue;
          const g = porUsina.get(p.usina_id) || { arr: 0, ger: 0 };
          g.arr = r2(g.arr + p.arrendamento); g.ger = r2(g.ger + p.geradora); porUsina.set(p.usina_id, g);
        }
      }
    } else for (const uid of escolhidas) { const u = m.usinas.find(y => y.usina_id === uid); if (u) porUsina.set(uid, { arr: u.arrendamento, ger: u.geradoraPagaPor === "cliente" ? u.valorGeradora : 0 }); }
    let arr = 0, ger = 0, gest = 0, custos = 0, imposto = 0, parcial = false;
    const usinas = [], avisos = [];
    for (const [uid, g] of porUsina) {
      const u = m.usinas.find(y => y.usina_id === uid); if (!u) continue;
      const parte = u.arrendamento ? g.arr / u.arrendamento : 0;
      arr = r2(arr + g.arr); ger = r2(ger + g.ger);
      gest = r2(gest + u.gestao * parte);
      custos = r2(custos + (u.custosDono + u.geradoraDono) * parte);
      imposto = r2(imposto + n(u.custoNf) * parte); // já está em "custos"
      if (u.faltam || u.avisos.length) { parcial = true; avisos.push(...u.avisos.map(a => `${u.usina.nome}: ${a}`)); }
      usinas.push({ id: uid, nome: u.usina.nome, dono_id: u.dono_id, arr: g.arr, ger: g.ger });
    }
    const uc = comUc ? ger : 0, cobrar = r2(arr + uc);
    return { arr, ger, uc, comUc, gest, custos, imposto, cobrar, repasse: Math.max(0, r2(cobrar - uc - gest - custos)), usinas, parcial, avisos };
  }

  // Texto para colar no campo de informações do boleto no banco: uma linha por usina (na ordem do nome, "Sol Azul 2"
  // antes de "Sol Azul 4") e a Copel das geradoras. "c" é o resultado de cobranca(); a soma das linhas é c.cobrar.
  function textoBoleto(c) {
    const brl = v => `R$ ${n(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    const us = c.usinas.filter(u => u.arr > 0).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }));
    const linhas = us.map((u, i) => `Arrendamento usina${us.length > 1 ? ` ${i + 1}` : ""} ${brl(u.arr)}`);
    if (c.uc > 0) linhas.push(`Copel ${c.usinas.length > 1 ? "usinas" : "usina"} ${brl(c.uc)}`);
    return linhas.join("\n");
  }

  // Os envios são anotados desde out/26: antes disso não há como cobrar o que ninguém marcava.
  const INICIO_ENVIOS = "2026-10";
  // Soma dias a uma data AAAA-MM-DD (vira o mês certo).
  const somaDias = (iso, d) => new Date(Date.parse(`${iso}T00:00:00Z`) + d * 86400000).toISOString().slice(0, 10);
  // Quantos meses depois do mês de referência o cliente é cobrado (o mesmo atraso do relatório; padrão 1).
  const atrasoNf = cli => { const a = cli && !vazio(cli.rel_atraso) ? n(cli.rel_atraso) : 1; return a >= 1 ? a : 1; };
  // Quantos meses depois do mês de referência a cobrança da regra é emitida. O boleto sem NF sai no próprio mês (o de dez
  // sai em dez e o cliente paga no mês seguinte); a NF segue o atraso do cliente.
  const atrasoRegra = (r, cli) => ehBoleto(r) ? 0 : atrasoNf(cli);
  // Vencimento do boleto sem NF: dia 30 do próprio mês (em fevereiro, o último dia).
  const VENCE_BOLETO = 30;
  const vencimentoBoleto = comp => dia(comp, VENCE_BOLETO);
  // Prazo do pagamento do cliente: boleto sem NF = o vencimento do boleto lançado ou, sem ele, o padrão acima;
  // NF = dia da regra + 10 no mês da cobrança (dia 5 → 15); sem regra = dia 15. Com várias regras, vale a do boleto,
  // senão a data mais cedo.
  function prazoPagamento(regras, comp, atraso = 1, notas = []) {
    const mes = motor.addMonths(comp, atraso), lista = (regras || []).filter(Boolean);
    if (!lista.length) return dia(mes, 15);
    const boleto = lista.find(ehBoleto);
    if (boleto) return (notas.find(x => x.regra_id === boleto.id && x.data_emissao) || {}).data_emissao || vencimentoBoleto(comp);
    return lista.map(r => dia(mes, n(r.dia) + 10)).sort()[0];
  }

  // A nota da regra para o mês do card.
  const notaDoMes = (notas, regra, comp, atraso = 1) => (notas || []).find(x => x.regra_id === regra.id && x.status !== "cancelada"
    && (x.referencia ? x.referencia === comp : x.competencia === motor.addMonths(comp, atraso))) || null;
  // O que falta emitir: em cada regra ativa, os 3 últimos meses de emissão desde que ela existe, sem a nota do mês de
  // referência. "comp" é o mês de emitir e "ref" o mês cobrado (o mesmo critério do passo "NF / boleto emitido").
  function aEmitir(regras, notas, clientes, mesHoje) {
    const out = [];
    for (const r of (regras || []).filter(ativa)) {
      const inicio = String(r.criado_em || "").slice(0, 7) || mesHoje;
      const atraso = atrasoRegra(r, (clientes || []).find(c => c.id === r.cliente_id));
      for (const comp of [motor.addMonths(mesHoje, -2), motor.addMonths(mesHoje, -1), mesHoje]) {
        const ref = motor.addMonths(comp, -atraso);
        if (comp >= inicio && !notaDoMes(notas, r, ref, atraso)) out.push({ regra: r, comp, ref });
      }
    }
    return out;
  }
  const marcaDe = (marcas, chave, comp, passo) => (marcas || []).find(x => x.chave === chave && x.competencia === comp && x.passo === passo) || null;

  function montarCards(db, comp, extra) {
    extra = extra || {};
    const todas = extra.regras || db.nfRegras || [];
    const regras = todas.filter(ativa);
    const notas = extra.notas || db.notasFiscais || [];
    const envios = extra.envios || [], marcas = extra.marcas || [];
    const creditos = { lotes: (extra.creditos && extra.creditos.lotes) || [], movs: (extra.creditos && extra.creditos.movs) || [] };
    const hoje = extra.hoje || new Date().toISOString().slice(0, 10);
    const m = motor.calcMes(db, comp);
    const usinas = new Map((db.usinas || []).map(u => [u.id, u]));
    const clientes = new Map((db.clientes || []).map(c => [c.id, c]));
    const nomeUs = id => (usinas.get(id) || {}).nome || id;

    // Usinas ativas vinculadas a cada cliente pelas UCs (a mesma usina pode estar em mais de um cliente).
    const ucs = new Map((db.ucs || []).map(u => [u.id, u]));
    const comFat = new Set((db.faturas || []).filter(f => f.competencia === comp).map(f => f.uc_id));
    const contaUc = uc => uc.ativa !== 0 || comFat.has(uc.id); // UC desativada continua nos meses em que tem fatura
    const doCliente = new Map();
    for (const v of db.vinculos || []) {
      const uc = ucs.get(v.uc_id), us = usinas.get(v.usina_id);
      if (!uc || !contaUc(uc) || !uc.cliente_id || !us || motor.desativada(us, comp)) continue;
      if (!doCliente.has(uc.cliente_id)) doCliente.set(uc.cliente_id, new Set());
      doCliente.get(uc.cliente_id).add(v.usina_id);
    }

    // 1) Cobranças pelas regras: mesmo cliente + mesmas usinas = um card. Regra sem usinas = todas as do cliente.
    const grupos = new Map();
    for (const r of regras) {
      const proprias = usinasDe(r);
      const ids = (proprias.length ? proprias : [...(doCliente.get(r.cliente_id) || [])]).slice().sort();
      if (!ids.length) continue;
      const chave = `cli:${r.cliente_id || "-"}|${ids.join("+")}`;
      const g = grupos.get(chave) || { chave, cliente_id: r.cliente_id || null, usina_ids: ids, regras: [] };
      g.regras.push(r); grupos.set(chave, g);
    }
    // 2) Clientes sem regra nenhuma (nem pausada), pelas UCs vinculadas. Regra pausada = não cobra pela P3 agora.
    const comRegra = new Set(todas.map(r => r.cliente_id).filter(Boolean));
    for (const [cli, set] of doCliente) {
      if (comRegra.has(cli)) continue;
      const ids = [...set].sort(), chave = `cli:${cli}|${ids.join("+")}`;
      // Sem regra, a cobrança começa no 1º mês em que o arrendamento de uma das usinas foi lançado (Posto Leste: nov/26).
      const inicio = (db.usinaMes || []).filter(x => ids.includes(x.usina_id) && x.arrendamento != null && x.arrendamento !== "").map(x => x.competencia).sort()[0];
      if (!inicio || comp < inicio) continue;
      if (!grupos.has(chave)) grupos.set(chave, { chave, cliente_id: cli, usina_ids: ids, regras: [] });
    }
    // 3) Usinas ativas fora de qualquer cobrança: acompanhamento.
    const cobertas = new Set([...grupos.values()].flatMap(g => g.usina_ids));
    const acomp = (db.usinas || []).filter(u => !motor.desativada(u, comp) && !cobertas.has(u.id))
      .map(u => ({ chave: `us:${u.id}`, cliente_id: null, usina_ids: [u.id], regras: [], acompanhamento: true }));

    return [...grupos.values(), ...acomp].map(g => {
      const rows = m.usinas.filter(u => g.usina_ids.includes(u.usina_id));
      const us = g.usina_ids.map(id => usinas.get(id)).filter(Boolean);
      const cli = g.cliente_id ? clientes.get(g.cliente_id) || { id: g.cliente_id } : null;
      const passos = [];

      // 1 — faturas: UCs vinculadas e geradoras das usinas com fatura no mês.
      const faltaFat = [], ucsSemFat = [];
      for (const u of us) {
        const row = rows.find(r => r.usina_id === u.id);
        const vinc = (db.vinculos || []).filter(v => v.usina_id === u.id && ucs.get(v.uc_id) && contaUc(ucs.get(v.uc_id)));
        const ger = (db.ucs || []).filter(x => x.usina_geradora_id === u.id && contaUc(x));
        const semFat = [...vinc.map(v => v.uc_id), ...ger.map(x => x.id)].filter(id => !comFat.has(id)), falta = semFat.length;
        ucsSemFat.push(...semFat);
        if (falta || (!row && (vinc.length || ger.length))) faltaFat.push(`${u.nome}: ${falta || "todas"} fatura(s)`);
      }
      passos.push({ id: "faturas", rotulo: "Faturas Copel do mês", feito: !faltaFat.length, manual: false, prazo: null, detalhe: faltaFat.join(" · "), ucs: [...new Set(ucsSemFat)] });

      // 2 — arrendamento confirmado em cada usina. Usina com lote em Créditos arrendados (Gomes): o valor do mês é o
      // do lote (kWh da fatura × preço do dono, como no relatório de créditos); feito quando o mês está lançado lá.
      const cred = {};
      for (const u of us) {
        const lotes = creditos.lotes.filter(l => l.usina_id === u.id);
        if (!lotes.length) continue;
        const movs = creditos.movs.filter(x => x.competencia === comp && lotes.some(l => l.id === x.lote_id));
        cred[u.id] = movs.length ? movs.reduce((a, x) => {
          const l = lotes.find(y => y.id === x.lote_id), kwh = vazio(x.kwh_fatura) ? n(x.kwh_uby) : n(x.kwh_fatura);
          return { kwh: r2(a.kwh + kwh), valor: r2(a.valor + (vazio(x.valor_dono) ? r2(kwh * n(l.preco_dono_kwh)) : n(x.valor_dono))), pago: a.pago === undefined ? x.pago_dono || null : a.pago && x.pago_dono ? a.pago : null };
        }, { kwh: 0, valor: 0, pago: undefined }) : null;
      }
      const semArr = us.filter(u => {
        if (u.id in cred) return !cred[u.id];
        const um = (db.usinaMes || []).find(x => x.usina_id === u.id && x.competencia === comp);
        const temValor = um && um.arrendamento != null && um.arrendamento !== "";
        if (!n(u.arrendamento_mensal)) return !temValor;
        return !(temValor || (um && um.status && um.status !== "aberto"));
      });
      passos.push({ id: "arrendamento", rotulo: "Arrendamento do mês confirmado", feito: !semArr.length, manual: false, prazo: null, detalhe: semArr.map(u => u.id in cred ? `${u.nome}: lançar o mês em Créditos arrendados` : u.nome).join(", ") });

      // 3 — custos fixos do mês todos lançados.
      const previstos = fin.gerarDoMes((db.custosFixos || []).filter(f => g.usina_ids.includes(f.usina_id)), db.custos || [], comp);
      passos.push({ id: "custos", rotulo: "Custos do mês lançados", feito: !previstos.length, manual: false, prazo: null, detalhe: previstos.map(c => `${nomeUs(c.usina_id)}: ${c.descricao}`).join(" · ") });

      const card = {
        chave: g.chave, tipo: g.acompanhamento ? "acompanhamento" : "cobranca", cliente_id: g.cliente_id,
        titulo: g.acompanhamento ? us.map(u => u.nome).join(" + ") : `${(cli && cli.nome) || "Cliente"} · ${us.map(u => u.nome).join(" + ")}`,
        dono_ids: [...new Set(us.map(u => u.dono_id).filter(Boolean))], usina_ids: g.usina_ids, regras: g.regras, notas: [], usinas: rows, passos, creditos: cred,
        valores: { arrendamento: r2(rows.reduce((s, r) => s + r.arrendamento, 0)), gestao: r2(rows.reduce((s, r) => s + r.gestao, 0)), custos: r2(rows.reduce((s, r) => s + r.custosDono + r.geradoraDono, 0)), cobrar: 0, repasse: r2(rows.reduce((s, r) => s + r.liquidoDono, 0)) }
      };

      if (!g.acompanhamento) {
        const base = g.regras.find(ehBoleto) || g.regras[0] || {};
        const cob = cobranca(m, { cliente_id: g.cliente_id, usina_ids: g.usina_ids, incluir_uc: g.regras.length ? (incluiUc(base) ? 1 : 0) : 0, tipo: base.tipo });
        card.valores = { arrendamento: cob.arr, gestao: cob.gest, custos: cob.custos, uc: cob.uc, cobrar: cob.cobrar, repasse: cob.repasse };
        card.cobranca = cob;
        card.calculado = { cobrar: cob.cobrar, repasse: cob.repasse };
        card.divergente = false;

        // 4 — emissão (só com regra): uma linha por regra, e o boleto da NF quando a regra pede.
        if (g.regras.length) {
          const itens = [];
          let prazo = null;
          for (const r of g.regras) {
            const nota = notaDoMes(notas, r, comp, atrasoRegra(r, cli));
            if (nota) card.notas.push(nota);
            const emissao = r.dia ? dia(nota ? nota.competencia : motor.addMonths(comp, atrasoRegra(r, cli)), r.dia) : null;
            // Prazo enquanto falta algo da regra: a nota, ou só o boleto da NF (então no dia da regra no mês da nota).
            const boletoNf = Number(r.com_boleto) ? !!marcaDe(marcas, g.chave, comp, "boleto_nf") : true;
            if ((!nota || !boletoNf) && emissao && (!prazo || emissao < prazo)) prazo = emissao;
            itens.push({ rotulo: ehBoleto(r) ? "Boleto" : r.emitente === "dono" ? "NF do dono" : "NF da P3", feito: !!nota, regra_id: r.id });
            if (Number(r.com_boleto)) itens.push({ rotulo: "Boleto da NF", feito: boletoNf, manual: true, regra_id: r.id });
          }
          passos.push({ id: "emissao", rotulo: "NF / boleto emitido", feito: itens.every(i => i.feito), manual: false, prazo, itens, detalhe: "" });
          // Com a nota lançada, a cobrança é a da nota. O repasse desconta do valor da nota tudo o que o cálculo de hoje
          // desconta (gestão, custos da UC, custos do dono, mesmo os lançados depois do boleto); já pago = o que foi pago.
          if (card.notas.length === g.regras.length) card.valores.cobrar = r2(card.notas.reduce((s, x) => s + n(x.valor), 0));
          const notasRep = card.notas.filter(x => Number((g.regras.find(r => r.id === x.regra_id) || {}).repasse) === 1);
          if (notasRep.length) {
            card.notaRepasse = r2(notasRep.reduce((s, x) => s + n(x.repasse_valor), 0));
            const pago = notasRep.every(x => x.repasse_status === "pago");
            card.valores.repasse = pago ? card.notaRepasse : Math.max(0, r2(notasRep.reduce((s, x) => s + n(x.valor), 0) - (cob.cobrar - cob.repasse)));
            card.custosRepasse = r2(cob.custos - cob.imposto); // o imposto da NF tem campo próprio na nota (%)
          }
          card.divergente = Math.abs(card.valores.cobrar - card.calculado.cobrar) > 0.009
            || (card.notaRepasse != null && Math.abs(card.valores.repasse - card.notaRepasse) > 0.009);
        }

        // 5 — relatório/texto ao cliente.
        const atraso = cli && cli.rel_atraso != null && cli.rel_atraso !== "" ? n(cli.rel_atraso) : 1;
        if (atraso >= 0) {
          const env = envios.find(e => e.tipo === "cliente" && e.cliente_id === g.cliente_id && e.referencia === comp);
          passos.push({ id: "envio_cliente", rotulo: "Relatório e texto ao cliente", feito: !!env, manual: false, prazo: dia(motor.addMonths(comp, atraso), 5), detalhe: env ? `enviado ${env.enviado_em || ""}`.trim() : "" });
        }

        // 6 — cliente pagou (sempre à mão).
        const pagou = marcaDe(marcas, g.chave, comp, "cliente_pagou");
        const prazoPagou = prazoPagamento(g.regras, comp, atrasoNf(cli), card.notas);
        passos.push({ id: "cliente_pagou", rotulo: "Cliente pagou", feito: !!pagou, manual: true, prazo: prazoPagou, detalhe: pagou && pagou.feito_em ? `em ${pagou.feito_em}` : "" });

        // 7 — repasse ao dono (quando a P3 recebe o arrendamento e repassa) + texto do dono.
        const regrasRepasse = g.regras.filter(r => Number(r.repasse) === 1);
        if (us.some(u => u.arrendamento_recebe === "p3") && (regrasRepasse.length || !g.regras.length)) {
          const manual = !regrasRepasse.length;
          const repassado = manual ? !!marcaDe(marcas, g.chave, comp, "repasse")
            : regrasRepasse.every(r => { const x = notaDoMes(notas, r, comp, atrasoRegra(r, cli)); return x && x.repasse_status === "pago"; });
          const textoEnviado = card.dono_ids.every(d => envios.some(e => e.tipo === "dono" && e.dono_id === d && e.referencia === comp));
          const prazoRepasse = somaDias(pagou && pagou.feito_em ? String(pagou.feito_em).slice(0, 10) : prazoPagou, 5);
          passos.push({ id: "repasse", rotulo: "Repasse ao dono e texto", feito: repassado && textoEnviado, manual, prazo: prazoRepasse, repassado, textoEnviado, donos: card.dono_ids, detalhe: "" });
        }
      }

      // Relatório ao dono onde não há repasse (com repasse, o texto do dono já faz parte daquele passo).
      if (comp >= INICIO_ENVIOS && !passos.some(p => p.id === "repasse")) {
        const recebem = card.dono_ids.map(id => (db.donos || []).find(d => d.id === id)).filter(Boolean)
          .map(d => ({ id: d.id, atraso: vazio(d.rel_atraso) ? 1 : n(d.rel_atraso) })).filter(d => d.atraso >= 0);
        if (recebem.length) {
          const envs = recebem.map(d => envios.find(e => e.tipo === "dono" && e.dono_id === d.id && e.referencia === comp));
          passos.push({ id: "envio_dono", rotulo: "Relatório ao dono", feito: envs.every(Boolean), manual: false, donos: recebem.map(d => d.id),
            prazo: recebem.map(d => dia(motor.addMonths(comp, d.atraso), 5)).sort()[0], detalhe: envs.every(Boolean) && envs[0].enviado_em ? `enviado ${envs[0].enviado_em}` : "" });
        }
      }

      for (const p of passos) p.atrasado = !p.feito && !!p.prazo && p.prazo < hoje;
      card.total = passos.length;
      card.feitos = passos.filter(p => p.feito).length;
      card.estado = card.feitos === card.total ? "fechado" : passos.some(p => p.atrasado) ? "atrasado" : "falta";
      return card;
    });
  }

  // O que falta em todos os cards, por prazo (sem prazo no fim).
  function pendencias(cards) {
    return cards.flatMap(c => c.passos.filter(p => !p.feito).map(p => ({ chave: c.chave, rotulo: `${c.titulo} · ${p.rotulo}`, passo: p.id, prazo: p.prazo || null, atrasado: !!p.atrasado })))
      .sort((a, b) => (a.prazo || "9999").localeCompare(b.prazo || "9999"));
  }

  // O próximo passo de um card: o que falta com o prazo mais cedo; sem prazo, na ordem do card.
  const proximoPasso = card => card.passos.filter(p => !p.feito).sort((a, b) => (a.prazo || "9999").localeCompare(b.prazo || "9999"))[0] || null;

  // Situação de uma usina no mês, pelos passos dos cards de cobrança dela (com mais de um cliente, vale o mais atrasado).
  // Não é gravada. A situação marcada à mão antes disso vale se estiver mais adiante (meses sem envios nem marcas).
  const SITUACOES = ["aberto", "cobrado", "recebido", "repassado"];
  function situacaoDaUsina(cards, usinaId, gravada) {
    const feito = (c, id) => { const p = c.passos.find(x => x.id === id); return p ? (id === "repasse" ? p.repassado : p.feito) : false; };
    const niveis = (cards || []).filter(c => c.tipo === "cobranca" && c.usina_ids.includes(usinaId))
      .map(c => feito(c, "repasse") ? 3 : feito(c, "cliente_pagou") ? 2 : (c.regras.length ? feito(c, "emissao") : feito(c, "envio_cliente")) ? 1 : 0);
    return SITUACOES[Math.max(niveis.length ? Math.min(...niveis) : 0, SITUACOES.indexOf(gravada), 0)];
  }

  // Notas do card que têm repasse ao dono, e o card de uma nota qualquer.
  const notasDeRepasse = card => card.notas.filter(x => Number((card.regras.find(r => r.id === x.regra_id) || {}).repasse) === 1);
  const cardDaNota = (cards, nota) => (cards || []).find(c => c.notas.some(x => x.id === nota.id)) || null;
  // O que se grava na nota ao marcar o repasse. Uma nota de repasse no card: vai o valor de hoje, com os custos
  // lançados depois dela. Várias, ou nota sem card: só a marca, porque não há como dividir o valor.
  const corpoRepasse = (card, data) => ({ repasse_status: "pago", repasse_em: data,
    ...(card && notasDeRepasse(card).length === 1 ? { repasse_valor: card.valores.repasse, custos_valor: card.custosRepasse } : {}) });

  // Reembolsos que ficam quitados quando o repasse já descontou os custos do dono: os do mês de referência, das usinas
  // do repasse, que a P3 já pagou e ainda estavam a receber.
  const reembolsosDoRepasse = (custos, usinaIds, comp) => (custos || []).filter(c => usinaIds.includes(c.usina_id) && c.competencia === comp && c.reembolso === "dono" && fin.reembolsoPendente(c));

  // ───────── textos ─────────
  const brl = (v, idioma) => {
    const s = Math.abs(n(v)).toFixed(2).split(".");
    const mil = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, idioma === "en" ? "," : ".");
    return `${n(v) < 0 ? "−" : ""}R$ ${mil}${idioma === "en" ? "." : ","}${s[1]}`;
  };
  const MES_EN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const mesNome = (comp, idioma) => idioma === "en" ? `${MES_EN[Number(comp.slice(5)) - 1]} ${comp.slice(0, 4)}` : motor.monthLong(comp);
  const dataBr = iso => iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "";
  const T = {
    pt: { resumo: "Resumo do repasse", lease: "Arrendamento", fee: "Administração", land: "Arrendamento do terreno", tax: "Imposto da NF", ger: "Fatura da UC geradora", net: "Valor a repassar", tot: "Total" },
    en: { resumo: "Transfer summary", lease: "Plant lease", fee: "Management fee", land: "Land lease", tax: "Invoice tax", ger: "Generator unit bill", net: "Net transfer", tot: "Total" }
  };
  const nomeCusto = (d, t) => /^arrendamento$|terreno/i.test(d) ? t.land : /imposto da nf/i.test(d) ? `${t.tax}${(d.match(/\(([\d.,]+%)\)/) || [])[1] ? ` (${d.match(/\(([\d.,]+%)\)/)[1]})` : ""}` : d;

  // Linhas da cobrança do mês, para ir junto com o texto do relatório do cliente (português). O total é o do boleto ou da
  // NF lançada; se ele não for a soma do cálculo de hoje, as linhas saem sem valor, para a conta não ficar sem fechar.
  function textoCobranca(card) {
    const cob = card.cobranca || { usinas: [], uc: 0, cobrar: card.valores.cobrar };
    const total = card.valores.cobrar, fecha = Math.abs(total - cob.cobrar) < 0.01, valor = v => (fecha ? `: ${brl(v)}` : "");
    // Vencimento: o do boleto lançado; sem ele, o prazo do pagamento (e não o dia de emitir a nota).
    const boleto = card.notas.find(ehBoleto), pagar = card.passos.find(p => p.id === "cliente_pagou");
    const venc = (boleto && boleto.data_emissao) || (pagar && pagar.prazo) || null;
    return [
      `🧾 *Cobrança de ${mesNome(card.usinas[0] ? card.usinas[0].competencia : "", "pt")}*`,
      ...cob.usinas.map(u => `• Arrendamento ${u.nome}${valor(u.arr)}`),
      ...(cob.uc ? [`• Custos das UCs geradoras${valor(cob.uc)}`] : []),
      `*Total: ${brl(total)}*${venc ? ` · vencimento ${dataBr(venc)}` : ""}`
    ].join("\n");
  }

  // Resumo do repasse ao dono, por usina, no idioma dele: arrendamento − administração − cada custo = repasse.
  // Mesmos números da cobrança (parte do arrendamento que coube a este cliente em cada usina).
  function textoDono(card, db, idioma) {
    const lg = idioma === "en" ? "en" : "pt", t = T[lg];
    const donos = new Map((db.donos || []).map(d => [d.id, d]));
    const cob = card.cobranca;
    const linhas = [`*${card.dono_ids.map(d => (donos.get(d) || {}).nome || "").filter(Boolean).join(" / ")} — ${t.resumo} · ${mesNome(card.usinas[0] ? card.usinas[0].competencia : "", lg)}*`, ""];
    for (const row of card.usinas) {
      const parteCob = cob ? cob.usinas.find(u => u.id === row.usina_id) : null;
      const parte = cob ? (row.arrendamento ? (parteCob ? parteCob.arr : 0) / row.arrendamento : 0) : 1;
      linhas.push(`*${row.usina.nome}*`);
      linhas.push(`${t.lease}: ${brl(r2(row.arrendamento * parte), lg)}`);
      if (row.gestao) linhas.push(`${t.fee}: −${brl(r2(row.gestao * parte), lg)}`);
      for (const c of row.custos) linhas.push(`${nomeCusto(c.descricao, t)}: −${brl(r2(c.valor * parte), lg)}`);
      if (row.geradoraDono) linhas.push(`${t.ger}: −${brl(r2(row.geradoraDono * parte), lg)}`);
      linhas.push("");
    }
    linhas.push(`*${t.net}: ${brl(card.valores.repasse, lg)}*`);
    return linhas.join("\n");
  }

  // Valor digitado no card: aceita "3613.50", "3.613,50", "3.613" e "3613,5". Vazio = valor do contrato; usina de
  // arrendamento variável (contrato 0) exige o valor.
  function lerArrendamento(txt, usina) {
    const v = num.dinheiro(txt);
    if (v === null) {
      if (!n(usina && usina.arrendamento_mensal)) throw new Error("Informe o valor do arrendamento deste mês (contrato variável).");
      return n(usina.arrendamento_mensal);
    }
    if (!Number.isFinite(v) || v < 0) throw new Error("Valor inválido.");
    return r2(v);
  }

  return { INICIO_ENVIOS, lerArrendamento, cobranca, textoBoleto, vencimentoBoleto, prazoPagamento, montarCards, pendencias, proximoPasso, situacaoDaUsina, notaDoMes, aEmitir, atrasoNf, atrasoRegra, notasDeRepasse, cardDaNota, corpoRepasse, reembolsosDoRepasse, textoCobranca, textoDono };
});

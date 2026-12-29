/*
  Linha de envios e pagamentos — contas puras: achata os cards de cobrança dos meses em aberto numa linha por data.

  Não cria regra de "feito": cada item é um passo de montarCards (relatório ao cliente, NF/boleto, cliente pagou, repasse
  e relatório ao dono, este uma vez só por dono em cada mês).
  Meses: referência 2026-10 até o mês anterior ao de hoje; um mês sai quando todos os seus itens estão feitos.
  Grupos: atrasado (prazo < hoje), semana (hoje até hoje + 6), próximos (o resto sem feito) e feitos (últimos 60 dias).
  Sugestões: comprovantes/avisos de pagamento e repasse vistos no WhatsApp ainda não decididos (nunca marcam sozinhos).
  item.vistos: avisos de NF/boleto (emissão) e de relatório (envio ao cliente) que aparecem como prova a mais no item.
*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./fechamento-cards"), require("./motor"));
  else root.P3_LINHA = factory(root.P3_FECH_CARDS, root.P3_MOTOR);
})(typeof self !== "undefined" ? self : this, function (FC, motor) {
  "use strict";
  const PASSOS = ["envio_cliente", "emissao", "cliente_pagou", "repasse", "envio_dono"];
  const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

  const dia10 = v => (v ? String(v).slice(0, 10) : null);
  const somaDias = (iso, k) => new Date(Date.parse(`${iso}T00:00:00Z`) + k * 86400000).toISOString().slice(0, 10);
  const mesCurto = mk => `${MESES[Number(mk.slice(5, 7)) - 1]}/${mk.slice(2, 4)}`;

  // Meses de referência em aberto: de 2026-10 até o mês de hoje − 1.
  function mesesAbertos(hoje) {
    const fim = String(hoje).slice(0, 7), out = [];
    for (let m = FC.INICIO_ENVIOS; m < fim; m = motor.addMonths(m, 1)) out.push(m);
    return out;
  }

  // Prova do "feito": de onde veio e quando. Só lê o que os cards já usaram para decidir o passo.
  function prova(card, p, comp, extra) {
    if (!p.feito) return null;
    if (p.id === "envio_cliente") {
      const e = (extra.envios || []).find(x => x.tipo === "cliente" && x.cliente_id === card.cliente_id && x.referencia === comp);
      if (!e) return null;
      const wa = /^visto no whatsapp/i.test(String(e.obs || "").trim());
      return { quando: dia10(e.enviado_em), origem: wa ? "whatsapp" : "marcado", texto: wa ? "visto no WhatsApp" : "marcado" };
    }
    if (p.id === "envio_dono") {
      const e = (extra.envios || []).find(x => x.tipo === "dono" && (card.dono_ids || []).includes(x.dono_id) && x.referencia === comp);
      return { quando: dia10(e && e.enviado_em), origem: "marcado", texto: "marcado" };
    }
    if (p.id === "emissao") {
      const nota = (card.notas || [])[0];
      if (!nota) return { quando: null, origem: "marcado", texto: "marcado" };
      const quando = dia10(nota.data_emissao);
      return { quando, origem: "nota", texto: nota.numero ? `NF ${nota.numero}` : "nota lançada" };
    }
    const marca = (extra.marcas || []).find(x => x.chave === card.chave && x.competencia === comp && x.passo === p.id);
    if (marca) return { quando: dia10(marca.feito_em), origem: "marcado", texto: "marcado" };
    if (p.id === "repasse") {
      const pagas = (card.notas || []).filter(x => x.repasse_status === "pago");
      if (pagas.length) return { quando: dia10(pagas[0].repasse_em), origem: "nota", texto: "repasse pago na nota" };
    }
    return { quando: null, origem: "marcado", texto: "marcado" };
  }

  // Mês (AAAA-MM) de um aviso no fuso de Brasília; null se a data não presta.
  const FMT_MES = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit" });
  function mesDoAviso(em) {
    const d = new Date(em);
    if (!em || isNaN(d)) return null;
    const p = FMT_MES.formatToParts(d);
    return `${p.find(x => x.type === "year").value}-${p.find(x => x.type === "month").value}`;
  }

  // Avisos do WhatsApp que servem de prova a mais no item (não marcam passo):
  // emissão → NF/boleto mandados ao cliente no mês da emissão (referência + atraso da cobrança; o aviso não traz referência);
  // envio ao cliente → o relatório visto do mesmo cliente e referência (também quando o envio foi marcado à mão).
  function vistosDoItem(item, vistos) {
    if (!item.cliente_id || (item.passo !== "emissao" && item.passo !== "envio_cliente")) return [];
    const doCliente = (vistos || []).filter(v => v && v.cliente_id && v.cliente_id === item.cliente_id && v.situacao !== "descartado");
    if (item.passo === "emissao") {
      const mesEmissao = motor.addMonths(item.referencia, item.atraso ?? 1);
      return doCliente.filter(v => (v.tipo === "nf" || v.tipo === "boleto") && mesDoAviso(v.em) === mesEmissao);
    }
    return doCliente.filter(v => v.tipo === "relatorio" && v.referencia === item.referencia);
  }

  const nomesDe = (lista, campo, ids) => [...new Set((lista || []).filter(c => ids.some(id => id && c[campo] === id)).map(c => c.nome))];

  function montarLinha(db, extra, hoje) {
    extra = extra || {};
    hoje = hoje || new Date().toISOString().slice(0, 10);
    const base = Object.assign({}, extra, { hoje });
    const porMes = [];
    // O boleto sem NF sai no próprio mês: o mês de hoje entra só com a cobrança desses cards.
    const mesHoje = String(hoje).slice(0, 7), ehBoleto = r => r.tipo === "boleto";
    for (const comp of [...mesesAbertos(hoje), ...(mesHoje >= FC.INICIO_ENVIOS ? [mesHoje] : [])]) {
      const itens = [];
      const cards = FC.montarCards(db, comp, base).filter(c => comp < mesHoje || c.regras.some(ehBoleto));
      // Donos que já têm o relatório pedido neste mês: pelo texto do repasse ou por outra usina deles.
      const donos = new Set(cards.filter(c => c.passos.some(p => p.id === "repasse")).flatMap(c => c.dono_ids));
      for (const card of cards) {
        for (const p of card.passos) {
          if (!PASSOS.includes(p.id) || (comp === mesHoje && p.id === "envio_cliente")) continue;
          if (p.id === "envio_dono") {
            if (card.dono_ids.every(d => donos.has(d))) continue;
            card.dono_ids.forEach(d => donos.add(d));
          }
          const pv = prova(card, p, comp, extra);
          // Passo feito sem prazo (nota já lançada): usa o dia da regra no mês da nota, para saber se é recente.
          let data = p.prazo || null;
          if (!data && p.feito && p.id === "emissao") {
            const nota = (card.notas || [])[0], regra = nota && (card.regras || []).find(r => r.id === nota.regra_id);
            if (nota && nota.competencia) data = `${nota.competencia}-${String(Math.min((regra && Number(regra.dia)) || 1, 28)).padStart(2, "0")}`;
          }
          const para = p.id === "repasse" || p.id === "envio_dono" ? nomesDe(extra.contatos, "dono_id", card.dono_ids || [])
            : nomesDe(extra.contatos, "cliente_id", [card.cliente_id]);
          const item = {
            data, chave: card.chave, cliente_id: card.cliente_id, titulo: card.titulo, passo: p.id, card,
            atraso: FC.atrasoRegra((card.regras || []).find(ehBoleto), (db.clientes || []).find(c => c.id === card.cliente_id)),
            rotulo: `${p.rotulo} de ${mesCurto(comp)}`, referencia: comp, feito: !!p.feito, atrasado: !!p.atrasado, para, prova: pv,
            falta: p.feito ? [] : (p.itens || []).filter(x => !x.feito).map(x => x.rotulo)
          };
          item.vistos = vistosDoItem(item, extra.vistos);
          itens.push(item);
        }
      }
      porMes.push(itens);
    }
    // Mês com tudo feito sai da linha.
    const itens = porMes.filter(m => m.some(i => !i.feito)).flat()
      .sort((a, b) => (a.data || "9999").localeCompare(b.data || "9999") || a.chave.localeCompare(b.chave) || a.referencia.localeCompare(b.referencia));

    const fimSemana = somaDias(hoje, 6), corte = somaDias(hoje, -60);
    const grupos = { atrasado: [], semana: [], proximos: [], feitos: [] };
    for (const i of itens) {
      if (i.feito) {
        const quando = (i.prova && i.prova.quando) || i.data;
        if (quando && quando >= corte) grupos.feitos.push(i);
      } else if (i.data && i.data < hoje) grupos.atrasado.push(i);
      else if (i.data && i.data <= fimSemana) grupos.semana.push(i);
      else grupos.proximos.push(i);
    }
    grupos.feitos.sort((a, b) => (((b.prova && b.prova.quando) || b.data) || "").localeCompare((a.prova && a.prova.quando) || a.data || ""));

    const sugestoes = (extra.vistos || []).filter(v => (v.tipo === "pagamento" || v.tipo === "repasse") && v.situacao === "novo")
      .sort((a, b) => String(b.em || "").localeCompare(String(a.em || "")));
    return { itens, sugestoes, grupos };
  }

  return { montarLinha, mesesAbertos, vistosDoItem, mesDoAviso };
});

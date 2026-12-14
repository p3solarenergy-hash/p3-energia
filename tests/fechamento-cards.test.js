// Fechamento em cards (dados fictícios no formato da base, espelhando nov/26). Rodar: npm test
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const FC = require("../fechamento-cards.js");

const fat = (id, uc, comp, extra) => ({ id, uc_id: uc, referencia: comp, competencia: comp, total: 100, valor_creditos: 500, compensado_kwh: 1000, consumo_kwh: 1200, ...extra });
const usina = (id, nome, dono, arr, gestao, recebe, extra) => ({ id, nome, dono_id: dono, arrendamento_mensal: arr, gestao_modo: gestao.modo || "valor", gestao_valor: gestao.valor, gestao_pct: gestao.pct, arrendamento_recebe: recebe, inicio_operacao: "2026-01", status: "ativa", geradora_paga_por: "cliente", ...extra });
const custo = (i, u, d, v, extra) => ({ id: "ct" + i, usina_id: u, competencia: "2026-11", descricao: d, categoria: d === "Starlink" ? "internet" : "terreno", valor: v, pago_por: "p3", reembolso: "dono", status: "pago", reembolso_status: "pendente", fixo_id: "cf" + i, ...extra });

function base() {
  return {
    donos: [{ id: "d_ots", nome: "Own the Sun", idioma: "en" }, { id: "d_mik", nome: "Miksza" }, { id: "d_miro", nome: "Miro" }, { id: "d_rod", nome: "Rodney" }],
    clientes: [{ id: "c_norton", nome: "Norton Dequech" }, { id: "c_prisma", nome: "PRISMA Revestimentos", rel_atraso: 2 }, { id: "c_tv", nome: "Condomínio Torre Valencia" }, { id: "c_star", nome: "Star East" }],
    usinas: [
      usina("u2", "Own the Sun 4", "d_ots", 5500, { valor: 500 }, "p3"),
      usina("u4", "Own the Sun 2", "d_ots", 5500, { valor: 500 }, "p3"),
      usina("u_miro", "Usina Torre Valencia", "d_miro", 6000, { valor: 1000 }, "dividido"),
      usina("us_rodney", "Usina Rodney", "d_rod", 0, { modo: "pct", pct: 10 }, "p3"),
      usina("us_ots3", "Own the Sun 3", "d_ots", null, { valor: 0 }, "dono"),
      usina("u1", "Usina Prisma", "d_mik", 5000, { valor: 500 }, "p3")
    ],
    ucs: [
      { id: "uc_n4", cliente_id: "c_norton", ativa: 1 }, { id: "uc_n2", cliente_id: "c_norton", ativa: 1 },
      { id: "uc_g4", usina_geradora_id: "u2", ativa: 1 }, { id: "uc_g2", usina_geradora_id: "u4", ativa: 1 },
      { id: "uc_tv", cliente_id: "c_tv", ativa: 1 }, { id: "uc_st", cliente_id: "c_star", ativa: 1 }, { id: "uc_p", cliente_id: "c_prisma", ativa: 1 }
    ],
    vinculos: [{ uc_id: "uc_n4", usina_id: "u2", percentual: 100 }, { uc_id: "uc_n2", usina_id: "u4", percentual: 100 }, { uc_id: "uc_tv", usina_id: "u_miro", percentual: 100 }, { uc_id: "uc_st", usina_id: "us_rodney", percentual: 100 }, { uc_id: "uc_p", usina_id: "u1", percentual: 100 }],
    faturas: [fat("f1", "uc_n4", "2026-11"), fat("f2", "uc_n2", "2026-11"), fat("f3", "uc_g4", "2026-11", { total: 100 }), fat("f4", "uc_g2", "2026-11", { total: 91.92 }), fat("f5", "uc_tv", "2026-11"), fat("f6", "uc_st", "2026-11"), fat("f7", "uc_p", "2026-11")],
    usinaMes: [{ usina_id: "u2", competencia: "2026-11", arrendamento: 4500, custos: [] }, { usina_id: "us_rodney", competencia: "2026-11", arrendamento: 3613.5, custos: [] }],
    custos: [custo(1, "u2", "Arrendamento", 800), custo(2, "u4", "Arrendamento", 600), custo(3, "u2", "Starlink", 124.5), custo(4, "u4", "Starlink", 124.5)],
    custosFixos: [1, 2, 3, 4].map(i => ({ id: "cf" + i, usina_id: i % 2 ? "u2" : "u4", descricao: i < 3 ? "Arrendamento" : "Starlink", valor: 1, pago_por: "p3", reembolso: "dono", inicio: "2026-11", ativo: 1 })),
    scee: []
  };
}
const regras = () => [
  { id: "nr_norton", tipo: "boleto", cliente_id: "c_norton", usina_ids: ["u2", "u4"], incluir_uc: 1, repasse: 1, dia: 25, ativo: 1 },
  { id: "nr_tv_p3", tipo: "nf", emitente: "p3", cliente_id: "c_tv", usina_ids: ["u_miro"], repasse: 0, dia: 5, ativo: 1, custo_pct: 6 },
  { id: "nr_tv_dono", tipo: "nf", emitente: "dono", cliente_id: "c_tv", usina_ids: ["u_miro"], repasse: 0, dia: 5, ativo: 1 },
  { id: "nr_prisma", tipo: "nf", emitente: "p3", cliente_id: "c_prisma", usina_ids: ["u1"], repasse: 1, dia: 5, ativo: 1, custo_pct: 6, com_boleto: 1 }
];
const extra = mais => ({ regras: regras(), notas: [], envios: [], marcas: [], hoje: "2026-12-04", ...mais });
const card = (cs, chave) => cs.find(c => c.chave === chave);
const passo = (c, id) => c.passos.find(p => p.id === id);

test("norton vira um card com OTS 4 e OTS 2", () => {
  const cs = FC.montarCards(base(), "2026-11", extra());
  const c = card(cs, "cli:c_norton|u2+u4");
  assert.ok(c);
  assert.equal(c.tipo, "cobranca");
  assert.equal(c.valores.cobrar, 10191.92);
  assert.equal(c.valores.repasse, 7351);
});

test("valencia junta as duas regras num card e não tem passo de repasse", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra()), "cli:c_tv|u_miro");
  assert.equal(c.regras.length, 2);
  assert.equal(passo(c, "repasse"), undefined);
});

test("star east sem regra: emissão escondida, pagou e repasse manuais", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra()), "cli:c_star|us_rodney");
  assert.equal(passo(c, "emissao"), undefined);
  assert.equal(passo(c, "cliente_pagou").manual, true);
  assert.equal(passo(c, "repasse").manual, true);
  assert.equal(c.valores.cobrar, 3613.5);
  assert.equal(c.valores.repasse, 3252.15);
});

test("OTS 3 sem cliente vira acompanhamento", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra()), "us:us_ots3");
  assert.equal(c.tipo, "acompanhamento");
  assert.deepEqual(c.passos.map(p => p.id), ["faturas", "arrendamento", "custos"]);
});

test("nota com referencia do mês marca emissão; sem referencia usa competência + 1", () => {
  const comRef = card(FC.montarCards(base(), "2026-11", extra({ notas: [{ id: "n1", regra_id: "nr_norton", competencia: "2026-11", referencia: "2026-11", status: "emitida" }] })), "cli:c_norton|u2+u4");
  assert.equal(passo(comRef, "emissao").feito, true);
  const semRef = card(FC.montarCards(base(), "2026-11", extra({ notas: [{ id: "n1", regra_id: "nr_norton", competencia: "2026-12", status: "emitida" }] })), "cli:c_norton|u2+u4");
  assert.equal(passo(semRef, "emissao").feito, true);
  const outroMes = card(FC.montarCards(base(), "2026-11", extra({ notas: [{ id: "n1", regra_id: "nr_norton", competencia: "2026-11", status: "emitida" }] })), "cli:c_norton|u2+u4");
  assert.equal(passo(outroMes, "emissao").feito, false);
});

test("prisma: emissão com dois itens (NF e boleto)", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra()), "cli:c_prisma|u1");
  assert.equal(passo(c, "emissao").itens.length, 2);
});

test("nota cancelada não conta", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra({ notas: [{ id: "n1", regra_id: "nr_norton", competencia: "2026-11", referencia: "2026-11", status: "cancelada" }] })), "cli:c_norton|u2+u4");
  assert.equal(passo(c, "emissao").feito, false);
});

test("regra inativa não gera card", () => {
  const rs = regras().map(r => r.id === "nr_prisma" ? { ...r, ativo: 0 } : r);
  const db = base(); db.vinculos = db.vinculos.filter(v => v.uc_id !== "uc_p");
  const cs = FC.montarCards(db, "2026-11", extra({ regras: rs }));
  assert.equal(cs.some(c => c.chave.startsWith("cli:c_prisma")), false);
  assert.equal(card(cs, "us:u1").tipo, "acompanhamento");
});

test("mês sem faturas: passo 1 pendente e card não quebra", () => {
  const c = card(FC.montarCards(base(), "2026-12", extra()), "cli:c_norton|u2+u4");
  assert.equal(passo(c, "faturas").feito, false);
  assert.equal(c.estado === "fechado", false);
});

test("usina compartilhada aparece nos dois cards com a parte de cada cliente", () => {
  const db = base();
  db.clientes.push({ id: "c_x", nome: "Outro" });
  db.ucs.push({ id: "uc_x", cliente_id: "c_x", ativa: 1 });
  db.vinculos.push({ uc_id: "uc_x", usina_id: "us_rodney", percentual: 100 });
  db.faturas.push(fat("f9", "uc_x", "2026-11"));
  const cs = FC.montarCards(db, "2026-11", extra());
  const a = card(cs, "cli:c_star|us_rodney"), b = card(cs, "cli:c_x|us_rodney");
  assert.ok(a && b);
  assert.equal(a.valores.arrendamento + b.valores.arrendamento, 3613.5);
  assert.equal(a.valores.arrendamento, 1806.75);
});

test("custo fixo ainda previsto deixa passo custos pendente", () => {
  const db = base(); db.custos = db.custos.filter(c => c.id !== "ct3");
  const c = card(FC.montarCards(db, "2026-11", extra()), "cli:c_norton|u2+u4");
  assert.equal(passo(c, "custos").feito, false);
  assert.equal(card(FC.montarCards(base(), "2026-11", extra()), "cli:c_norton|u2+u4").passos.find(p => p.id === "custos").feito, true);
});

test("prazo do relatório: dia 5 de mês + rel_atraso", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra()), "cli:c_prisma|u1");
  assert.equal(passo(c, "envio_cliente").prazo, "2027-01-05");
  const n = card(FC.montarCards(base(), "2026-11", extra()), "cli:c_norton|u2+u4");
  assert.equal(passo(n, "envio_cliente").prazo, "2026-12-05");
  assert.equal(passo(n, "emissao").prazo, "2026-12-25");
});

test("marca manual cliente_pagou fecha o passo", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra({ marcas: [{ chave: "cli:c_norton|u2+u4", competencia: "2026-11", passo: "cliente_pagou", feito_em: "2026-12-03" }] })), "cli:c_norton|u2+u4");
  assert.equal(passo(c, "cliente_pagou").feito, true);
});

test("atrasado quando prazo < hoje e passo pendente", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra({ hoje: "2026-12-26" })), "cli:c_norton|u2+u4");
  assert.equal(passo(c, "emissao").atrasado, true);
  assert.equal(c.estado, "atrasado");
});

test("estado fechado quando todos feitos", () => {
  const chave = "cli:c_norton|u2+u4";
  const db = base(); db.usinaMes.push({ usina_id: "u4", competencia: "2026-11", arrendamento: null, status: "recebido", custos: [] });
  const c = card(FC.montarCards(db, "2026-11", extra({
    notas: [{ id: "n1", regra_id: "nr_norton", competencia: "2026-11", referencia: "2026-11", status: "emitida", repasse_status: "pago" }],
    envios: [{ tipo: "cliente", cliente_id: "c_norton", referencia: "2026-11" }, { tipo: "dono", dono_id: "d_ots", referencia: "2026-11" }],
    marcas: [{ chave, competencia: "2026-11", passo: "cliente_pagou" }]
  })), chave);
  assert.equal(c.estado, "fechado");
  assert.equal(c.feitos, c.total);
});

test("pendencias ordena por prazo, sem prazo no fim", () => {
  const ps = FC.pendencias(FC.montarCards(base(), "2026-11", extra()));
  assert.ok(ps.length > 0);
  const prazos = ps.map(p => p.prazo || "9999");
  assert.deepEqual(prazos, [...prazos].sort());
});

// ───────── textos ─────────
const norton = () => card(FC.montarCards(base(), "2026-11", extra()), "cli:c_norton|u2+u4");

test("textoCobranca norton: usinas, total do boleto e vencimento", () => {
  const t = FC.textoCobranca(norton(), base());
  assert.match(t, /Own the Sun 4/);
  assert.match(t, /Own the Sun 2/);
  assert.match(t, /R\$ 10\.191,92/);
  assert.match(t, /25\//);
});

test("textoDono own the sun em inglês", () => {
  const t = FC.textoDono(norton(), base(), "en");
  for (const s of ["Management fee", "Land lease", "Starlink", "Net transfer", "7,351.00"]) assert.ok(t.includes(s), s);
  assert.ok(!t.includes("Gestão"));
});

test("textoDono sem idioma sai em português", () => {
  const t = FC.textoDono(norton(), base());
  assert.ok(t.includes("Administração"));
  assert.ok(t.includes("R$ 7.351,00"));
});

test("textoDono star east/rodney", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra()), "cli:c_star|us_rodney");
  assert.ok(FC.textoDono(c, base()).includes("R$ 3.252,15"));
});

// ───────── achados da revisão final ─────────
test("regra pausada com vínculo intacto: usina cai em acompanhamento", () => {
  const rs = regras().map(r => r.id === "nr_prisma" ? { ...r, ativo: 0 } : r);
  const cs = FC.montarCards(base(), "2026-11", extra({ regras: rs }));
  assert.equal(cs.some(c => c.chave.startsWith("cli:c_prisma")), false);
  assert.equal(card(cs, "us:u1").tipo, "acompanhamento");
});

test("boleto sem usinas na regra vale para as usinas vinculadas ao cliente", () => {
  const rs = regras().map(r => r.id === "nr_norton" ? { ...r, usina_ids: [] } : r);
  const c = card(FC.montarCards(base(), "2026-11", extra({ regras: rs })), "cli:c_norton|u2+u4");
  assert.ok(c);
  assert.equal(c.valores.repasse, 7351);
});

test("com a nota lançada, o card mostra os valores da nota e avisa a diferença", () => {
  const nota = { id: "n1", regra_id: "nr_norton", referencia: "2026-11", competencia: "2026-12", status: "emitida", valor: 10000, repasse_valor: 7000 };
  const c = card(FC.montarCards(base(), "2026-11", extra({ notas: [nota] })), "cli:c_norton|u2+u4");
  assert.equal(c.valores.cobrar, 10000);
  assert.equal(c.valores.repasse, 7159.08); // 10000 − (gestão + custos de hoje = 2840,92)
  assert.equal(c.notaRepasse, 7000);
  assert.equal(c.calculado.cobrar, 10191.92);
  assert.equal(c.calculado.repasse, 7351);
  assert.equal(c.divergente, true);
});

test("nota igual ao cálculo não avisa diferença", () => {
  const nota = { id: "n1", regra_id: "nr_norton", referencia: "2026-11", competencia: "2026-12", status: "emitida", valor: 10191.92, repasse_valor: 7351 };
  const c = card(FC.montarCards(base(), "2026-11", extra({ notas: [nota] })), "cli:c_norton|u2+u4");
  assert.equal(c.divergente, false);
});

test("lerArrendamento: ponto ou vírgula decimal, milhar com ponto", () => {
  const u = { arrendamento_mensal: 5500 };
  assert.equal(FC.lerArrendamento("3613.50", u), 3613.5);
  assert.equal(FC.lerArrendamento("3.613,50", u), 3613.5);
  assert.equal(FC.lerArrendamento("3613,5", u), 3613.5);
  assert.equal(FC.lerArrendamento("4500", u), 4500);
});

test("lerArrendamento: vazio usa o contrato; contrato variável exige valor", () => {
  assert.equal(FC.lerArrendamento("", { arrendamento_mensal: 5500 }), 5500);
  assert.throws(() => FC.lerArrendamento("", { arrendamento_mensal: 0 }), /Informe o valor/);
  assert.throws(() => FC.lerArrendamento("abc", { arrendamento_mensal: 5500 }), /inválido/);
  assert.throws(() => FC.lerArrendamento("-10", { arrendamento_mensal: 5500 }), /inválido/);
});

test("valencia (dividido): imposto da NF da P3 não sai do dono, mesmo com repasse_valor na nota", () => {
  const nota = { id: "nf_tv", regra_id: "nr_tv_p3", tipo: "nf", emitente: "p3", usina_ids: ["u_miro"], competencia: "2026-11", referencia: "2026-10", status: "emitida", valor: 1000, custo_pct: 6, repasse_valor: 0 };
  const db = base(); db.notasFiscais = [nota];
  const c = card(FC.montarCards(db, "2026-11", extra({ notas: [nota] })), "cli:c_tv|u_miro");
  assert.equal(c.usinas[0].custosDono, 0);
  assert.equal(c.usinas[0].liquidoDono, 5000);
});

test("prisma (P3 recebe tudo): imposto da NF da P3 continua saindo do dono", () => {
  const nota = { id: "nf_p", regra_id: "nr_prisma", tipo: "nf", emitente: "p3", usina_ids: ["u1"], competencia: "2026-11", status: "emitida", valor: 5000, custo_pct: 6, repasse_valor: 4200 };
  const db = base(); db.notasFiscais = [nota];
  const c = card(FC.montarCards(db, "2026-11", extra({ notas: [nota] })), "cli:c_prisma|u1");
  assert.equal(c.usinas[0].custosDono, 300);
});

test("custo lançado depois do boleto entra no repasse; a cobrança fica a do boleto", () => {
  const db = base(); db.custos.push(custo(9, "u2", "Parcela final da Manutenção", 2132, { fixo_id: null }));
  const nota = { id: "n1", regra_id: "nr_norton", referencia: "2026-11", competencia: "2026-12", status: "emitida", valor: 10191.92, repasse_valor: 7351, repasse_status: "pendente" };
  const c = card(FC.montarCards(db, "2026-11", extra({ notas: [nota] })), "cli:c_norton|u2+u4");
  assert.equal(c.valores.cobrar, 10191.92);
  assert.equal(c.valores.repasse, 5219);
  assert.equal(c.notaRepasse, 7351);
  assert.equal(c.divergente, true);
});

test("repasse já pago mostra o valor pago", () => {
  const db = base(); db.custos.push(custo(9, "u2", "Parcela final da Manutenção", 2132, { fixo_id: null }));
  const nota = { id: "n1", regra_id: "nr_norton", referencia: "2026-11", competencia: "2026-12", status: "emitida", valor: 10191.92, repasse_valor: 7351, repasse_status: "pago" };
  const c = card(FC.montarCards(db, "2026-11", extra({ notas: [nota] })), "cli:c_norton|u2+u4");
  assert.equal(c.valores.repasse, 7351);
});

test("cobrança sem regra (Star East) só começa no 1º mês com arrendamento lançado", () => {
  const out = FC.montarCards(base(), "2026-10", extra());
  assert.equal(out.some(c => c.chave.startsWith("cli:c_star")), false);
  const dez = FC.montarCards(base(), "2026-12", extra());
  assert.ok(card(dez, "cli:c_star|us_rodney"));
});

const garcia = () => {
  const db = base();
  db.usinas.push(usina("us_garcia", "Usina Garcia", "d_gar", 0, { modo: "pct", pct: 0 }, "dono"));
  const creditos = {
    lotes: [{ id: "cl_g", usina_id: "us_garcia", preco_dono_kwh: 0.45, preco_uby_kwh: 0.45 }],
    movs: [{ lote_id: "cl_g", competencia: "2026-10", kwh_fatura: 5300, kwh_uby: 4463.57, valor_dono: 2385, pago_dono: "2026-11-16" }]
  };
  return { db, creditos };
};

test("garcia: arrendamento do mês vem dos créditos arrendados (kWh × preço do dono)", () => {
  const { db, creditos } = garcia();
  const c = card(FC.montarCards(db, "2026-10", extra({ creditos })), "us:us_garcia");
  assert.equal(passo(c, "arrendamento").feito, true);
  assert.deepEqual(c.creditos.us_garcia, { kwh: 5300, valor: 2385, pago: "2026-11-16" });
});

test("garcia: mês sem movimento nos créditos fica pendente com o aviso", () => {
  const { db, creditos } = garcia();
  const c = card(FC.montarCards(db, "2026-11", extra({ creditos })), "us:us_garcia");
  assert.equal(passo(c, "arrendamento").feito, false);
  assert.match(passo(c, "arrendamento").detalhe, /Créditos arrendados/);
  assert.equal(c.creditos.us_garcia, null);
});

// ───────── prazos do pagamento do cliente e do repasse ─────────
test("prazo do pagamento: boleto no dia da regra, NF dia + 10, sem regra dia 15; repasse +5 dias", () => {
  const cs = FC.montarCards(base(), "2026-11", extra());
  const norton = card(cs, "cli:c_norton|u2+u4"), prisma = card(cs, "cli:c_prisma|u1"), star = card(cs, "cli:c_star|us_rodney"), tv = card(cs, "cli:c_tv|u_miro");
  assert.equal(passo(norton, "cliente_pagou").prazo, "2026-12-25");
  assert.equal(passo(norton, "repasse").prazo, "2026-12-30");
  assert.equal(passo(prisma, "cliente_pagou").prazo, "2026-12-15");
  assert.equal(passo(prisma, "repasse").prazo, "2026-12-20");
  assert.equal(passo(star, "cliente_pagou").prazo, "2026-12-15");
  assert.equal(passo(star, "repasse").prazo, "2026-12-20");
  assert.equal(passo(tv, "cliente_pagou").prazo, "2026-12-15");
});

test("repasse conta 5 dias a partir do dia em que o cliente pagou", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra({ marcas: [{ chave: "cli:c_norton|u2+u4", competencia: "2026-11", passo: "cliente_pagou", feito_em: "2026-12-20" }] })), "cli:c_norton|u2+u4");
  assert.equal(passo(c, "repasse").prazo, "2026-12-25");
  assert.equal(passo(c, "cliente_pagou").prazo, "2026-12-25");
});

test("repasse com virada de mês", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra({ marcas: [{ chave: "cli:c_norton|u2+u4", competencia: "2026-11", passo: "cliente_pagou", feito_em: "2026-12-29" }] })), "cli:c_norton|u2+u4");
  assert.equal(passo(c, "repasse").prazo, "2027-01-03");
});

test("pagamento do cliente vencido deixa o card atrasado", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra({ hoje: "2026-12-16" })), "cli:c_prisma|u1");
  assert.equal(passo(c, "cliente_pagou").atrasado, true);
  assert.equal(c.estado, "atrasado");
});

test("prazoPagamento: boleto, NF, vários, sem regra", () => {
  assert.equal(FC.prazoPagamento([{ tipo: "boleto", dia: 25 }], "2026-11"), "2026-12-25");
  assert.equal(FC.prazoPagamento([{ tipo: "nf", dia: 5 }], "2026-11"), "2026-12-15");
  assert.equal(FC.prazoPagamento([{ tipo: "nf", dia: 5 }, { tipo: "nf", dia: 5 }], "2026-11"), "2026-12-15");
  assert.equal(FC.prazoPagamento([], "2026-11"), "2026-12-15");
});

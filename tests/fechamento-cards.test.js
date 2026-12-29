// Fechamento em cards (dados fictícios no formato da base, espelhando nov/26). Rodar: npm test
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const FC = require("../fechamento-cards.js");

const { base, regras, fat, usina, custo } = require("./_base.js");
const extra = mais => ({ regras: regras(), notas: [], envios: [], marcas: [], hoje: "2026-12-04", ...mais });
const card = (cs, chave) => cs.find(c => c.chave === chave);
const passo = (c, id) => c.passos.find(p => p.id === id);

test("norte vira um card com SA 4 e SA 2", () => {
  const cs = FC.montarCards(base(), "2026-11", extra());
  const c = card(cs, "cli:c_norte|u2+u4");
  assert.ok(c);
  assert.equal(c.tipo, "cobranca");
  assert.equal(c.valores.cobrar, 10191.92);
  assert.equal(c.valores.repasse, 7351);
});

test("verde junta as duas regras num card e não tem passo de repasse", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra()), "cli:c_tv|u_mauro");
  assert.equal(c.regras.length, 2);
  assert.equal(passo(c, "repasse"), undefined);
});

test("posto leste sem regra: emissão escondida, pagou e repasse manuais", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra()), "cli:c_star|us_renato");
  assert.equal(passo(c, "emissao"), undefined);
  assert.equal(passo(c, "cliente_pagou").manual, true);
  assert.equal(passo(c, "repasse").manual, true);
  assert.equal(c.valores.cobrar, 3613.5);
  assert.equal(c.valores.repasse, 3252.15);
});

test("SA 3 sem cliente vira acompanhamento", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra()), "us:us_sa3");
  assert.equal(c.tipo, "acompanhamento");
  assert.deepEqual(c.passos.map(p => p.id), ["faturas", "arrendamento", "custos", "envio_dono"]);
});

test("nota com referencia do mês marca emissão; boleto sem referencia vale no próprio mês", () => {
  const comRef = card(FC.montarCards(base(), "2026-11", extra({ notas: [{ id: "n1", regra_id: "nr_norte", competencia: "2026-11", referencia: "2026-11", status: "emitida" }] })), "cli:c_norte|u2+u4");
  assert.equal(passo(comRef, "emissao").feito, true);
  const semRef = card(FC.montarCards(base(), "2026-11", extra({ notas: [{ id: "n1", regra_id: "nr_norte", competencia: "2026-11", status: "emitida" }] })), "cli:c_norte|u2+u4");
  assert.equal(passo(semRef, "emissao").feito, true);
  const outroMes = card(FC.montarCards(base(), "2026-11", extra({ notas: [{ id: "n1", regra_id: "nr_norte", competencia: "2026-12", status: "emitida" }] })), "cli:c_norte|u2+u4");
  assert.equal(passo(outroMes, "emissao").feito, false);
});

test("delta paga 2 meses depois (rel_atraso 2): nota sem referencia de dez é do mês de out", () => {
  const nota = { id: "nf_p", regra_id: "nr_delta", tipo: "nf", emitente: "p3", usina_ids: ["u1"], competencia: "2026-12", status: "emitida", valor: 4000 };
  const out = card(FC.montarCards(base(), "2026-10", extra({ notas: [nota] })), "cli:c_delta|u1");
  assert.equal(passo(out, "emissao").itens[0].feito, true);
  assert.equal(out.valores.cobrar, 4000);
  assert.equal(passo(out, "cliente_pagou").prazo, "2026-12-15");
  const nov = card(FC.montarCards(base(), "2026-11", extra({ notas: [nota] })), "cli:c_delta|u1");
  assert.equal(passo(nov, "emissao").itens[0].feito, false);
  assert.equal(FC.atrasoNf({ rel_atraso: 2 }), 2);
  assert.equal(FC.atrasoNf({}), 1);
  assert.equal(FC.atrasoNf(null), 1);
  assert.equal(FC.prazoPagamento([{ tipo: "nf", dia: 5 }], "2026-10", 2), "2026-12-15");
});

test("delta: emissão com dois itens (NF e boleto)", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra()), "cli:c_delta|u1");
  assert.equal(passo(c, "emissao").itens.length, 2);
});

test("nota cancelada não conta", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra({ notas: [{ id: "n1", regra_id: "nr_norte", competencia: "2026-11", referencia: "2026-11", status: "cancelada" }] })), "cli:c_norte|u2+u4");
  assert.equal(passo(c, "emissao").feito, false);
});

test("regra inativa não gera card", () => {
  const rs = regras().map(r => r.id === "nr_delta" ? { ...r, ativo: 0 } : r);
  const db = base(); db.vinculos = db.vinculos.filter(v => v.uc_id !== "uc_p");
  const cs = FC.montarCards(db, "2026-11", extra({ regras: rs }));
  assert.equal(cs.some(c => c.chave.startsWith("cli:c_delta")), false);
  assert.equal(card(cs, "us:u1").tipo, "acompanhamento");
});

test("mês sem faturas: passo 1 pendente e card não quebra", () => {
  const c = card(FC.montarCards(base(), "2026-12", extra()), "cli:c_norte|u2+u4");
  assert.equal(passo(c, "faturas").feito, false);
  assert.equal(c.estado === "fechado", false);
});

test("usina compartilhada aparece nos dois cards com a parte de cada cliente", () => {
  const db = base();
  db.clientes.push({ id: "c_x", nome: "Outro" });
  db.ucs.push({ id: "uc_x", cliente_id: "c_x", ativa: 1 });
  db.vinculos.push({ uc_id: "uc_x", usina_id: "us_renato", percentual: 100 });
  db.faturas.push(fat("f9", "uc_x", "2026-11"));
  const cs = FC.montarCards(db, "2026-11", extra());
  const a = card(cs, "cli:c_star|us_renato"), b = card(cs, "cli:c_x|us_renato");
  assert.ok(a && b);
  assert.equal(a.valores.arrendamento + b.valores.arrendamento, 3613.5);
  assert.equal(a.valores.arrendamento, 1806.75);
});

test("custo fixo ainda previsto deixa passo custos pendente", () => {
  const db = base(); db.custos = db.custos.filter(c => c.id !== "ct3");
  const c = card(FC.montarCards(db, "2026-11", extra()), "cli:c_norte|u2+u4");
  assert.equal(passo(c, "custos").feito, false);
  assert.equal(card(FC.montarCards(base(), "2026-11", extra()), "cli:c_norte|u2+u4").passos.find(p => p.id === "custos").feito, true);
});

test("prazo do relatório: dia 5 de mês + rel_atraso", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra()), "cli:c_delta|u1");
  assert.equal(passo(c, "envio_cliente").prazo, "2027-01-05");
  const n = card(FC.montarCards(base(), "2026-11", extra()), "cli:c_norte|u2+u4");
  assert.equal(passo(n, "envio_cliente").prazo, "2026-12-05");
  assert.equal(passo(n, "emissao").prazo, "2026-11-25"); // o boleto sem NF sai no próprio mês
});

test("marca manual cliente_pagou fecha o passo", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra({ marcas: [{ chave: "cli:c_norte|u2+u4", competencia: "2026-11", passo: "cliente_pagou", feito_em: "2026-12-03" }] })), "cli:c_norte|u2+u4");
  assert.equal(passo(c, "cliente_pagou").feito, true);
});

test("atrasado quando prazo < hoje e passo pendente", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra({ hoje: "2026-12-26" })), "cli:c_norte|u2+u4");
  assert.equal(passo(c, "emissao").atrasado, true);
  assert.equal(c.estado, "atrasado");
});

test("estado fechado quando todos feitos", () => {
  const chave = "cli:c_norte|u2+u4";
  const db = base(); db.usinaMes.push({ usina_id: "u4", competencia: "2026-11", arrendamento: null, status: "recebido", custos: [] });
  const c = card(FC.montarCards(db, "2026-11", extra({
    notas: [{ id: "n1", regra_id: "nr_norte", competencia: "2026-11", referencia: "2026-11", status: "emitida", repasse_status: "pago" }],
    envios: [{ tipo: "cliente", cliente_id: "c_norte", referencia: "2026-11" }, { tipo: "dono", dono_id: "d_sa", referencia: "2026-11" }],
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
const norte = () => card(FC.montarCards(base(), "2026-11", extra()), "cli:c_norte|u2+u4");

test("textoCobranca norte: usinas, total do boleto e vencimento", () => {
  const t = FC.textoCobranca(norte(), base());
  assert.match(t, /Sol Azul 4/);
  assert.match(t, /Sol Azul 2/);
  assert.match(t, /R\$ 10\.191,92/);
  assert.match(t, /vencimento 30\/11\/2026/);
});

test("textoDono sol azul em inglês", () => {
  const t = FC.textoDono(norte(), base(), "en");
  for (const s of ["Management fee", "Land lease", "Starlink", "Net transfer", "7,351.00"]) assert.ok(t.includes(s), s);
  assert.ok(!t.includes("Gestão"));
});

test("textoDono sem idioma sai em português", () => {
  const t = FC.textoDono(norte(), base());
  assert.ok(t.includes("Administração"));
  assert.ok(t.includes("R$ 7.351,00"));
});

test("textoDono posto leste/renato", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra()), "cli:c_star|us_renato");
  assert.ok(FC.textoDono(c, base()).includes("R$ 3.252,15"));
});

// ───────── achados da revisão final ─────────
test("regra pausada com vínculo intacto: usina cai em acompanhamento", () => {
  const rs = regras().map(r => r.id === "nr_delta" ? { ...r, ativo: 0 } : r);
  const cs = FC.montarCards(base(), "2026-11", extra({ regras: rs }));
  assert.equal(cs.some(c => c.chave.startsWith("cli:c_delta")), false);
  assert.equal(card(cs, "us:u1").tipo, "acompanhamento");
});

test("boleto sem usinas na regra vale para as usinas vinculadas ao cliente", () => {
  const rs = regras().map(r => r.id === "nr_norte" ? { ...r, usina_ids: [] } : r);
  const c = card(FC.montarCards(base(), "2026-11", extra({ regras: rs })), "cli:c_norte|u2+u4");
  assert.ok(c);
  assert.equal(c.valores.repasse, 7351);
});

test("com a nota lançada, o card mostra os valores da nota e avisa a diferença", () => {
  const nota = { id: "n1", regra_id: "nr_norte", referencia: "2026-11", competencia: "2026-12", status: "emitida", valor: 10000, repasse_valor: 7000 };
  const c = card(FC.montarCards(base(), "2026-11", extra({ notas: [nota] })), "cli:c_norte|u2+u4");
  assert.equal(c.valores.cobrar, 10000);
  assert.equal(c.valores.repasse, 7159.08); // 10000 − (gestão + custos de hoje = 2840,92)
  assert.equal(c.notaRepasse, 7000);
  assert.equal(c.calculado.cobrar, 10191.92);
  assert.equal(c.calculado.repasse, 7351);
  assert.equal(c.divergente, true);
});

test("nota igual ao cálculo não avisa diferença", () => {
  const nota = { id: "n1", regra_id: "nr_norte", referencia: "2026-11", competencia: "2026-12", status: "emitida", valor: 10191.92, repasse_valor: 7351 };
  const c = card(FC.montarCards(base(), "2026-11", extra({ notas: [nota] })), "cli:c_norte|u2+u4");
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

test("verde (dividido): imposto da NF da P3 não sai do dono, mesmo com repasse_valor na nota", () => {
  const nota = { id: "nf_tv", regra_id: "nr_tv_p3", tipo: "nf", emitente: "p3", usina_ids: ["u_mauro"], competencia: "2026-11", referencia: "2026-10", status: "emitida", valor: 1000, custo_pct: 6, repasse_valor: 0 };
  const db = base(); db.notasFiscais = [nota];
  const c = card(FC.montarCards(db, "2026-11", extra({ notas: [nota] })), "cli:c_tv|u_mauro");
  assert.equal(c.usinas[0].custosDono, 0);
  assert.equal(c.usinas[0].liquidoDono, 5000);
});

test("delta (P3 recebe tudo): imposto da NF da P3 continua saindo do dono", () => {
  const nota = { id: "nf_p", regra_id: "nr_delta", tipo: "nf", emitente: "p3", usina_ids: ["u1"], competencia: "2026-11", status: "emitida", valor: 5000, custo_pct: 6, repasse_valor: 4200 };
  const db = base(); db.notasFiscais = [nota];
  const c = card(FC.montarCards(db, "2026-11", extra({ notas: [nota] })), "cli:c_delta|u1");
  assert.equal(c.usinas[0].custosDono, 300);
});

test("custo lançado depois do boleto entra no repasse; a cobrança fica a do boleto", () => {
  const db = base(); db.custos.push(custo(9, "u2", "Parcela final da Manutenção", 2132, { fixo_id: null }));
  const nota = { id: "n1", regra_id: "nr_norte", referencia: "2026-11", competencia: "2026-12", status: "emitida", valor: 10191.92, repasse_valor: 7351, repasse_status: "pendente" };
  const c = card(FC.montarCards(db, "2026-11", extra({ notas: [nota] })), "cli:c_norte|u2+u4");
  assert.equal(c.valores.cobrar, 10191.92);
  assert.equal(c.valores.repasse, 5219);
  assert.equal(c.notaRepasse, 7351);
  assert.equal(c.divergente, true);
});

test("repasse já pago mostra o valor pago", () => {
  const db = base(); db.custos.push(custo(9, "u2", "Parcela final da Manutenção", 2132, { fixo_id: null }));
  const nota = { id: "n1", regra_id: "nr_norte", referencia: "2026-11", competencia: "2026-12", status: "emitida", valor: 10191.92, repasse_valor: 7351, repasse_status: "pago" };
  const c = card(FC.montarCards(db, "2026-11", extra({ notas: [nota] })), "cli:c_norte|u2+u4");
  assert.equal(c.valores.repasse, 7351);
});

test("cobrança sem regra (Posto Leste) só começa no 1º mês com arrendamento lançado", () => {
  const out = FC.montarCards(base(), "2026-10", extra());
  assert.equal(out.some(c => c.chave.startsWith("cli:c_star")), false);
  const dez = FC.montarCards(base(), "2026-12", extra());
  assert.ok(card(dez, "cli:c_star|us_renato"));
});

const gomes = () => {
  const db = base();
  db.usinas.push(usina("us_gomes", "Usina Gomes", "d_gar", 0, { modo: "pct", pct: 0 }, "dono"));
  const creditos = {
    lotes: [{ id: "cl_g", usina_id: "us_gomes", preco_dono_kwh: 0.45, preco_uby_kwh: 0.45 }],
    movs: [{ lote_id: "cl_g", competencia: "2026-10", kwh_fatura: 5300, kwh_uby: 4463.57, valor_dono: 2385, pago_dono: "2026-11-16" }]
  };
  return { db, creditos };
};

test("gomes: arrendamento do mês vem dos créditos arrendados (kWh × preço do dono)", () => {
  const { db, creditos } = gomes();
  const c = card(FC.montarCards(db, "2026-10", extra({ creditos })), "us:us_gomes");
  assert.equal(passo(c, "arrendamento").feito, true);
  assert.deepEqual(c.creditos.us_gomes, { kwh: 5300, valor: 2385, pago: "2026-11-16" });
});

test("gomes: mês sem movimento nos créditos fica pendente com o aviso", () => {
  const { db, creditos } = gomes();
  const c = card(FC.montarCards(db, "2026-11", extra({ creditos })), "us:us_gomes");
  assert.equal(passo(c, "arrendamento").feito, false);
  assert.match(passo(c, "arrendamento").detalhe, /Créditos arrendados/);
  assert.equal(c.creditos.us_gomes, null);
});

// ───────── prazos do pagamento do cliente e do repasse ─────────
test("prazo do pagamento: boleto dia 30 do próprio mês, NF dia + 10, sem regra dia 15; repasse +5 dias", () => {
  const cs = FC.montarCards(base(), "2026-11", extra());
  const norte = card(cs, "cli:c_norte|u2+u4"), delta = card(cs, "cli:c_delta|u1"), star = card(cs, "cli:c_star|us_renato"), tv = card(cs, "cli:c_tv|u_mauro");
  assert.equal(passo(norte, "cliente_pagou").prazo, "2026-11-30");
  assert.equal(passo(norte, "repasse").prazo, "2026-12-05");
  assert.equal(passo(delta, "cliente_pagou").prazo, "2027-01-15"); // Delta paga 2 meses depois (rel_atraso 2)
  assert.equal(passo(delta, "repasse").prazo, "2027-01-20");
  assert.equal(passo(star, "cliente_pagou").prazo, "2026-12-15");
  assert.equal(passo(star, "repasse").prazo, "2026-12-20");
  assert.equal(passo(tv, "cliente_pagou").prazo, "2026-12-15");
});

test("repasse conta 5 dias a partir do dia em que o cliente pagou", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra({ marcas: [{ chave: "cli:c_norte|u2+u4", competencia: "2026-11", passo: "cliente_pagou", feito_em: "2026-12-20" }] })), "cli:c_norte|u2+u4");
  assert.equal(passo(c, "repasse").prazo, "2026-12-25");
  assert.equal(passo(c, "cliente_pagou").prazo, "2026-11-30");
});

test("repasse com virada de mês", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra({ marcas: [{ chave: "cli:c_norte|u2+u4", competencia: "2026-11", passo: "cliente_pagou", feito_em: "2026-12-29" }] })), "cli:c_norte|u2+u4");
  assert.equal(passo(c, "repasse").prazo, "2027-01-03");
});

test("pagamento do cliente vencido deixa o card atrasado", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra({ hoje: "2027-01-16" })), "cli:c_delta|u1");
  assert.equal(passo(c, "cliente_pagou").atrasado, true);
  assert.equal(c.estado, "atrasado");
});

test("prazoPagamento: boleto, NF, vários, sem regra", () => {
  const bol = [{ id: "b", tipo: "boleto", dia: 20 }];
  assert.equal(FC.prazoPagamento(bol, "2027-01"), "2027-01-30");
  assert.equal(FC.prazoPagamento(bol, "2027-02"), "2027-02-28");
  // O vencimento do boleto lançado manda (ex.: o de dez combinado para 05/01).
  assert.equal(FC.prazoPagamento(bol, "2026-12", 1, [{ regra_id: "b", data_emissao: "2027-01-05" }]), "2027-01-05");
  assert.equal(FC.prazoPagamento([{ tipo: "nf", dia: 5 }], "2026-11"), "2026-12-15");
  assert.equal(FC.prazoPagamento([{ tipo: "nf", dia: 5 }, { tipo: "nf", dia: 5 }], "2026-11"), "2026-12-15");
  assert.equal(FC.prazoPagamento([], "2026-11"), "2026-12-15");
});

test("NF lançada sem o boleto da NF: emissão ganha prazo no dia da regra do mês da nota e fica atrasada", () => {
  const nota = { id: "np", regra_id: "nr_delta", competencia: "2026-11", referencia: "2026-10", status: "emitida", numero: "12" };
  const c = card(FC.montarCards(base(), "2026-10", extra({ notas: [nota], hoje: "2026-12-14" })), "cli:c_delta|u1");
  const p = passo(c, "emissao");
  assert.equal(p.feito, false);
  assert.equal(p.prazo, "2026-11-05");
  assert.equal(p.atrasado, true);
  assert.equal(c.estado, "atrasado");
  // com o boleto da NF marcado, o passo fecha e não tem prazo
  const marcas = [{ chave: "cli:c_delta|u1", competencia: "2026-10", passo: "boleto_nf", feito_em: "2026-11-06" }];
  const p2 = passo(card(FC.montarCards(base(), "2026-10", extra({ notas: [nota], marcas, hoje: "2026-12-14" })), "cli:c_delta|u1"), "emissao");
  assert.equal(p2.feito, true);
  assert.equal(p2.prazo, null);
});

// ───────── relatório ao dono, vencimento no texto, valor digitado, repasse e notas a emitir ─────────
test("relatório ao dono: passo próprio só onde não há repasse, com o atraso do cadastro do dono", () => {
  const cs = FC.montarCards(base(), "2026-11", extra());
  const tv = card(cs, "cli:c_tv|u_mauro"), norte = card(cs, "cli:c_norte|u2+u4");
  assert.equal(passo(norte, "envio_dono"), undefined); // lá o texto do dono já faz parte do repasse
  assert.equal(passo(tv, "envio_dono").feito, false);
  assert.equal(passo(tv, "envio_dono").prazo, "2026-12-05");
  const envios = [{ tipo: "dono", dono_id: "d_mauro", referencia: "2026-11", enviado_em: "2026-12-03" }];
  assert.equal(passo(card(FC.montarCards(base(), "2026-11", extra({ envios })), "cli:c_tv|u_mauro"), "envio_dono").feito, true);
  const db = base(); db.donos.find(d => d.id === "d_mauro").rel_atraso = -1; // não recebe relatório
  assert.equal(passo(card(FC.montarCards(db, "2026-11", extra()), "cli:c_tv|u_mauro"), "envio_dono"), undefined);
  // Antes de out/26 os envios não eram anotados: mês antigo não ganha pendência nova.
  assert.equal(passo(card(FC.montarCards(base(), "2026-09", extra()), "cli:c_tv|u_mauro"), "envio_dono"), undefined);
  db.donos.find(d => d.id === "d_mauro").rel_atraso = 2;
  assert.equal(passo(card(FC.montarCards(db, "2026-11", extra()), "cli:c_tv|u_mauro"), "envio_dono").prazo, "2027-01-05");
});

test("textoCobranca: na NF o vencimento é o prazo do pagamento, não o dia de emitir", () => {
  const t = FC.textoCobranca(card(FC.montarCards(base(), "2026-11", extra()), "cli:c_tv|u_mauro"));
  assert.match(t, /vencimento 15\/12\/2026/);
});

test("textoCobranca: boleto lançado usa o vencimento gravado nele; o total é o do boleto, sem linhas que não somam", () => {
  const nota = { id: "nb", tipo: "boleto", regra_id: "nr_norte", competencia: "2026-12", referencia: "2026-11", status: "emitida", valor: 100, data_emissao: "2026-12-22" };
  const c = card(FC.montarCards(base(), "2026-11", extra({ notas: [nota] })), "cli:c_norte|u2+u4");
  assert.match(FC.textoCobranca(c), /vencimento 22\/12\/2026/);
  assert.ok(FC.textoCobranca(c).includes("*Total: R$ 100,00*"));
  assert.ok(!/Arrendamento.*R\$/.test(FC.textoCobranca(c)), "o cálculo de hoje dá outro valor: as linhas saem sem valor");
  const igual = card(FC.montarCards(base(), "2026-11", extra({ notas: [{ ...nota, valor: c.calculado.cobrar }] })), c.chave);
  assert.match(FC.textoCobranca(igual), /Arrendamento Sol Azul 4: R\$ 4\.500,00/);
});

test("lerArrendamento: 5.500 é cinco mil e quinhentos", () => {
  const u = { arrendamento_mensal: 4000 };
  assert.equal(FC.lerArrendamento("5.500", u), 5500);
  assert.equal(FC.lerArrendamento("R$ 5.500,00", u), 5500);
  assert.equal(FC.lerArrendamento("12.345", u), 12345);
});

test("corpoRepasse: uma nota de repasse leva o valor de hoje; duas ou mais só a marca", () => {
  const nota = { id: "nb", tipo: "boleto", regra_id: "nr_norte", competencia: "2026-12", referencia: "2026-11", status: "emitida", valor: 9000, repasse_valor: 8000, repasse_status: "pendente" };
  const cs = FC.montarCards(base(), "2026-11", extra({ notas: [nota] }));
  const c = FC.cardDaNota(cs, nota);
  assert.equal(c.chave, "cli:c_norte|u2+u4");
  assert.deepEqual(FC.corpoRepasse(c, "2026-12-26"), { repasse_status: "pago", repasse_em: "2026-12-26", repasse_valor: c.valores.repasse, custos_valor: c.custosRepasse });
  assert.ok(c.custosRepasse > 0 && c.valores.repasse < 9000 && c.valores.repasse !== 8000);
  assert.deepEqual(FC.corpoRepasse(null, "2026-12-26"), { repasse_status: "pago", repasse_em: "2026-12-26" }); // nota avulsa
  const outra = { ...c, notas: [nota, { ...nota, id: "n2" }] };
  assert.deepEqual(FC.corpoRepasse(outra, "2026-12-26"), { repasse_status: "pago", repasse_em: "2026-12-26" });
});

test("notas a emitir: vale o mês de referência, como nos cards", () => {
  const db = base(), rs = regras().map(r => ({ ...r, criado_em: "2026-11-05" }));
  const faltam = notas => FC.aEmitir(rs, notas, db.clientes, "2026-12").map(p => `${p.regra.id} ${p.comp} ${p.ref}`);
  assert.ok(faltam([]).includes("nr_delta 2026-12 2026-10"));
  assert.ok(faltam([]).includes("nr_norte 2026-12 2026-12"));
  assert.ok(faltam([]).includes("nr_norte 2026-11 2026-11"));
  assert.ok(!faltam([]).some(x => / 2026-10 /.test(x)), "antes de a regra existir não cobra");
  // Boleto do mês de nov lançado ainda em nov: é a nota de nov, não falta mais e não cobre dez.
  const nota = { id: "n1", regra_id: "nr_norte", competencia: "2026-11", referencia: "2026-11", status: "emitida" };
  assert.ok(!faltam([nota]).includes("nr_norte 2026-11 2026-11"));
  assert.ok(faltam([nota]).includes("nr_norte 2026-12 2026-12"), "o boleto de nov não cobre o de dez");
  assert.equal(FC.aEmitir(rs.map(r => ({ ...r, ativo: 0 })), [], db.clientes, "2026-12").length, 0);
});

test("proximoPasso: o de prazo mais cedo; sem prazo vem depois; card fechado não tem", () => {
  const c = card(FC.montarCards(base(), "2026-11", extra()), "cli:c_tv|u_mauro");
  assert.equal(FC.proximoPasso(c).prazo, "2026-12-05");
  assert.equal(FC.proximoPasso({ passos: [{ id: "a", feito: true }] }), null);
  assert.equal(FC.proximoPasso({ passos: [{ id: "a" }, { id: "b", prazo: "2026-12-09" }] }).id, "b");
});

test("texto do boleto: uma linha por usina na ordem do nome, a Copel, e a soma fecha com o valor", () => {
  const db = base(), M = require("../motor.js");
  const x = { tipo: "boleto", cliente_id: "c_norte", usina_ids: ["u2", "u4"], incluir_uc: 1 };
  const c = FC.cobranca(M.calcMes(db, "2026-11"), x);
  const txt = FC.textoBoleto(c);
  assert.equal(txt, "Arrendamento usina 1 R$ 5.500,00\nArrendamento usina 2 R$ 4.500,00\nCopel usinas R$ 191,92");
  const soma = txt.match(/[\d.]+,\d{2}/g).reduce((s, v) => s + Number(v.replace(/\./g, "").replace(",", ".")), 0);
  assert.equal(Math.round(soma * 100), Math.round(c.cobrar * 100));
  assert.doesNotMatch(FC.textoBoleto(FC.cobranca(M.calcMes(db, "2026-11"), { ...x, incluir_uc: 0 })), /Copel/);
});

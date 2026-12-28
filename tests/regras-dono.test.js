// Regras definidas pelo dono em 28/12/2026: gestão sem operação, desativação, NF de várias usinas, reembolsos e situação.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const M = require("../motor.js"), F = require("../financeiro.js"), FC = require("../fechamento-cards.js");

const us = (id, x) => ({ id, nome: id, dono_id: "d1", arrendamento_mensal: 1000, gestao_modo: "valor", gestao_valor: 300, inicio_operacao: "2026-03", status: "ativa", arrendamento_recebe: "p3", ...x });
const custo = x => ({ id: "c1", usina_id: "a", competencia: "2026-06", descricao: "Terreno", valor: 200, pago_por: "p3", reembolso: "dono", status: "pago", reembolso_status: "pendente", ...x });
const db = x => ({ donos: [{ id: "d1", nome: "Dono" }], clientes: [{ id: "k", nome: "Cliente" }], usinas: [us("a")], ucs: [{ id: "uc1", cliente_id: "k", ativa: 1 }], vinculos: [{ uc_id: "uc1", usina_id: "a", percentual: 100 }],
  faturas: [], usinaMes: [], scee: [], custos: [], custosFixos: [], nfRegras: [], notasFiscais: [], ...x });
const linha = (d, comp, id = "a") => M.calcMes(d, comp).usinas.find(u => u.usina_id === id);
const fat = (uc, comp, kwh = 100) => ({ id: uc + comp, uc_id: uc, referencia: comp, competencia: comp, total: 50, valor_creditos: 500, compensado_kwh: kwh });

test("gestão fixa não é cobrada em mês sem operação", () => {
  const zero = db({ usinaMes: [{ usina_id: "a", competencia: "2026-06", arrendamento: 0 }] });
  assert.equal(linha(zero, "2026-06").gestao, 0);
  assert.equal(linha(zero, "2026-06").liquidoDono, 0);
  assert.equal(linha(zero, "2026-07").gestao, 300);
  assert.equal(linha(db({ faturas: [fat("uc1", "2026-02")] }), "2026-02").gestao, 0, "antes do início da operação");
});
test("gestão digitada para o mês vale mesmo sem arrendamento, e contrato de arrendamento 0 paga a gestão", () => {
  assert.equal(linha(db({ usinaMes: [{ usina_id: "a", competencia: "2026-06", arrendamento: 0, gestao_modo: "valor", gestao_valor: 150 }] }), "2026-06").gestao, 150);
  assert.equal(linha(db({ usinas: [us("a", { arrendamento_mensal: 0 })], faturas: [fat("uc1", "2026-06")] }), "2026-06").gestao, 300);
});

test("desativar a usina não muda os meses até o fim da operação", () => {
  const antes = db({ faturas: [fat("uc1", "2026-06"), fat("uc1", "2026-08")] });
  const depois = { ...antes, usinas: [us("a", { status: "inativa", fim_operacao: "2026-06" })] };
  const sem = ({ usina, ...x }) => x;
  assert.deepEqual(sem(linha(depois, "2026-06")), sem(linha(antes, "2026-06")));
  assert.equal(linha(depois, "2026-08").arrendamento, 0);
  assert.equal(linha(depois, "2026-08").gestao, 0);
  assert.equal(F.previsao(depois, "2026-06", 2)[0].arrendamento, 1000);
  assert.equal(F.previsao(depois, "2026-06", 2)[1].arrendamento, 0);
});
test("desativar a UC não muda os meses que já têm fatura dela", () => {
  const d = db({ ucs: [{ id: "uc1", cliente_id: "k", ativa: 1 }, { id: "uc2", cliente_id: "k", ativa: 1 }], vinculos: ["uc1", "uc2"].map(uc_id => ({ uc_id, usina_id: "a", percentual: 100 })), faturas: [fat("uc1", "2026-06"), fat("uc2", "2026-06", 300), fat("uc1", "2026-07")] });
  const depois = { ...d, ucs: [d.ucs[0], { ...d.ucs[1], ativa: 0 }] };
  assert.deepEqual(linha(depois, "2026-06").ucs.map(u => u.arrendamento), [250, 750]);
  assert.deepEqual(linha(depois, "2026-07").ucs.map(u => u.uc_id), ["uc1"]);
  assert.equal(linha(depois, "2026-07").faltam, 0, "não cobra fatura de UC desativada");
});

test("imposto da NF de duas usinas se divide pelo arrendamento e fecha no centavo", () => {
  const usinas = [us("a", { arrendamento_mensal: 3000 }), us("b", { arrendamento_mensal: 1000 })];
  const nf = { id: "n1", tipo: "nf", emitente: "p3", usina_ids: ["a", "b"], competencia: "2026-06", referencia: "2026-06", valor: 4000.1, custo_pct: 6, repasse_valor: 1, status: "emitida" };
  const d = db({ usinas, notasFiscais: [nf] });
  assert.equal(M.r2(linha(d, "2026-06").custoNf + linha(d, "2026-06", "b").custoNf), 240.01);
  assert.equal(linha(d, "2026-06", "b").custoNf, 60);
  assert.equal(linha({ ...d, notasFiscais: [{ ...nf, status: "cancelada" }] }, "2026-06").custoNf, 0);
  const regra = db({ usinas, nfRegras: [{ id: "r", tipo: "nf", emitente: "p3", usina_ids: ["a", "b"], custo_pct: 6, repasse: 1, ativo: 1 }] });
  assert.deepEqual(["a", "b"].map(id => linha(regra, "2026-06", id).custoNf), [180, 60]);
});

test("reembolso recebido não muda o saldo do mês do custo e aparece no mês em que entrou", () => {
  const acerto = (c, comp) => F.acertoMes(db({ custos: [custo(c)] }), comp).usinas[0];
  const pendente = acerto({}, "2026-06"), recebido = acerto({ reembolso_status: "recebido", reembolsado_em: "2026-08-04" }, "2026-06");
  assert.equal(pendente.saldo, 500);
  assert.equal(recebido.saldo, 500);
  assert.deepEqual([recebido.reembolsosPendentes, recebido.reembolsosRecebidos], [0, 200]);
  const ago = acerto({ reembolso_status: "recebido", reembolsado_em: "2026-08-04" }, "2026-08");
  assert.deepEqual(ago.entrou, [{ competencia: "2026-06", valor: 200 }]);
  assert.equal(ago.saldo, 700, "o que entrou é aviso: não vira dívida com o dono");
  assert.equal(acerto({ status: "a_pagar" }, "2026-06").saldo, 700, "só conta depois que a P3 paga");
});

test("reembolsos que o repasse quita: só os do dono, do mês, já pagos e pendentes", () => {
  const cs = [custo(), custo({ id: "c2", status: "a_pagar" }), custo({ id: "c3", reembolso: "cliente" }), custo({ id: "c4", competencia: "2026-07" }), custo({ id: "c5", usina_id: "z" }), custo({ id: "c6", reembolso_status: "recebido" })];
  assert.deepEqual(FC.reembolsosDoRepasse(cs, ["a", "b"], "2026-06").map(c => c.id), ["c1"]);
});
test("repasse por NF: custos do dono e imposto ficam em campos separados", () => {
  const regra = { id: "r", tipo: "nf", emitente: "p3", cliente_id: "k", usina_ids: ["a"], custo_pct: 6, repasse: 1, dia: 5, ativo: 1 };
  const nota = { id: "n1", tipo: "nf", emitente: "p3", regra_id: "r", usina_ids: ["a"], competencia: "2026-07", referencia: "2026-06", valor: 1000, custo_pct: 6, repasse_valor: 640, repasse_status: "pendente", status: "emitida" };
  const d = db({ nfRegras: [regra], notasFiscais: [nota], custos: [custo()], faturas: [fat("uc1", "2026-06")] });
  const corpo = x => FC.corpoRepasse(FC.montarCards(x, "2026-06", { hoje: "2026-07-10" }).find(c => c.tipo === "cobranca"), "2026-07-10");
  assert.deepEqual([corpo(d).repasse_valor, corpo(d).custos_valor], [440, 200]);
  assert.equal(corpo({ ...d, custos: [] }).custos_valor, 0, "sem custos do dono não há reembolso a quitar");
});

test("situação do mês vem dos passos; vale a marcada à mão se estiver mais adiante", () => {
  const card = (feitos, x) => ({ tipo: "cobranca", usina_ids: ["a"], regras: [1], passos: ["emissao", "cliente_pagou", "repasse"].map(id => ({ id, feito: feitos.includes(id), repassado: feitos.includes(id) })), ...x });
  const s = (cs, g) => FC.situacaoDaUsina(cs, "a", g);
  assert.equal(s([card([])]), "aberto");
  assert.equal(s([card(["emissao"])]), "cobrado");
  assert.equal(s([card(["emissao", "cliente_pagou"])]), "recebido");
  assert.equal(s([card(["emissao", "cliente_pagou", "repasse"])], "aberto"), "repassado");
  assert.equal(s([card(["emissao", "cliente_pagou"]), card([])]), "aberto", "dois clientes: vale o mais atrasado");
  assert.equal(s([card([])], "repassado"), "repassado");
  assert.equal(s([], undefined), "aberto");
});

test("imposto da NF: cai no mês que a nota cobra, mesmo com duas notas emitidas no mesmo mês", () => {
  const usinas = [us("a", { arrendamento_mensal: 5000 })];
  const nota = (id, referencia, valor) => ({ id, tipo: "nf", emitente: "p3", usina_ids: ["a"], competencia: "2026-08", referencia, valor, custo_pct: 6, repasse_valor: 1, status: "emitida" });
  const d = db({ usinas, notasFiscais: [nota("n1", "2026-06", 4000), nota("n2", "2026-07", 5000)] });
  assert.deepEqual(["2026-06", "2026-07", "2026-08"].map(c => linha(d, c).custoNf), [240, 300, 0]);
  assert.equal(linha(db({ usinas, notasFiscais: [{ ...nota("n3", null, 5000) }] }), "2026-08").custoNf, 300); // sem referência: vale o mês da nota
});

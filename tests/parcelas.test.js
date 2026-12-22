// Serviço parcelado: divisão das parcelas e o que cada uma vira. Rodar: npm test
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const P = require("../parcelas.js");

const soma = l => Math.round(l.reduce((s, x) => s + x.valor, 0) * 100) / 100;

test("as parcelas fecham no total e a última leva os centavos", () => {
  const { tabela, linhas } = P.plano({ descricao: "Troca de inversor", total: 1000, vezes: 3, inicio: "2026-11", quem: "dono", usina_id: "u1" });
  assert.equal(tabela, "custos");
  assert.deepEqual(linhas.map(l => l.valor), [333.33, 333.33, 333.34]);
  assert.equal(soma(linhas), 1000);
  assert.deepEqual(linhas.map(l => l.competencia), ["2026-11", "2026-12", "2027-01"]);
  assert.equal(linhas[0].descricao, "Troca de inversor (parcela 1/3)");
  assert.equal(linhas[0].reembolso, "dono");
});

test("outra pessoa paga: vira conta a receber, dia 31 cai no fim do mês", () => {
  const { tabela, linhas } = P.plano({ descricao: "Vistoria", total: 200, vezes: 2, inicio: "2027-01", quem: "outro", contraparte: "Fulano", dia: 31, grupo: "sp_1" });
  assert.equal(tabela, "p3_contas");
  assert.deepEqual(linhas.map(l => l.vencimento), ["2027-01-31", "2027-02-28"]);
  assert.ok(linhas.every(l => l.grupo === "sp_1"));
});

test("dados que faltam param com uma mensagem", () => {
  const ok = { descricao: "X", total: 10, vezes: 1, inicio: "2026-11", quem: "dono", usina_id: "u1" };
  assert.throws(() => P.plano({ ...ok, descricao: " " }), /descrição/);
  assert.throws(() => P.plano({ ...ok, total: "abc" }), /valor total/);
  assert.throws(() => P.plano({ ...ok, vezes: 61 }), /1 a 60/);
  assert.throws(() => P.plano({ ...ok, inicio: "" }), /1ª parcela/);
  assert.throws(() => P.plano({ ...ok, usina_id: "" }), /usina/);
});

test("a receber das usinas: só parcela ainda não reembolsada", () => {
  const { linhas } = P.plano({ descricao: "Limpeza", total: 300, vezes: 2, inicio: "2026-11", quem: "dono", usina_id: "u1" });
  linhas[0].reembolso_status = "recebido";
  assert.deepEqual(P.aReceberDasUsinas([...linhas, { descricao: "Internet", competencia: "2026-11", reembolso: "dono", status: "pago" }]).map(c => c.competencia), ["2026-12"]);
});

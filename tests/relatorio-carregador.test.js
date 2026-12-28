// Extrato do cliente com carregador EV no mesmo medidor (posto Posto Tal, fatura Copel 11/2026). Rodar: npm test
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

global.window = global.window || {};
window.P3_MOTOR = require("../motor.js");
window.P3_CONFERENCIA = require("../conferencia.js");
require("../relatorios.js");
const R = window.P3_RELATORIOS;

function base(kwhCarregador) {
  return {
    donos: [{ id: "do_renato", nome: "Renato" }],
    clientes: [{ id: "c_leste", nome: "Posto Leste (Posto Tal)" }],
    usinas: [{ id: "us_renato", nome: "Usina Renato", dono_id: "do_renato", uc_geradora: "111222333444", uc_geradora_conces: "111222333", arrendamento_mensal: 0, gestao_modo: "pct", gestao_pct: 10, rateio_modo: "kwh", geradora_paga_por: "cliente", arrendamento_recebe: "p3", inicio_operacao: "2026-11", status: "ativa" }],
    ucs: [
      { id: "uc_rk", numero: "55566677788", cliente_id: "c_leste", descricao: "Posto Tal", ativa: 1 },
      { id: "uc_ger", numero: "111222333444", numero_conces: "111222333", usina_geradora_id: "us_renato", ativa: 1 }
    ],
    vinculos: [{ id: "vi1", uc_id: "uc_rk", usina_id: "us_renato", percentual: 100 }],
    faturas: [
      { id: "fa_ger", uc_id: "uc_ger", referencia: "2026-11", competencia: "2026-11", total: 108.86, valor_creditos: 0, consumo_kwh: 100, compensado_kwh: 0 },
      { id: "fa_rk", uc_id: "uc_rk", referencia: "2026-11", competencia: "2026-11", leitura_anterior: "2026-10-06", leitura_atual: "2026-11-07", total: 2568.51, valor_creditos: 6190.24, consumo_kwh: 9775, compensado_kwh: 8030, kwh_carregador: kwhCarregador }
    ],
    usinaMes: [{ id: "um1", usina_id: "us_renato", competencia: "2026-11", arrendamento: 3613.5, gestao_modo: "pct", gestao_pct: 10, custos: [] }],
    custos: [], custosFixos: [], scee: []
  };
}
const q = { cliente_id: "c_leste", de: "2026-11", ate: "2026-11" };

test("sem kWh do carregador o extrato não muda", () => {
  const html = R.render(base(null), "cliente", q);
  assert.ok(!html.includes("Posto × carregador Uby"));
  assert.ok(!R.textoWhats(base(null), q).includes("carregador"));
});

test("com kWh do carregador separa posto e carregador e fecha com o total", () => {
  const db = base(4322.3);
  const html = R.render(db, "cliente", q);
  assert.ok(html.includes("Posto × carregador Uby"));
  assert.ok(html.includes("06/10/2026 a 07/11/2026"));
  assert.ok(html.includes("4.322 kWh"), "kWh do carregador");
  assert.ok(html.includes("5.453 kWh"), "kWh do posto");
  const t = R.textoWhats(db, q);
  assert.ok(t.includes("Posto: 5.453 kWh"));
  assert.ok(t.includes("Carregador Uby: 4.322 kWh"));
});

test("kWh do carregador maior que o consumo fica limitado ao consumo", () => {
  const html = R.render(base(20000), "cliente", q);
  assert.ok(html.includes("9.775 kWh"));
  assert.ok(html.includes(">0</td>"), "posto com 0 kWh");
});

// Relatórios: economia negativa, comparação de meses e data da conferência.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

global.window = global.window || {};
window.P3_MOTOR = require("../motor.js");
const real = require("../conferencia.js");
let hojeUsado;
window.P3_CONFERENCIA = { ...real, conferir: (db, hoje) => { hojeUsado = hoje; return real.conferir(db, hoje); } };
require("../relatorios.js");
const R = window.P3_RELATORIOS;
const semEspaco = s => s.replace(/\u00a0/g, " ");

const fatura = (comp, total, creditos) => ({ id: `f${comp}`, uc_id: "uc1", referencia: comp, competencia: comp, total, valor_creditos: creditos, consumo_kwh: 1000, compensado_kwh: 800 });
const base = faturas => ({
  hoje: "2026-12-21", donos: [{ id: "d1", nome: "Dono Exemplo" }], clientes: [{ id: "c1", nome: "Cliente Exemplo" }],
  usinas: [{ id: "u1", nome: "Usina Exemplo", dono_id: "d1", arrendamento_mensal: 500, gestao_modo: "valor", gestao_valor: 50, inicio_operacao: "2026-01", status: "ativa", geradora_paga_por: "dono" }],
  ucs: [{ id: "uc1", numero: "1", cliente_id: "c1", ativa: 1 }], vinculos: [{ id: "v1", uc_id: "uc1", usina_id: "u1", percentual: 100 }],
  faturas, usinaMes: [], custos: [], custosFixos: [], scee: []
});
const extrato = (faturas, comp) => semEspaco(R.render(base(faturas), "cliente", { cliente_id: "c1", de: comp, ate: comp }));

test("comparação com o mês anterior só quando é mesmo o mês anterior", () => {
  assert.ok(!extrato([fatura("2026-06", 100, 900), fatura("2026-08", 100, 950)], "2026-08").includes("vs. mês anterior"));
  assert.ok(extrato([fatura("2026-07", 100, 900), fatura("2026-08", 100, 950)], "2026-08").includes("vs. mês anterior"));
});

test("economia negativa aparece como aumento, em vermelho", () => {
  const html = extrato([fatura("2026-08", 700, 100)], "2026-08"); // paga 700 + 500 contra 800
  assert.ok(!html.includes("− -"));
  assert.match(html, /<dt>Aumento da conta<\/dt><dd class="neg">\+ R\$ 400,00<\/dd>/);
  assert.ok(!/class="(n )?pos"[^<]*>(<b>)?-R\$/.test(html));
  assert.match(extrato([fatura("2026-08", 100, 900)], "2026-08"), /<dt>Redução da conta<\/dt><dd class="pos">− R\$ 400,00<\/dd>/);
});

test("consolidado confere a base com a data de hoje", () => {
  R.render(base([fatura("2026-08", 100, 900)]), "consolidado", { de: "2026-08", ate: "2026-08" });
  assert.equal(hojeUsado, "2026-12-21");
  const semHoje = base([fatura("2026-08", 100, 900)]); delete semHoje.hoje;
  R.render(semHoje, "consolidado", { de: "2026-08", ate: "2026-08" });
  assert.match(hojeUsado, /^\d{4}-\d{2}-\d{2}$/);
});

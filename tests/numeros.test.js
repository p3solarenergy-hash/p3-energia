"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const N = require("../numeros.js");

test("dinheiro: ponto de milhar, vírgula decimal e número do banco", () => {
  for (const [t, n] of [["1.500", 1500], ["6.000", 6000], ["12.000", 12000], ["1.234,56", 1234.56], ["1234,5", 1234.5], ["150.5", 150.5], ["1234.56", 1234.56], ["R$ 5.500,00", 5500], ["0,565", 0.565], ["0.450", 0.45], ["0.875", 0.875], ["-300", -300], ["1.234.567", 1234567], [",5", 0.5]]) assert.equal(N.dinheiro(t), n, t);
  assert.equal(N.dinheiro(5.445), 5.445); assert.equal(N.dinheiro(1500), 1500);
});
test("medida: ponto sozinho é decimal", () => {
  for (const [t, n] of [["5.445", 5.445], ["75.075", 75.075], ["5,445", 5.445], ["1.234,5", 1234.5], ["0.565", 0.565], ["19,5%", 19.5], ["1.234.567", 1234567]]) assert.equal(N.medida(t), n, t);
});
test("vazio é null e texto inválido é NaN", () => {
  for (const f of [N.dinheiro, N.medida]) {
    for (const v of ["", "  ", null, undefined]) assert.equal(f(v), null);
    for (const v of ["abc", "1,2,3", "12a", "1.2.3", ",", "-"]) assert.ok(Number.isNaN(f(v)), v);
  }
  assert.equal(N.valor(""), 0); assert.equal(N.valor("abc"), 0); assert.equal(N.valor("1.500"), 1500);
});
test("ida e volta: o que a tela mostra volta igual ao que está no banco", () => {
  for (const n of [5.445, 75.075, 350.75, 1500, 0.565, 0.45, 1234567.89, 0, -12.5, 10191.92]) {
    assert.equal(N.dinheiro(N.campo(n)), n); assert.equal(N.medida(N.campo(n)), n);
    assert.equal(N.medida(N.campo(String(n))), n);
  }
  assert.equal(N.campo(0.1 + 0.2), "0,3"); assert.equal(N.campo(null), ""); assert.equal(N.campo("abc"), "abc");
});

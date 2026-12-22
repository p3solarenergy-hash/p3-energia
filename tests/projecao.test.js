// Projeção: leitura dos campos digitados e o preço de empate por kWh, na tela e no PDF.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const PJ = require("../projecao.js");

global.window = global.window || {};
window.P3_MOTOR = require("../motor.js");
window.P3_CONFERENCIA = require("../conferencia.js");
window.P3_PROJECAO = PJ;
require("../relatorios.js");
const R = window.P3_RELATORIOS;
const semEspaco = s => s.replace(/\u00a0/g, " ");

// Fatura fictícia.
const historico = Array.from({ length: 12 }, (_, i) => ({ mes: i < 10 ? `2026-${String(10 - i).padStart(2, "0")}` : `2025-${22 - i}`, kwh: 1000 }));
const contas = () => [{ apelido: "Rua Exemplo", campos: {
  uc: "100200300", titular: "Cliente Exemplo", referencia: "2026-10", fase: "trifasico", consumoKwh: 1000, iluminacaoPublica: 30, total: 900, historico,
  aliquotas: { icms: 0.19, pis: 0.01, cofins: 0.04 },
  itens: [{ desc: "ENERGIA ELET CONSUMO", qtd: 1000, tarifa: 0.4, tarifaBase: 0.3 }, { desc: "USO SISTEMA", qtd: 1000, tarifa: 0.5, tarifaBase: 0.38 }]
} }];

test("campos digitados: dinheiro e kWh usam ponto de milhar; kWp, % e R$/kWh usam ponto decimal", () => {
  const p = PJ.lerCampos({ valorFixo: "6.000", geracaoUsina: "12.000", cuIP: "77,47", valorKwh: "0.565", imKwh: "0,4", kwp: "5.445", desconto: "12.5", ajusteGeracao: "-10", acordo: "fixo" });
  assert.deepEqual(p, { valorFixo: 6000, geracaoUsina: 12000, cuIP: 77.47, valorKwh: 0.565, imKwh: 0.4, kwp: 5.445, desconto: 12.5, ajusteGeracao: -10, acordo: "fixo" });
});

test("campos digitados: vazio continua vazio, texto inválido não vira número e número salvo não muda", () => {
  assert.deepEqual(PJ.lerCampos({ valorFixo: "", kwp: "abc", perdas: 14, imKwh: 0.565, cobertura: null }), { valorFixo: "", kwp: "abc", perdas: 14, imKwh: 0.565, cobertura: "" });
});

test("empate por kWh desconta os custos da usina que o cliente paga", () => {
  const p = { acordo: "kwh", valorKwh: 0.5, custosUsina: { incluir: true, fase: "trifasico", iluminacao: 50, outros: 0, quemPaga: "cliente" } };
  const r = PJ.projetar(contas(), p);
  assert.ok(r.anual.custosUsinaCliente > 0);
  assert.equal(r.empateKwh, (r.anual.valorCredito - r.anual.custosUsinaCliente) / r.anual.compensado);
  // Cobrando exatamente o empate, a economia do ano é zero (a menos do arredondamento em centavos de cada mês).
  const zero = PJ.projetar(contas(), { ...p, valorKwh: r.empateKwh });
  assert.ok(Math.abs(zero.anual.economia) < 0.1, String(zero.anual.economia));
});

test("empate por kWh: sem custo do cliente é o crédito cheio; sem compensação é zero", () => {
  const r = PJ.projetar(contas(), { acordo: "fixo", valorFixo: 0, custosUsina: { incluir: false } });
  assert.equal(r.empateKwh, r.anual.valorCredito / r.anual.compensado);
  assert.equal(PJ.projetar(contas(), { acordo: "fixo", valorFixo: 0, cobertura: 0 }).empateKwh, 0);
});

test("PDF da projeção mostra o R$/kWh do acordo inteiro", () => {
  const html = semEspaco(R.projecao({ nome: "Teste", cliente: "Cliente Exemplo", contas: contas(), params: { acordo: "kwh", valorKwh: 0.565 } }));
  assert.ok(html.includes("R$ 0,565 por kWh compensado"));
  assert.ok(!html.includes("R$ 0,57 por kWh"));
  const redondo = semEspaco(R.projecao({ nome: "Teste", contas: contas(), params: { acordo: "kwh", valorKwh: 0.5 } }));
  assert.ok(redondo.includes("R$ 0,50 por kWh compensado"));
});

test("PDF do dono mostra o R$/kWh inteiro", () => {
  const html = semEspaco(R.projecao({ nome: "Teste", contas: contas(), params: { acordo: "kwh", valorKwh: 0.6, visao: "dono", intermediacao: { ativo: true, dono: "Dono Exemplo", modo: "kwh", valorKwh: 0.4125 } } }));
  assert.ok(html.includes("R$ 0,4125 por kWh compensado"));
});

test("PDF da projeção não mostra o CEP como cidade", () => {
  const html = R.projecao({ nome: "Teste", contas: contas(), params: { acordo: "fixo", valorFixo: 100, geracaoModo: "kwp", kwp: 10, geracaoPorMes: Array(12).fill(1000), local: { achado: "Cidade Exemplo, 86000, Paraná", meses: Array(12).fill(100), anual: 1200, fonte: "x" } } });
  assert.ok(html.includes("10 kWp em Cidade Exemplo, Paraná"));
});

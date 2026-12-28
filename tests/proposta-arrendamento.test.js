// Proposta de arrendamento criada da projeção (dados fictícios).
"use strict";
const test = require("node:test"), assert = require("node:assert/strict");
const PJ = require("../projecao.js"), AR = require("../proposta-arrendamento.js");
const fatura = { uc: "123456789012", referencia: "2026-10", fase: "trifasico", consumoKwh: 5000, iluminacaoPublica: 40, aliquotas: { icms: 0.19, pis: 0.01, cofins: 0.05 },
  itens: [{ desc: "ENERGIA ELET CONSUMO", qtd: 5000, tarifa: 0.38, tarifaBase: 0.29 }, { desc: "ENERGIA ELET USO SISTEMA", qtd: 5000, tarifa: 0.6, tarifaBase: 0.457 }],
  historico: Array.from({ length: 12 }, (_, i) => ({ mes: `${i < 10 ? 2026 : 2025}-${String(i < 10 ? 10 - i : 22 - i).padStart(2, "0")}`, kwh: 4500 + i * 100 })) };
const contas = [{ campos: fatura, apelido: "Loja" }];
const p = { acordo: "kwh", valorKwh: 0.45, cobertura: 100, intermediacao: { ativo: true, modo: "kwh", valorKwh: 0.3123, impostoPct: 6 }, custosUsina: { incluir: true, quemPaga: "cliente", iluminacao: 10 } };
const r = PJ.projetar(contas, p), anos = PJ.porAnos(contas, p, 5);
const d = { ...AR.PADRAO, cliente: "Loja <Exemplo>", projecao: AR.numerosDe(r, anos, p) };
const pecas = { topo: (a, b) => `${a} ${b}`, pe: () => "", capa: (_, x, t, s, st) => `${x.cliente} ${s} ${st.join(" ")}`, empresa: () => "", contato: () => "" };

test("os números são os da projeção e fecham entre si", () => {
  const c = AR.calc(d), A = r.anual;
  assert.equal(c.anual.economia, A.economia);
  assert.ok(Math.abs(c.totalMes - (c.copelMes + c.arrendMes + c.custosMes)) < 0.01);
  assert.ok(Math.abs(c.hojeMes - c.totalMes - c.ecoMes) < 0.01);
  assert.equal(c.investimento, 0, "arrendamento não soma como venda");
});
test("não leva o que é do dono nem a margem da P3", () => {
  assert.ok(r.anual.p3Lucro > 0 && r.anual.donoRecebe > 0);
  const tudo = JSON.stringify(d) + AR.paginas({ numero: "P3-1" }, d, AR.calc(d), {}, pecas).join("") + AR.whats(d, AR.calc(d), "", "").join("");
  assert.ok(!/dono|p3Lucro|p3Recebe|margem|intermedia/i.test(tudo));
  assert.ok(!tudo.includes("0.3123") && !tudo.includes("0,3123"));
});
test("texto do acordo e condições: campo vazio não aparece", () => {
  assert.equal(d.projecao.acordo_txt, "R$ 0,45 por kWh compensado");
  assert.equal(AR.numerosDe(PJ.projetar(contas, { acordo: "fixo", valorFixo: 1500 }), [], { acordo: "fixo", valorFixo: 1500 }).acordo_txt, "R$ 1.500,00 por mês");
  assert.ok(!AR.condicoes(d, AR.calc(d)).some(x => /Prazo|Reajuste|Início/.test(x)));
  assert.ok(AR.condicoes({ ...d, prazo_contrato: "24 meses" }, AR.calc(d)).includes("Prazo do contrato: 24 meses"));
});
test("projeção sem valor de arrendamento não vira proposta; proposta sem números abre", () => {
  assert.throws(() => AR.numerosDe(PJ.projetar(contas, { acordo: "fixo", valorFixo: 0 }), [], { acordo: "fixo" }), /valor do arrendamento/);
  assert.equal(AR.paginas({}, { ...AR.PADRAO }, AR.calc({}), {}, pecas).length, 1);
});

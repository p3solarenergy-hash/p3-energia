// Várias opções numa proposta só: a proposta aberta é a opção 1 e as outras entram pelo número.
"use strict";
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const num = require("../numeros");
const P3 = {
  num, register() { }, hoje: () => "2026-12-23", esc: s => String(s ?? "").replace(/</g, "&lt;"), $: () => null, $$: () => [], opts: () => "", api: async () => [],
  fmt: { brl: v => `R$ ${(Number(v) || 0).toFixed(2)}`, data: s => s, num: v => String(v), comp: s => s }
};
const window = { P3, addEventListener() { }, removeEventListener() { } };
const ctx = vm.createContext({ window, document: {}, console, setTimeout, clearTimeout, URL });
for (const f of ["views-obras.js", "views-propostas.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", f), "utf8"), ctx, { filename: f });
const PR = window.P3_PROPOSTA;

const base = { eco_v2: true, consumo_kwh: 3296, conta_atual: 3655.62, tarifa_kwh: 1.0317, fase: "tri", subgrupo: "B3", ano_inicio: 2027, fator_kwh_kwp: 108.3, modulo_w: 620, inversor: "1 inversor híbrido WEG 30 kW", inv_hibrido: "WEG 30 kW", bat_kwh: 11.5, pag_separado: false };
const p1 = { id: "a", numero: "P3-2026-043", tipo: "solar", dados: { ...base, cliente: "RED LAND", opcao_nome: "3.500 kWh/mês", opcoes_de: "P3-2026-044, p3-2026-045, P3-2026-043", qtd_modulos: 52, avista: 119421 } };
const p2 = { id: "b", numero: "P3-2026-044", tipo: "solar", dados: { ...base, cliente: "RED LAND · 4.500 kWh/mês", qtd_modulos: 67, avista: 144052 } };
const p3 = { id: "c", numero: "P3-2026-045", tipo: "bateria", dados: { ...base, cliente: "RED LAND · 3.500 kWh/mês com bateria", qtd_modulos: 52, bat_qtd: 1, carga_critica_kw: 1.5, avista: 137253 } };

test("sem opções a proposta sai como antes", () => {
  const html = PR.montar({ ...p1, dados: { ...p1.dados, opcoes_de: "" } });
  assert.ok(!html.includes("formas de fazer"));
  assert.ok(!html.includes("Opção 1"));
});
test("com as opções: comparativo das três e o investimento de cada uma", () => {
  const html = PR.montar({ ...p1, _opcoes: [p2, p3] });
  assert.ok(html.includes("Três formas de fazer"));
  assert.ok(html.includes("Proposta comercial · 3 opções"));
  for (const t of ["Opção 1 · 3.500 kWh/mês", "Opção 2 · 4.500 kWh/mês", "Opção 3 · 3.500 kWh/mês com bateria", "Investimento · Opção 2", "Investimento · Opção 3"]) assert.ok(html.includes(t), t);
  assert.ok(html.includes("Bateria de 11,5 kWh"));
  const txt = PR.textoWhats({ ...p1, _opcoes: [p2, p3] });
  assert.ok(txt.includes("*As 3 opções*") && txt.includes("Opção 3 · 3.500 kWh/mês com bateria"));
});
test("só bateria (sem solar) não entra como opção", () => {
  const sb = { ...p3, dados: { ...p3.dados, bat_modo: "bateria" } };
  const html = PR.montar({ ...p1, _opcoes: [p2, sb] });
  assert.ok(html.includes("Duas formas de fazer"));
});

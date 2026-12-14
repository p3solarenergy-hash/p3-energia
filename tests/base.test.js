const test = require("node:test");
const assert = require("node:assert/strict");

// base.js roda no navegador (pendura P3_BASE em window); aqui basta um window vazio.
global.window = global.window || {};
require("../base");
const { Base } = window.P3_BASE;
const base = new Base(null);

test("clean: dia de agenda_eventos é data (texto), não número", () => {
  assert.deepEqual(base.clean("agenda_eventos", { titulo: "Reunião", dia: "2026-12-15" }), { titulo: "Reunião", dia: "2026-12-15" });
  assert.deepEqual(base.clean("agenda_eventos", { dia: "2026-12-16" }, true), { dia: "2026-12-16" });
});

test("clean: dia de nf_regras continua número", () => {
  assert.deepEqual(base.clean("nf_regras", { dia: "5" }, true), { dia: 5 });
  assert.throws(() => base.clean("nf_regras", { dia: "2026-12-15" }, true), /Valor inválido em "dia"/);
});

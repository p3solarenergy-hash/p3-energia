// Leitura da linha digitável no texto do PDF (números inventados). Rodar: npm test
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const B = require("../boleto.js");

// Fator 1301 = 20/12/2025; valor 1.234,56
const LINHA = "99990.00001 00000.000002 00000.000003 4 13010000123456";
const ler = t => B.lerBoletos(t, "2025-12-01").boletos;

test("linha digitável sozinha numa linha do texto", () => {
  const [b] = ler(`Banco\n${LINHA}\nPagador`);
  assert.equal(b.valor, 1234.56);
  assert.equal(b.vencimento, "2025-12-20");
  assert.equal(b.codigo, LINHA);
});

test("código do banco na mesma linha não esconde o boleto", () => {
  const bs = ler(`Banco X 999-9 ${LINHA}`);
  assert.equal(bs.length, 1);
  assert.equal(bs[0].codigo, LINHA);
});

test("dígito solto antes da linha não inventa um segundo boleto", () => {
  for (const antes of ["999-8 ", "8 ", "99 "]) assert.deepEqual(ler(antes + LINHA).map(b => b.valor), [1234.56], antes);
});

test("número logo depois da linha digitável também não", () => {
  assert.equal(ler(`${LINHA} 20/12/2025 1.234,56`).length, 1);
});

test("a mesma linha repetida é um boleto só; duas linhas viram parcelas em ordem de vencimento", () => {
  assert.equal(ler(`${LINHA}\n${LINHA}`).length, 1);
  const outra = "99990.00001 00000.000002 00000.000003 4 12700000050000";
  const bs = ler(`${LINHA}\n${outra}`);
  assert.deepEqual(bs.map(b => [b.parcela, b.valor]), [["1/2", 500], ["2/2", 1234.56]]);
});

test("conta de consumo, com ou sem traço antes do dígito", () => {
  // 8 + 3 dígitos + valor em 11 dígitos (123,45) + resto, em 4 blocos de 11 + verificador
  const blocos = ["83660000001", "23450000000", "00000000000", "00000000001"];
  for (const s of [blocos.map(b => `${b}-0`).join(" "), blocos.map(b => `${b} 0`).join(" "), blocos.map(b => `${b}0`).join("")]) {
    const [b] = ler(`Vencimento 15/12/2025\n${s}`);
    assert.ok(b, s);
    assert.equal(b.tipo, "convenio");
    assert.equal(b.valor, 123.45);
    assert.equal(b.vencimento, "2025-12-15");
  }
});

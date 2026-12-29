const test = require("node:test"), assert = require("node:assert");
const { ehCelular, nomeArquivo, FOLHA } = require("../pdf-celular.js");
test("PDF no celular: só Android, iPhone e iPad montam o arquivo; computador segue na impressão", () => {
  const ua = (userAgent, maxTouchPoints = 0) => ehCelular({ userAgent, maxTouchPoints });
  assert.ok(ua("Mozilla/5.0 (Linux; Android 14; SM-S911B) Mobile")); assert.ok(ua("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)"));
  assert.ok(ua("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)); // iPad se apresenta como Mac
  assert.ok(!ua("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)")); assert.ok(!ua("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 10));
});
test("PDF no celular: nome do arquivo sem caractere proibido e folha 16:9", () => {
  assert.equal(nomeArquivo('Proposta P3 - Posto A/B: "teste"'), "Proposta P3 - Posto A B teste.pdf"); assert.equal(nomeArquivo(""), "documento.pdf");
  assert.equal(FOLHA[0] / FOLHA[1], 16 / 9);
});

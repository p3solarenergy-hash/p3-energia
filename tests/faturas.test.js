/* Leitura e lançamento de faturas: saldo com milhar, UC repetida na leva, PDF com defeito. Tudo inventado. */
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const PASTA = process.env.P3_PASTA || path.join(__dirname, "..");
const copel = require(path.join(PASTA, "copel.js")), motor = require(path.join(PASTA, "motor.js")), { conferir } = require(path.join(PASTA, "conferencia.js"));

const texto = extra => ["COPEL DISTRIBUIÇÃO", "DANF3E", "01/09/2026 01/10/2026 30 01/11/2026 12345678 09/2026 20/10/2026 R$ 100,00", extra].join("\n");
test("saldo de créditos com milhar é lido inteiro", () => {
  const f = copel.parse(texto("Saldo Acumulado em cada Posto Horário: Todos os Períodos 1.234\nSaldo a Expirar Próximo Mês: Todos os Períodos 12.050")).campos;
  assert.strictEqual(f.saldoCreditosKwh, 1234); assert.strictEqual(f.saldoExpirarKwh, 12050);
});
test("saldo sem milhar continua igual", () => {
  const f = copel.parse(texto("Saldo Acumulado em cada Posto Horário: Todos os Períodos 987, Saldo a Expirar Próximo Mês: Todos os Períodos 0")).campos;
  assert.strictEqual(f.saldoCreditosKwh, 987); assert.strictEqual(f.saldoExpirarKwh, 0);
});

test("conferência ignora falha de lançamento guardada como aviso, mas não o aviso da leitura", () => {
  const avisos = ["Não consegui guardar o PDF: rede", "Já existe fatura desta UC em 2026-09.", "Os itens somam R$ 90.00 e o total da fatura é R$ 100.00.", "Não consegui ler os itens da fatura: confira os valores à mão."];
  const db = { donos: [], usinas: [], clientes: [], vinculos: [], usinaMes: [], scee: [], ucs: [{ id: "uc1", numero: "1", cliente_id: "c1" }], faturas: [{ id: "f1", uc_id: "uc1", referencia: "2026-09", competencia: "2026-09", total: 100, valor_creditos: 0, origem: "pdf", avisos }] };
  const erros = conferir(db, "2026-10-15").achados.filter(a => a.fatura_id === "f1" && a.gravidade === "erro").map(a => a.texto);
  assert.strictEqual(erros.length, 2); assert.ok(erros.every(t => /itens/.test(t)));
});

// Base de mentira, só com o que o lançamento usa.
function servico(parse) {
  const t = { ucs: [], vinculos: [], clientes: [{ id: "c1", nome: "Loja Exemplo" }], faturas: [], usinas: [] };
  const consulta = nome => { const f = []; const q = { select: () => q, eq: (k, v) => { f.push(x => x[k] === v); return q; }, or: () => q, maybeSingle: async () => ({ data: t[nome].find(x => f.every(g => g(x))) || null }), then: r => r({ data: t[nome].filter(x => f.every(g => g(x))) }) }; return q; };
  let n = 0;
  const base = { sb: { from: consulta }, all: async x => t[x], get: async (x, id) => t[x].find(y => y.id === id) || null, findUc: async (a, b) => t.ucs.find(u => (a && u.numero === a) || (b && u.numero_conces === b)) || null, update: async (x, id, d) => Object.assign(t[x].find(y => y.id === id), d), audit: async () => {},
    insert: async (x, d) => { if (x === "ucs" && t.ucs.some(u => u.numero === d.numero)) throw new Error(`A UC ${d.numero} já está cadastrada.`); if (x === "vinculos" && base.falhar) { base.falhar = false; throw new Error("rede"); } const r = { id: `${x}${++n}`, ...d }; t[x].push(r); return r; } };
  const w = { P3_BASE: { ucKey: copel.ucKey, res: r => { if (r.error) throw new Error(r.error.message); return r.data; } }, P3_COPEL: parse ? { ...copel, parse } : copel, P3_MOTOR: motor, pdfjsLib: { GlobalWorkerOptions: {}, getDocument: () => ({ promise: Promise.resolve({ numPages: 0, destroy() {} }) }) } };
  vm.runInNewContext(fs.readFileSync(path.join(PASTA, "servico.js"), "utf8"), { window: w, pdfjsLib: w.pdfjsLib, Blob, crypto: globalThis.crypto, Uint8Array, console, location: { href: "http://localhost/" }, URL, self: w });
  return { s: new w.P3_SERVICO.Servico(base), t, base };
}
const item = (ref, extra) => ({ tipo: "fatura", campos: { tipo: "fatura", uc: "123456789012", ucConces: "", referencia: ref, total: 10, valorCreditos: 0, itens: [] }, novaUc: { cliente_id: "c1", usina_id: "us1", percentual: 100 }, ...extra });
test("duas faturas da mesma UC nova na leva: cria a UC uma vez e lança as duas", async () => {
  const { s, t } = servico();
  const r = await s.lancar([item("2026-08"), item("2026-09")]);
  assert.ok(r.length === 2 && r.every(x => x.ok)); assert.strictEqual(t.ucs.length, 1); assert.strictEqual(t.vinculos.length, 1); assert.strictEqual(t.faturas.length, 2);
});
test("UC criada mas sem a usina (falhou no meio): a segunda tentativa completa a ligação", async () => {
  const { s, t, base } = servico(); base.falhar = true;
  assert.strictEqual((await s.lancar([item("2026-09")]))[0].ok, false);
  assert.strictEqual((await s.lancar([item("2026-09")]))[0].ok, true);
  assert.strictEqual(t.ucs.length, 1); assert.strictEqual(t.vinculos[0].usina_id, "us1");
});
test("um PDF com defeito não para a releitura dos outros", async () => {
  let vez = 0;
  const { s, t } = servico(() => { if (++vez === 1) throw new Error("arquivo corrompido"); return { ok: false, erro: "outro" }; });
  t.faturas.push({ id: "f1", documento_id: "d1" }, { id: "f2", documento_id: "d2" });
  s.baixarDocumento = async () => ({ blob: new Blob(["x"]) });
  const r = await s.conferirArquivo();
  assert.strictEqual(r.conferidas, 2); assert.match(r.problemas[0].problema, /corrompido/); assert.strictEqual(r.problemas[1].fatura_id, "f2");
});

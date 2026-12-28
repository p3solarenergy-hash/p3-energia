// Obras, propostas e relatórios técnicos: a parte que é só conta e regra (sem tela).
"use strict";
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const num = require("../numeros");

// As telas usam window.P3; aqui só o que é preciso para carregar os arquivos.
const P3 = {
  num, register() { }, hoje: () => "2026-12-21", esc: s => String(s ?? ""), $: () => null, $$: () => [], opts: () => "", api: async () => [],
  fmt: { brl: v => `R$ ${(Number(v) || 0).toFixed(2)}`, data: s => s, num: v => String(v), comp: s => s }
};
const window = { P3, addEventListener() { }, removeEventListener() { } };
const ctx = vm.createContext({ window, document: {}, console, setTimeout, clearTimeout, URL });
for (const f of ["views-obras.js", "views-comprovantes.js", "views-propostas.js", "views-laudos.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "..", f), "utf8"), ctx, { filename: f });
const O = window.P3_OBRAS, C = window.P3_COMPROVANTE, PR = window.P3_PROPOSTA, L = window.P3_LAUDOS;
const limpo = x => JSON.parse(JSON.stringify(x));
const lanc = (id, valor, extra) => ({ ...(id ? { id } : {}), data: "2026-12-01", tipo: "pagamento", descricao: "Cabo", parte: "", valor, ...extra });

test("junta: o que outra pessoa lançou enquanto a janela estava aberta continua", () => {
  const antes = [lanc("a", 100)], agora = [lanc("a", 100), lanc("b", 50)];
  const j = O.juntarLancamentos(antes, [{ de: 0, l: lanc("a", 100) }, { de: -1, l: lanc("c", 70) }], agora);
  assert.deepEqual(limpo(j.lista.map(l => l.id)), ["a", "b", "c"]); assert.equal(j.duvidas, 0);
});
test("junta: apagar e editar aqui valem; apagado por outro não volta sozinho", () => {
  const antes = [lanc("a", 100), lanc("b", 50), lanc("c", 30)];
  const j = O.juntarLancamentos(antes, [{ de: 1, l: lanc("b", 55) }, { de: 2, l: lanc("c", 30) }], [lanc("a", 100), lanc("b", 50)]);
  assert.deepEqual(limpo(j.lista.map(l => [l.id, l.valor])), [["b", 55]]); assert.equal(j.duvidas, 0);
});
test("junta: lançamentos antigos sem id, inclusive dois iguais", () => {
  const antes = [lanc("", 100), lanc("", 100)];
  const j = O.juntarLancamentos(antes, [{ de: 0, l: lanc("", 100) }], [lanc("", 100), lanc("", 100), lanc("", 20)]);
  assert.deepEqual(limpo(j.lista.map(l => l.valor)), [100, 20]);
});
test("junta: os dois mudaram o mesmo lançamento → avisa", () => {
  const j = O.juntarLancamentos([lanc("a", 100)], [{ de: 0, l: lanc("a", 110) }], [lanc("a", 120)]);
  assert.equal(j.duvidas, 1); assert.equal(j.lista[0].valor, 110);
});

test("gravação: só vai o que mudou, e as contas usam a obra relida", () => {
  const orig = { modo: "simples", nome: "Obra Teste", cidade: "A", venda: 1000, custo: 600, lancamentos: [] };
  const corpo = { ...orig, cidade: "B" };
  assert.deepEqual(limpo(O.montarGravacao(orig, orig, corpo, { ...orig, venda: 2000 }, [])), { envio: { cidade: "B" }, conflitos: [] });
  const r = O.montarGravacao(orig, orig, { ...orig, custo: 700 }, { ...orig, venda: 2000 }, []);
  assert.deepEqual(limpo(r), { envio: { custo: 700 }, conflitos: [] });
});
test("gravação: mesmo campo mudado pelos dois vira conflito", () => {
  const orig = { modo: "simples", venda: 1000, custo: 600, lancamentos: [] };
  assert.deepEqual(limpo(O.montarGravacao(orig, orig, { ...orig, venda: 1500 }, { ...orig, venda: 2000 }, []).conflitos), ["venda"]);
});

test("obra vendida sem custo não tem lucro nem margem", () => {
  const c = O.calc({ modo: "simples", venda: 5000, custo: null });
  assert.equal(c.semCusto, true); assert.equal(c.lucro, 0); assert.equal(c.margem, 0);
  const ok = O.calc({ modo: "simples", venda: 5000, custo: 4000 });
  assert.ok(!ok.semCusto); assert.equal(ok.lucro, 1000);
});
test("itens: linha do modelo sem valor sai, a escrita à mão fica", () => {
  const itens = [{ item: "Meu item", qtd: 0, unit: 0 }, { item: "Outro", qtd: 2, unit: 10 }, { item: "", qtd: 0, unit: 0 }];
  assert.deepEqual(limpo(O.itensUteis({ tipo: "Sistema solar residencial", itens }).map(i => i.item)), ["Meu item", "Outro"]);
});

test("comprovante parecido: mesmo tipo, valor e data", () => {
  const l = [lanc("a", 100)];
  assert.ok(C.parecido(l, lanc("", "100,00")));
  assert.ok(!C.parecido(l, lanc("", 100, { data: "2026-12-02" }))); assert.ok(!C.parecido(l, lanc("", 100, { tipo: "recebimento" }))); assert.ok(!C.parecido(l, lanc("", 0)));
});

test("proposta enviada vence depois da validade", () => {
  const p = { status: "enviada", data: "2026-12-01", validade_dias: 15 };
  assert.equal(PR.vencida(p, "2026-12-16"), ""); assert.equal(PR.vencida(p, "2026-12-17"), "2026-12-16");
  assert.equal(PR.vencida({ ...p, status: "aceita" }, "2027-01-01"), ""); assert.equal(PR.vencida({ status: "enviada" }, "2027-01-01"), "");
});
test("gestão de recarga: a taxa e a parte do cliente somam o faturamento", () => {
  const p = { tipo: "gestao", dados: { cliente: "Hotel Teste", taxa_pct: 20, exemplo: 1234.56, data: "2026-12-21" } }, c = PR.calc(p);
  assert.equal(c.taxaEx, 246.91); assert.equal(c.clienteEx, 987.65); assert.equal(c.cliente, 80); assert.equal(c.investimento, 0);
  const html = PR.montar(p), zap = PR.textoWhats(p);
  assert.ok(html.includes("taxa de 20%") && html.includes("Hotel Teste")); assert.ok(!/undefined|NaN|\{\{PG\}\}/.test(html + zap));
  assert.ok(zap.includes("Taxa única de 20%"));
  assert.equal(PR.calc({ tipo: "gestao", dados: { taxa_pct: 130 } }).cliente, 0);
});
test("número repetido: quem gravou depois troca o seu", async () => {
  const ano = new Date().getFullYear(), base = [{ id: "z1", numero: `P3-${ano}-001`, criado_em: "2026-01-01" }];
  let corrida = true;
  window.P3_SB = { from: () => ({ select: () => ({ order: () => ({ range: async () => ({ data: limpo(base), error: null }) }) }) }) };
  const api = async (rota, o) => {
    if (o.method === "POST") { if (corrida) { corrida = false; base.push({ id: "z2", numero: o.body.numero, criado_em: "2026-02-01" }); } const r = { id: "z3", criado_em: "2026-02-02", ...o.body }; base.push(r); return limpo(r); }
    const r = base.find(x => rota.endsWith(x.id)); Object.assign(r, o.body); return limpo(r);
  };
  const w2 = { ...window, P3: { ...P3, api } };
  vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "views-propostas.js"), "utf8"), vm.createContext({ window: w2, document: {}, console, setTimeout, clearTimeout, URL }));
  const r = await w2.P3_PROPOSTA.criarNumerado("propostas", "P3", { cliente: "Teste" });
  assert.equal(r.numero, `P3-${ano}-003`);
  assert.equal(new Set(base.map(x => x.numero)).size, 3);
});

test("relatório de economia: período vazio conta como 1 mês; 3 meses divide", () => {
  const d = { tar_b: 1, investimento: 12000, unidades: [{ grupo: "B", instantaneo: 0, abatido_fp: 300, abatido_p: 0, economia_manual: "" }] };
  const um = L.calcEconomia(d), tres = L.calcEconomia({ ...d, meses_periodo: 3 });
  assert.equal(um.economia, 300); assert.equal(um.anual, 3600); assert.equal(tres.economia, 300); assert.equal(tres.anual, 1200); assert.equal(tres.payback, 10);
  assert.equal(L.calcEconomia({ ...d, meses_periodo: 0 }).anual, 3600);
});

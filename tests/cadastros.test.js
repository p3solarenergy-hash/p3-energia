/* Cadastros: vínculos da UC, terreno da usina e aviso de contrato. Nomes e valores inventados. */
const test = require("node:test"), assert = require("node:assert"), fs = require("fs"), path = require("path"), vm = require("vm");
const M = require("../motor"), N = require("../numeros");

// A tela roda no navegador; aqui só interessam as contas puras que ela expõe.
const janela = { P3: { num: N, M, register() {} } };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "views-cadastros.js"), "utf8"), { window: janela, P3: janela.P3 });
const C = janela.P3_CADASTROS, puro = x => JSON.parse(JSON.stringify(x));

// Aplica os passos como o banco faria, recusando soma acima de 100%.
function aplicar(atuais, passos) {
  let v = atuais.map(x => ({ ...x })), n = 0;
  for (const p of passos) {
    if (p.op === "excluir") v = v.filter(x => x.id !== p.id);
    else if (p.op === "mudar") Object.assign(v.find(x => x.id === p.id), p.dados);
    else v.push({ id: "novo" + ++n, ...p.dados });
    assert.ok(v.reduce((s, x) => s + x.percentual, 0) <= 100.0001, "passou de 100% no meio");
    assert.ok(v.every(x => x.percentual >= 1), "gravou % de mentira no meio");
  }
  return v.map(x => [x.usina_id, x.percentual]).sort();
}
const casos = [
  ["troca a única usina", [["a", 100]], [["b", 100]]],
  ["divide em duas", [["a", 100]], [["a", 60], ["b", 40]]],
  ["inverte os percentuais", [["a", 70], ["b", 30]], [["a", 30], ["b", 70]]],
  ["volta para uma só", [["a", 60], ["b", 40]], [["b", 100]]],
  ["troca uma das duas e muda o %", [["a", 60], ["b", 40]], [["a", 20], ["c", 80]]],
  ["tira todas", [["a", 60], ["b", 40]], []],
  ["UC nova", [], [["a", 50], ["b", 50]]]
];
for (const [nome, de, para] of casos) test(`vínculos: ${nome}`, () => {
  const lin = (l, id) => l.map(([usina_id, percentual], i) => ({ ...(id ? { id: "v" + i } : {}), usina_id, percentual }));
  const atuais = lin(de, true);
  assert.deepStrictEqual(aplicar(atuais, C.planoVinculos(atuais, lin(para))), para.slice().sort());
});
test("vínculos: sem mudança não grava nada", () => {
  assert.strictEqual(C.planoVinculos([{ id: "v0", usina_id: "a", percentual: 100 }], [{ usina_id: "a", percentual: 100 }]).length, 0);
});

const usina = { id: "u1", nome: "Usina Teste", dono_id: "d1", arrendamento_mensal: 1000, gestao_modo: "pct", gestao_pct: 10, status: "ativa", inicio_operacao: "2026-01", arrendamento_recebe: "dono" };
const fixo = { id: "f1", usina_id: "u1", categoria: "terreno", descricao: "Terreno", valor: 200, dia_vencimento: 10, pago_por: "p3", reembolso: "dono", inicio: "2026-01", ativo: 1 };
const baseCom = f => ({ donos: [{ id: "d1" }], usinas: [usina], clientes: [], ucs: [], vinculos: [], faturas: [], usinaMes: [], scee: [], custos: [], custosFixos: [f], notasFiscais: [], nfRegras: [] });
const custo = (f, comp) => M.calcMes(baseCom(f), comp).usinas[0].custosDono;
const digitado = v => ({ valor: v, dia_vencimento: "10", pago_por: "p3", reembolso: "dono" });

test("terreno: apagar o valor encerra no mês passado e não muda o que já passou", () => {
  const x = C.mudancaTerreno(digitado(null), fixo, "u1", "2026-12");
  assert.deepStrictEqual(puro(x), { id: "f1", dados: { fim: "2026-11" } });
  const depois = { ...fixo, ...x.dados };
  assert.deepStrictEqual(["2026-03", "2026-11", "2026-12", "2027-01"].map(c => custo(depois, c)), [200, 200, 0, 0]);
  // O jeito antigo (ativo = 0) apagava o custo dos meses passados também.
  assert.strictEqual(custo({ ...fixo, ativo: 0, fim: "2026-12" }, "2026-03"), 0);
});
test("terreno: custo que começa neste mês e é apagado deixa de valer", () => {
  const novo = { ...fixo, inicio: "2026-12" }, depois = { ...novo, ...C.mudancaTerreno(digitado(null), novo, "u1", "2026-12").dados };
  assert.deepStrictEqual(["2026-11", "2026-12", "2027-01"].map(c => custo(depois, c)), [0, 0, 0]);
});
test("terreno: o encerrado não aparece no cadastro; valor novo cria outro a partir deste mês", () => {
  assert.strictEqual(C.terrenoVigente([{ ...fixo, fim: "2026-11" }], "u1", "2026-12"), undefined);
  assert.strictEqual(C.terrenoVigente([{ ...fixo, fim: "2026-12" }], "u1", "2026-12").id, "f1");
  const x = C.mudancaTerreno(digitado(350), undefined, "u1", "2026-12", "2026-01");
  assert.strictEqual(x.id, null); assert.strictEqual(x.dados.inicio, "2026-12"); assert.strictEqual(x.dados.valor, 350);
  assert.strictEqual(C.mudancaTerreno(digitado(350), undefined, "u1", "2026-12", "2027-02").dados.inicio, "2027-02");
  assert.strictEqual(C.mudancaTerreno(digitado(null), undefined, "u1", "2026-12"), null);
});
test("aviso de contrato: só quando arrendamento, gestão ou situação mudam de verdade", () => {
  const d = { arrendamento_mensal: 1000, gestao_modo: "pct", gestao_pct: 10, gestao_valor: "", status: "ativa" };
  assert.deepStrictEqual(puro(C.mudouContrato(usina, d)), []);
  assert.deepStrictEqual(puro(C.mudouContrato(usina, { ...d, gestao_valor: 50 })), []); // valor fixo não vale no modo %
  assert.deepStrictEqual(puro(C.mudouContrato(usina, { ...d, arrendamento_mensal: 1200, status: "inativa" })), ["arrendamento mensal", "situação"]);
  assert.deepStrictEqual(puro(C.mudouContrato(usina, { ...d, gestao_pct: 12 })), ["gestão P3"]);
});
test("tarefas e propostas ligam pelo nome sem confundir nomes parecidos", () => {
  assert.ok(C.mesmoNome("Padaria Pão Quente", "PADARIA PAO QUENTE LTDA"));
  assert.ok(!C.mesmoNome("Padaria Pão", "Padaria Pãozinho")); assert.ok(!C.mesmoNome("", "Padaria"));
});

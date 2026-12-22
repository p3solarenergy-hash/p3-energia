const test = require("node:test");
const assert = require("node:assert/strict");
const { distribuir } = require("../painel");
const { procurar } = require("../busca");

test("painel: separa atrasado, hoje e os próximos dias; vira o mês certo", () => {
  const r = distribuir([
    { fonte: "tarefa", dia: "2026-12-29", titulo: "a" }, { fonte: "pagar", dia: "2026-12-30", titulo: "b" },
    { fonte: "tarefa", dia: "2027-01-02", titulo: "c" }, { fonte: "tarefa", dia: "2027-03-01", titulo: "longe" }, { fonte: "tarefa", dia: null, titulo: "sem data" }
  ], "2026-12-30");
  assert.deepEqual(r.atrasados.map(i => i.titulo), ["a"]);
  assert.equal(r.dias.length, 14);
  assert.deepEqual(r.dias[0].itens.map(i => i.titulo), ["b"]);
  assert.equal(r.dias[3].dia, "2027-01-02");
  assert.deepEqual(r.dias.flatMap(d => d.itens).map(i => i.titulo), ["b", "c"]);
});
test("painel: compromisso que já passou não conta como atraso; com hora vem antes", () => {
  const r = distribuir([
    { fonte: "compromisso", dia: "2026-12-01", titulo: "passou" },
    { fonte: "tarefa", dia: "2026-12-30", titulo: "sem hora" }, { fonte: "compromisso", dia: "2026-12-30", hora: "09:00", titulo: "9h" }
  ], "2026-12-30");
  assert.equal(r.atrasados.length, 0);
  assert.deepEqual(r.dias[0].itens.map(i => i.titulo), ["9h", "sem hora"]);
});

const itens = [
  { tipo: "UC", titulo: "1234567-8", sub: "Loja do Zé", chave: "12345678 99887766" },
  { tipo: "Tarefa", titulo: "Visitar a usina Açaí", sub: "Fulano" },
  { tipo: "Usina", titulo: "Usina Açaí", sub: "Dono Inventado" }
];
test("busca: ignora acento e maiúscula, e quem começa com o texto vem primeiro", () => {
  assert.deepEqual(procurar(itens, "usina acai").map(i => i.titulo), ["Usina Açaí", "Visitar a usina Açaí"]);
  assert.deepEqual(procurar(itens, "ACAI fulano").map(i => i.tipo), ["Tarefa"]);
});
test("busca: tarefa já feita vem depois do que está aberto", () => {
  const l = [{ tipo: "Tarefa feita", feita: true, titulo: "Obra velha" }, { tipo: "Obra", titulo: "Galpão, obra nova" }];
  assert.deepEqual(procurar(l, "obra").map(i => i.tipo), ["Obra", "Tarefa feita"]);
});
test("busca: número de UC com ou sem pontuação; vazio não traz nada", () => {
  assert.equal(procurar(itens, "12345678").length, 1);
  assert.equal(procurar(itens, "9988.7766").length, 1);
  assert.equal(procurar(itens, "  ").length, 0);
  assert.equal(procurar(itens, "xyz").length, 0);
});

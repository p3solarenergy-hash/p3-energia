const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../agenda");

const HOJE = "2026-12-16"; // quarta-feira
const t = (id, prazo, extra) => Object.assign({ id, titulo: id, prazo, status: "aberta" }, extra);
const ids = l => l.map(x => x.id);

test("resumo: atrasadas, hoje e o resto da semana, sem repetir tarefa", () => {
  const r = A.resumoTarefas([
    t("sem", null), t("dom", "2026-12-20"), t("seg", "2026-12-21"), t("ontem", "2026-12-15"), t("velha", "2026-11-02"),
    t("hoje", "2026-12-16"), t("sex", "2026-12-18"), t("feita", "2026-12-15", { status: "concluida" }), t("entregue", "2026-12-15", { status: "entregue" })
  ], HOJE);
  assert.deepEqual(ids(r.atrasadas), ["velha", "ontem"]);
  assert.deepEqual(ids(r.hoje), ["hoje"]);
  assert.deepEqual(ids(r.semana), ["sex", "dom"]);
});

test("resumo: no mesmo dia vem a prioridade alta primeiro e depois a hora", () => {
  const r = A.resumoTarefas([t("b", HOJE, { prioridade: "baixa" }), t("tarde", HOJE, { hora: "15:00" }), t("cedo", HOJE, { hora: "08:00" }), t("a", HOJE, { prioridade: "alta" })], HOJE);
  assert.deepEqual(ids(r.hoje), ["a", "cedo", "tarde", "b"]);
});

test("resumo: no domingo não sobra semana; lista vazia não quebra", () => {
  assert.deepEqual(A.resumoTarefas([t("seg", "2026-12-21")], "2026-12-20").semana, []);
  assert.deepEqual(A.resumoTarefas(null, HOJE), { atrasadas: [], hoje: [], semana: [] });
});

const datas = x => new URL(A.linkGoogle(x)).searchParams.get("dates");
test("link do Google Agenda: dia inteiro, uma hora e a duração escolhida", () => {
  assert.equal(datas({ titulo: "A", prazo: "2026-12-31" }), "20261231/20270101");
  assert.equal(datas({ titulo: "A", prazo: "2026-12-16", hora: "09:00" }), "20261216T090000/20261216T100000");
  assert.equal(datas({ titulo: "A", prazo: "2026-12-16", hora: "09:30", tipo: "evento", duracao: 90 }), "20261216T093000/20261216T110000");
  assert.equal(datas({ titulo: "A", prazo: "2026-12-16", hora: "09:30", tipo: "evento", duracao: "240" }), "20261216T093000/20261216T133000");
});

test("link do Google Agenda: perto da meia-noite termina no dia seguinte", () => {
  assert.equal(datas({ titulo: "A", prazo: "2026-12-31", hora: "23:30" }), "20261231T233000/20270101T003000");
});

test("link do Google Agenda: sem prazo não há link; o evento leva a marca da plataforma", () => {
  assert.equal(A.linkGoogle({ titulo: "A" }), "");
  assert.ok(A.daPlataforma(new URL(A.linkGoogle({ titulo: "A", prazo: "2026-12-16" })).searchParams.get("details")));
  assert.equal(A.daPlataforma("Reunião comum"), false);
  assert.equal(A.daPlataforma(null), false);
});

test("mês do fechamento de uma tarefa: mês do envio menos o atraso de quem recebe", () => {
  const base = { clientes: [{ id: "c1", nome: "Cliente Um", rel_atraso: 2 }, { id: "c2", nome: "Cliente Dois" }], donos: [{ id: "d1", nome: "Dono Um", rel_atraso: 0 }] };
  const mes = (origem_id, cliente) => A.mesDoFechamento({ origem_tipo: "fechamento", origem_id, cliente }, base);
  assert.equal(mes("2027-01|rel|cliente|c1"), "2026-11");
  assert.equal(mes("2027-01|rel|cliente|c2"), "2026-12");
  assert.equal(mes("2027-01|rel|dono|d1"), "2027-01");
  assert.equal(mes("2027-01|nf|r1", "Cliente Um"), "2026-11");
  assert.equal(mes("2027-01|boleto|r2", "Cliente que saiu"), "2027-01"); // boleto sem NF sai no próprio mês
  assert.equal(A.mesDoFechamento({ origem_tipo: "obra", origem_id: "o1" }, base), null);
  assert.equal(A.mesDoFechamento({ origem_tipo: "fechamento", origem_id: "torto" }, base), null);
});

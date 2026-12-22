// Financeiro das usinas: quem arca, usina ativa, caixa da P3, atrasados e a lista única dos próximos 30 dias.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const F = require("../financeiro.js");

const usina = extra => ({ id: "u1", nome: "Usina Exemplo", dono_id: "d1", arrendamento_mensal: 1000, gestao_modo: "valor", gestao_valor: 300, inicio_operacao: "2026-01", status: "ativa", ...extra });
const custo = extra => ({ id: "c1", usina_id: "u1", competencia: "2026-06", descricao: "Internet", categoria: "internet", valor: 200, pago_por: "p3", reembolso: "nao", status: "pago", ...extra });
const db = (usinas, custos, custosFixos) => ({ donos: [{ id: "d1", nome: "Dono Exemplo" }], clientes: [], ucs: [], vinculos: [], faturas: [], usinaMes: [], scee: [], usinas, custos: custos || [], custosFixos: custosFixos || [] });
const fixo = extra => ({ id: "f1", usina_id: "u1", descricao: "Internet", categoria: "internet", valor: 100, dia_vencimento: 10, pago_por: "p3", reembolso: "nao", inicio: "2026-12", ativo: 1, ...extra });

test("custo que o cliente reembolsa é do cliente, não da P3", () => {
  const p = F.previsao(db([usina()], [custo({ reembolso: "cliente" })]), "2026-06", 1)[0];
  assert.equal(p.custoCliente, 200);
  assert.equal(p.custoP3, 0);
  assert.equal(p.resultadoP3, 300);
  assert.equal(p.saiCaixaP3, 200, "a P3 paga primeiro: sai do caixa mesmo assim");
});

test("usina sem início de operação não entra na previsão, como no fechamento", () => {
  const p = F.previsao(db([usina({ inicio_operacao: null })]), "2026-06", 1)[0];
  assert.equal(p.arrendamento, 0);
  assert.equal(p.gestao, 0);
});

test("parcela de serviço da P3 não sai do caixa: é dinheiro a receber do dono", () => {
  const parcela = custo({ id: "c2", descricao: "Troca de inversor (parcela 1/3)", categoria: "manutencao", reembolso: "dono", obs: "Serviço parcelado, total R$ 600,00" });
  const unica = custo({ id: "c3", descricao: "Limpeza", valor: 50, reembolso: "dono", obs: "Serviço parcelado, total R$ 50,00" });
  const p = F.previsao(db([usina()], [parcela, unica, custo()]), "2026-06", 1)[0];
  assert.equal(p.saiCaixaP3, 200);
  assert.equal(p.custoDono, 250);
  assert.ok(F.parcelaDeServico(parcela) && F.parcelaDeServico(unica) && !F.parcelaDeServico(custo()));
});

test("custo fixo vencido e não lançado continua atrasado quando o mês vira", () => {
  assert.equal(F.visao([], "2026-12-21", 30, [fixo()]).atrasado, 100);
  const jan = F.visao([], "2027-01-02", 30, [fixo()]);
  assert.equal(jan.atrasado, 100);
  assert.equal(jan.proximos[0].vencimento, "2026-12-10");
  assert.equal(jan.aPagar, 100, "o de janeiro continua a vencer");
});

test("atrasado de custo fixo: não volta antes do início, some ao lançar e não inventa passado sem início", () => {
  const lancado = custo({ competencia: "2026-12", fixo_id: "f1", vencimento: "2026-12-10" });
  assert.equal(F.visao([lancado], "2027-01-02", 30, [fixo()]).atrasado, 0);
  assert.equal(F.visao([], "2027-01-02", 30, [fixo({ inicio: "2027-01" })]).atrasado, 0);
  assert.equal(F.visao([], "2027-01-02", 30, [fixo({ inicio: "" })]).atrasado, 0);
  assert.equal(F.visao([], "2027-01-02", 30, [fixo({ inicio: "", criado_em: "2026-12-05T10:00:00Z" })]).atrasado, 100);
});

test("próximos: junta empresa e usinas, com atrasados e o endereço de cada conta", () => {
  const contas = [
    { id: "p1", tipo: "pagar", descricao: "Seguro", valor: 50, vencimento: "2026-12-01", status: "aberto" },
    { id: "p2", tipo: "pagar", descricao: "Contador", valor: 70, vencimento: "2027-01-05", status: "aberto" },
    { id: "p3", tipo: "pagar", descricao: "Longe", valor: 999, vencimento: "2027-03-05", status: "aberto" },
    { id: "p4", tipo: "pagar", descricao: "Já paga", valor: 999, vencimento: "2026-12-22", status: "pago" },
    { id: "p5", tipo: "pagar", descricao: "Sem data", valor: 5, vencimento: null, status: "aberto" },
    { id: "r1", tipo: "receber", descricao: "Serviço", valor: 80, vencimento: "2026-12-10", status: "aberto", contraparte: "Cliente Inventado" }
  ];
  const custos = [custo({ id: "c9", competencia: "2026-12", descricao: "Terreno", valor: 40, status: "a_pagar", vencimento: "2026-12-28" }), custo({ id: "c8", descricao: "Do dono", pago_por: "dono", status: "a_pagar", vencimento: "2026-12-28" })];
  const x = F.proximos({ custos, custosFixos: [], contas, hoje: "2026-12-21", dias: 30 });
  assert.deepEqual(x.pagar.map(c => [c.descricao, c.valor, c.atrasado, c.origem, c.href]), [
    ["Seguro", 50, true, "empresa", "#/financeiro-p3/p1"],
    ["Terreno", 40, false, "usina", "#/financeiro/custos/2026-12/u1"],
    ["Contador", 70, false, "empresa", "#/financeiro-p3/p2"]
  ]);
  assert.deepEqual(x.receber, [{ descricao: "Serviço", valor: 80, vencimento: "2026-12-10", atrasado: true, origem: "empresa", usina_id: null, quem: "Cliente Inventado", href: "#/financeiro-p3/r1" }]);
  assert.equal(x.pagar[1].usina_id, "u1");
  assert.deepEqual(x.semData, { pagar: 5, receber: 0 });
  assert.equal(x.total.pagar, 160);
  assert.equal(x.total.pagarEmpresa, 120);
  assert.equal(x.total.pagarUsinas, 40);
  assert.equal(x.total.pagarAtrasado, 50);
});

test("próximos: o lado das usinas é igual ao da visão geral", () => {
  const dados = { custos: [custo({ status: "a_pagar", vencimento: "2027-01-19", competencia: "2027-01" }), custo({ id: "c7", status: "a_pagar", vencimento: "2027-01-20", competencia: "2027-01", descricao: "Fora" })], custosFixos: [fixo()] };
  const v = F.visao(dados.custos, "2026-12-21", 30, dados.custosFixos), x = F.proximos({ ...dados, contas: [], hoje: "2026-12-21", dias: 30 });
  assert.equal(x.total.pagarUsinas, v.aPagar + v.atrasado);
});

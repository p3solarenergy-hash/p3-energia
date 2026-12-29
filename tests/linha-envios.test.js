// Linha de envios e pagamentos: o que falta enviar/receber, por vencimento. Rodar: npm test
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../linha-envios.js");
const { base, regras } = require("./_base.js");

const HOJE = "2026-12-14";
const extra = mais => ({ regras: regras(), notas: [], envios: [], marcas: [], vistos: [], contatos: [], ...mais });
const achar = (r, passo, ref, chave) => r.itens.find(i => i.passo === passo && i.referencia === ref && (!chave || i.chave === chave));
const DELTA = "cli:c_delta|u1", NORTE = "cli:c_norte|u2+u4";

test("mesesAbertos vai de out/26 até o mês anterior ao de hoje", () => {
  assert.deepEqual(L.mesesAbertos("2026-12-14"), ["2026-10", "2026-11"]);
  assert.deepEqual(L.mesesAbertos("2027-01-02"), ["2026-10", "2026-11", "2026-12"]);
  assert.deepEqual(L.mesesAbertos("2026-10-20"), []);
});

test("os 4 passos da cobrança e o relatório de cada dono uma vez só", () => {
  const r = L.montarLinha(base(), extra(), HOJE);
  assert.ok(r.itens.length);
  for (const i of r.itens) {
    assert.ok(["envio_cliente", "emissao", "cliente_pagou", "repasse", "envio_dono"].includes(i.passo), i.passo);
    if (i.chave.startsWith("us:")) assert.equal(i.passo, "envio_dono");
  }
  const donos = r.itens.filter(i => i.passo === "envio_dono" && i.referencia === "2026-11").map(i => i.chave);
  // O dono das duas usinas do boleto recebe o texto no repasse: a terceira usina dele não repete o pedido.
  assert.deepEqual(donos, ["cli:c_tv|u_mauro"]);
});

test("o rótulo traz o período", () => {
  const i = achar(L.montarLinha(base(), extra(), HOJE), "envio_cliente", "2026-10", DELTA);
  assert.ok(i);
  assert.equal(i.referencia, "2026-10");
  assert.match(i.rotulo, /out\/26/);
  assert.equal(i.data, "2026-12-05");
});

test("mês com todos os itens feitos some da linha", () => {
  const sem = L.montarLinha(base(), extra(), HOJE);
  assert.ok(sem.itens.some(i => i.referencia === "2026-10"));
  const regs = regras(), db = base();
  // tudo feito em out/26: relatório, NFs, pagou e repasse
  const envios = [], marcas = [], notas = [];
  const cards = require("../fechamento-cards.js").montarCards(db, "2026-10", { regras: regs, notas: [], envios: [], marcas: [], hoje: HOJE });
  for (const c of cards.filter(x => x.tipo === "acompanhamento")) for (const d of c.dono_ids) envios.push({ tipo: "dono", dono_id: d, referencia: "2026-10" });
  for (const c of cards.filter(x => x.tipo === "cobranca")) {
    if (c.cliente_id) envios.push({ tipo: "cliente", cliente_id: c.cliente_id, referencia: "2026-10" });
    for (const d of c.dono_ids) envios.push({ tipo: "dono", dono_id: d, referencia: "2026-10" });
    for (const p of c.passos) if (p.manual) marcas.push({ chave: c.chave, competencia: "2026-10", passo: p.id, feito_em: "2026-11-20" });
    for (const r of c.regras) notas.push({ id: "n_" + r.id, regra_id: r.id, competencia: "2026-11", referencia: "2026-10", status: "emitida", repasse_status: "pago", numero: "10" });
    marcas.push({ chave: c.chave, competencia: "2026-10", passo: "boleto_nf", feito_em: "2026-11-05" });
  }
  const r = L.montarLinha(db, extra({ envios, marcas, notas }), HOJE);
  assert.ok(!r.itens.some(i => i.referencia === "2026-10"));
  assert.ok(r.itens.some(i => i.referencia === "2026-11"));
});

test("aviso do WhatsApp vira prova de origem whatsapp; sem ele, marcado", () => {
  const env = (obs) => ({ tipo: "cliente", cliente_id: "c_delta", referencia: "2026-10", enviado_em: "2026-12-04", obs });
  const a = achar(L.montarLinha(base(), extra({ envios: [env("visto no WhatsApp — João")] }), HOJE), "envio_cliente", "2026-10", DELTA);
  assert.equal(a.feito, true);
  assert.equal(a.prova.origem, "whatsapp");
  assert.equal(a.prova.quando, "2026-12-04");
  const b = achar(L.montarLinha(base(), extra({ envios: [env("")] }), HOJE), "envio_cliente", "2026-10", DELTA);
  assert.equal(b.prova.origem, "marcado");
  assert.equal(achar(L.montarLinha(base(), extra(), HOJE), "envio_cliente", "2026-10", DELTA).prova, null);
});

test("emissão feita traz prova da nota; pagou marcado traz a data", () => {
  const nota = { id: "n1", regra_id: "nr_norte", competencia: "2026-11", referencia: "2026-10", status: "emitida", numero: "123" };
  const marcas = [{ chave: NORTE, competencia: "2026-10", passo: "cliente_pagou", feito_em: "2026-11-24" }];
  const r = L.montarLinha(base(), extra({ notas: [nota], marcas }), HOJE);
  const em = achar(r, "emissao", "2026-10", NORTE);
  assert.equal(em.feito, true);
  assert.equal(em.prova.origem, "nota");
  assert.match(em.prova.texto, /123/);
  const pg = achar(r, "cliente_pagou", "2026-10", NORTE);
  assert.equal(pg.prova.origem, "marcado");
  assert.equal(pg.prova.quando, "2026-11-24");
});

test("sugestões: só pagamento/repasse novos, mais recentes primeiro", () => {
  const vistos = [
    { id: 1, tipo: "pagamento", situacao: "novo", em: "2026-12-01T10:00:00Z" },
    { id: 2, tipo: "pagamento", situacao: "descartado", em: "2026-12-02T10:00:00Z" },
    { id: 3, tipo: "repasse", situacao: "novo", em: "2026-12-06T10:00:00Z" },
    { id: 4, tipo: "relatorio", situacao: "novo", em: "2026-12-07T10:00:00Z" }
  ];
  assert.deepEqual(L.montarLinha(base(), extra({ vistos }), HOJE).sugestoes.map(v => v.id), [3, 1]);
});

test("grupos por prazo: atrasado, semana, próximos e feitos dos últimos 60 dias", () => {
  const r = L.montarLinha(base(), extra(), HOJE);
  const g = r.grupos;
  assert.ok(g.atrasado.every(i => !i.feito && i.data < HOJE));
  assert.ok(g.semana.every(i => !i.feito && i.data >= HOJE && i.data <= "2026-12-20"));
  assert.ok(g.proximos.every(i => !i.feito && (!i.data || i.data > "2026-12-20")));
  assert.ok(g.atrasado.includes(achar(r, "envio_cliente", "2026-10", DELTA))); // 05/12
  assert.ok(g.semana.length + g.proximos.length > 0);
  // casos fixos
  const nov = achar(r, "cliente_pagou", "2026-11", NORTE); // boleto: 30 do próprio mês
  assert.equal(nov.data, "2026-11-30");
  assert.ok(g.atrasado.includes(nov));
  const dez = achar(r, "cliente_pagou", "2026-12", NORTE);
  assert.equal(dez.data, "2026-12-30");
  assert.ok(g.proximos.includes(dez));
  const tv = achar(r, "cliente_pagou", "2026-11", "cli:c_tv|u_mauro"); // 05+10 = 15/12 -> semana
  assert.equal(tv.data, "2026-12-15");
  assert.ok(g.semana.includes(tv));
  // feitos: recente entra, antigo (> 60 dias) não
  const envios = [{ tipo: "cliente", cliente_id: "c_delta", referencia: "2026-10", enviado_em: "2026-12-04" },
    { tipo: "cliente", cliente_id: "c_norte", referencia: "2026-10", enviado_em: "2026-09-01" }];
  const r2 = L.montarLinha(base(), extra({ envios }), HOJE);
  assert.ok(r2.grupos.feitos.includes(achar(r2, "envio_cliente", "2026-10", DELTA)));
  assert.ok(!r2.grupos.feitos.includes(achar(r2, "envio_cliente", "2026-10", NORTE)));
  assert.ok(r2.itens.includes(achar(r2, "envio_cliente", "2026-10", NORTE)));
});

test("para quem: contato do cliente (ou do dono, no repasse)", () => {
  const contatos = [{ nome: "Marina Norte", cliente_id: "c_norte" }, { nome: "Tiago Moura", dono_id: "d_mik" }, { nome: "Helena Delta", cliente_id: "c_delta" }];
  const r = L.montarLinha(base(), extra({ contatos }), HOJE);
  assert.deepEqual(achar(r, "cliente_pagou", "2026-11", NORTE).para, ["Marina Norte"]);
  assert.deepEqual(achar(r, "envio_cliente", "2026-11", NORTE).para, ["Marina Norte"]);
  assert.deepEqual(achar(r, "repasse", "2026-11", DELTA).para, ["Tiago Moura"]);
  assert.deepEqual(achar(r, "envio_cliente", "2026-11", DELTA).para, ["Helena Delta"]);
});

test("itens ordenados por data", () => {
  const datas = L.montarLinha(base(), extra(), HOJE).itens.map(i => i.data || "9999");
  assert.deepEqual(datas, [...datas].sort());
});

test("repasse pago na nota traz a data de repasse_em", () => {
  const nota = { id: "n1", regra_id: "nr_norte", competencia: "2026-11", referencia: "2026-10", status: "emitida", repasse_status: "pago", repasse_em: "2026-11-20" };
  const envios = [{ tipo: "dono", dono_id: "d_sa", referencia: "2026-10" }];
  const i = achar(L.montarLinha(base(), extra({ notas: [nota], envios }), HOJE), "repasse", "2026-10", NORTE);
  assert.equal(i.feito, true);
  assert.equal(i.prova.origem, "nota");
  assert.equal(i.prova.quando, "2026-11-20");
});

test("avisos de NF/boleto entram como prova no mês da emissão (referência + atraso do cliente, fuso de Brasília)", () => {
  const vistos = [
    { id: "a", tipo: "nf", cliente_id: "c_delta", referencia: null, situacao: "novo", em: "2026-11-06T12:00:00Z" },
    { id: "b", tipo: "boleto", cliente_id: "c_delta", referencia: null, situacao: "novo", em: "2026-11-07T12:00:00Z" },
    { id: "c", tipo: "nf", cliente_id: "c_delta", referencia: null, situacao: "descartado", em: "2026-11-08T12:00:00Z" },
    { id: "d", tipo: "nf", cliente_id: "c_norte", referencia: null, situacao: "novo", em: "2026-11-06T12:00:00Z" },
    { id: "e", tipo: "nf", cliente_id: "c_delta", referencia: null, situacao: "novo", em: "2026-12-01T02:30:00Z" }, // 30/11 em Brasília
    { id: "f", tipo: "nf", cliente_id: "c_delta", referencia: null, situacao: "novo", em: "2026-12-01T03:00:00Z" }, // 01/12
    { id: "g", tipo: "documento", cliente_id: "c_delta", referencia: null, situacao: "novo", em: "2026-11-06T12:00:00Z" },
    { id: "h", tipo: "nf", dono_id: "d_mik", cliente_id: null, referencia: null, situacao: "novo", em: "2026-11-06T12:00:00Z" },
    { id: "i", tipo: "nf", cliente_id: "c_delta", referencia: null, situacao: "novo", em: "data ruim" }
  ];
  const r = L.montarLinha(base(), extra({ vistos }), HOJE);
  // Este cliente é cobrado 2 meses depois: a nota mandada em dez é a do mês de out.
  assert.deepEqual(achar(r, "emissao", "2026-10", DELTA).vistos.map(v => v.id), ["f"]);
  assert.deepEqual(achar(r, "emissao", "2026-11", DELTA).vistos, []);
  assert.deepEqual(achar(r, "emissao", "2026-11", NORTE).vistos.map(v => v.id), ["d"]); // boleto sem NF: no próprio mês
  assert.deepEqual(achar(r, "cliente_pagou", "2026-10", DELTA).vistos, []);
  assert.deepEqual(achar(r, "repasse", "2026-10", DELTA).vistos, []);
});

test("aviso de relatório entra como prova no envio ao cliente da mesma referência, mesmo marcado à mão", () => {
  const vistos = [
    { id: "r1", tipo: "relatorio", cliente_id: "c_delta", referencia: "2026-10", situacao: "novo", em: "2026-12-04T12:00:00Z" },
    { id: "r2", tipo: "relatorio", cliente_id: "c_delta", referencia: "2026-11", situacao: "novo", em: "2026-12-04T12:00:00Z" },
    { id: "r3", tipo: "relatorio", cliente_id: "c_norte", referencia: "2026-10", situacao: "novo", em: "2026-12-04T12:00:00Z" },
    { id: "r4", tipo: "nf", cliente_id: "c_delta", referencia: null, situacao: "novo", em: "2026-11-06T12:00:00Z" }
  ];
  const envios = [{ tipo: "cliente", cliente_id: "c_delta", referencia: "2026-10", enviado_em: "2026-12-03", obs: "" }];
  const r = L.montarLinha(base(), extra({ vistos, envios }), HOJE);
  const i = achar(r, "envio_cliente", "2026-10", DELTA);
  assert.equal(i.prova.origem, "marcado");
  assert.deepEqual(i.vistos.map(v => v.id), ["r1"]);
  assert.deepEqual(achar(r, "envio_cliente", "2026-11", DELTA).vistos.map(v => v.id), ["r2"]);
});

test("mesDoAviso usa Brasília e aguenta data ruim", () => {
  assert.equal(L.mesDoAviso("2026-12-01T02:30:00Z"), "2026-11");
  assert.equal(L.mesDoAviso("2026-12-01T03:00:00Z"), "2026-12");
  assert.equal(L.mesDoAviso("xx"), null);
  assert.equal(L.mesDoAviso(null), null);
});

test("NF lançada mas falta o boleto da NF: emissão fica com a data da regra e atrasada, dizendo o que falta", () => {
  const nota = { id: "np", regra_id: "nr_delta", competencia: "2026-11", referencia: "2026-10", status: "emitida", numero: "12", data_emissao: "2026-11-05" };
  const r = L.montarLinha(base(), extra({ notas: [nota] }), HOJE);
  const i = achar(r, "emissao", "2026-10", DELTA);
  assert.equal(i.feito, false);
  assert.equal(i.data, "2026-11-05");
  assert.equal(i.atrasado, true);
  assert.deepEqual(i.falta, ["Boleto da NF"]);
  assert.ok(r.grupos.atrasado.includes(i));
});

test("mês de hoje: entra só a cobrança do boleto sem NF, com o dia da regra neste mês", () => {
  const r = L.montarLinha(base(), extra(), HOJE), dez = r.itens.filter(i => i.referencia === "2026-12");
  assert.deepEqual([...new Set(dez.map(i => i.chave))], [NORTE]);
  assert.equal(achar(r, "emissao", "2026-12", NORTE).data, "2026-12-25");
  assert.ok(!dez.some(i => i.passo === "envio_cliente"));
});

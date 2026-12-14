// Linha de envios e pagamentos: o que falta enviar/receber, por vencimento. Rodar: npm test
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const L = require("../linha-envios.js");
const { base, regras } = require("./_base.js");

const HOJE = "2026-12-14";
const extra = mais => ({ regras: regras(), notas: [], envios: [], marcas: [], vistos: [], contatos: [], ...mais });
const achar = (r, passo, ref, chave) => r.itens.find(i => i.passo === passo && i.referencia === ref && (!chave || i.chave === chave));
const PRISMA = "cli:c_prisma|u1", NORTON = "cli:c_norton|u2+u4";

test("mesesAbertos vai de out/26 até o mês anterior ao de hoje", () => {
  assert.deepEqual(L.mesesAbertos("2026-12-14"), ["2026-10", "2026-11"]);
  assert.deepEqual(L.mesesAbertos("2027-01-02"), ["2026-10", "2026-11", "2026-12"]);
  assert.deepEqual(L.mesesAbertos("2026-10-20"), []);
});

test("só os 4 passos da tela e só cards de cobrança", () => {
  const r = L.montarLinha(base(), extra(), HOJE);
  assert.ok(r.itens.length);
  for (const i of r.itens) {
    assert.ok(["envio_cliente", "emissao", "cliente_pagou", "repasse"].includes(i.passo), i.passo);
    assert.ok(!i.chave.startsWith("us:"), i.chave);
  }
});

test("o rótulo traz o período", () => {
  const i = achar(L.montarLinha(base(), extra(), HOJE), "envio_cliente", "2026-10", PRISMA);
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
  const env = (obs) => ({ tipo: "cliente", cliente_id: "c_prisma", referencia: "2026-10", enviado_em: "2026-12-04", obs });
  const a = achar(L.montarLinha(base(), extra({ envios: [env("visto no WhatsApp — João")] }), HOJE), "envio_cliente", "2026-10", PRISMA);
  assert.equal(a.feito, true);
  assert.equal(a.prova.origem, "whatsapp");
  assert.equal(a.prova.quando, "2026-12-04");
  const b = achar(L.montarLinha(base(), extra({ envios: [env("")] }), HOJE), "envio_cliente", "2026-10", PRISMA);
  assert.equal(b.prova.origem, "marcado");
  assert.equal(achar(L.montarLinha(base(), extra(), HOJE), "envio_cliente", "2026-10", PRISMA).prova, null);
});

test("emissão feita traz prova da nota; pagou marcado traz a data", () => {
  const nota = { id: "n1", regra_id: "nr_norton", competencia: "2026-11", referencia: "2026-10", status: "emitida", numero: "123" };
  const marcas = [{ chave: NORTON, competencia: "2026-10", passo: "cliente_pagou", feito_em: "2026-11-24" }];
  const r = L.montarLinha(base(), extra({ notas: [nota], marcas }), HOJE);
  const em = achar(r, "emissao", "2026-10", NORTON);
  assert.equal(em.feito, true);
  assert.equal(em.prova.origem, "nota");
  assert.match(em.prova.texto, /123/);
  const pg = achar(r, "cliente_pagou", "2026-10", NORTON);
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
  assert.ok(g.atrasado.includes(achar(r, "envio_cliente", "2026-10", PRISMA))); // 05/12
  assert.ok(g.semana.length + g.proximos.length > 0);
  // casos fixos
  const nov = achar(r, "cliente_pagou", "2026-11", NORTON); // 25/12
  assert.equal(nov.data, "2026-12-25");
  assert.ok(g.proximos.includes(nov));
  const tv = achar(r, "cliente_pagou", "2026-11", "cli:c_tv|u_miro"); // 05+10 = 15/12 -> semana
  assert.equal(tv.data, "2026-12-15");
  assert.ok(g.semana.includes(tv));
  // feitos: recente entra, antigo (> 60 dias) não
  const envios = [{ tipo: "cliente", cliente_id: "c_prisma", referencia: "2026-10", enviado_em: "2026-12-04" },
    { tipo: "cliente", cliente_id: "c_norton", referencia: "2026-10", enviado_em: "2026-09-01" }];
  const r2 = L.montarLinha(base(), extra({ envios }), HOJE);
  assert.ok(r2.grupos.feitos.includes(achar(r2, "envio_cliente", "2026-10", PRISMA)));
  assert.ok(!r2.grupos.feitos.includes(achar(r2, "envio_cliente", "2026-10", NORTON)));
  assert.ok(r2.itens.includes(achar(r2, "envio_cliente", "2026-10", NORTON)));
});

test("para quem: contato do cliente (ou do dono, no repasse)", () => {
  const contatos = [{ nome: "Mariana Dequech", cliente_id: "c_norton" }, { nome: "Thiago Miksza", dono_id: "d_mik" }, { nome: "Elaine Prisma", cliente_id: "c_prisma" }];
  const r = L.montarLinha(base(), extra({ contatos }), HOJE);
  assert.deepEqual(achar(r, "cliente_pagou", "2026-11", NORTON).para, ["Mariana Dequech"]);
  assert.deepEqual(achar(r, "envio_cliente", "2026-11", NORTON).para, ["Mariana Dequech"]);
  assert.deepEqual(achar(r, "repasse", "2026-11", PRISMA).para, ["Thiago Miksza"]);
  assert.deepEqual(achar(r, "envio_cliente", "2026-11", PRISMA).para, ["Elaine Prisma"]);
});

test("itens ordenados por data", () => {
  const datas = L.montarLinha(base(), extra(), HOJE).itens.map(i => i.data || "9999");
  assert.deepEqual(datas, [...datas].sort());
});

test("repasse pago na nota traz a data de repasse_em", () => {
  const nota = { id: "n1", regra_id: "nr_norton", competencia: "2026-11", referencia: "2026-10", status: "emitida", repasse_status: "pago", repasse_em: "2026-11-20" };
  const envios = [{ tipo: "dono", dono_id: "d_ots", referencia: "2026-10" }];
  const i = achar(L.montarLinha(base(), extra({ notas: [nota], envios }), HOJE), "repasse", "2026-10", NORTON);
  assert.equal(i.feito, true);
  assert.equal(i.prova.origem, "nota");
  assert.equal(i.prova.quando, "2026-11-20");
});

test("NF lançada mas falta o boleto da NF: emissão fica com a data da regra e atrasada, dizendo o que falta", () => {
  const nota = { id: "np", regra_id: "nr_prisma", competencia: "2026-11", referencia: "2026-10", status: "emitida", numero: "12", data_emissao: "2026-11-05" };
  const r = L.montarLinha(base(), extra({ notas: [nota] }), HOJE);
  const i = achar(r, "emissao", "2026-10", PRISMA);
  assert.equal(i.feito, false);
  assert.equal(i.data, "2026-11-05");
  assert.equal(i.atrasado, true);
  assert.deepEqual(i.falta, ["Boleto da NF"]);
  assert.ok(r.grupos.atrasado.includes(i));
});

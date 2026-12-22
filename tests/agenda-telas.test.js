const test = require("node:test");
const assert = require("node:assert/strict");
const T = require("../agenda-telas");

// Instante fixo em Brasília (conta explícita, sem depender do fuso da máquina).
const em = (dia, hora) => Date.parse(`${dia}T${hora}:00-03:00`);
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const AGORA = em("2026-12-14", "10:40");
const ctx = extra => Object.assign({ visao: "hoje", dia: "2026-12-14", agoraMs: AGORA, quem: "todos", esc, aoVivo: "ligado", novos: new Set() }, extra);
const it = c => Object.assign({ fonte: "tarefa", dia: "2026-12-14", ateDia: null, hora: null, duracao: null, quem: null, tipo: "compromisso", feito: false, link: { rota: "tarefas", id: "x" } }, c);
const conta = (html, re) => (html.match(re) || []).length;

test("hoje: prazo atrasado ganha ag-atrasado", () => {
  const html = T.hoje([it({ id: "tarefa:1", titulo: "Visita Copel", hora: "09:30", tipo: "prazo", quem: "Rafael" })], ctx());
  assert.match(html, /ag-atrasado/);
});

test("hoje: duas faixas com os dois, uma com filtro numa pessoa", () => {
  const itens = [it({ id: "tarefa:1", titulo: "A", hora: "14:00", quem: "Eduardo" })];
  assert.equal(conta(T.hoje(itens, ctx()), /class="ag-faixa"/g), 2);
  assert.equal(conta(T.hoje(itens, ctx({ quem: "Eduardo" })), /class="ag-faixa"/g), 1);
});

test("hoje: item de os dois tem ag-ambos e aparece nas duas faixas", () => {
  const html = T.hoje([it({ id: "whatsapp:9", fonte: "whatsapp", titulo: "Reunião", hora: "15:00", link: { rota: "cerebro", grupo: "g" } })], ctx());
  assert.equal(conta(html, /class="ag-item [^"]*ag-ambos[^"]*" data-ag-item="whatsapp:9"/g), 2);
});

test("hoje: conflito escrito no painel, só da pessoa do filtro", () => {
  const itens = [
    it({ id: "tarefa:1", titulo: "Astrosol", hora: "09:00", quem: "Eduardo", dia: "2026-12-16" }),
    it({ id: "google:b:2026-12-16:09:00", fonte: "google", titulo: "Banco", hora: "09:00", quem: null, dia: "2026-12-16", link: null }),
    it({ id: "tarefa:3", titulo: "Copel", hora: "09:30", quem: "Rafael", dia: "2026-12-16" }),
  ];
  const html = T.hoje(itens, ctx({ dia: "2026-12-16" }));
  assert.match(html, /Edu em 2 lugares às 9h/);
  assert.match(html, /Rafa em 2 lugares às 9h/);
  const so = T.hoje(itens, ctx({ dia: "2026-12-16", quem: "Eduardo" }));
  assert.match(so, /Edu em 2 lugares às 9h/);
  assert.doesNotMatch(so, /Rafa em 2 lugares/);
});

test("hoje: linha do agora só no dia de hoje", () => {
  const itens = [it({ id: "tarefa:1", titulo: "A", hora: "14:00" })];
  assert.match(T.hoje(itens, ctx()), /ag-agora-linha/);
  assert.doesNotMatch(T.hoje(itens, ctx({ dia: "2026-12-15" })), /ag-agora-linha/);
});

test("hoje: acontecendo tem barra de progresso, novo desliza, whatsapp tem ações", () => {
  const html = T.hoje([it({ id: "whatsapp:7", fonte: "whatsapp", titulo: "Vistoria", hora: "10:30", duracao: 60, quem: "Eduardo", link: { rota: "cerebro", grupo: "g" } })],
    ctx({ novos: new Set(["whatsapp:7"]) }));
  assert.match(html, /ag-acontecendo/);
  assert.match(html, /ag-barra"><i style="width:17%"/); // 10 de 60 min
  assert.match(html, /ag-novo/);
  for (const a of ["data-ag-feito", "data-ag-remover", "data-ag-conversa"]) assert.match(html, new RegExp(`${a}="whatsapp:7"`));
});

test("hoje: ações do whatsapp ficam na linha de Próximas (visível no celular)", () => {
  const html = T.hoje([it({ id: "whatsapp:8", fonte: "whatsapp", titulo: "Ligar Saulo", hora: "15:30", quem: "Eduardo", link: { rota: "cerebro", grupo: "g" } })], ctx());
  const linha = html.match(/<div class="ag-li" data-ag-item="whatsapp:8" role="button" tabindex="0">.*?<\/div>/);
  assert.ok(linha, "linha de Próximas");
  for (const a of ["data-ag-feito", "data-ag-remover", "data-ag-conversa"]) assert.match(linha[0], new RegExp(`<button type="button" class="ag-acao" ${a}="whatsapp:8"`));
});

test("hoje: google sem link não é clicável; ações só no whatsapp", () => {
  const html = T.hoje([
    it({ id: "google:u:2026-12-14:15:00", fonte: "google", titulo: "Call", hora: "15:00", link: null }),
    it({ id: "ficha:f:0", fonte: "ficha", titulo: "Férias", link: { rota: "cerebro" } }),
  ], ctx());
  assert.doesNotMatch(html, /data-ag-item="google:/);
  assert.doesNotMatch(html, /data-ag-feito/);
});

test("hoje: google ganha data-ag-info (balão com local e descrição), sem data-ag-item", () => {
  const html = T.hoje([it({ id: "google:u:2026-12-14:15:00", fonte: "google", titulo: "Call", hora: "15:00", link: null })], ctx());
  assert.match(html, /data-ag-info="google:u:2026-12-14:15:00"/);
  assert.doesNotMatch(html, /data-ag-item="google:/);
});

test("hoje: janela de horas amplia com item fora de 07h–20h", () => {
  const html = T.hoje([it({ id: "tarefa:1", titulo: "Cedo", hora: "05:30", quem: "Eduardo" })], ctx());
  assert.match(html, />05h</);
  assert.doesNotMatch(T.hoje([], ctx()), />05h</);
});

test("semana: 7 cartões de segunda a domingo e a marca E", () => {
  const html = T.semana([it({ id: "tarefa:1", titulo: "Carport", hora: "13:00", quem: "Eduardo", dia: "2026-12-17" })], ctx({ visao: "semana", dia: "2026-12-17" }));
  assert.equal(conta(html, /class="ag-diacard[ "]/g), 7);
  assert.match(html, /<span class="ag-marca">E<\/span>/);
  assert.match(html, /Seg 14/); assert.match(html, /Dom 20/);
  assert.equal(conta(html, /ag-hojecard/g), 1);
});

test("semana: item de os dois não tem marca; conflito avisado", () => {
  const html = T.semana([
    it({ id: "tarefa:1", titulo: "A", hora: "09:00", quem: null }),
    it({ id: "tarefa:2", titulo: "B", hora: "09:00", quem: "Eduardo" }),
  ], ctx({ visao: "semana" }));
  assert.equal(conta(html, /class="ag-marca"/g), 1);
  assert.match(html, /Edu em 2 lugares às 9h/);
});

test("mes: dezembro/2026 tem 31 dias clicáveis e mostra os marcos", () => {
  const html = T.mes([
    it({ id: "fechamento:p:2026-12-05", fonte: "fechamento", titulo: "Fechamento Prisma: relatório", dia: "2026-12-05", tipo: "prazo", link: { rota: "fechar" } }),
    it({ id: "tarefa:1", titulo: "Visita", dia: "2026-12-08", hora: "10:00" }),
  ], ctx({ visao: "mes" }));
  assert.equal(conta(html, /data-ag-dia="/g), 31);
  assert.match(html, /data-ag-dia="2026-12-01"/); assert.match(html, /data-ag-dia="2026-12-31"/);
  assert.match(html, /Fechamento Prisma/);
  assert.match(html, /ag-calor-1/);
});

test("todo título passa por esc", () => {
  const itens = [
    it({ id: "tarefa:1", titulo: "<b>x</b>", hora: "11:00", quem: "Eduardo" }),
    it({ id: "tarefa:2", titulo: "<b>y</b>", tipo: "prazo", dia: "2026-12-13" }),
    it({ id: "parcela:3", fonte: "parcela", titulo: "<b>z</b>", tipo: "prazo", link: { rota: "financeiro-p3", id: "3" } }),
  ];
  for (const html of [T.hoje(itens, ctx()), T.semana(itens, ctx({ visao: "semana" })), T.mes(itens, ctx({ visao: "mes" }))]) {
    assert.doesNotMatch(html, /<b>[xyz]<\/b>/);
    assert.match(html, /&lt;b&gt;/);
  }
});

test("hoje: Precisa de atenção mostra até 8 atrasados e um +N", () => {
  const itens = Array.from({ length: 10 }, (_, k) => it({ id: `tarefa:${k}`, titulo: `Atrasada ${k}`, dia: `2026-12-0${k}`.replace("-00", "-10"), tipo: "prazo" }));
  const html = T.hoje(itens, ctx());
  assert.equal(conta(html, /class="ag-li ag-li-atrasado"/g), 9);
  assert.match(html, /\+2 atrasados/); assert.match(html, /data-ag-tudo="1"/);
  const tudo = T.hoje(itens, ctx({ tudo: true }));
  assert.equal(conta(tudo, /venceu \d\d\/12/g), 10); assert.match(tudo, /mostrar menos/); assert.doesNotMatch(tudo, /ver todos/);
  assert.match(T.hoje(itens.slice(0, 9), ctx()), /\+1 atrasado · ver todos</);
});

test("topo: visões, filtro, setas, hoje, legenda e selo", () => {
  const html = T.topo(ctx({ visao: "semana", quem: "Rafael" }));
  for (const v of ["hoje", "semana", "mes"]) assert.match(html, new RegExp(`data-ag-visao="${v}"`));
  assert.match(html, /class="ag-pill on" data-ag-visao="semana"/);
  assert.match(html, /class="ag-pill on" data-ag-quem="Rafael">Rafa</);
  assert.match(html, /data-ag-andar="-1"/); assert.match(html, /data-ag-andar="1"/);
  assert.match(html, /data-ag-hoje/);
  assert.match(html, /14 a 20\/12/);
  assert.match(html, /ao vivo ●/);
  assert.match(T.topo(ctx({ aoVivo: "caido" })), /reconectando…/);
});

test("tarefa: concluir e editar direto na agenda (hoje e semana); feita vira reabrir", () => {
  const aberta = it({ id: "tarefa:5", titulo: "Ligar Copel", dia: "2026-12-15" });
  const feita = it({ id: "tarefa:6", titulo: "Mandar NF", dia: "2026-12-15", feito: true });
  for (const html of [T.hoje([aberta, feita], ctx({ dia: "2026-12-15" })), T.semana([aberta, feita], ctx({ visao: "semana" }))]) {
    assert.match(html, /data-ag-concluir="tarefa:5"/);
    assert.match(html, /data-ag-editar="tarefa:5"/);
    assert.match(html, /data-ag-reabrir="tarefa:6"/);
    assert.doesNotMatch(html, /data-ag-concluir="tarefa:6"/);
  }
});

test("semana: cada dia tem + para tarefa nova naquele dia; topo tem + Tarefa", () => {
  const html = T.semana([], ctx({ visao: "semana" }));
  assert.equal(conta(html, /data-ag-nova="2026-12-\d\d"/g), 7);
  assert.match(T.topo(ctx()), /data-ag-nova="2026-12-14"/);
});

test("itens da agenda aceitam teclado nas três visões", () => {
  const i = it({ id: "obra:1", fonte: "obra", titulo: "Obra", hora: "14:00", quem: "Eduardo", link: { rota: "obras", id: "1" } });
  const g = it({ id: "google:u:2026-12-14:15:00", fonte: "google", titulo: "Call", hora: "15:00", quem: "Eduardo", link: null });
  const dia = T.hoje([i, g], ctx()), sem = T.semana([i, g], ctx({ visao: "semana" }));
  for (const h of [dia, sem]) { assert.match(h, /data-ag-item="obra:1" role="button" tabindex="0"/); assert.match(h, /data-ag-info="google:u:2026-12-14:15:00" role="button" tabindex="0"/); }
  assert.equal(conta(sem, /<h5 data-ag-dia="2026-12-\d\d" role="button" tabindex="0"/g), 7);
  assert.match(T.mes([i], ctx({ visao: "mes" })), /data-ag-dia="2026-12-14" role="button" tabindex="0"/);
});

test("topo: a visão chama Dia e o botão de voltar chama Hoje", () => {
  const html = T.topo(ctx());
  assert.match(html, /data-ag-visao="hoje">Dia</); assert.match(html, /data-ag-hoje>Hoje</);
  assert.equal(conta(html, />Hoje</g), 1);
});

test("dia: o que começou ontem às 22h e vai até 1h aparece em Acontecendo agora depois da meia-noite", () => {
  const html = T.hoje([it({ id: "google:u:2026-12-13:22:00", fonte: "google", titulo: "Plantão", dia: "2026-12-13", hora: "22:00", duracao: 180, link: null })], ctx({ agoraMs: em("2026-12-14", "00:30") }));
  assert.match(html, /22:00–01:00/);
});

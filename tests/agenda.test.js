const test = require("node:test");
const assert = require("node:assert/strict");
const A = require("../agenda");

// Instante fixo em Brasília (conta explícita, sem depender do fuso da máquina).
const em = (dia, hora) => Date.parse(`${dia}T${hora}:00-03:00`);
const so = (fontes, fonte) => A.montar(fontes).filter(i => i.fonte === fonte);

test("tarefa: prazo, compromisso, feito, quem e link", () => {
  const [a, b] = A.montar({ tarefas: [
    { id: "t1", titulo: "Ligar Copel", prazo: "2026-12-15", hora: null, duracao: null, responsavel: "Eduardo", status: "aberta", tipo: "tarefa" },
    { id: "t2", titulo: "Visita usina", prazo: "2026-12-16T00:00:00+00:00", hora: "14:00", duracao: 90, responsavel: "Rafael", status: "concluida", tipo: "evento" },
  ] });
  assert.deepEqual(a, { id: "tarefa:t1", fonte: "tarefa", titulo: "Ligar Copel", dia: "2026-12-15", ateDia: null, hora: null, duracao: null, quem: "Eduardo", tipo: "prazo", feito: false, link: { rota: "tarefas", id: "t1" } });
  assert.equal(b.tipo, "compromisso"); assert.equal(b.feito, true); assert.equal(b.dia, "2026-12-16");
  assert.equal(b.hora, "14:00"); assert.equal(b.duracao, 90); assert.equal(b.quem, "Rafael");
});

test("evento do WhatsApp: compromisso, removido some, link do grupo", () => {
  const r = A.montar({ eventos: [
    { id: "e1", titulo: "Reunião Prisma", dia: "2026-12-15", hora: "09:00", duracao_min: 30, responsavel: null, status: "aberto", grupo_jid: "g1@g.us" },
    { id: "e2", titulo: "Cancelado", dia: "2026-12-15", hora: "10:00", duracao_min: null, responsavel: "Eduardo", status: "removido", grupo_jid: "g1@g.us" },
    { id: "e3", titulo: "Feito", dia: "2026-12-15", hora: "11:00", duracao_min: null, responsavel: "Eduardo", status: "feito", grupo_jid: "g2@g.us" },
  ] });
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { id: "whatsapp:e1", fonte: "whatsapp", titulo: "Reunião Prisma", dia: "2026-12-15", ateDia: null, hora: "09:00", duracao: 30, quem: null, tipo: "compromisso", feito: false, link: { rota: "cerebro", partes: ["grupo", "g1@g.us"] } });
  assert.equal(r[1].feito, true);
});

test("contas: parcela, receber e pagar, com valor em reais", () => {
  const r = A.montar({ contas: [
    { id: "c1", descricao: "Serviço Norton", valor: 4200, vencimento: "2026-12-20", status: "aberto", tipo: "receber", grupo: "gr1", parcela: 2 },
    { id: "c2", descricao: "Cliente X", valor: 1500.5, vencimento: "2026-12-21", status: "pago", tipo: "receber", grupo: null, parcela: null },
    { id: "c3", descricao: "Aluguel", valor: 980, vencimento: "2026-12-22", status: "aberto", tipo: "pagar", grupo: null, parcela: null },
    { id: "c4", descricao: "Sem tipo", valor: 10, vencimento: "2026-12-22", status: "aberto", tipo: null },
    { id: "c5", descricao: "Sem data", valor: 10, vencimento: null, status: "aberto", tipo: "pagar" },
  ] });
  assert.equal(r.length, 4);
  assert.deepEqual(r[0], { id: "parcela:c1", fonte: "parcela", titulo: "Parcela 2 · Serviço Norton R$ 4.200", dia: "2026-12-20", ateDia: null, hora: null, duracao: null, quem: null, tipo: "prazo", feito: false, link: { rota: "financeiro-p3", id: "c1" } });
  assert.equal(r[1].fonte, "financeiro"); assert.equal(r[1].titulo, "Receber: Cliente X R$ 1.500,50"); assert.equal(r[1].feito, true);
  assert.equal(r[2].titulo, "Pagar: Aluguel R$ 980"); assert.equal(r[2].id, "financeiro:c3");
  assert.equal(r[3].titulo, "Pagar: Sem tipo R$ 10");
});

test("custo com o nome da usina", () => {
  const [c] = A.montar({ custos: [{ id: "k1", descricao: "Limpeza", valor: 350, competencia: "2026-11", vencimento: "2026-12-18", status: "a_pagar", usina_id: "u1" }], usinas: [{ id: "u1", nome: "Rodney" }] });
  assert.deepEqual(c, { id: "custo:k1", fonte: "custo", titulo: "Limpeza · Rodney R$ 350", dia: "2026-12-18", ateDia: null, hora: null, duracao: null, quem: null, tipo: "prazo", feito: false, link: { rota: "financeiro", partes: ["custos", "2026-11", "u1"] } });
  assert.equal(A.montar({ custos: [{ id: "k2", descricao: "X", valor: 1, vencimento: "2026-12-18", status: "pago", usina_id: "u1" }] })[0].feito, true);
});

test("obra, laudo e ficha", () => {
  const [o] = so({ obras: [{ id: "o1", nome: "Usina Sul", data_inicio: "2026-12-10", data_fim: "2026-12-20", status: "andamento" }] }, "obra");
  assert.deepEqual(o, { id: "obra:o1", fonte: "obra", titulo: "Obra Usina Sul", dia: "2026-12-10", ateDia: "2026-12-20", hora: null, duracao: null, quem: null, tipo: "compromisso", feito: false, link: { rota: "obras", id: "o1" } });
  const [l] = so({ laudos: [{ id: "l1", numero: "123", cliente: "Prisma", data: "2026-12-17", status: "entregue" }] }, "laudo");
  assert.equal(l.titulo, "Laudo 123 · Prisma"); assert.equal(l.feito, true); assert.deepEqual(l.link, { rota: "laudos", id: "l1" });
  const f = so({ fichas: [
    { id: "f1", periodo: { inicio: "2026-12-15", fim: "2026-12-17", texto: "Férias do Rafael" } },
    { id: "f2", periodo: [{ inicio: "2026-12-20", fim: null, texto: "Viagem" }, { inicio: null, texto: "sem data" }] },
    { id: "f3", periodo: null },
  ] }, "ficha");
  assert.equal(f.length, 2);
  assert.deepEqual(f[0], { id: "ficha:f1:0", fonte: "ficha", titulo: "Férias do Rafael", dia: "2026-12-15", ateDia: "2026-12-17", hora: null, duracao: null, quem: null, tipo: "compromisso", feito: false, link: { rota: "cerebro", partes: ["ficha", "f1"] } });
  assert.equal(f[1].id, "ficha:f2:0"); assert.equal(f[1].ateDia, null);
});

const oc = o => Object.assign({ agenda: "Trabalho", agendaId: "a1", cor: "#00f", dono: "Eduardo", uid: "u1", titulo: "Call", dia: "2026-12-15", hora: "10:00", horaFim: "10:45", ateDia: null, local: "", descricao: "" }, o);

test("google: duração pelo fim, quem pelo dono, sem link", () => {
  const [g] = A.montar({ google: [oc({})] });
  assert.deepEqual(g, { id: "google:u1:2026-12-15:10:00", fonte: "google", titulo: "Call", dia: "2026-12-15", ateDia: null, hora: "10:00", duracao: 45, quem: "Eduardo", tipo: "compromisso", feito: false, link: null });
  assert.equal(A.montar({ google: [oc({ horaFim: null })] })[0].duracao, 60);
});

test("google: evento criado pela P3 some", () => {
  const r = A.montar({ google: [oc({ descricao: "Algo\nPlataforma P3 Energy" }), oc({ uid: "u2", descricao: "Tarefa do sistema P3 Energy" }), oc({ uid: "u3" })] });
  assert.deepEqual(r.map(i => i.id), ["google:u3:2026-12-15:10:00"]);
});

test("google: o mesmo uid nas agendas do Eduardo e do Rafael vira 1 item de 'os dois'", () => {
  const r = A.montar({ google: [oc({ dono: "Eduardo" }), oc({ agendaId: "a2", dono: "Rafael" })] });
  assert.equal(r.length, 1); assert.equal(r[0].quem, null);
  const s = A.montar({ google: [oc({ dono: "Rafael" }), oc({ agendaId: "a2", dono: "Rafael" })] });
  assert.equal(s.length, 1); assert.equal(s[0].quem, "Rafael");
});

test("fechamento: passos do mesmo card no mesmo dia viram um item; card repetido por competência não duplica", () => {
  const card = { chave: "cli:prisma", comp: "2026-11", titulo: "Prisma", passos: [
    { id: "faturas", rotulo: "Faturas Copel do mês", feito: true, prazo: null },
    { id: "emissao", rotulo: "NF / boleto emitido", feito: true, prazo: "2026-12-05" },
    { id: "envio_cliente", rotulo: "Relatório e texto ao cliente", feito: false, prazo: "2026-12-05" },
    { id: "repasse", rotulo: "Repasse ao dono e texto", feito: false, prazo: "2026-12-10" },
  ] };
  const r = A.montar({ fechamento: [card, { chave: "cli:prisma", titulo: "Prisma", passos: [{ id: "repasse", rotulo: "Repasse ao dono e texto", feito: false, prazo: "2026-12-10" }] }] });
  assert.equal(r.length, 2);
  assert.deepEqual(r[0], { id: "fechamento:cli:prisma:2026-12-05", fonte: "fechamento", titulo: "Fechamento Prisma: NF / boleto emitido + Relatório e texto ao cliente", dia: "2026-12-05", ateDia: null, hora: null, duracao: null, quem: null, tipo: "prazo", feito: false, link: { rota: "fechar", partes: ["2026-11", "cli:prisma"] } });
  assert.equal(r[1].titulo, "Fechamento Prisma: Repasse ao dono e texto");
  const feito = A.montar({ fechamento: [{ chave: "c", titulo: "X", passos: [{ id: "a", rotulo: "A", feito: true, prazo: "2026-12-05" }, { id: "b", rotulo: "B", feito: true, prazo: "2026-12-05" }] }] });
  assert.equal(feito[0].feito, true);
});

test("fontes ausentes contam como vazias", () => {
  assert.deepEqual(A.montar({}), []);
  assert.deepEqual(A.montar(), []);
});

test("hojeBrasilia: virada da meia-noite em Brasília", () => {
  assert.equal(A.hojeBrasilia(Date.parse("2026-12-15T02:30:00Z")), "2026-12-14");
  assert.equal(A.hojeBrasilia(Date.parse("2026-12-15T03:00:00Z")), "2026-12-15");
});

test("estado: tarefa vencida ontem fica atrasada; concluída fica feita", () => {
  const ag = em("2026-12-15", "08:00");
  const [a, b] = A.montar({ tarefas: [
    { id: "t1", titulo: "A", prazo: "2026-12-14", status: "aberta", tipo: "tarefa" },
    { id: "t2", titulo: "B", prazo: "2026-12-14", status: "concluida", tipo: "tarefa" },
  ] });
  assert.equal(A.estado(a, ag), "atrasado");
  assert.equal(A.estado(b, ag), "feito");
  const [hoje] = A.montar({ tarefas: [{ id: "t3", titulo: "C", prazo: "2026-12-15", status: "aberta" }] });
  assert.equal(A.estado(hoje, em("2026-12-15", "23:59")), "proximo");
  assert.equal(A.estado(hoje, Date.parse("2026-12-16T03:00:00Z")), "atrasado");
});

test("estado: compromisso do WhatsApp das 9h, às 11h, passou (não atrasou)", () => {
  const [e] = A.montar({ eventos: [{ id: "e1", titulo: "R", dia: "2026-12-15", hora: "09:00", duracao_min: null, status: "aberto" }] });
  assert.equal(A.estado(e, em("2026-12-15", "11:00")), "passou");
});

test("estado: acontecendo, em breve e próximo às 10:30", () => {
  const ag = em("2026-12-15", "10:30");
  const ev = (id, hora, d) => ({ id, titulo: id, dia: "2026-12-15", hora, duracao_min: d, status: "aberto" });
  const [a, b, c] = A.montar({ eventos: [ev("a", "10:00", 60), ev("b", "11:15", null), ev("c", "14:00", null)] });
  assert.equal(A.estado(a, ag), "acontecendo");
  assert.equal(A.estado(b, ag), "em_breve");
  assert.equal(A.estado(c, ag), "proximo");
});

test("estado: compromisso de dia inteiro passa depois do fim de ateDia", () => {
  const [o] = A.montar({ obras: [{ id: "o1", nome: "X", data_inicio: "2026-12-10", data_fim: "2026-12-20", status: "andamento" }] });
  assert.equal(A.estado(o, em("2026-12-20", "23:00")), "proximo");
  assert.equal(A.estado(o, em("2026-12-21", "00:01")), "passou");
});

test("doDia: obra de 10 a 20 aparece no dia 15; dia inteiro antes, depois por hora", () => {
  const itens = A.montar({
    obras: [{ id: "o1", nome: "X", data_inicio: "2026-12-10", data_fim: "2026-12-20" }],
    eventos: [{ id: "e2", titulo: "Tarde", dia: "2026-12-15", hora: "14:00" }, { id: "e1", titulo: "Manhã", dia: "2026-12-15", hora: "09:00" }],
    tarefas: [{ id: "t1", titulo: "Outro dia", prazo: "2026-12-16" }],
  });
  assert.deepEqual(A.doDia(itens, "2026-12-15").map(i => i.titulo), ["Obra X", "Manhã", "Tarde"]);
  assert.deepEqual(A.doDia(itens, "2026-12-21").map(i => i.titulo), []);
});

test("filtrar: item de 'os dois' aparece para o Rafael", () => {
  const itens = A.montar({ eventos: [
    { id: "a", titulo: "Dos dois", dia: "2026-12-15", hora: "09:00", responsavel: null },
    { id: "b", titulo: "Do Eduardo", dia: "2026-12-15", hora: "10:00", responsavel: "Eduardo" },
    { id: "c", titulo: "Do Rafael", dia: "2026-12-15", hora: "11:00", responsavel: "Rafael" },
  ] });
  assert.deepEqual(A.filtrar(itens, "Rafael").map(i => i.titulo), ["Dos dois", "Do Rafael"]);
  assert.equal(A.filtrar(itens, "todos").length, 3);
});

test("conflitos: 09:00 e 09:30 do Eduardo se cruzam; o do Rafael não entra", () => {
  const itens = A.montar({ eventos: [
    { id: "a", titulo: "Reunião A", dia: "2026-12-15", hora: "09:00", duracao_min: 60, responsavel: "Eduardo" },
    { id: "b", titulo: "Reunião B", dia: "2026-12-15", hora: "09:30", duracao_min: 60, responsavel: "Eduardo" },
    { id: "c", titulo: "Do Rafael", dia: "2026-12-15", hora: "09:00", duracao_min: 60, responsavel: "Rafael" },
    { id: "d", titulo: "Depois", dia: "2026-12-15", hora: "10:30", duracao_min: 30, responsavel: "Eduardo" },
    { id: "e", titulo: "Já feito", dia: "2026-12-15", hora: "09:15", duracao_min: 30, responsavel: "Eduardo", status: "feito" },
  ] });
  assert.deepEqual(A.conflitos(itens, "2026-12-15"), [{ quem: "Eduardo", hora: "09:00", titulos: ["Reunião A", "Reunião B"] }]);
});

test("conflitos: item de 'os dois' conta para as duas pessoas", () => {
  const itens = A.montar({ eventos: [
    { id: "a", titulo: "Dos dois", dia: "2026-12-15", hora: "09:00", responsavel: null },
    { id: "b", titulo: "Do Rafael", dia: "2026-12-15", hora: "09:30", responsavel: "Rafael" },
  ] });
  assert.deepEqual(A.conflitos(itens, "2026-12-15"), [{ quem: "Rafael", hora: "09:00", titulos: ["Dos dois", "Do Rafael"] }]);
});

test("ocupacao: leve, medio e cheio", () => {
  const n = k => A.montar({ tarefas: Array.from({ length: k }, (_, i) => ({ id: "t" + i, titulo: "T", prazo: "2026-12-15" })) });
  assert.deepEqual(A.ocupacao(n(3), "2026-12-15"), { n: 3, nivel: "leve" });
  assert.deepEqual(A.ocupacao(n(6), "2026-12-15"), { n: 6, nivel: "medio" });
  assert.deepEqual(A.ocupacao(n(7), "2026-12-15"), { n: 7, nivel: "cheio" });
});

test("atencao: atrasados mais antigos primeiro e marcos de hoje", () => {
  const itens = A.montar({
    tarefas: [
      { id: "t2", titulo: "Ontem", prazo: "2026-12-14", status: "aberta" },
      { id: "t1", titulo: "Anteontem", prazo: "2026-12-13", status: "aberta" },
      { id: "t3", titulo: "Hoje", prazo: "2026-12-15", status: "aberta" },
    ],
    contas: [
      { id: "c1", descricao: "Luz", valor: 100, vencimento: "2026-12-15", status: "aberto", tipo: "pagar" },
      { id: "c2", descricao: "Paga", valor: 100, vencimento: "2026-12-15", status: "pago", tipo: "pagar" },
    ],
    eventos: [{ id: "e1", titulo: "Ontem 9h", dia: "2026-12-14", hora: "09:00" }],
  });
  const r = A.atencao(itens, em("2026-12-15", "08:00"));
  assert.deepEqual(r.atrasados.map(i => i.titulo), ["Anteontem", "Ontem"]);
  assert.deepEqual(r.marcos.map(i => i.titulo), ["Pagar: Luz R$ 100"]);
  assert.deepEqual(r.conflitos, []);
});

test("atencao: no máximo 8 atrasados (os mais antigos) e o resto em maisAtrasados", () => {
  const tarefas = Array.from({ length: 11 }, (_, k) => ({ id: `t${k}`, titulo: `T${String(k + 1).padStart(2, "0")}`, prazo: `2026-12-${String(k + 1).padStart(2, "0")}`, status: "aberta" }));
  const r = A.atencao(A.montar({ tarefas: tarefas.reverse() }), em("2026-12-15", "08:00"));
  assert.deepEqual(r.atrasados.map(i => i.titulo), ["T01", "T02", "T03", "T04", "T05", "T06", "T07", "T08"]);
  assert.equal(r.maisAtrasados, 3);
  assert.equal(A.atencao(A.montar({ tarefas: tarefas.slice(0, 2) }), em("2026-12-15", "08:00")).maisAtrasados, 0);
  const contas = Array.from({ length: 10 }, (_, k) => ({ id: `c${k}`, descricao: `Conta ${k}`, valor: 10, vencimento: "2026-12-15", status: "aberto", tipo: "pagar" }));
  const m = A.atencao(A.montar({ contas }), em("2026-12-15", "08:00"));
  assert.equal(m.marcos.length, 8); assert.equal(m.maisMarcos, 2);
});

test("proximas: só com hora, ainda por vir, hoje e amanhã, com minutos que faltam", () => {
  const itens = A.montar({ eventos: [
    { id: "a", titulo: "Passou", dia: "2026-12-15", hora: "08:00", duracao_min: 30 },
    { id: "b", titulo: "Agora", dia: "2026-12-15", hora: "10:00", duracao_min: 60 },
    { id: "c", titulo: "Breve", dia: "2026-12-15", hora: "11:00" },
    { id: "d", titulo: "Amanhã", dia: "2026-12-16", hora: "09:00" },
    { id: "e", titulo: "Depois", dia: "2026-12-17", hora: "09:00" },
  ], tarefas: [{ id: "t", titulo: "Sem hora", prazo: "2026-12-15" }] });
  const r = A.proximas(itens, em("2026-12-15", "10:30"));
  assert.deepEqual(r.map(i => [i.titulo, i.faltaMin]), [["Breve", 30], ["Amanhã", 1350]]);
  assert.equal(A.proximas(itens, em("2026-12-15", "10:30"), 1).length, 1);
});

test("contagem", () => {
  assert.equal(A.contagem(0), "agora");
  assert.equal(A.contagem(45), "em 45 min");
  assert.equal(A.contagem(120), "em 2h");
  assert.equal(A.contagem(140), "em 2h20");
  assert.equal(A.contagem(1440), "em 1 dia");
  assert.equal(A.contagem(3000), "em 2 dias");
});

test("calor: itens por dia do mês, contando dias de obra", () => {
  const itens = A.montar({
    obras: [{ id: "o1", nome: "X", data_inicio: "2026-11-29", data_fim: "2026-12-02" }],
    tarefas: [{ id: "t1", titulo: "A", prazo: "2026-12-02" }, { id: "t2", titulo: "B", prazo: "2027-01-02" }],
  });
  assert.deepEqual(A.calor(itens, "2026-12"), { "2026-12-01": 1, "2026-12-02": 2 });
});

test("linhas canceladas ficam de fora", () => {
  const r = A.montar({
    contas: [{ id: "c1", descricao: "X", valor: 1, vencimento: "2026-12-15", status: "cancelado", tipo: "pagar" }],
    obras: [{ id: "o1", nome: "Y", data_inicio: "2026-12-15", status: "cancelada" }],
  });
  assert.deepEqual(r, []);
});

test("responsável fora de Eduardo/Rafael vira 'os dois'", () => {
  const r = A.montar({ tarefas: [{ id: "t1", titulo: "A", prazo: "2026-12-15", responsavel: "Fulano" }, { id: "t2", titulo: "B", prazo: "2026-12-15", responsavel: "rafael" }] });
  assert.deepEqual(r.map(i => i.quem), [null, "Rafael"]);
});

test("obra sem status conta como concluída (regra da tela de obras)", () => {
  const [o] = A.montar({ obras: [{ id: "o1", nome: "X", data_inicio: "2026-12-15", status: null }] });
  assert.equal(o.feito, true);
});

test("obra em orçamento fica fora da agenda", () => {
  assert.deepEqual(A.montar({ obras: [{ id: "o1", nome: "X", data_inicio: "2026-12-15", status: "orcamento" }] }), []);
});

test("endereço de cada item: rota e o que identifica o registro", () => {
  assert.equal(A.endereco({ rota: "obras", id: "o1" }), "#/obras/o1");
  assert.equal(A.endereco({ rota: "fechar", partes: ["2026-11", "cli:c1|u1+u2"] }), "#/fechar/2026-11/cli%3Ac1%7Cu1%2Bu2");
  assert.equal(A.endereco({ rota: "financeiro", partes: ["custos", "2026-11", null] }), "#/financeiro/custos/2026-11");
  assert.equal(A.endereco(null), "");
});

test("google: evento que passa da meia-noite fica só no dia em que começa, com a duração certa", () => {
  const [g] = A.montar({ google: [oc({ hora: "22:00", horaFim: "01:00", ateDia: "2026-12-16" })] });
  assert.deepEqual([g.dia, g.ateDia, g.hora, g.duracao], ["2026-12-15", null, "22:00", 180]);
  assert.equal(A.estado(g, em("2026-12-16", "00:30")), "acontecendo");
  assert.equal(A.estado(g, em("2026-12-16", "01:00")), "passou");
  const [m] = A.montar({ google: [oc({ hora: "20:00", horaFim: "00:00", ateDia: "2026-12-16" })] });
  assert.deepEqual([m.ateDia, m.duracao], [null, 240]);
});

test("google: evento com hora de vários dias vira faixa de dias e não passa antes do fim", () => {
  const [g] = A.montar({ google: [oc({ titulo: "Curso", hora: "08:00", horaFim: "17:00", ateDia: "2026-12-17" })] });
  assert.deepEqual([g.titulo, g.dia, g.ateDia, g.hora, g.duracao], ["08:00 · Curso", "2026-12-15", "2026-12-17", null, null]);
  assert.equal(A.estado(g, em("2026-12-16", "09:00")), "proximo");
  assert.equal(A.estado(g, em("2026-12-18", "00:01")), "passou");
  const [f] = A.montar({ google: [oc({ hora: "08:00", horaFim: "00:00", ateDia: "2026-12-18" })] });
  assert.equal(f.ateDia, "2026-12-17"); // acaba à meia-noite: o dia 18 não conta
});

test("ficha: título com o nome, período só com fim, sem texto; concluída sai", () => {
  const fichas = [
    { id: "f1", nome: "Obra Modelo", periodo: { inicio: "2026-12-15", fim: "2026-12-17", texto: "Montagem" } },
    { id: "f2", nome: "Cliente Exemplo", periodo: { fim: "2026-12-20" } },
    { id: "f3", nome: "Já entregue", periodo: { inicio: "2026-12-15", texto: "Entrega" } },
  ];
  const r = A.montar({ fichas, concluidas: { f3: "2026-12-10T12:00:00Z" } });
  assert.deepEqual(r.map(i => [i.titulo, i.dia, i.ateDia]), [["Obra Modelo · Montagem", "2026-12-15", "2026-12-17"], ["Cliente Exemplo", "2026-12-20", null]]);
});

test("tarefa entregue espera o aceite: não conta como atrasada", () => {
  const t = { id: "t1", titulo: "Projeto", prazo: "2026-12-10", status: "entregue" };
  const [i] = A.montar({ tarefas: [t] });
  assert.equal(A.estado(i, em("2026-12-15", "08:00")), "passou");
  assert.equal(A.tarefaAtrasada(t, "2026-12-15"), false);
  assert.equal(A.tarefaAtrasada({ ...t, status: "andamento" }, "2026-12-15"), true);
  assert.equal(A.tarefaAtrasada({ ...t, status: "concluida" }, "2026-12-15"), false);
  assert.equal(A.tarefaAtrasada({ ...t, status: "aberta", prazo: "2026-12-15" }, "2026-12-15"), false);
});

test("obra em estudo fica fora da agenda, como a em orçamento", () => {
  assert.deepEqual(A.montar({ obras: [{ id: "o1", nome: "X", data_inicio: "2026-12-15", status: "estudo" }] }), []);
});

// Fechamento gerado como tarefa e o mesmo passo no cartão: um item só na agenda.
const cartao = (passos, extra) => Object.assign({ chave: "cli:c1|u1", comp: "2026-11", titulo: "Cliente Um", cliente_id: "c1", regras: [{ id: "r1", tipo: "nf" }], passos }, extra);
const envio = (feito, prazo = "2026-12-05") => ({ id: "envio_cliente", rotulo: "Relatório e texto ao cliente", feito, prazo });
const emissao = (itens, prazo = "2026-12-05") => ({ id: "emissao", rotulo: "NF / boleto emitido", feito: itens.every(i => i.feito), prazo, itens });
const tf = (chave, extra) => Object.assign({ id: "t|" + chave, titulo: "Tarefa " + chave, prazo: "2026-12-05", status: "aberta", origem_tipo: "fechamento", origem_id: chave }, extra);
const titulos = (tarefas, cards) => A.montar({ tarefas, fechamento: cards }).map(i => i.titulo);

test("fechamento repetido: a tarefa aberta fica e o passo igual do cartão sai", () => {
  const passo = { id: "cliente_pagou", rotulo: "Cliente pagou", feito: false, prazo: "2026-12-05" };
  assert.deepEqual(titulos([tf("2026-12|rel|cliente|c1")], [cartao([envio(false), passo])]), ["Tarefa 2026-12|rel|cliente|c1", "Fechamento Cliente Um: Cliente pagou"]);
  // A tarefa remarcada para outro dia continua sendo o mesmo item.
  assert.deepEqual(titulos([tf("2026-12|rel|cliente|c1", { prazo: "2026-12-09" })], [cartao([envio(false)])]), ["Tarefa 2026-12|rel|cliente|c1"]);
});

test("fechamento repetido: outro cliente, outro mês, tarefa cancelada ou sem prazo não escondem o cartão", () => {
  const so = [cartao([envio(false)])], f = "Fechamento Cliente Um: Relatório e texto ao cliente";
  assert.ok(titulos([tf("2026-12|rel|cliente|c2")], so).includes(f));
  assert.ok(titulos([tf("2027-01|rel|cliente|c1")], so).includes(f));
  assert.ok(titulos([tf("2026-12|rel|cliente|c1", { status: "cancelada" })], so).includes(f));
  assert.ok(titulos([tf("2026-12|rel|cliente|c1", { prazo: null })], so).includes(f));
  assert.ok(titulos([tf("2026-12|rel|dono|c1")], so).includes(f));
});

test("fechamento repetido: tarefa concluída com o passo ainda pendente deixa o pendente à vista", () => {
  assert.deepEqual(titulos([tf("2026-12|rel|cliente|c1", { status: "concluida" })], [cartao([envio(false)])]), ["Fechamento Cliente Um: Relatório e texto ao cliente"]);
  assert.deepEqual(titulos([tf("2026-12|rel|cliente|c1", { status: "concluida" })], [cartao([envio(true)])]), ["Tarefa 2026-12|rel|cliente|c1"]);
});

test("fechamento repetido: na emissão, só some o que tem tarefa", () => {
  const itens = [{ rotulo: "NF da P3", feito: false, regra_id: "r1" }, { rotulo: "Boleto da NF", feito: false, regra_id: "r1" }];
  assert.deepEqual(titulos([tf("2026-12|nf|r1")], [cartao([emissao(itens)])]), ["Tarefa 2026-12|nf|r1", "Fechamento Cliente Um: Boleto da NF"]);
  assert.deepEqual(titulos([tf("2026-12|nf|r1"), tf("2026-12|nfboleto|r1")], [cartao([emissao(itens)])]), ["Tarefa 2026-12|nf|r1", "Tarefa 2026-12|nfboleto|r1"]);
  assert.deepEqual(titulos([tf("2026-12|boleto|r9")], [cartao([emissao([{ rotulo: "Boleto", feito: false, regra_id: "r9" }])])]), ["Tarefa 2026-12|boleto|r9"]);
});

test("montar não muda as listas que recebe", () => {
  const cards = [cartao([emissao([{ rotulo: "NF da P3", feito: false, regra_id: "r1" }, { rotulo: "Boleto da NF", feito: false, regra_id: "r1" }])])], antes = JSON.stringify(cards);
  A.montar({ tarefas: [tf("2026-12|nf|r1")], fechamento: cards });
  assert.equal(JSON.stringify(cards), antes);
});

test("fechamento: o mesmo passo em dois meses abre o mês que ainda está pendente", () => {
  const p = feito => [{ id: "repasse", rotulo: "Repasse", feito, prazo: "2026-12-10" }];
  const [i] = A.montar({ fechamento: [cartao(p(true), { comp: "2026-10" }), cartao(p(false))] });
  assert.deepEqual(i.link.partes, ["2026-11", "cli:c1|u1"]);
});

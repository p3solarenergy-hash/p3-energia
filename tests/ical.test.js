const test = require("node:test");
const assert = require("node:assert/strict");
const { lerIcs, ocorrencias, expandir } = require("../ical");

const cal = corpo => `BEGIN:VCALENDAR\r\n${corpo}\r\nEND:VCALENDAR`;
const ev = linhas => `BEGIN:VEVENT\r\n${linhas.join("\r\n")}\r\nEND:VEVENT`;
const um = (...linhas) => expandir([{ id: "a1", nome: "Agenda", cor: "#123", ics: cal(ev(linhas)) }], "2026-12-01", "2026-12-31");

test("UTC vira Brasília (-3h) com conta explícita", () => {
  const [a] = um("UID:u1", "SUMMARY:A", "DTSTART:20261215T120000Z");
  assert.equal(a.dia, "2026-12-15"); assert.equal(a.hora, "09:00");
  const [b] = um("UID:u2", "SUMMARY:B", "DTSTART:20261215T013000Z");
  assert.equal(b.dia, "2026-12-14"); assert.equal(b.hora, "22:30");
});

test("TZID e horário flutuante são tomados como horário de Brasília", () => {
  const [a] = um("UID:u1", "DTSTART;TZID=America/Sao_Paulo:20261215T083000");
  assert.deepEqual([a.dia, a.hora], ["2026-12-15", "08:30"]);
  const [b] = um("UID:u2", "DTSTART:20261216T140000");
  assert.deepEqual([b.dia, b.hora], ["2026-12-16", "14:00"]);
});

test("dia inteiro tem hora null e ateDia", () => {
  const [a] = um("UID:u1", "DTSTART;VALUE=DATE:20261215", "DTEND;VALUE=DATE:20261218");
  assert.equal(a.hora, null); assert.equal(a.dia, "2026-12-15"); assert.equal(a.ateDia, "2026-12-17");
});

test("semanal MO,WE com EXDATE numa quarta: a quarta excluída não aparece", () => {
  const r = um("UID:u1", "SUMMARY:Reunião", "DTSTART:20261207T120000Z", "RRULE:FREQ=WEEKLY;BYDAY=MO,WE", "EXDATE:20261216T120000Z");
  assert.deepEqual(r.map(x => x.dia), ["2026-12-07", "2026-12-09", "2026-12-14", "2026-12-21", "2026-12-23", "2026-12-28", "2026-12-30"]);
});

test("RECURRENCE-ID substitui a ocorrência original do mesmo uid", () => {
  const ics = cal([
    ev(["UID:u1", "SUMMARY:Original", "DTSTART:20261207T120000Z", "RRULE:FREQ=WEEKLY;BYDAY=MO"]),
    ev(["UID:u1", "SUMMARY:Trocada", "RECURRENCE-ID:20261214T120000Z", "DTSTART:20261214T150000Z"])
  ].join("\r\n"));
  const r = expandir([{ id: "a1", nome: "A", cor: "#1", ics }], "2026-12-01", "2026-12-31");
  const d14 = r.filter(x => x.dia === "2026-12-14");
  assert.equal(d14.length, 1); assert.equal(d14[0].titulo, "Trocada"); assert.equal(d14[0].hora, "12:00");
  assert.equal(r.filter(x => x.titulo === "Original").length, 3);
});

test("STATUS:CANCELLED não aparece", () => {
  assert.deepEqual(um("UID:u1", "DTSTART:20261215T120000Z", "STATUS:CANCELLED"), []);
});

test("uid, agendaId, agenda, cor e dono vêm em cada ocorrência; erro e sem ics são ignorados", () => {
  const ics = cal(ev(["UID:xyz", "SUMMARY:S", "DTSTART:20261215T120000Z"]));
  const r = expandir([
    { id: "g1", nome: "Obras", cor: "#abc", dono: "Rafael", ics },
    { id: "g2", nome: "Sem dono", cor: "#def", ics },
    { id: "g3", nome: "Quebrada", erro: "falhou" }
  ], "2026-12-01", "2026-12-31");
  assert.equal(r.length, 2);
  assert.deepEqual([r[0].uid, r[0].agendaId, r[0].agenda, r[0].cor, r[0].dono], ["xyz", "g1", "Obras", "#abc", "Rafael"]);
  assert.equal(r[1].dono, null);
});

test("ordenada por dia e hora; lerIcs e ocorrencias expostos", () => {
  const ics = cal([ev(["UID:b", "DTSTART:20261216T120000Z"]), ev(["UID:a", "DTSTART:20261215T150000Z"]), ev(["UID:c", "DTSTART:20261215T120000Z"])].join("\r\n"));
  const r = expandir([{ id: "x", nome: "A", cor: "#1", ics }], "2026-12-01", "2026-12-31");
  assert.deepEqual(r.map(x => x.uid), ["c", "a", "b"]);
  const evs = lerIcs(ics);
  assert.equal(evs.length, 3);
  assert.deepEqual(ocorrencias(evs[0], "2026-12-01", "2026-12-31"), ["2026-12-16"]);
});

test("alarme dentro do evento não troca a descrição nem o título", () => {
  const [a] = um("UID:u1", "SUMMARY:Visita", "DESCRIPTION:Levar a escada", "DTSTART:20261215T120000Z", "BEGIN:VALARM", "ACTION:DISPLAY", "SUMMARY:Aviso", "DESCRIPTION:This is an event reminder", "TRIGGER:-P0DT0H30M0S", "END:VALARM", "LOCATION:Sala 2");
  assert.deepEqual([a.titulo, a.descricao, a.local], ["Visita", "Levar a escada", "Sala 2"]);
});

test("mensal com vários dias do mês, e último dia do mês com -1", () => {
  const a = um("UID:u1", "DTSTART;VALUE=DATE:20261005", "RRULE:FREQ=MONTHLY;BYMONTHDAY=5,20");
  assert.deepEqual(a.map(x => x.dia), ["2026-12-05", "2026-12-20"]);
  const b = um("UID:u2", "DTSTART;VALUE=DATE:20261130", "RRULE:FREQ=MONTHLY;BYMONTHDAY=-1");
  assert.deepEqual(b.map(x => x.dia), ["2026-12-31"]);
  const c = um("UID:u3", "DTSTART;VALUE=DATE:20261005", "RRULE:FREQ=MONTHLY;BYMONTHDAY=5,20;COUNT=5");
  assert.deepEqual(c.map(x => x.dia), ["2026-12-05"]); // out 5 e 20, nov 5 e 20, dez 5
});

test("mensal em duas segundas-feiras do mês e na última sexta", () => {
  const a = um("UID:u1", "DTSTART;VALUE=DATE:20261005", "RRULE:FREQ=MONTHLY;BYDAY=1MO,3MO");
  assert.deepEqual(a.map(x => x.dia), ["2026-12-07", "2026-12-21"]);
  const b = um("UID:u2", "DTSTART;VALUE=DATE:20261030", "RRULE:FREQ=MONTHLY;BYDAY=-1FR");
  assert.deepEqual(b.map(x => x.dia), ["2026-12-25"]);
});

test("mensal no dia 31 só cai em mês que tem 31", () => {
  const r = expandir([{ id: "a", nome: "A", ics: cal(ev(["UID:u1", "DTSTART;VALUE=DATE:20261031", "RRULE:FREQ=MONTHLY"])) }], "2026-10-01", "2027-01-31");
  assert.deepEqual(r.map(x => x.dia), ["2026-10-31", "2026-12-31", "2027-01-31"]);
});

test("repetição diária e semanal antiga continua aparecendo", () => {
  assert.equal(um("UID:u1", "DTSTART:20150105T120000Z", "RRULE:FREQ=DAILY").length, 31);
  assert.deepEqual(um("UID:u2", "DTSTART:20140106T120000Z", "RRULE:FREQ=WEEKLY").map(x => x.dia), ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
  // De duas em duas semanas: pular o passado não pode trocar a semana da vez.
  const longe = um("UID:u3", "DTSTART:20150105T120000Z", "RRULE:FREQ=WEEKLY;INTERVAL=2").map(x => x.dia);
  assert.deepEqual(longe, ["2026-12-07", "2026-12-21"]);
  const tres = um("UID:u4", "DTSTART;VALUE=DATE:20150101", "RRULE:FREQ=DAILY;INTERVAL=7").map(x => x.dia);
  assert.deepEqual(tres, ["2026-12-03", "2026-12-10", "2026-12-17", "2026-12-24", "2026-12-31"]);
});

test("COUNT conta desde a primeira vez, mesmo antiga", () => {
  assert.deepEqual(um("UID:u1", "DTSTART;VALUE=DATE:20150101", "RRULE:FREQ=DAILY;COUNT=10"), []);
  assert.deepEqual(um("UID:u2", "DTSTART;VALUE=DATE:20261128", "RRULE:FREQ=DAILY;COUNT=5").map(x => x.dia), ["2026-12-01", "2026-12-02"]);
});

test("evento de vários dias que começou antes da janela aparece; o que já acabou, não", () => {
  const [a] = um("UID:u1", "SUMMARY:Feira", "DTSTART;VALUE=DATE:20261128", "DTEND;VALUE=DATE:20261204");
  assert.deepEqual([a.dia, a.ateDia], ["2026-11-28", "2026-12-03"]);
  assert.deepEqual(um("UID:u2", "DTSTART;VALUE=DATE:20261120", "DTEND;VALUE=DATE:20261201"), []);
});

test("regra semanal sem dia válido não trava", () => {
  assert.deepEqual(um("UID:u1", "DTSTART;VALUE=DATE:20261207", "RRULE:FREQ=WEEKLY;BYDAY=XX").map(x => x.dia), ["2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"]);
});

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

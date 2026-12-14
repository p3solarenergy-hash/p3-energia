// Base fictícia compartilhada pelos testes do fechamento e da linha.
"use strict";
const fat = (id, uc, comp, extra) => ({ id, uc_id: uc, referencia: comp, competencia: comp, total: 100, valor_creditos: 500, compensado_kwh: 1000, consumo_kwh: 1200, ...extra });
const usina = (id, nome, dono, arr, gestao, recebe, extra) => ({ id, nome, dono_id: dono, arrendamento_mensal: arr, gestao_modo: gestao.modo || "valor", gestao_valor: gestao.valor, gestao_pct: gestao.pct, arrendamento_recebe: recebe, inicio_operacao: "2026-01", status: "ativa", geradora_paga_por: "cliente", ...extra });
const custo = (i, u, d, v, extra) => ({ id: "ct" + i, usina_id: u, competencia: "2026-11", descricao: d, categoria: d === "Starlink" ? "internet" : "terreno", valor: v, pago_por: "p3", reembolso: "dono", status: "pago", reembolso_status: "pendente", fixo_id: "cf" + i, ...extra });

function base() {
  return {
    donos: [{ id: "d_ots", nome: "Own the Sun", idioma: "en" }, { id: "d_mik", nome: "Miksza" }, { id: "d_miro", nome: "Miro" }, { id: "d_rod", nome: "Rodney" }],
    clientes: [{ id: "c_norton", nome: "Norton Dequech" }, { id: "c_prisma", nome: "PRISMA Revestimentos", rel_atraso: 2 }, { id: "c_tv", nome: "Condomínio Torre Valencia" }, { id: "c_star", nome: "Star East" }],
    usinas: [
      usina("u2", "Own the Sun 4", "d_ots", 5500, { valor: 500 }, "p3"),
      usina("u4", "Own the Sun 2", "d_ots", 5500, { valor: 500 }, "p3"),
      usina("u_miro", "Usina Torre Valencia", "d_miro", 6000, { valor: 1000 }, "dividido"),
      usina("us_rodney", "Usina Rodney", "d_rod", 0, { modo: "pct", pct: 10 }, "p3"),
      usina("us_ots3", "Own the Sun 3", "d_ots", null, { valor: 0 }, "dono"),
      usina("u1", "Usina Prisma", "d_mik", 5000, { valor: 500 }, "p3")
    ],
    ucs: [
      { id: "uc_n4", cliente_id: "c_norton", ativa: 1 }, { id: "uc_n2", cliente_id: "c_norton", ativa: 1 },
      { id: "uc_g4", usina_geradora_id: "u2", ativa: 1 }, { id: "uc_g2", usina_geradora_id: "u4", ativa: 1 },
      { id: "uc_tv", cliente_id: "c_tv", ativa: 1 }, { id: "uc_st", cliente_id: "c_star", ativa: 1 }, { id: "uc_p", cliente_id: "c_prisma", ativa: 1 }
    ],
    vinculos: [{ uc_id: "uc_n4", usina_id: "u2", percentual: 100 }, { uc_id: "uc_n2", usina_id: "u4", percentual: 100 }, { uc_id: "uc_tv", usina_id: "u_miro", percentual: 100 }, { uc_id: "uc_st", usina_id: "us_rodney", percentual: 100 }, { uc_id: "uc_p", usina_id: "u1", percentual: 100 }],
    faturas: [fat("f1", "uc_n4", "2026-11"), fat("f2", "uc_n2", "2026-11"), fat("f3", "uc_g4", "2026-11", { total: 100 }), fat("f4", "uc_g2", "2026-11", { total: 91.92 }), fat("f5", "uc_tv", "2026-11"), fat("f6", "uc_st", "2026-11"), fat("f7", "uc_p", "2026-11")],
    usinaMes: [{ usina_id: "u2", competencia: "2026-11", arrendamento: 4500, custos: [] }, { usina_id: "us_rodney", competencia: "2026-11", arrendamento: 3613.5, custos: [] }],
    custos: [custo(1, "u2", "Arrendamento", 800), custo(2, "u4", "Arrendamento", 600), custo(3, "u2", "Starlink", 124.5), custo(4, "u4", "Starlink", 124.5)],
    custosFixos: [1, 2, 3, 4].map(i => ({ id: "cf" + i, usina_id: i % 2 ? "u2" : "u4", descricao: i < 3 ? "Arrendamento" : "Starlink", valor: 1, pago_por: "p3", reembolso: "dono", inicio: "2026-11", ativo: 1 })),
    scee: []
  };
}
const regras = () => [
  { id: "nr_norton", tipo: "boleto", cliente_id: "c_norton", usina_ids: ["u2", "u4"], incluir_uc: 1, repasse: 1, dia: 25, ativo: 1 },
  { id: "nr_tv_p3", tipo: "nf", emitente: "p3", cliente_id: "c_tv", usina_ids: ["u_miro"], repasse: 0, dia: 5, ativo: 1, custo_pct: 6 },
  { id: "nr_tv_dono", tipo: "nf", emitente: "dono", cliente_id: "c_tv", usina_ids: ["u_miro"], repasse: 0, dia: 5, ativo: 1 },
  { id: "nr_prisma", tipo: "nf", emitente: "p3", cliente_id: "c_prisma", usina_ids: ["u1"], repasse: 1, dia: 5, ativo: 1, custo_pct: 6, com_boleto: 1 }
];
module.exports = { fat, usina, custo, base, regras };

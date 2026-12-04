/*
  Serviço parcelado — um serviço que a P3 fez e vai receber em parcelas mensais.
    quem = "dono"  : cada parcela é um custo da usina no mês (P3 pagou, o dono reembolsa): sai do repasse ao dono
                     e é quitada junto com o repasse.
    quem = "outro" : cada parcela é uma conta "a receber" no Financeiro P3, com vencimento mensal.
*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./motor"), require("./financeiro"));
  else root.P3_PARCELAS = factory(root.P3_MOTOR, root.P3_FINANCEIRO);
})(typeof self !== "undefined" ? self : this, function (motor, fin) {
  "use strict";
  const n = v => Number(v) || 0;
  const r2 = motor.r2;
  const ROTULO = / \(parcela \d+\/\d+\)$/;
  const dataNoMes = (comp, d) => { const [a, m] = comp.split("-").map(Number); const ult = new Date(Date.UTC(a, m, 0)).getUTCDate(); return `${comp}-${String(Math.min(n(d) || 10, ult)).padStart(2, "0")}`; };

  function plano(x) {
    const descricao = String(x.descricao || "").trim(), total = r2(n(x.total)), vezes = Math.round(n(x.vezes));
    if (!descricao) throw new Error("Escreva a descrição do serviço.");
    if (!(total > 0)) throw new Error("Informe o valor total.");
    if (!(vezes >= 1 && vezes <= 60)) throw new Error("Número de parcelas: de 1 a 60.");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(x.inicio || ""))) throw new Error("Escolha o mês da 1ª parcela.");
    if (x.quem === "dono" && !x.usina_id) throw new Error("Escolha a usina que vai pagar.");
    if (x.quem !== "dono" && !String(x.contraparte || "").trim()) throw new Error("Escreva quem paga.");
    const cada = Math.floor(total * 100 / vezes) / 100;
    const linhas = Array.from({ length: vezes }, (_, i) => {
      const comp = motor.addMonths(x.inicio, i), valor = i === vezes - 1 ? r2(total - cada * (vezes - 1)) : cada;
      const parc = vezes > 1 ? `${i + 1}/${vezes}` : null;
      if (x.quem === "dono") return { usina_id: x.usina_id, competencia: comp, descricao: parc ? `${descricao} (parcela ${parc})` : descricao, categoria: "manutencao", valor, pago_por: "p3", reembolso: "dono", status: "pago", reembolso_status: "pendente", obs: `Serviço parcelado, total R$ ${total.toFixed(2).replace(".", ",")}` };
      return { tipo: "receber", descricao, contraparte: String(x.contraparte).trim(), por_conta: "p3", reembolso: "nao", valor, vencimento: dataNoMes(comp, x.dia), status: "aberto", grupo: x.grupo || null, parcela: parc };
    });
    return { tabela: x.quem === "dono" ? "custos" : "p3_contas", linhas };
  }

  // Parcelas de serviço que os donos ainda não pagaram (aparecem também no Financeiro P3).
  const aReceberDasUsinas = custos => (custos || []).filter(c => ROTULO.test(c.descricao || "") && c.reembolso === "dono" && fin.reembolsoPendente(c))
    .sort((a, b) => a.competencia.localeCompare(b.competencia));

  return { plano, aReceberDasUsinas };
});

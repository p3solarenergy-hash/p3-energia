/*
  Números digitados: um leitor só para todas as telas.
  "dinheiro" (R$, kWh e contagens): 1.500 = mil e quinhentos.
  "medida"   (kWp, kW, R$/kWh, %): 5.445 = cinco vírgula 445; o ponto sozinho é casa decimal.
  Nos dois, vírgula é sempre decimal e número de verdade (vindo do banco) passa direto.
  Campo vazio devolve null; texto que não é número devolve NaN (a tela avisa em vez de gravar errado).
*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.P3_NUM = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  function limpo(v) {
    if (v == null) return null;
    const s = String(v).trim().replace(/[−–]/g, "-").replace(/R\$|%|\s/g, "");
    return s === "" ? null : s;
  }
  const FORMATO = /^-?(\d+|\d{1,3}(\.\d{3})+)?(,\d*)?$/;
  function comVirgula(s) { return FORMATO.test(s) && /\d/.test(s) ? Number(s.replace(/\./g, "").replace(",", ".")) : NaN; }
  function dinheiro(v) {
    if (typeof v === "number") return v;
    const s = limpo(v);
    if (s === null) return null;
    if (s.includes(",")) return comVirgula(s);
    if (/^-?[1-9]\d{0,2}(\.\d{3})+$/.test(s)) return Number(s.replace(/\./g, ""));
    return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  }
  function medida(v) {
    if (typeof v === "number") return v;
    const s = limpo(v);
    if (s === null) return null;
    if (s.includes(",")) return comVirgula(s);
    // Dois pontos ou mais só podem ser milhar: 1.234.567
    if (/^-?[1-9]\d{0,2}(\.\d{3}){2,}$/.test(s)) return Number(s.replace(/\./g, ""));
    return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
  }
  // Número do banco dentro de um campo de digitar: vírgula decimal, sem ponto de milhar, sem arredondar.
  function campo(v) {
    if (v == null || v === "") return "";
    const n = typeof v === "number" ? v : /^-?\d+(\.\d+)?$/.test(String(v).trim()) ? Number(v) : NaN;
    if (!Number.isFinite(n)) return String(v);
    // 0,1 + 0,2 guardado como 0.30000000000000004 aparece como 0,3
    return String(Number(n.toPrecision(15))).replace(".", ",");
  }
  const ler = (v, tipo) => (tipo === "medida" ? medida(v) : dinheiro(v));
  // Para contas de tela: vazio ou inválido vale 0.
  const valor = (v, tipo) => { const n = ler(v, tipo); return Number.isFinite(n) ? n : 0; };
  return { dinheiro, medida, campo, ler, valor };
});

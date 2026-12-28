/*
  Proposta de arrendamento de usina, criada a partir de uma projeção.
  A proposta guarda uma foto dos números do cliente no dia em que foi criada: mudar a projeção depois não muda a proposta
  (o botão "Atualizar pela projeção" troca a foto). O que o dono da usina recebe e a margem da P3 NÃO entram aqui.
*/
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./motor"));
  else root.P3_ARREND = factory(root.P3_MOTOR);
})(typeof self !== "undefined" ? self : this, function (motor) {
  "use strict";
  const n = v => Number(v) || 0;
  const r2 = v => Math.round(n(v) * 100) / 100;
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const brl = v => n(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/\u00a0/g, " ");
  const int = v => Math.round(n(v)).toLocaleString("pt-BR");
  const pct = v => `${(n(v) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}%`;
  const linhas = s => String(s || "").split("\n").map(x => x.trim()).filter(Boolean);
  const mes = m => motor.monthLabel(m);

  // Só os campos do cliente saem da projeção.
  const DO_CLIENTE = ["mes", "consumo", "hoje", "comUsina", "arrendamento", "total", "economia"];
  function acordoTexto(p) {
    if (p.acordo === "kwh") return `R$ ${n(p.valorKwh).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 6 })} por kWh compensado`;
    if (p.acordo === "desconto") return `${n(p.desconto).toLocaleString("pt-BR")}% de desconto sobre o crédito`;
    return `${brl(p.valorFixo)} por mês`;
  }
  // r = P3_PROJECAO.projetar(...), anos = porAnos(...), p = parâmetros usados na conta.
  function numerosDe(r, anos, p) {
    const A = r.anual, nM = r.meses.length;
    if (!A.compensado || !A.arrendamento) throw new Error("Informe o valor do arrendamento na projeção antes de criar a proposta.");
    return {
      ucs: r.contas.map(c => { const u = String(c.uc || ""); return u.length >= 11 ? u.padStart(15, "0") : u; }).filter(Boolean),
      referencia: r.contas[0].referencia, acordo_txt: acordoTexto(p),
      meses: r.meses.map(m => ({ ...Object.fromEntries(DO_CLIENTE.map(k => [k, m[k]])), compensado: m.compensado })),
      anos: (anos || []).map(a => ({ n: a.n, periodo: a.periodo, economia: r2(a.economia), economiaPct: a.economiaPct })),
      anual: { consumo: A.consumo, compensado: A.compensado, hoje: A.hoje, comUsina: A.comUsina, arrendamento: A.arrendamento, custos: r2(A.custosUsinaCliente), total: A.total, economia: A.economia, atendidoPct: A.atendidoPct },
      reajuste_tarifa: n(p.reajusteTarifa), nMeses: nM
    };
  }

  const PADRAO = {
    projecao_id: "", projecao: null,
    prazo_contrato: "", reajuste_contrato: "", inicio_previsto: "", objetivo: "", mostrar_meses: true, mostrar_anos: true,
    pagamento: "",
    resp_p3: "Cadastro das unidades consumidoras para receber os créditos na Copel\nAcompanhamento da geração e da compensação todos os meses\nRelatório mensal com a economia",
    resp_cliente: "Manter as contas da Copel em dia\nEnviar as faturas do mês, quando a P3 não tiver acesso\nAvisar sobre mudança grande de consumo ou de titularidade"
  };

  // "investimento" fica 0: o cliente não compra nada, e a soma das propostas não mistura venda com aluguel.
  function calc(d) {
    const x = d.projecao, vazio = { investimento: 0, tem: false };
    if (!x || !x.anual) return vazio;
    const A = x.anual, q = x.nMeses || x.meses.length || 12;
    return { investimento: 0, tem: true, anual: A, q, hojeMes: A.hoje / q, totalMes: A.total / q, copelMes: A.comUsina / q, arrendMes: A.arrendamento / q, custosMes: n(A.custos) / q, ecoMes: A.economia / q,
      pct: A.hoje ? A.economia / A.hoje : 0, media5: x.anos.length ? x.anos.reduce((s, a) => s + a.economia, 0) / x.anos.length : 0, positivos: x.meses.filter(m => m.economia > 0).length };
  }
  function condicoes(d, c) {
    const x = d.projecao;
    return [
      `Arrendamento de ${x.acordo_txt}${c.custosMes ? `, mais os custos da UC geradora, previstos em ${brl(c.custosMes)} por mês` : ""}`,
      d.prazo_contrato && `Prazo do contrato: ${d.prazo_contrato}`, d.reajuste_contrato && `Reajuste: ${d.reajuste_contrato}`, d.inicio_previsto && `Início previsto: ${d.inicio_previsto}`,
      ...linhas(d.pagamento),
      "Falta de geração, consumo muito diferente na UC geradora ou custos fora do previsto são ajustados na cobrança do ciclo seguinte"
    ].filter(Boolean);
  }

  // h = peças do visual das propostas: { topo, pe, capa, empresa, contato }.
  function paginas(p, d, c, v, h) {
    if (!c.tem) return [h.capa(p, d, "Arrendamento<br>de usina solar", "Sem os números da projeção", [])];
    const x = d.projecao, A = c.anual, pgs = [];
    pgs.push(h.capa(p, d, "Arrendamento<br>de usina solar", `Economia na conta de luz sem instalar nada${d.cidade ? ` · ${d.cidade}` : ""}`,
      [[brl(c.ecoMes), "de economia média por mês"], [pct(c.pct), "da conta de luz"], ["Sem obra", "e sem comprar equipamento"]]));
    pgs.push(h.empresa(d));
    const obj = linhas(d.objetivo);
    pgs.push(`<section class="slide">${h.topo("Como funciona", "A usina gera, sua conta diminui")}
      <div class="grid g2" style="gap:56px"><div>${obj.length ? obj.map(l => `<p>${esc(l)}</p>`).join("") : `<p>Você arrenda uma usina solar instalada em outro local. A energia que ela gera vira <b>crédito na sua conta da Copel</b>.</p>
        <p class="mut">Você passa a pagar uma conta menor da Copel e o arrendamento.${A.economia > 0 ? " Na soma do ano, os dois ficam abaixo do que você paga hoje." : ""}</p>`}</div>
        <div class="grid" style="gap:20px;align-content:start">${["A usina gera energia e entrega à rede da Copel", "A Copel lança os créditos na sua unidade consumidora", "Sua conta vem menor e a P3 cobra o arrendamento", "Todo mês você recebe o relatório da economia"].map((t, i) => `<div class="passo"><i>${i + 1}</i><span>${t}</span></div>`).join("")}</div>
      </div><p class="nota">Unidade${x.ucs.length > 1 ? "s consumidoras" : " consumidora"}: ${esc(x.ucs.join(", "))}</p>${h.pe(d)}</section>`);
    const lin = (a, b, y, forte) => `<tr${forte ? ' class="tot"' : ""}><td>${a}</td><td class="n">${b}</td><td class="n">${y}</td></tr>`;
    pgs.push(`<section class="slide">${h.topo("Sua economia", "Hoje × com a usina")}
      <div class="grid" style="grid-template-columns:1.5fr 1fr;gap:44px"><table><thead><tr><th></th><th class="n">Média por mês</th><th class="n">12 meses</th></tr></thead><tbody>
        ${lin("<b>Conta da Copel hoje</b>", brl(c.hojeMes), brl(A.hoje))}${lin("Conta da Copel com a usina", brl(c.copelMes), brl(A.comUsina))}${lin("Arrendamento", brl(c.arrendMes), brl(A.arrendamento))}
        ${c.custosMes ? lin("Custos da UC geradora", brl(c.custosMes), brl(A.custos)) : ""}${lin("<b>Total com a usina</b>", `<b>${brl(c.totalMes)}</b>`, `<b>${brl(A.total)}</b>`)}${lin("Economia", brl(c.ecoMes), brl(A.economia), true)}</tbody></table>
        <div class="grid" style="gap:18px;align-content:start"><div class="card lim"><small>Economia no 1º ano</small><b class="big">${brl(A.economia)}</b><span>${pct(c.pct)} da conta toda</span></div>
          <div class="card"><small>Energia atendida</small><b class="big">${pct(A.atendidoPct)}</b><span class="mut">do consumo, ${int(A.compensado / c.q)} kWh por mês em média</span></div></div></div>
      <p class="nota">Valores projetados com o consumo dos últimos 12 meses e as tarifas da fatura de ${esc(mes(x.referencia))}. O resultado muda com o consumo, a geração e as tarifas.</p>${h.pe(d)}</section>`);
    if (d.mostrar_meses) pgs.push(`<section class="slide">${h.topo("Mês a mês", "1º ano com a usina")}
      <table style="font-size:16px;margin-top:-10px"><thead><tr><th style="padding:6px 14px">Mês</th>${["Consumo", "Conta hoje", "Com a usina", "Economia", "%"].map(t => `<th class="n" style="padding:6px 14px">${t}</th>`).join("")}</tr></thead><tbody>
        ${x.meses.map(m => `<tr><td style="padding:7px 14px"><b>${esc(mes(m.mes))}</b></td>${[`${int(m.consumo)} kWh`, brl(m.hoje), brl(m.total), `<b>${brl(m.economia)}</b>`, m.hoje ? pct(m.economia / m.hoje) : ""].map(t => `<td class="n" style="padding:7px 14px">${t}</td>`).join("")}</tr>`).join("")}</tbody></table>${h.pe(d)}</section>`);
    if (d.mostrar_anos && x.anos.length > 1) {
      const max = Math.max(1, ...x.anos.map(a => a.economia));
      pgs.push(`<section class="slide">${h.topo("Próximos anos", `Economia em ${x.anos.length} anos`)}
        <div style="display:flex;gap:28px;align-items:flex-end;height:360px">${x.anos.map(a => `<div style="flex:1;text-align:center"><b style="font-size:24px">${brl(a.economia)}</b><div style="height:${Math.max(4, Math.max(0, a.economia) / max * 230)}px;background:${a.economia < 0 ? "#c0533f" : "#a8c23c"};border-radius:4px;margin:10px 0"></div><b>${a.n}º ano · ${pct(a.economiaPct)}</b><br><span class="mut" style="font-size:15px">${esc(a.periodo)}</span></div>`).join("")}</div>
        <p style="margin-top:26px">Soma dos ${x.anos.length} anos: <b>${brl(x.anos.reduce((s, a) => s + a.economia, 0))}</b></p>
        <p class="nota">Considera a cobrança crescente do Fio B prevista na Lei 14.300/2022${x.reajuste_tarifa ? ` e reajuste de ${x.reajuste_tarifa.toLocaleString("pt-BR")}% ao ano na tarifa da Copel` : ", sem reajuste na tarifa da Copel"}. Não inclui reajuste do contrato de arrendamento.</p>${h.pe(d)}</section>`);
    }
    const lista = a => `<ul class="lista">${a.map(t => `<li>${esc(t)}</li>`).join("")}</ul>`;
    pgs.push(`<section class="slide">${h.topo("Condições", "O que fica combinado")}${lista(condicoes(d, c))}${h.pe(d)}</section>`);
    const a = linhas(d.resp_p3), b = linhas(d.resp_cliente);
    if (a.length || b.length) pgs.push(`<section class="slide">${h.topo("Responsabilidades", "Quem cuida de quê")}<div class="grid g2" style="gap:56px"><div><h3>P3 Energy</h3>${lista(a)}</div><div><h3>Cliente</h3>${lista(b)}</div></div>${h.pe(d)}</section>`);
    pgs.push(h.contato(d, v, ["Aceite da proposta", "Assinatura do contrato", "Cadastro das unidades na Copel", "Início da compensação"], "Vamos começar a economizar?"));
    return pgs;
  }

  function whats(d, c, nr, para) {
    if (!c.tem) return [];
    return [`Segue em anexo a proposta${nr} de arrendamento de usina solar${para} ☀️`, "", "*Sua economia*",
      `• Conta da Copel hoje: ${brl(c.hojeMes)} por mês, em média`, `• Com a usina: ${brl(c.totalMes)} por mês (Copel ${brl(c.copelMes)} + arrendamento ${brl(c.arrendMes)}${c.custosMes ? ` + custos da usina ${brl(c.custosMes)}` : ""})`,
      `• *Economia: ${brl(c.ecoMes)} por mês (${pct(c.pct)})*, cerca de ${brl(c.anual.economia)} no 1º ano`, "• Sem obra e sem comprar equipamento", "", "*Condições*", ...condicoes(d, c).map(t => `• ${t}`)];
  }
  const resumo = (d, c) => c.tem ? `${d.cliente || "Cliente"} · ${d.projecao.acordo_txt} · economia ${brl(c.ecoMes)}/mês (${pct(c.pct)})` : `${d.cliente || "Cliente"} · sem os números da projeção`;

  return { PADRAO, numerosDe, calc, condicoes, paginas, whats, resumo };
});

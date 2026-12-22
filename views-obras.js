// Obras: o que a P3 executa (Uby, terceiros e vendas próprias). Cada obra pode ser lançada de dois jeitos:
//  • valor fechado: venda e custo (ou custo aberto em material / mão de obra / outros);
//  • orçamento detalhado: os itens do modelo "Orçamento Projeto" das planilhas de carregadores.
// E, para acompanhar a obra, os lançamentos: pagamentos feitos e recebimentos do contratante.
(function () {
  "use strict";
  const { esc, $, $$, fmt, api, toast, opts, modal, confirmar, formData, kpi, badge } = window.P3;
  const N = window.P3.num, n = v => N.valor(v); // vazio vale 0 nas contas
  const igual = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  // Campo de número: já guarda como número; vazio vira "" e o que não é número fica como texto (salvar avisa).
  const lerCampo = i => { if (!i.dataset.num) return i.value; const v = N.ler(i.value, i.dataset.num); return v === null ? "" : Number.isNaN(v) ? i.value : v; };
  // Antes de gravar: número que não dá para entender para a gravação e mostra qual campo é.
  function conferirNumeros(el) {
    const ruim = $$("[data-num]", el).find(i => Number.isNaN(N.ler(i.value, i.dataset.num)));
    if (!ruim) return;
    const rot = ruim.getAttribute("aria-label") || (ruim.closest("label") ? [...ruim.closest("label").childNodes].filter(x => x.nodeType === 3).map(x => x.textContent.trim()).join(" ") : "");
    const fechado = ruim.closest("details:not([open])"); if (fechado) fechado.open = true;
    ruim.focus();
    throw new Error(`"${ruim.value}" não é um número${rot ? ` (campo ${rot})` : ""}. Corrija antes de salvar.`);
  }
  const NUMEROS = ["kwp", "carregadores_dc", "carregadores_ac", "potencia_kw", "custo_material", "custo_mao_obra", "custo_outros", "imposto_pct", "admin_pct", "gestao_pct", "desconto", "valor_contratado"];
  const brl = v => fmt.brl(v);
  const brlK = v => { const a = Math.abs(v); return a >= 1e6 ? `R$ ${(v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} mi` : a >= 1e3 ? `R$ ${(v / 1e3).toLocaleString("pt-BR", { maximumFractionDigits: 0 })} mil` : brl(v); };
  const pct = v => `${(v * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
  const dec = (v, d = 2) => (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: d });

  const ROTULOS = { nome: "nome", contratante: "contratante", tipo: "tipo", status: "situação", cidade: "cidade", data_inicio: "início", data_fim: "conclusão", vendedor: "responsável", obs: "observações", drive_url: "pasta no Drive", kwp: "kWp", potencia_kw: "potência", carregadores_dc: "carregadores DC", carregadores_ac: "carregadores AC", modo: "forma de lançar", venda: "venda", custo: "custo", custo_material: "material", custo_mao_obra: "mão de obra", custo_outros: "outros custos", imposto_pct: "imposto", admin_pct: "administração", gestao_pct: "gestão", desconto: "desconto", valor_contratado: "valor contratado", itens: "itens do orçamento", solar: "parâmetros da obra solar", lancamentos: "pagamentos e recebimentos" };
  const CONTRATANTE = { uby: "Uby", terceiro: "Terceiro", p3: "P3 (venda própria)" };
  const STATUS = { estudo: ["Estudo", ""], orcamento: ["Orçamento", "info"], andamento: ["Em andamento", "warn"], concluida: ["Concluída", "ok"], cancelada: ["Cancelada", "bad"] };
  const TIPOS = ["Eletroposto DC", "Carregador EV comercial", "Carregador EV residencial", "Usina solar", "Sistema solar residencial", "Sistema solar comercial", "Manutenção", "Outros"];
  const CATEGORIAS = ["Equipamentos", "Infra elétrica", "Obra civil", "TI & Telecom", "Segurança", "Sinalização", "Engenharia", "Licenças", "Implantação", "Logística", "Proteção", "Projetos", "Limpeza", "Mão de obra", "Material", "Outros"];
  // Modelo das planilhas de carregadores (aba "Orçamento Projeto"). Quantidade zerada: você preenche o que entra.
  const MODELO = [
    ["Equipamentos", "Carregador DC", "un", 62000, false], ["Equipamentos", "Carregador AC", "un", 3000, true],
    ["Infra elétrica", "Adequação rede (COPEL)", "un", 5000, true], ["Infra elétrica", "Transformador / cabine primária", "un", 7889, true],
    ["Infra elétrica", "Padrão de Energia", "un", 7500, true], ["Infra elétrica", "Quadros elétricos / proteções", "un", 20000, true],
    ["Infra elétrica", "Cabos, eletrodutos, leitos", "un", 5000, true], ["Infra elétrica", "Smartcharging", "un", 2500, true],
    ["Obra civil", "Base/piso, fundações, drenagem", "un", 2400, true], ["Obra civil", "Cobertura / abrigo", "un", 12000, true],
    ["Obra civil", "Serralheria", "un", 3300, true], ["Obra civil", "Terraplanagem", "un", 250, true], ["Obra civil", "Brita", "m³", 386, true],
    ["Obra civil", "Hora máquina", "hr", 250, true], ["Obra civil", "Muro novo", "m²", 250, true], ["Obra civil", "Reboco muro existente", "m²", 50, true],
    ["Obra civil", "Pintura — Mão de obra", "m²", 30, true], ["Obra civil", "Pintura — Material", "m²", 30, true],
    ["TI & Telecom", "Link internet / roteador / switch", "lote", 500, true], ["Segurança", "CFTV / controle de acesso", "un", 500, true],
    ["Segurança", "Iluminação", "un", 100, true], ["Segurança", "Postes", "un", 600, true], ["Sinalização", "Sinalização horizontal / vertical", "un", 1000, true],
    ["Engenharia", "Projeto elétrico / civil + ART", "kW", 100, true], ["Licenças", "Aprovações / alvarás / concessionária", "un", 2000, true],
    ["Implantação", "Instalação e comissionamento", "kW", 70, true], ["Logística", "Descarregamento", "un", 400, true], ["Logística", "Frete", "un", 2000, true],
    ["Logística", "Deslocamento", "km", 2, true], ["Proteção", "Capa antichamas", "un", 4535, true], ["Proteção", "Extintores", "un", 1600, true],
    ["Proteção", "Macaco aranha", "un", 600, true], ["Proteção", "Exaustor", "un", 5000, true], ["Proteção", "Seguro de obra", "un", 1564, true],
    ["Projetos", "Projeto arquitetônico", "un", 2000, true], ["Limpeza", "Caçamba", "un", 300, true]
  ].map(([categoria, item, unid, unit, imp]) => ({ categoria, item, unid, qtd: 0, unit, imp }));

  // ───────── obras solares: planilha de custos de obra solar (modelo TONIN 30 kW) ─────────
  // Custos por kWp conforme a instalação (telhado × solo), deslocamentos (R$ 1,75/km, ida e volta), hospedagem e
  // alimentação (R$ 300 por pessoa/dia) e itens à mão. Preço = custos + margem por kWp (R$ 620). Imposto:
  // tudo faturado pela P3 → 5,93% sobre o total; kit faturado direto ao cliente → 16,33% só sobre a NF de serviço da P3.
  const ehSolar = o => /solar|usina|fotovolt/i.test(o.tipo || "");
  const SOLAR_PADRAO = { instalacao: "telhado", km: 0, viagens_eng: 1, viagens_equipe: 1, pessoas: 4, dias: 5, margem_kwp: 620, faturamento: "p3", imp_total: 5.93, imp_servico: 16.33 };
  const solarDe = o => ({ ...SOLAR_PADRAO, ...(o.solar && !Array.isArray(o.solar) ? o.solar : {}) });
  // Itens do modelo solar. "auto" = quantidade e preço saem dos parâmetros; os demais são preenchidos à mão.
  function modeloSolar(o) {
    const s = solarDe(o), kwp = n(o.kwp), tel = s.instalacao !== "solo";
    return [
      { categoria: "Equipamentos", item: "Sistema fotovoltaico (kit)", unid: "un", qtd: 1, unit: 0, direto: true },
      { categoria: "Equipamentos", item: "Estrutura", unid: "un", qtd: 1, unit: 0 },
      { categoria: "Infra elétrica", item: "Transformador", unid: "un", qtd: 1, unit: 0 },
      { categoria: "Infra elétrica", item: "Padrão de entrada", unid: "un", qtd: 1, unit: 0 },
      { categoria: "Implantação", item: "Implantação (mão de obra)", unid: "kWp", qtd: kwp, unit: tel ? 220 : 300, auto: true },
      { categoria: "Engenharia", item: "Projeto e homologação", unid: "kWp", qtd: kwp, unit: 80, auto: true },
      { categoria: "Logística", item: "Deslocamento engenharia", unid: "km", qtd: n(s.km) * 2 * n(s.viagens_eng), unit: 1.75, auto: true },
      { categoria: "Logística", item: "Deslocamento equipe", unid: "km", qtd: n(s.km) * 2 * n(s.viagens_equipe), unit: 1.75, auto: true },
      { categoria: "Logística", item: "Hospedagem e alimentação", unid: "pessoa/dia", qtd: n(s.pessoas) * n(s.dias), unit: 300, auto: true },
      { categoria: "Material", item: "Material elétrico", unid: "kWp", qtd: kwp, unit: tel ? 250 : 350, auto: true },
      { categoria: "Obra civil", item: "Civil", unid: "kWp", qtd: kwp, unit: tel ? 20 : 100, auto: true },
      { categoria: "Logística", item: "Descarregamento", unid: "un", qtd: 1, unit: 0 },
      { categoria: "Infra elétrica", item: "Conexão (concessionária)", unid: "un", qtd: 1, unit: 0 },
      { categoria: "Outros", item: "Comissão", unid: "un", qtd: 1, unit: 0 },
      { categoria: "Outros", item: "Terrenista", unid: "un", qtd: 1, unit: 0 }
    ].map(i => ({ ...i, imp: false }));
  }
  const NOMES_SOLAR = new Set(modeloSolar({}).map(i => i.item)), NOMES_MODELO = new Set([...MODELO.map(m => m.item), ...NOMES_SOLAR]);
  // Itens que valem a pena gravar: os com valor e os escritos à mão. Linha do modelo sem valor (deste tipo ou do outro) sai.
  const itensUteis = o => { const solar = ehSolar(o); return (o.itens || []).filter(i => n(i.qtd) * n(i.unit) || (i.item && !NOMES_MODELO.has(i.item)) || (!solar && n(i.qtd) && !NOMES_SOLAR.has(i.item))); };
  // Atualiza os itens automáticos pelos parâmetros e acrescenta os que faltam; o que foi digitado à mão fica.
  function aplicarModeloSolar(o) {
    for (const m of modeloSolar(o)) {
      const it = o.itens.find(i => i.item === m.item);
      if (!it) o.itens.push({ ...m });
      else if (m.auto) { it.qtd = m.qtd; it.unit = m.unit; it.unid = m.unid; }
      else if (m.direto) it.direto = true;
    }
  }

  // Mesmo cálculo da planilha: itens (+ imposto nos que levam), administração de obra (+ imposto sobre ela),
  // desenvolvimento/gestão sobre o subtotal e desconto. Se há valor contratado, ele é a venda.
  // Obra vendida sem custo lançado não tem lucro de 100%: fica marcada e sai das somas de lucro e margem.
  const calc = o => { const c = contas(o); return c.venda > 0 && !(c.custo > 0) ? { ...c, semCusto: true, custo: 0, lucro: 0, margem: 0 } : c; };
  function contas(o) {
    const imp = n(o.imposto_pct) / 100;
    const pag = (o.lancamentos || []).filter(l => l.tipo !== "recebimento").reduce((s, l) => s + n(l.valor), 0);
    const rec = (o.lancamentos || []).filter(l => l.tipo === "recebimento").reduce((s, l) => s + n(l.valor), 0);
    if (o.modo === "detalhado" && ehSolar(o)) {
      const s = solarDe(o), kwp = n(o.kwp);
      const linhas = (o.itens || []).map(i => { const sub = n(i.qtd) * n(i.unit); return { sub, im: 0, tot: sub }; });
      const sub = linhas.reduce((t, l) => t + l.sub, 0);
      const direto = (o.itens || []).reduce((t, i) => t + (i.direto ? n(i.qtd) * n(i.unit) : 0), 0);
      const margemP3 = kwp * n(s.margem_kwp), sugerido = sub + margemP3;
      const venda = n(o.valor_contratado) || sugerido;
      const pelaP3 = s.faturamento === "direto" ? venda - direto : venda;
      const imposto = pelaP3 * n(s.faturamento === "direto" ? s.imp_servico : s.imp_total) / 100;
      const custo = sub + imposto;
      return { solar: true, linhas, sub, direto, margemP3, sugerido, pelaP3, imposto, impPct: n(s.faturamento === "direto" ? s.imp_servico : s.imp_total), custo, venda, lucro: venda - custo, margem: venda ? (venda - custo) / venda : 0, porKwp: kwp ? venda / kwp : 0, pag, rec };
    }
    if (o.modo === "detalhado") {
      const linhas = (o.itens || []).map(i => { const sub = n(i.qtd) * n(i.unit); const im = i.imp === false ? 0 : sub * imp; return { sub, im, tot: sub + im }; });
      const sub = linhas.reduce((s, l) => s + l.sub, 0), imps = linhas.reduce((s, l) => s + l.im, 0), itens = sub + imps;
      const admin = itens * n(o.admin_pct) / 100, impAdmin = admin * imp, gestao = sub * n(o.gestao_pct) / 100, desconto = n(o.desconto);
      const capex = itens + admin + gestao - desconto;
      const custo = itens + impAdmin;
      const venda = n(o.valor_contratado) || capex;
      return { linhas, sub, imps, itens, admin, impAdmin, gestao, desconto, capex, custo, venda, lucro: venda - custo, margem: venda ? (venda - custo) / venda : 0, pag, rec };
    }
    const aberto = n(o.custo_material) + n(o.custo_mao_obra) + n(o.custo_outros);
    const custo = aberto > 0 ? aberto : n(o.custo), venda = n(o.venda);
    return { custo, venda, lucro: venda - custo, margem: venda ? (venda - custo) / venda : 0, pag, rec };
  }

  // ───────── gravação: só o que mudou nesta janela, por cima do que está na base agora ─────────
  const lancLimpo = l => ({ ...l, valor: n(l.valor) });
  // Identidade de um lançamento: o id, o arquivo do comprovante ou, nos antigos, o próprio conteúdo.
  const chaveLanc = l => l.id ? `id:${l.id}` : l.anexo && l.anexo.caminho ? `arq:${l.anexo.caminho}` : `txt:${[l.data || "", l.tipo || "pagamento", l.descricao || "", l.parte || "", n(l.valor)].join("|")}`;
  const novoId = () => `lc_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  // antes = lançamentos quando a janela abriu; meus = [{ de: posição em "antes" ou -1 se é novo, l }]; agora = os da base.
  // O que outra pessoa pôs, mudou ou tirou no meio do caminho continua valendo; só entra o que mudou aqui.
  function juntarLancamentos(antes, meus, agora) {
    const lista = (agora || []).map(l => ({ l })), ficou = new Map(meus.filter(m => m.de >= 0).map(m => [m.de, m.l])), voltam = [];
    let duvidas = 0;
    (antes || []).forEach((a, i) => {
      const par = lista.find(x => !x.par && chaveLanc(x.l) === chaveLanc(a)), meu = ficou.get(i);
      const mudei = meu && !igual(lancLimpo(meu), lancLimpo(a));
      if (!par) { if (mudei) { voltam.push(meu); duvidas++; } return; }
      par.par = true;
      if (!meu) par.tirar = true;
      else if (mudei) { if (!igual(lancLimpo(par.l), lancLimpo(a))) duvidas++; par.l = meu; }
    });
    return { lista: [...lista.filter(x => !x.tirar).map(x => x.l), ...voltam, ...meus.filter(m => m.de < 0).map(m => m.l)], duvidas };
  }
  const DAS_CONTAS = new Set(["tipo", "modo", "kwp", "venda", "custo", "custo_material", "custo_mao_obra", "custo_outros", "imposto_pct", "admin_pct", "gestao_pct", "desconto", "valor_contratado", "itens", "solar"]);
  // orig = obra como veio da base ao abrir; inicial e corpo = o formulário ao abrir e agora; atual = a obra relida.
  function montarGravacao(orig, inicial, corpo, atual, meus) {
    const envio = {}, conflitos = [];
    for (const k of Object.keys(corpo)) {
      if (k === "lancamentos" || igual(corpo[k], inicial[k])) continue;
      envio[k] = corpo[k];
    }
    const detalhado = (envio.modo || atual.modo) === "detalhado";
    if (detalhado) { delete envio.venda; delete envio.custo; }
    for (const k of Object.keys(envio)) if (!igual(orig[k], atual[k]) && !igual(envio[k], atual[k])) conflitos.push(k);
    if (!igual(corpo.lancamentos, inicial.lancamentos)) {
      const j = juntarLancamentos(orig.lancamentos, meus, atual.lancamentos);
      envio.lancamentos = j.lista; if (j.duvidas) conflitos.push("lancamentos");
    }
    // Venda e custo calculados saem da obra já juntada, não da que estava aberta.
    if (Object.keys(envio).some(k => DAS_CONTAS.has(k))) {
      const c = calc({ ...atual, ...envio });
      if (detalhado) envio.venda = c.venda;
      if (c.semCusto) envio.custo = null; else envio.custo = c.custo;
    }
    return { envio, conflitos };
  }

  const dataRef = o => o.data_fim || o.data_inicio || "";
  const ano = o => dataRef(o).slice(0, 4) || "Sem data";

  const filtro = { contratante: "todos", ano: "todos", status: "todos", busca: "", ordem: ["data", -1] };

  // ───────── gráficos (SVG simples, nas cores da marca) ─────────
  function barrasAno(grupos) {
    if (!grupos.length) return `<p class="muted">Sem obras com data.</p>`;
    const W = 560, H = 210, pe = 26, topo = 16, max = Math.max(1, ...grupos.map(g => g.venda));
    const larg = (W - 20) / grupos.length, b = Math.min(34, larg / 2.6);
    const y = v => topo + (H - pe - topo) * (1 - v / max);
    return `<svg viewBox="0 0 ${W} ${H}" class="ob-svg" role="img" aria-label="Faturamento e lucro por ano">
      ${grupos.map((g, i) => { const x = 10 + i * larg + larg / 2, l = Math.max(0, g.lucro); return `
        <rect x="${x - b - 1}" y="${y(g.venda)}" width="${b}" height="${H - pe - y(g.venda)}" rx="3" fill="var(--brand)"><title>${esc(g.k)}: faturamento ${brl(g.venda)}</title></rect>
        <rect x="${x + 1}" y="${y(l)}" width="${b}" height="${H - pe - y(l)}" rx="3" fill="var(--lime)"><title>${esc(g.k)}: lucro ${brl(g.lucro)} (${pct(g.comCusto ? g.lucro / g.comCusto : 0)})</title></rect>
        <text x="${x - b / 2 - 1}" y="${y(g.venda) - 5}" text-anchor="middle" class="ob-v">${brlK(g.venda).replace("R$ ", "")}</text>
        <text x="${x}" y="${H - 8}" text-anchor="middle" class="ob-l">${esc(g.k)}</text>`; }).join("")}
      <line x1="0" x2="${W}" y1="${H - pe}" y2="${H - pe}" stroke="var(--line)"/></svg>
      <div class="legend"><span><i style="background:var(--brand)"></i>Faturamento</span><span><i style="background:var(--lime)"></i>Lucro</span></div>`;
  }
  function barrasH(grupos) {
    if (!grupos.length) return `<p class="muted">Sem dados.</p>`;
    const max = Math.max(1, ...grupos.map(g => g.venda));
    return `<div class="ob-h">${grupos.map(g => `<div class="ob-hl"><span title="${esc(g.k)}">${esc(g.k)}</span><div><i style="width:${Math.max(1, g.venda / max * 100)}%"></i></div><b>${brlK(g.venda)}</b><small>${g.n} obra${g.n > 1 ? "s" : ""} · ${g.comCusto ? `margem ${pct(g.lucro / g.comCusto)}` : "sem custo informado"}</small></div>`).join("")}</div>`;
  }
  const agrupar = (lista, chave) => {
    const m = new Map();
    for (const o of lista) { const k = chave(o); const g = m.get(k) || { k, n: 0, venda: 0, comCusto: 0, custo: 0, lucro: 0 }; g.n++; g.venda += o._c.venda; if (!o._c.semCusto) g.comCusto += o._c.venda; g.custo += o._c.custo; g.lucro += o._c.lucro; m.set(k, g); }
    return [...m.values()];
  };

  async function render(main) {
    const ainda = window.P3.vez();
    // Depois de salvar, a lista antiga fica na tela até a nova chegar: a página não pula para o começo.
    if (!$("#obPonte", main)) main.innerHTML = `<div class="loading">Carregando as obras…</div>`;
    let obras;
    try { obras = await api("obras"); } catch (e) { if (ainda()) main.innerHTML = `<div class="note bad">${esc(e.message)}</div>`; return; }
    if (!ainda()) return; // saiu da tela enquanto carregava
    obras.forEach(o => { o._c = calc(o); });
    desenhar(main, obras);
    // #/obras/<id>: abre a obra em cima da lista.
    const id = window.P3.idDoLink();
    if (id) { const o = obras.find(x => x.id === id); if (o) editar(main, o); else toast("Esta obra não existe mais.", "bad"); }
    // Ponte com a Uby: busca sozinha ao abrir (no máximo a cada 10 minutos) ou pelo botão.
    let ultima = 0; try { ultima = Number(localStorage.getItem("p3-ponte-uby") || 0); } catch (_) { }
    if (Date.now() - ultima > 10 * 60 * 1000) sincronizarUby(main, false);
  }

  const ponte = { msg: "", rodando: false };
  async function sincronizarUby(main, manual) {
    if (ponte.rodando) return;
    ponte.rodando = true; ponte.msg = "Buscando as obras da Uby…"; mostrarPonte();
    let recarregar = false;
    try {
      const r = await api("ponte-uby", { method: "POST", body: {} });
      try { localStorage.setItem("p3-ponte-uby", String(Date.now())); } catch (_) { }
      if (!r.ativa) { ponte.msg = r.erro || "Ponte com a Uby desligada."; return; }
      const partes = [r.novas.length && `${r.novas.length} obra(s) nova(s) da Uby: ${r.novas.join(", ")}`, r.concluidas.length && `concluída(s) na Uby: ${r.concluidas.join(", ")}`].filter(Boolean);
      ponte.msg = `Uby lida agora · ${r.atualizadas + r.novas.length} obra(s) ligadas${partes.length ? " · " + partes.join(" · ") : ""}`;
      if (partes.length) toast(partes.join(" · "), "ok");
      recarregar = partes.length > 0 || manual;
    } catch (e) { ponte.msg = `Não consegui falar com a Uby: ${e.message}`; }
    finally { ponte.rodando = false; mostrarPonte(); }
    if (recarregar && window.P3.state.route === "obras") render(main);
  }
  const mostrarPonte = () => { const el = $("#obPonte"); if (el) el.textContent = ponte.msg; const b = $("#obUby"); if (b) b.disabled = ponte.rodando; };
  const STATUS_UBY = { "Projeto": "info", "Em obra": "warn", "Concluida": "ok" };
  function painelUby(u, quando) {
    const fases = (u.fases || []).filter(f => f.total);
    return `<h3 class="ob-h3">Na plataforma da Uby</h3>
      <p class="muted" style="margin:0 0 8px;font-size:12.5px">${badge(u.status || "—", STATUS_UBY[u.status] || "")} ${u.progresso != null ? `progresso ${dec(u.progresso, 0)}%` : ""}${u.entrega ? ` · entrega prevista ${esc(fmt.data(u.entrega))}` : ""}${quando ? ` · lido em ${esc(fmt.dataHora(quando))}` : ""}${u.cliente ? ` · cliente ${esc(u.cliente)}` : ""}</p>
      ${fases.length ? `<div class="ob-fases">${fases.map(f => `<div class="ob-fase"><span>${esc(f.fase)}</span><div><i style="width:${Math.round(f.feitas / f.total * 100)}%"></i>${f.fazendo ? `<i class="fz" style="width:${Math.round(f.fazendo / f.total * 100)}%"></i>` : ""}</div><b>${f.feitas}/${f.total}</b></div>`).join("")}</div>` : `<p class="muted" style="font-size:12.5px">A Uby ainda não abriu as tarefas desta obra.</p>`}
      ${(u.proximas || []).length ? `<p style="margin:10px 0 4px;font-size:12.5px"><b>Próximas tarefas</b></p><ul class="ob-prox">${u.proximas.map(t => `<li>${t.status === "doing" ? "<b>em andamento</b> · " : ""}${esc(t.titulo)} <span class="muted">(${esc(t.fase)}${t.data_prevista ? " · " + esc(fmt.data(t.data_prevista)) : ""}${t.responsavel ? " · " + esc(t.responsavel) : ""})</span></li>`).join("")}</ul>` : ""}
      <p class="muted" style="font-size:12px;margin:6px 0 0">Essas etapas são controladas na plataforma da Uby e aparecem aqui só para leitura.</p>`;
  }

  function desenhar(main, obras) {
    const anos = [...new Set(obras.map(ano))].sort().reverse();
    const F = filtro;
    const lista = obras.filter(o => (F.contratante === "todos" || (o.contratante || "p3") === F.contratante) && (F.ano === "todos" || ano(o) === F.ano) && (F.status === "todos" || (o.status || "concluida") === F.status)
      && (!F.busca || `${o.nome} ${o.tipo || ""} ${o.cidade || ""} ${o.vendedor || ""}`.toLowerCase().includes(F.busca.toLowerCase())));
    const validas = lista.filter(o => !["cancelada", "orcamento", "estudo"].includes(o.status));
    const T = validas.reduce((t, o) => ({ venda: t.venda + o._c.venda, comCusto: t.comCusto + (o._c.semCusto ? 0 : o._c.venda), semCusto: t.semCusto + (o._c.semCusto ? 1 : 0), custo: t.custo + o._c.custo, lucro: t.lucro + o._c.lucro, kwp: t.kwp + n(o.kwp), pag: t.pag + o._c.pag, rec: t.rec + o._c.rec, aRec: t.aRec + (o._c.rec ? o._c.venda - o._c.rec : 0) }), { venda: 0, comCusto: 0, semCusto: 0, custo: 0, lucro: 0, kwp: 0, pag: 0, rec: 0, aRec: 0 });
    const andamento = lista.filter(o => o.status === "andamento").length, orcam = lista.filter(o => o.status === "orcamento").length;
    const porAno = agrupar(validas.filter(o => dataRef(o)), ano).sort((a, b) => a.k.localeCompare(b.k));
    const porTipo = agrupar(validas, o => o.tipo || "Sem tipo").sort((a, b) => b.venda - a.venda).slice(0, 8);
    const porCont = agrupar(validas, o => CONTRATANTE[o.contratante || "p3"]).sort((a, b) => b.venda - a.venda);
    const chip = (k, v, l) => `<button class="btn sm ${F[k] === v ? "primary" : ""}" data-f="${k}" data-v="${esc(v)}">${esc(l)}</button>`;
    const [col, dir] = F.ordem;
    const chaveOrd = { nome: o => o.nome.toLowerCase(), data: dataRef, venda: o => o._c.venda, custo: o => o._c.custo, lucro: o => o._c.lucro, margem: o => o._c.margem }[col];
    const semC = o => o._c.semCusto ? `<span class="muted">não informado</span>` : "";
    lista.sort((a, b) => { const x = chaveOrd(a), y = chaveOrd(b); return (x < y ? -1 : x > y ? 1 : 0) * dir; });
    const th = (c, l, r) => `<th class="${r ? "right" : ""}" data-o="${c}" style="cursor:pointer">${l}${col === c ? (dir > 0 ? " ▲" : " ▼") : ""}</th>`;
    const subObras = [andamento && `${andamento} em andamento`, orcam && `${orcam} em orçamento`].filter(Boolean).join(" · ") || (T.kwp ? `${dec(T.kwp, 1)} kWp solar` : "");

    main.innerHTML = `
      <div class="head"><div><p class="kicker">Execução</p><h1>Obras</h1><p>Obras que a P3 executa: Uby, terceiros e vendas próprias. Lance com valor fechado (venda e custo) ou pelo orçamento detalhado do modelo de carregadores.</p></div>
        <div class="actions"><button class="btn" id="obUby" title="Traz da plataforma da Uby as obras em Projeto / Em obra e o andamento das etapas">↻ Uby</button><a class="btn" href="#/comprovante">Lançar comprovante</a><button class="btn" id="novaSimples">+ Valor fechado</button><button class="btn primary" id="novaDet">+ Orçamento detalhado</button></div></div>
      <p class="muted" id="obPonte" style="font-size:12.5px;margin:-6px 2px 10px">${esc(ponte.msg)}</p>
      <div class="ob-filtros">
        <div class="ob-chips">${chip("contratante", "todos", "Todas")}${chip("contratante", "uby", "Uby")}${chip("contratante", "terceiro", "Terceiros")}${chip("contratante", "p3", "P3")}</div>
        <select id="fAno" aria-label="Ano">${opts([["todos", "Todos os anos"], ...anos.map(a => [a, a])], F.ano)}</select>
        <select id="fStatus" aria-label="Situação">${opts([["todos", "Todas as situações"], ...Object.entries(STATUS).map(([k, [l]]) => [k, l])], F.status)}</select>
        <input id="fBusca" type="search" placeholder="Buscar obra, tipo, cidade…" value="${esc(F.busca)}">
      </div>
      <div class="kpis">
        ${kpi("Obras", String(lista.length), subObras, "lead")}
        ${kpi("Faturamento", brl(T.venda), validas.length ? `média de ${brlK(T.venda / validas.length)} por obra` : "")}
        ${kpi("Custo", brl(T.custo), T.pag ? `${brl(T.pag)} já pago` : "")}
        ${kpi("Lucro", brl(T.lucro), `margem de ${pct(T.comCusto ? T.lucro / T.comCusto : 0)}${T.semCusto ? ` · ${T.semCusto} obra${T.semCusto > 1 ? "s" : ""} sem custo fora da conta` : ""}`)}
        ${T.rec ? kpi("Recebido", brl(T.rec), `falta ${brl(T.aRec)} nas obras com recebimento lançado`) : ""}
      </div>
      ${orcam ? `<p class="muted" style="font-size:12.5px;margin:6px 2px 0">Os números somam só obras em andamento e concluídas; orçamentos e canceladas ficam de fora.</p>` : ""}
      ${validas.length ? `<div class="grid2 section">
        <div class="card"><h2>Faturamento e lucro por ano</h2>${barrasAno(porAno)}</div>
        <div class="card"><h2>Por contratante</h2>${barrasH(porCont)}<h2 style="margin-top:16px">Por tipo de obra</h2>${barrasH(porTipo)}</div>
      </div>` : ""}
      <div class="card section"><h2>Obras <small class="muted">(${lista.length})</small></h2>
        ${lista.length ? `<div class="table-wrap" style="box-shadow:none"><table><thead><tr>${th("nome", "Obra")}<th>Contratante</th>${th("data", "Data")}<th>Situação</th>${th("venda", "Venda", 1)}${th("custo", "Custo", 1)}${th("lucro", "Lucro", 1)}${th("margem", "Margem", 1)}</tr></thead><tbody>
        ${lista.map(o => `<tr class="clickable" data-id="${esc(o.id)}" tabindex="0"><td><b>${esc(o.nome)}</b><small>${esc([o.tipo, o.cidade, o.modo === "detalhado" ? "orçamento detalhado" : ""].filter(Boolean).join(" · "))}</small>${o.uby ? `<small class="ob-uby">Uby: ${esc(o.uby.status || "—")}${o.uby.progresso != null ? ` · ${dec(o.uby.progresso, 0)}%` : ""}</small>` : ""}</td>
          <td>${esc(CONTRATANTE[o.contratante || "p3"])}</td><td>${esc(fmt.data(dataRef(o)))}</td><td>${badge(...(STATUS[o.status || "concluida"] || ["—", ""]))}</td>
          <td class="right">${brl(o._c.venda)}</td><td class="right">${semC(o) || brl(o._c.custo)}</td><td class="right" style="color:${o._c.lucro < 0 ? "var(--bad)" : "inherit"}">${o._c.semCusto ? "—" : brl(o._c.lucro)}</td><td class="right">${o._c.semCusto ? "—" : pct(o._c.margem)}</td></tr>`).join("")}
        </tbody></table></div>` : `<div class="empty">Nenhuma obra ${obras.length ? "com esses filtros" : "lançada ainda"}.</div>`}
      </div>`;

    $$("[data-f]", main).forEach(b => b.onclick = () => { filtro[b.dataset.f] = b.dataset.v; desenhar(main, obras); });
    $("#fAno").onchange = e => { filtro.ano = e.target.value; desenhar(main, obras); };
    $("#fStatus").onchange = e => { filtro.status = e.target.value; desenhar(main, obras); };
    let t; $("#fBusca").oninput = e => { clearTimeout(t); t = setTimeout(() => { filtro.busca = e.target.value; desenhar(main, obras); const i = $("#fBusca"); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 250); };
    $$("th[data-o]", main).forEach(h => h.onclick = () => { filtro.ordem = [h.dataset.o, col === h.dataset.o ? -dir : (h.dataset.o === "nome" ? 1 : -1)]; desenhar(main, obras); });
    // A obra abre em janela por cima da lista (sem recarregar); ctrl+clique abre em outra aba pelo endereço dela.
    $$("tr[data-id]", main).forEach(r => {
      const abrir = () => editar(main, obras.find(o => o.id === r.dataset.id));
      r.onclick = e => { if (e.target.closest("a,button") || String(window.getSelection() || "").trim()) return; if (e.ctrlKey || e.metaKey) window.open(window.P3.rota("obras", r.dataset.id), "_blank", "noopener"); else abrir(); };
      r.onkeydown = e => { if (e.target === r && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); abrir(); } };
    });
    $("#obUby").onclick = () => sincronizarUby(main, true);
    mostrarPonte();
    $("#novaSimples").onclick = () => editar(main, { modo: "simples", status: "concluida", contratante: "uby", lancamentos: [] });
    $("#novaDet").onclick = () => editar(main, { modo: "detalhado", status: "orcamento", contratante: "uby", tipo: "Eletroposto DC", imposto_pct: 6, admin_pct: 0, gestao_pct: 0, itens: MODELO.map(i => ({ ...i })), lancamentos: [] });
  }

  // ───────── cadastro / edição ─────────
  async function editar(main, orig) {
    const o = JSON.parse(JSON.stringify(orig)); delete o._c;
    o.itens = o.itens || []; o.lancamentos = o.lancamentos || []; o.modo = o.modo || "simples";
    const eraDe = new Map(o.lancamentos.map((l, i) => [l, i])); // de qual lançamento da base saiu cada linha
    const campo = (nome, rot, extra = "", cls = "") => `<label class="f ${cls}">${rot}<input name="${nome}" value="${esc(o[nome] ?? "")}" ${extra}></label>`;
    const numero = (nome, rot, tipo) => `<label class="f">${rot}<input name="${nome}" inputmode="decimal" data-num="${tipo}" value="${esc(N.campo(o[nome]))}"></label>`;
    // Atalho para a engenharia só nas obras que aparecem lá (em estudo, orçamento ou andamento).
    const naEng = ["estudo", "orcamento", "andamento"].includes(o.status);
    const html = `${o.id ? `<p class="ob-acoes" style="margin:0 0 4px">
        ${naEng ? `<a class="btn sm" href="${window.P3.rota("engenharia", o.id)}">Fase, Copel e demandas</a>` : ""}<a class="btn sm" href="${window.P3.rota("comprovante", o.id)}">Lançar comprovante</a><button type="button" class="btn sm" id="obAgendar">Agendar</button>${/^https?:\/\//i.test(o.drive_url || "") ? `<a class="btn sm" href="${esc(o.drive_url)}" target="_blank" rel="noopener">Pasta no Drive</a>` : ""}<span id="obProposta"></span></p>
      <div id="obTarefas" style="margin:0 0 12px"></div>` : ""}
      <div class="grid-form" id="obDados">
        ${campo("nome", "Obra", 'placeholder="Ex.: João Sampaio" autocomplete="off"', "wide")}
        <label class="f">Contratante<select name="contratante">${opts(Object.entries(CONTRATANTE), o.contratante || "uby")}</select></label>
        <label class="f">Tipo<input name="tipo" list="obTipos" value="${esc(o.tipo || "")}" placeholder="Ex.: Carregador EV residencial"><datalist id="obTipos">${TIPOS.map(t => `<option value="${esc(t)}">`).join("")}</datalist></label>
        <label class="f">Situação<select name="status">${opts(Object.entries(STATUS).map(([k, [l]]) => [k, l]), o.status || "concluida")}</select></label>
        ${campo("cidade", "Cidade / local")}
        ${campo("data_inicio", "Início", 'type="date"')}
        ${campo("data_fim", "Conclusão", 'type="date"')}
        ${campo("vendedor", "Responsável / vendedor")}
        ${campo("drive_url", "Pasta no Drive (link)", 'type="url" placeholder="https://drive.google.com/…" autocomplete="off"', "wide")}
        ${campo("obs", "Observações", "", "wide")}
      </div>
      <details class="ob-mais" ${o.kwp || o.carregadores_dc || o.carregadores_ac || o.potencia_kw ? "open" : ""}><summary>Potência e carregadores</summary>
        <div class="grid-form" id="obPot">${numero("carregadores_dc", "Carregadores DC", "dinheiro")}${numero("carregadores_ac", "Carregadores AC", "dinheiro")}${numero("potencia_kw", "Potência (kW)", "medida")}${numero("kwp", "Solar (kWp)", "medida")}</div></details>
      <div class="ob-modo"><button type="button" class="btn sm" data-modo="simples">Valor fechado</button><button type="button" class="btn sm" data-modo="detalhado">Orçamento detalhado</button></div>
      <div id="obValores"></div>
      ${o.uby ? painelUby(o.uby, o.uby_sync_em) : ""}
      <h3 class="ob-h3">Pagamentos e recebimentos</h3>
      <p class="muted" style="margin:0 0 6px;font-size:12.5px">Recibos pagos na obra e cobranças recebidas do contratante, para comparar o orçado com o realizado.</p>
      <div id="obLanc"></div>
      <div id="obResumo" class="ob-resumo"></div>
      ${o.id ? `<p style="margin:14px 0 0"><button type="button" class="btn ghost sm danger" id="obExcluir">Excluir esta obra</button></p>` : ""}`;

    let bg, inicial;
    // O formulário inteiro, do jeito que iria para a base.
    const coletar = () => {
      Object.assign(o, formData($("#obDados", bg)), formData($("#obPot", bg)));
      const c = calc(o), nulo = v => v === "" || v == null ? null : n(v);
      const corpo = { ...o, venda: c.venda, custo: c.semCusto ? null : c.custo, itens: itensUteis(o).map(i => ({ ...i, qtd: n(i.qtd), unit: n(i.unit) })),
        solar: o.modo === "detalhado" && ehSolar(o) ? Object.fromEntries(Object.entries(solarDe(o)).map(([k, v]) => [k, typeof SOLAR_PADRAO[k] === "number" ? n(v) : v])) : (o.solar && !Array.isArray(o.solar) ? o.solar : null),
        lancamentos: o.lancamentos.filter(l => n(l.valor) || l.descricao).map(lancLimpo) };
      for (const k of NUMEROS) corpo[k] = nulo(corpo[k]);
      for (const k of ["id", "criado_em", "atualizado_em", "uby", "uby_id", "uby_sync_em"]) delete corpo[k];
      return corpo;
    };
    const p = modal(o.id ? o.nome : "Nova obra", html, {
      wide: true, saveLabel: "Salvar obra",
      onSave: async () => {
        conferirNumeros(bg);
        const corpo = coletar();
        if (!String(o.nome || "").trim()) throw new Error("Dê um nome para a obra.");
        if (o.drive_url && !/^https?:\/\//i.test(o.drive_url.trim())) throw new Error("O link do Drive precisa começar com https://");
        if (!o.id) { await api("obras", { method: "POST", body: corpo }); return; }
        if (igual(corpo, inicial)) return;
        const atual = await api(`obras/${encodeURIComponent(o.id)}`);
        if (!atual || !atual.id) throw new Error("Esta obra foi excluída por outra pessoa.");
        const meus = o.lancamentos.filter(l => n(l.valor) || l.descricao).map(l => ({ de: eraDe.has(l) ? eraDe.get(l) : -1, l: lancLimpo(l) }));
        const { envio, conflitos } = montarGravacao(orig, inicial, corpo, atual, meus);
        if (conflitos.length && !await confirmar("Outra pessoa mudou esta obra", `Enquanto esta janela estava aberta, também mudaram: <b>${esc(conflitos.map(k => ROTULOS[k] || k).join(", "))}</b>. Gravar o que está nesta janela por cima?`, "Gravar o meu")) return false;
        await api(`obras/${encodeURIComponent(o.id)}`, { method: "PUT", body: envio });
      }
    });
    bg = [...document.querySelectorAll(".modal-bg")].pop();
    const mexeu = () => bg.dispatchEvent(new Event("input")); // botão que muda algo também conta como edição por salvar

    const resumo = () => {
      const c = calc(o);
      $("#obResumo", bg).innerHTML = `
        <div><small>Venda</small><b>${brl(c.venda)}</b></div><div><small>Custo</small>${c.semCusto ? `<b class="muted">não informado</b>` : `<b>${brl(c.custo)}</b>`}</div>
        ${c.semCusto ? "" : `<div><small>Lucro</small><b style="color:${c.lucro < 0 ? "var(--bad)" : "var(--ok)"}">${brl(c.lucro)}</b><span>margem ${pct(c.margem)}</span></div>`}
        ${c.pag || c.rec ? `<div><small>Pago até agora</small><b>${brl(c.pag)}</b><span>${c.custo ? pct(c.pag / c.custo) + " do custo" : ""}</span></div><div><small>Recebido</small><b>${brl(c.rec)}</b><span>falta ${brl(c.venda - c.rec)}</span></div>` : ""}`;
      if (o.modo !== "detalhado") return;
      c.linhas.forEach((l, i) => { const td = $(`[data-tot="${i}"]`, bg); if (td) td.textContent = brl(l.tot); });
      const r = $("#obCapex", bg);
      if (r && c.solar) {
        const s = solarDe(o);
        r.innerHTML = `<tr><td>Custos dos itens</td><td class="right">${brl(c.sub)}</td></tr>
          ${c.direto ? `<tr><td class="muted">dos quais kit faturado direto ao cliente</td><td class="right muted">${brl(c.direto)}</td></tr>` : ""}
          <tr><td>(+) Margem P3 · ${dec(n(o.kwp))} kWp × ${brl(n(s.margem_kwp))}</td><td class="right">${brl(c.margemP3)}</td></tr>
          <tr><td><b>Preço sugerido</b>${n(o.kwp) ? ` <span class="muted">(${brl(c.sugerido / n(o.kwp))}/kWp)</span>` : ""}</td><td class="right"><b>${brl(c.sugerido)}</b></td></tr>
          ${n(o.valor_contratado) ? `<tr><td>Valor contratado</td><td class="right">${brl(c.venda)}</td></tr>` : ""}
          <tr><td>(−) Imposto ${dec(c.impPct)}% sobre ${s.faturamento === "direto" ? "a NF de serviço da P3" : "o total"} (${brl(c.pelaP3)})</td><td class="right">${brl(-c.imposto)}</td></tr>
          <tr><td><b>Lucro líquido</b></td><td class="right"><b>${brl(c.lucro)}</b> <span class="muted">${pct(c.margem)}</span></td></tr>`;
      } else if (r) r.innerHTML = `<tr><td>Itens</td><td class="right">${brl(c.sub)}</td></tr><tr><td>Impostos dos itens</td><td class="right">${brl(c.imps)}</td></tr>
        <tr><td><b>Subtotal com impostos</b></td><td class="right"><b>${brl(c.itens)}</b></td></tr>
        ${c.admin ? `<tr><td>(+) Administração de obra</td><td class="right">${brl(c.admin)}</td></tr><tr><td class="muted">imposto sobre a administração (entra no custo)</td><td class="right muted">${brl(c.impAdmin)}</td></tr>` : ""}
        ${c.gestao ? `<tr><td>(+) Desenvolvimento e gestão</td><td class="right">${brl(c.gestao)}</td></tr>` : ""}
        ${c.desconto ? `<tr><td>(−) Desconto / ajuste</td><td class="right">${brl(-c.desconto)}</td></tr>` : ""}
        <tr><td><b>CAPEX total</b></td><td class="right"><b>${brl(c.capex)}</b></td></tr>
        ${n(o.valor_contratado) ? `<tr><td>Valor contratado para a implantação</td><td class="right">${brl(n(o.valor_contratado))}</td></tr><tr><td><b>Saldo de obra</b></td><td class="right"><b>${brl(n(o.valor_contratado) - c.capex)}</b></td></tr>` : ""}`;
    };

    const valores = () => {
      $$("[data-modo]", bg).forEach(b => b.classList.toggle("primary", b.dataset.modo === o.modo));
      const box = $("#obValores", bg);
      const caixa = (k, rot, tipo = "dinheiro", extra = "", dica = "") => `<label class="f">${rot}<input data-o="${k}" inputmode="decimal" data-num="${tipo}" value="${esc(N.campo(o[k]))}" ${extra}>${dica}</label>`;
      if (o.modo !== "detalhado") {
        box.innerHTML = `<div class="grid-form">
          ${caixa("venda", "Venda (R$)", "dinheiro", 'placeholder="6.000"')}
          ${caixa("custo", "Custo total (R$)", "dinheiro", 'placeholder="5.000"', '<small id="obCustoMsg"></small>')}
          ${caixa("custo_material", "Material")}${caixa("custo_mao_obra", "Mão de obra")}${caixa("custo_outros", "Outros (frete, deslocamento…)")}</div>`;
        // Com o custo aberto em partes, o total é a soma delas e não se digita.
        const total = $('[data-o="custo"]', box), travar = () => {
          const aberto = n(o.custo_material) + n(o.custo_mao_obra) + n(o.custo_outros);
          total.readOnly = aberto > 0; total.style.opacity = aberto > 0 ? ".7" : "";
          if (aberto > 0) { o.custo = aberto; total.value = N.campo(aberto); }
          $("#obCustoMsg", box).textContent = aberto > 0 ? "soma dos campos ao lado" : "ou abra nos campos ao lado";
        };
        $$("[data-o]", box).forEach(i => i.oninput = () => { o[i.dataset.o] = lerCampo(i); travar(); resumo(); });
        travar();
        return resumo();
      }
      const solar = ehSolar(o), s = solarDe(o);
      const param = (k, rot, tipo = "dinheiro") => `<label class="f">${rot}<input data-s="${k}" inputmode="decimal" data-num="${tipo}" value="${esc(N.campo(s[k]))}"></label>`;
      box.innerHTML = (solar ? `<p class="muted" style="margin:4px 0 8px;font-size:12.5px">Obra solar: custos pela planilha de obra solar (por kWp, telhado ou solo). Preencha os parâmetros e toque em <b>Calcular pela planilha</b>; os itens sem cálculo (kit, estrutura, padrão…) você digita.</p>
        <div class="grid-form">
          ${caixa("kwp", "Potência (kWp)", "medida")}
          <label class="f">Instalação<select data-s="instalacao">${opts([["telhado", "Telhado"], ["solo", "Solo"]], s.instalacao)}</select></label>
          ${param("km", "Distância até a obra (km, ida)")}
          ${param("viagens_eng", "Viagens da engenharia")}
          ${param("viagens_equipe", "Viagens da equipe")}
          ${param("pessoas", "Pessoas na equipe")}
          ${param("dias", "Dias de obra (hospedagem)")}
          ${param("margem_kwp", "Margem P3 (R$/kWp)", "medida")}
          <label class="f">Faturamento<select data-s="faturamento">${opts([["p3", "Tudo pela P3 (NF de produto)"], ["direto", "Kit faturado direto ao cliente"]], s.faturamento)}</select></label>
          ${param("imp_total", "% imposto · tudo pela P3", "medida")}
          ${param("imp_servico", "% imposto · NF de serviço", "medida")}
          ${caixa("valor_contratado", "Valor contratado (R$)", "dinheiro", 'placeholder="vazio = preço sugerido"')}</div>` : `<div class="grid-form">
          ${caixa("imposto_pct", "% impostos", "medida", 'placeholder="0"')}${caixa("admin_pct", "% administração de obra", "medida", 'placeholder="0"')}${caixa("gestao_pct", "% desenvolvimento/gestão", "medida", 'placeholder="0"')}${caixa("desconto", "Desconto / ajuste (R$)")}
          ${caixa("valor_contratado", "Valor contratado (R$)", "dinheiro", 'placeholder="vazio = CAPEX"', "<small>quando há valor fechado para a implantação</small>")}</div>`) + `
        <div class="ob-itens-wrap"><table class="ob-itens"><thead><tr><th>Categoria</th><th>Item</th><th>Un.</th><th class="right">Qtd</th><th class="right">Custo unit.</th><th title="Leva imposto">Imp.</th><th>Fornecedor</th><th class="right">Total</th><th></th></tr></thead><tbody id="obItens"></tbody></table></div>
        <p class="ob-acoes"><button type="button" class="btn sm" id="obAddItem">+ Item</button><button type="button" class="btn sm ${solar ? "primary" : "ghost"}" id="obModelo">${solar ? "Calcular pela planilha" : "Trazer itens do modelo"}</button><label class="muted"><input type="checkbox" id="obZerados"> mostrar itens zerados</label></p>
        <table class="ob-capex" id="obCapex"></table>`;
      $$("[data-o]", box).forEach(i => i.oninput = () => {
        o[i.dataset.o] = lerCampo(i);
        if (i.dataset.o === "kwp") { const pot = $('#obPot [name="kwp"]', bg); if (pot) pot.value = i.value; }
        resumo();
      });
      $$("[data-s]", box).forEach(i => { i[i.tagName === "SELECT" ? "onchange" : "oninput"] = () => { o.solar = { ...solarDe(o), [i.dataset.s]: lerCampo(i) }; resumo(); }; });
      const zerados = $("#obZerados", box);
      zerados.checked = !o.id;
      for (const ev of ["input", "change"]) zerados.addEventListener(ev, e => e.stopPropagation()); // só muda a vista, não a obra
      // Quantidade em kWp, kW ou km aceita "5.445" como 5,445; nas outras unidades o ponto é milhar.
      const tipoQtd = it => /^k(w|m)/i.test(it.unid || "") ? "medida" : "dinheiro";
      const linhasItens = () => {
        $("#obItens", box).innerHTML = o.itens.map((it, i) => `<tr data-i="${i}" ${!zerados.checked && !n(it.qtd) && it.item ? "hidden" : ""}>
          <td><select data-k="categoria">${opts([...new Set([...(it.categoria ? [it.categoria] : []), ...CATEGORIAS])].map(c => [c, c]), it.categoria || "Outros")}</select></td>
          <td><input data-k="item" value="${esc(it.item || "")}" style="min-width:170px"></td><td><input data-k="unid" value="${esc(it.unid || "un")}" style="width:46px"></td>
          <td><input data-k="qtd" inputmode="decimal" data-num="${tipoQtd(it)}" value="${esc(N.campo(it.qtd ?? 0))}" class="right" style="width:62px" aria-label="Quantidade de ${esc(it.item || "item")}"></td><td><input data-k="unit" inputmode="decimal" data-num="dinheiro" value="${esc(N.campo(it.unit ?? 0))}" class="right" style="width:96px" aria-label="Custo unitário de ${esc(it.item || "item")}"></td>
          <td style="text-align:center"><input type="checkbox" data-k="imp" ${it.imp === false ? "" : "checked"}></td><td><input data-k="fornecedor" value="${esc(it.fornecedor || "")}" style="width:110px"></td>
          <td class="right" data-tot="${i}"></td><td><button type="button" class="btn ghost sm" data-del="${i}" aria-label="Tirar item">✕</button></td></tr>`).join("");
        $$("#obItens [data-k]", box).forEach(inp => { const ev = inp.type === "checkbox" || inp.tagName === "SELECT" ? "onchange" : "oninput"; inp[ev] = () => { const tr = inp.closest("tr"), it = o.itens[tr.dataset.i]; it[inp.dataset.k] = inp.type === "checkbox" ? inp.checked : lerCampo(inp); if (inp.dataset.k === "unid") { const q = $('[data-k="qtd"]', tr); q.dataset.num = tipoQtd(it); it.qtd = lerCampo(q); } resumo(); }; });
        $$("#obItens [data-del]", box).forEach(b => b.onclick = () => { o.itens.splice(Number(b.dataset.del), 1); linhasItens(); resumo(); mexeu(); });
        resumo();
      };
      zerados.onchange = linhasItens;
      $("#obAddItem", box).onclick = () => { o.itens.push({ categoria: "Outros", item: "", unid: "un", qtd: 1, unit: 0, imp: true }); linhasItens(); $('[data-k="item"]', $$("#obItens tr", box).pop()).focus(); };
      $("#obModelo", box).onclick = () => {
        mexeu();
        if (solar) { if (!n(o.kwp)) return toast("Informe a potência (kWp) da obra.", "bad"); aplicarModeloSolar(o); zerados.checked = true; linhasItens(); return toast("Itens calculados pela planilha de obra solar.", "ok"); }
        const tem = new Set(o.itens.map(i => i.item)); MODELO.filter(m => !tem.has(m.item)).forEach(m => o.itens.push({ ...m })); zerados.checked = true; linhasItens();
      };
      linhasItens();
    };

    const lanc = () => {
      const box = $("#obLanc", bg);
      box.innerHTML = `${o.lancamentos.length ? `<div class="ob-itens-wrap"><table class="ob-itens"><thead><tr><th>Data</th><th>Tipo</th><th>Descrição</th><th>Fornecedor / pagador</th><th class="right">Valor</th><th></th></tr></thead><tbody>
        ${o.lancamentos.map((l, i) => `<tr data-i="${i}"><td><input type="date" data-k="data" value="${esc(l.data || "")}"></td>
          <td><select data-k="tipo">${opts([["pagamento", "Pagamento"], ["recebimento", "Recebimento"]], l.tipo || "pagamento")}</select></td>
          <td><input data-k="descricao" value="${esc(l.descricao || "")}" style="min-width:160px"></td><td><input data-k="parte" value="${esc(l.parte || "")}" style="width:130px"></td>
          <td><input data-k="valor" inputmode="decimal" data-num="dinheiro" class="right" value="${esc(N.campo(l.valor))}" style="width:100px" aria-label="Valor de ${esc(l.descricao || "lançamento")}"></td><td style="white-space:nowrap">${l.anexo && l.anexo.caminho ? `<button type="button" class="btn ghost sm" data-anexo="${i}" title="${esc(l.anexo.nome || "comprovante")}" aria-label="Abrir comprovante">📎</button>` : ""}<button type="button" class="btn ghost sm" data-del="${i}" aria-label="Tirar lançamento">✕</button></td></tr>`).join("")}
        </tbody></table></div>` : ""}
        <p class="ob-acoes"><button type="button" class="btn sm" data-novo="pagamento">+ Pagamento</button><button type="button" class="btn sm" data-novo="recebimento">+ Recebimento</button>
          <label class="btn sm" for="obComp">+ Comprovante (PDF ou foto)</label><input type="file" id="obComp" accept="image/*,application/pdf,.pdf" multiple hidden><span class="muted" id="obCompAviso"></span></p>`;
      $$("[data-anexo]", box).forEach(b => b.onclick = () => window.P3_COMPROVANTE.abrirAnexo(o.lancamentos[b.dataset.anexo].anexo.caminho));
      $("#obComp", box).onchange = async e => {
        const arquivos = [...e.target.files]; e.target.value = "";
        if (!o.id) return toast("Salve a obra primeiro; depois anexe os comprovantes.", "bad");
        const C = window.P3_COMPROVANTE, av = $("#obCompAviso", box);
        for (const f of arquivos) {
          try {
            av.textContent = `Lendo ${f.name}…`;
            let campos = { tipo: "pagamento", data: "", valor: "", parte: "", descricao: f.name };
            try { campos = C.interpretar(await C.ler(f, a => { av.textContent = a; }), f.name); } catch (_) { }
            av.textContent = "Guardando o arquivo…";
            const anexo = await C.anexar(o.id, f);
            const novo = { id: novoId(), data: campos.data || window.P3.hoje(), tipo: campos.tipo, descricao: campos.descricao, parte: campos.parte, valor: campos.valor || "", anexo };
            if (C.parecido(o.lancamentos, novo)) toast(`${f.name}: já existe um lançamento com o mesmo valor e a mesma data. Confira antes de salvar.`, "bad");
            o.lancamentos.push(novo);
          } catch (err) { toast(err.message, "bad"); }
        }
        lanc(); resumo();
        const av2 = $("#obCompAviso", bg); if (av2) av2.textContent = arquivos.length ? "Confira o que foi lido e salve a obra." : "";
      };
      $$("[data-k]", box).forEach(inp => { inp[inp.tagName === "SELECT" ? "onchange" : "oninput"] = () => { o.lancamentos[inp.closest("tr").dataset.i][inp.dataset.k] = lerCampo(inp); resumo(); }; });
      $$("[data-del]", box).forEach(b => b.onclick = () => { o.lancamentos.splice(Number(b.dataset.del), 1); lanc(); resumo(); mexeu(); });
      $$("[data-novo]", box).forEach(b => b.onclick = () => { o.lancamentos.push({ id: novoId(), data: window.P3.hoje(), tipo: b.dataset.novo, descricao: "", parte: "", valor: "" }); lanc(); $$('[data-k="descricao"]', box).pop().focus(); });
    };

    $$("[data-modo]", bg).forEach(b => b.onclick = async () => {
      if (b.dataset.modo === o.modo) return;
      o.tipo = $('#obDados [name="tipo"]', bg).value; o.kwp = lerCampo($('#obPot [name="kwp"]', bg));
      if (b.dataset.modo === "simples") {
        // Do detalhado para o valor fechado: leva a venda e o custo calculados e guarda os itens para quando voltar.
        const c = calc(o), q = o.itens.filter(i => n(i.qtd) * n(i.unit)).length;
        if (q && !await confirmar("Trocar para valor fechado", `A venda (${brl(c.venda)}) e o custo (${brl(c.custo)}) do orçamento viram os valores fechados e você pode mudar os dois. ${q === 1 ? "O item continua guardado e volta" : `Os ${q} itens continuam guardados e voltam`} se você escolher "Orçamento detalhado" de novo.`, "Trocar")) return;
        if (q) { o.venda = Math.round(c.venda * 100) / 100; o.custo = c.semCusto ? "" : Math.round(c.custo * 100) / 100; o.custo_material = o.custo_mao_obra = o.custo_outros = ""; }
      }
      o.modo = b.dataset.modo;
      if (o.modo === "detalhado" && !o.itens.length) {
        if (ehSolar(o)) { o.itens = []; aplicarModeloSolar(o); }
        else { o.itens = MODELO.map(i => ({ ...i })); if (o.imposto_pct == null || o.imposto_pct === "") o.imposto_pct = 6; }
      }
      mexeu(); valores();
    });
    // Mudar o tipo (carregador × solar) troca o modelo de custos: as linhas sem valor do modelo anterior saem.
    $('#obDados [name="tipo"]', bg).addEventListener("input", e => { const antes = ehSolar(o); o.tipo = e.target.value; if (o.modo === "detalhado" && antes !== ehSolar(o)) { o.itens = itensUteis(o); valores(); } else resumo(); });
    $('#obPot [name="kwp"]', bg).addEventListener("input", e => { o.kwp = lerCampo(e.target); const k = $('#obValores [data-o="kwp"]', bg); if (k) k.value = e.target.value; resumo(); });
    if ($("#obExcluir", bg)) $("#obExcluir", bg).onclick = async () => {
      if (!await confirmar("Excluir obra", `A obra <b>${esc(o.nome)}</b> e os lançamentos dela saem da base. Fica registrado na auditoria.`, "Excluir")) return;
      try { await api(`obras/${encodeURIComponent(o.id)}`, { method: "DELETE" }); $('[data-x]:not([data-x="topo"])', bg).click(); toast("Obra excluída.", "ok"); render(main); } catch (e) { toast(e.message, "bad"); }
    };
    if (o.id) ligados(o, bg);
    valores(); lanc();
    inicial = coletar();
    if (await p) { toast("Obra salva.", "ok"); render(main); }
  }

  // O que está ligado à obra: a proposta de onde ela saiu e as tarefas (com a cobrança que cada uma gerou).
  async function ligados(o, bg) {
    const V = window.P3.ver, agendar = $("#obAgendar", bg);
    const tarefas = async () => {
      const box = $("#obTarefas", bg); if (!box) return;
      const ts = (await api("tarefas").catch(() => [])).filter(t => t.origem_tipo === "obra" && t.origem_id === o.id)
        .sort((a, b) => (a.status === "concluida") - (b.status === "concluida") || String(a.prazo || "9999").localeCompare(String(b.prazo || "9999")));
      const linha = t => `<li>${V.tarefa(t.id, t.titulo)} <span class="muted">${esc([t.responsavel, t.prazo ? `prazo ${fmt.data(t.prazo)}` : "", t.status === "concluida" ? "concluída" : t.status === "entregue" ? "entregue" : ""].filter(Boolean).join(" · "))}</span>${t.cobranca_id ? ` · ${V.conta(t.cobranca_id, "ver a cobrança")}` : ""}</li>`;
      box.innerHTML = ts.length ? `<details class="ob-mais" ${ts.some(t => t.status !== "concluida") ? "open" : ""}><summary>Tarefas desta obra (${ts.length})</summary><ul class="ob-prox">${ts.map(linha).join("")}</ul></details>` : "";
    };
    agendar.onclick = async () => {
      await window.P3_TAREFAS.agendar("obra", o.id);
      tarefas();
    };
    tarefas();
    let r = {};
    try { r = await window.P3_SB.from("propostas").select("id,numero").eq("obra_id", o.id); } catch (_) { } // sem o atalho, a obra abre igual
    const el = $("#obProposta", bg);
    if (el && r.data) el.innerHTML = r.data.map(p => `<a class="btn sm" href="${window.P3.rota("propostas", p.id)}">Proposta ${esc(p.numero || "de origem")}</a>`).join("");
  }

  // A proposta solar usa a mesma planilha de custos de obra solar (views-propostas.js).
  window.P3_OBRA_SOLAR = { modeloSolar, aplicarModeloSolar, calc, SOLAR_PADRAO };
  window.P3_OBRAS = { calc, itensUteis, juntarLancamentos, montarGravacao, conferirNumeros, novoId };
  window.P3.register("obras", { render });
})();

// Gerador de propostas comerciais da P3 Energy: carregador EV, gestão de recarga, energia solar e solar com bateria.
// Segue os modelos da P3,
// sempre com a marca P3 Energy (nunca "P3 Recharge"). A proposta é um conjunto de páginas 16:9 que vira PDF pela impressão.
(function () {
  "use strict";
  const { esc, $, $$, fmt, api, toast, opts, confirmar } = window.P3;
  const N = window.P3.num, n = v => N.valor(v); // vazio vale 0 nas contas
  const lerNum = el => N.valor(el.value, el.dataset.num); // campo digitado, no tipo que ele declara em data-num
  const semAcento = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  // Lista sem os "dados" (as fotos ficam lá dentro e pesam): só as colunas pedidas. Se não der, vai pelo caminho comum.
  async function leve(tabela, colunas) {
    try { const r = await window.P3_SB.from(tabela).select(colunas).order("id").range(0, 999); if (!r.error && r.data.length < 1000) return r.data; } catch (_) { }
    return api(tabela);
  }
  // Próximo número do ano (P3-2026-001). Se outra pessoa salvou junto e pegou o mesmo, quem gravou depois troca.
  async function numeroNovo(tabela, pre) {
    const inicio = `${pre}-${new Date().getFullYear()}-`, todas = await leve(tabela, "id,numero");
    const doAno = todas.map(x => String(x.numero || "")).filter(x => x.startsWith(inicio)).map(x => Number(x.slice(inicio.length)) || 0);
    return inicio + String(Math.max(0, ...doAno) + 1).padStart(3, "0");
  }
  async function criarNumerado(tabela, pre, corpo) {
    let r = await api(tabela, { method: "POST", body: { ...corpo, numero: await numeroNovo(tabela, pre) } });
    try {
      for (let i = 0; i < 3; i++) {
        const iguais = (await leve(tabela, "id,numero,criado_em")).filter(x => x.numero === r.numero);
        const primeiro = iguais.sort((a, b) => String(a.criado_em).localeCompare(String(b.criado_em)) || String(a.id).localeCompare(String(b.id)))[0];
        if (!primeiro || primeiro.id === r.id) break;
        r = await api(`${tabela}/${encodeURIComponent(r.id)}`, { method: "PUT", body: { numero: await numeroNovo(tabela, pre) } });
      }
    } catch (_) { } // já está gravado: a conferência do número não pode parecer que falhou
    return r;
  }
  const r2 = v => Math.round(v * 100) / 100;
  const brl = v => fmt.brl(v);
  const num = (v, d = 0) => (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
  const numx = v => (Number(v) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 }); // até 2 casas, sem zeros sobrando
  const linhas = s => String(s || "").split("\n").map(x => x.trim()).filter(Boolean);
  const hoje = () => window.P3.hoje();
  const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const dataLonga = iso => { const [a, m, d] = String(iso || hoje()).split("-").map(Number); return `${d} de ${MESES[m - 1]} de ${a}`; };
  const mesAno = iso => { const [a, m] = String(iso || hoje()).split("-").map(Number); return `${MESES[m - 1]} ${a}`; };

  const TIPOS = { solar: "Energia solar", bateria: "Bateria (com ou sem solar)", ev: "Carregador EV", gestao: "Gestão de recarga", manutencao: "Manutenção", analisador: "Analisador de energia", arrendamento: "Arrendamento de usina" };
  const AR = window.P3_ARREND; // proposta de arrendamento (nasce da Projeção)
  const STATUS = { rascunho: ["Rascunho", ""], enviada: ["Enviada", "info"], aceita: ["Aceita", "ok"], executada: ["Executada", "ok"], recusada: ["Recusada", "bad"] };
  const VENDEDORES = {
    eduardo: { nome: "Eduardo Berger Prochet", tel: "(43) 98861-7800", email: "eduardo@p3energy.com.br" },
    rafael: { nome: "Rafael Berger Prochet", tel: "(43) 99925-8220", email: "rafael@p3energy.com.br" }
  };
  const CNPJ = "45.173.949/0001-21";
  const DISPONIBILIDADE = { mono: 30, bi: 50, tri: 100 };
  const GER_PADRAO = { telhado: 108.3, solo: 120.8 }; // kWh por kWp ao mês (planilha da P3: 1.300 e 1.450 por ano) // kWh mínimos cobrados pela concessionária

  // Valores de partida de cada tipo (tudo editável na tela).
  const COMUM = { cliente: "", cidade: "Londrina", data: "", validade_dias: 15, vendedor: "eduardo", logo_cliente: "", foto_capa: "", layout_img: "", fechamento: "" };
  const PADRAO = {
    solar: {
      consumo_kwh: 1000, conta_atual: 1000, fase: "bi", fio_b_pct: 14, custo_com_solar: "",
      qtd_modulos: 16, modulo_w: 620, modulo_marca: "Canadian", inversor: "1 inversor Canadian 7 kW", fator_kwh_kwp: 105, estrutura: "Telhado",
      // Telhado × solo geram diferente (planilha da P3: 1.300 e 1.450 kWh por kWp ao ano; pela cidade, PVGIS de cada montagem).
      // Simultaneidade: parte da geração consumida na hora, que não passa pela rede nem paga Fio B.
      instalacao: "telhado", simultaneidade: 0, ger_telhado: "", ger_solo: "", fatura_info: "",
      // Economia pela Lei 14.300 (eco_v2): tarifas da ANEEL por distribuidora/subgrupo, Grupo A ou B, Fio B escalonado.
      eco_v2: false, mostrar_economia: true, grupo: "B", distribuidora: "COPEL-DIS", subgrupo: "B1", subgrupo_a: "A4", modalidade: "Verde", icms_pct: 19, pis_cofins_pct: 5, aneel: null,
      tarifa_kwh: "", fio_b_kwh: "", fio_b_parcela: 28, ilum_publica: 0, regra: "gd2", ano_inicio: "", fatura_uso: "tudo", fat: null,
      ucs: [], demanda_kw: 0, tar_demanda: "", consumo_fp: 0, consumo_p: 0, tar_fp: "", tar_p: "", fio_fp: "", fio_p: "", te_fp: "", te_p: "",
      garantia_modulo: "12 anos contra defeito de fabricação e 25 anos de garantia de performance", garantia_inversor: "10 anos contra defeito de fabricação",
      valor_equip: 0, valor_impl: 0, avista: "", parcelas: "3, 6, 12", juros_parcela: 3, prazo: "2 meses",
      // Pagamento separado: cada parte com seu à vista e seu parcelado, e tudo junto.
      pag_separado: true, pag_junto: true,
      // Várias opções numa proposta só: esta é a opção 1 e as outras são propostas do gerador, pelos números.
      opcao_nome: "", opcoes_de: "",
      avista_equip: "", parcelas_equip: "3, 6, 12", juros_equip: 3,
      avista_bat: "", parcelas_bat: "3, 6, 12", juros_bat: 3,
      avista_impl: "", parcelas_impl: "3", juros_impl: 0,
      pagamento_obs: "Sujeito à validação da estrutura do telhado.", reajuste: 5, degradacao: 0.5, anos: 25,
      // Custo da obra pela planilha de obra solar (o mesmo modelo da tela Obras). Não aparece no PDF.
      c_instalacao: "telhado", c_km: 0, c_viagens_eng: 1, c_viagens_equipe: 1, c_pessoas: 4, c_dias: 5, c_margem_kwp: 620, c_faturamento: "p3", c_imp_total: 5.93, c_imp_servico: 16.33,
      c_kit: 0, c_bateria: 0, c_estrutura: 0, c_transformador: 0, c_padrao: 0, c_descarregamento: 0, c_conexao: 0, c_comissao: 0, c_terrenista: 0
    },
    ev: {
      qtd: 1, corrente: "AC", potencia_kw: 7, modelo: "Livoltek 7,3 kW", clamper: true, quadro: true, desligamento: true,
      conexao: "Conexão a partir do ponto de espera saindo do quadro geral.", escopo_extra: "", objetivo: "",
      justificativa_titulo: "", justificativa: "", operacao: true,
      investimento: [
        { descricao: "Equipamentos e materiais elétricos", detalhe: "Carregador Livoltek 7,3 kW · cabo e infraestrutura antichama · Mobi Smart Clamper", valor: 0 },
        { descricao: "Engenharia e implantação", detalhe: "Conexão e proteções · configuração, testes e comissionamento", valor: 0 }
      ],
      software_mensal: 30, manutencao_mensal: 100, manutencao_opcional: true,
      pag_separado: false, pag_junto: true, avista: "", parcelas: "", juros_parcela: 0,
      variaveis: "8 a 10% sobre o faturamento — software e gateway de cobrança\n10% sobre o faturamento — gestão operacional da P3",
      pagamento: "40% na assinatura do contrato\n40% na entrega dos materiais para início das obras\n20% na ligação do carregador",
      resp_p3: "Fornecimento e instalação dos carregadores\nQuadro dedicado, proteção e botoeiras de emergência\nInfraestrutura elétrica a partir do ponto de espera\nConfiguração, testes e comissionamento\nManutenção preventiva P3",
      resp_cliente: "Disponibilizar o ponto de espera para conexão\nLiberar a área para execução da instalação\nFornecimento de internet"
    }
  };
  // Gestão de recarga: carregadores que já são do cliente, operados pela P3 por uma taxa única sobre o faturamento.
  // Não tem investimento; a taxa cobre a plataforma, as notas fiscais, os custos de transação e a gestão.
  PADRAO.gestao = {
    taxa_pct: 20, qtd: 0, exemplo: 1000, objetivo: "",
    inclusos: "Plataforma de recarga: contratada e paga pela P3\nNotas fiscais: emissão feita pela própria plataforma\nCustos de transação: taxas dos pagamentos feitos pelos motoristas\nGestão da P3: operação, acompanhamento, suporte e relatórios",
    exclusos: "Energia elétrica consumida pelos carregadores\nImpostos sobre o faturamento da recarga\nInternet no local\nPeças, reparos e manutenção dos carregadores",
    resp_p3: "Contratação e pagamento da plataforma de recarga\nConfiguração dos carregadores e da cobrança na plataforma\nEmissão das notas fiscais por meio da plataforma\nAcompanhamento da operação e suporte\nRelatório mensal de uso e faturamento",
    resp_cliente: "Manter os carregadores energizados e com internet\nManter as vagas livres para a recarga\nDefinir com a P3 o preço cobrado do motorista\nAvisar a P3 sobre qualquer problema no local"
  };
  // Manutenção (O&M) pela planilha "CONTROLE O & M": preventiva, monitoramento, limpeza e visita técnica avulsas.
  PADRAO.manutencao = {
    kwp: 5, modulos: "", estrutura: "telhado", km: 0, beneficiarias: 0, endereco: "",
    srv_preventiva: true, srv_monitoramento: false, srv_limpeza: false, srv_visita: false,
    pag_3x: true, pag_12x: false, garantia_meses: 3,
    fiscal_pct: 6, markup_3x: 60, markup_anual: 50, markup_avulso: 50, arredondar: true, tarifa_kwh: 0.82,
    inclusos: "Visita técnica com check-list completo\nReaperto dos grampos de fixação dos módulos\nRevisão da força mecânica nas estruturas do sistema\nLimpeza e reaperto dos terminais elétricos\nLimpeza da carcaça e dos exaustores do inversor\nLimpeza dos módulos (1 vez ao ano)",
    exclusos: "Substituição de componentes\nHospedagem e alimentação\nLimpeza dos módulos mais de 1 vez ao ano\nDeslocamento mais de 1 vez ao ano"
  };
  // Análise de energia: aluguel do analisador da P3 (garras de tensão + TCs no quadro), por período (dia, semana ou mês)
  // ou por equipamento medido, com instalação, retirada e relatório exportado. Preços vazios = calculados pela calculadora.
  PADRAO.analisador = {
    equip_modelo: "Analisador de energia", equip_corrente: "", geracao_propria: false, endereco: "",
    modo: "periodo", periodo_un: "semana", periodo_qtd: 1, equipamentos: [],
    preco_dia: "", preco_semana: "", preco_mes: "", visitas: "", km: 0, preco_ponto: 0,
    horas_relatorio: 4, horas_rel_equip: 1, valor_hora: 150, art: false, art_valor: 0, reposicao: "",
    // Calculadora (não sai no PDF): o analisador se paga em vida_anos alugando dias_ano por ano.
    valor_equip: 30000, vida_anos: 5, dias_ano: 100, margem_aluguel: 150, desc_semana: 40, desc_mes: 65,
    km_custo: 1.75, custo_hora: 60, horas_visita: 2, markup_servico: 50, fiscal_pct: 6, arredondar: true,
    objetivo: "",
    pagamento: "50% na instalação do analisador\n50% na entrega do relatório",
    resp_p3: "Instalação das garras de tensão e dos TCs no quadro, com segurança (NR-10)\nConfiguração do analisador e conferência das leituras\nRetirada do equipamento ao fim da medição\nExportação dos dados e relatório técnico com a análise",
    resp_cliente: "Acesso seguro ao quadro elétrico no dia da instalação e da retirada\nGuarda do equipamento no local durante a medição (responde por dano, furto ou perda)\nNão desligar nem mexer no analisador durante a medição\nInformar a rotina de funcionamento dos equipamentos no período"
  };
  PADRAO.arrendamento = AR ? AR.PADRAO : {};
  PADRAO.bateria = { ...PADRAO.solar, bat_qtd: 1, bat_kwh: 10, bat_modelo: "Bateria de lítio LiFePO4", inv_hibrido: "Inversor híbrido", carga_critica_kw: 2, valor_bateria: 0, bat_garantia: "10 anos ou 6.000 ciclos", cargas: [], cargas_pdf: true,
    // bat_modo: "solar" = solar + bateria; "bateria" = só bateria (sem solar); "ambas" = as duas opções na mesma proposta.
    bat_modo: "solar", valor_impl_bat: 0 };
  // Calculadora de cargas do backup: potência típica (W), horas ligado durante a falta, % do tempo que o aparelho
  // puxa de verdade (compressor de geladeira/freezer/ar liga e desliga) e o pico na partida (motor puxa 3 a 5×).
  // Ar-condicionado vai em BTU: inverter ~0,09 W por BTU (12.000 BTU ≈ 1.080 W), convencional ~0,10.
  const APARELHOS = [
    { nome: "Lâmpada LED", w: 9, h: 6, uso: 100, partida: 1 },
    { nome: "Geladeira", w: 150, h: 8, uso: 40, partida: 5 },
    { nome: "Geladeira duplex / frost free", w: 250, h: 8, uso: 40, partida: 5 },
    { nome: "Freezer", w: 200, h: 8, uso: 45, partida: 5 },
    // Cervejeira (ex.: Electrolux): compressor pequeno, liga e desliga como a geladeira.
    { nome: "Cervejeira", w: 150, h: 8, uso: 40, partida: 5 },
    { nome: "Ar-condicionado inverter", btu: 12000, fbtu: 0.09, h: 4, uso: 70, partida: 1.3 },
    { nome: "Ar-condicionado convencional", btu: 12000, fbtu: 0.1, h: 4, uso: 80, partida: 5 },
    // Cassete de teto (área gourmet, salão): o comum é 36.000 BTU inverter ≈ 3,2 kW.
    { nome: "Ar-condicionado cassete inverter", btu: 36000, fbtu: 0.09, h: 4, uso: 70, partida: 1.3 },
    { nome: "Iluminação do jardim LED (por ponto)", w: 20, h: 6, uso: 100, partida: 1 },
    { nome: "Ventilador", w: 80, h: 6, uso: 100, partida: 1 },
    { nome: "TV", w: 100, h: 4, uso: 100, partida: 1 },
    { nome: "Internet (roteador e modem)", w: 20, h: 8, uso: 100, partida: 1 },
    { nome: "Notebook", w: 65, h: 4, uso: 100, partida: 1 },
    { nome: "Computador de mesa", w: 250, h: 4, uso: 100, partida: 1 },
    { nome: "Câmeras / alarme", w: 40, h: 8, uso: 100, partida: 1 },
    { nome: "Portão eletrônico", w: 350, h: 0.2, uso: 100, partida: 6 },
    { nome: "Bomba d'água 1/2 cv", w: 450, h: 1, uso: 100, partida: 6 },
    { nome: "Micro-ondas", w: 1200, h: 0.3, uso: 100, partida: 1 },
    { nome: "Forno elétrico", w: 1800, h: 0.5, uso: 70, partida: 1 },
    { nome: "Máquina de lavar", w: 500, h: 1, uso: 60, partida: 3 },
    { nome: "Chuveiro elétrico", w: 5500, h: 0.5, uso: 100, partida: 1 },
    { nome: "Outro aparelho", w: 100, h: 4, uso: 100, partida: 1 }
  ];
  // Motor em CV digitado pelo usuário: 1 CV ≈ 750 W (premissa do áudio; a referência é 735,5 W por CV).
  const W_POR_CV = 750;
  const MOTOR_CV = { nome: "Motor em CV", w: W_POR_CV, h: 4, uso: 100, partida: 6, fase: 1 };
  // Subgrupo Leiteria (emergência, sem tensão/fases/corrente de partida/rendimento confirmados).
  // Valores do áudio: bomba de vácuo 5 CV (faixa usual 3 a 5, inicial 6 a 7 com lâmpada), transferidora 0,5 CV,
  // compressor do resfriador 4 CV. Conversão usada: 750 W por CV (premissa do áudio; a referência NIST é
  // 735,5 W por CV). Não funcionam ao mesmo tempo: primeiro ordenha, depois resfriador.
  // Cada equipamento tem variações (var: [rótulo, W]); "w" é a variação padrão. Demais itens: ESTIMATIVAS,
  // validar com a placa antes de enviar proposta. A potência continua editável na linha.
  const LEITERIA = [
    { nome: "Bomba de vácuo da ordenha", w: 3750, h: 4, uso: 100, partida: 6, fase: 1,
      var: [["1 CV", 750], ["2 CV", 1500], ["3 CV", 2250], ["4 CV", 3000], ["5 CV", 3750], ["7 CV", 5250], ["6 kW", 6000]] },
    { nome: "Bomba transferidora de leite", w: 375, h: 4, uso: 100, partida: 6, fase: 1,
      var: [["0,5 CV", 375], ["0,75 CV", 560], ["1 CV", 750]] },
    { nome: "Iluminação LED da sala de ordenha", w: 60, h: 4, uso: 100, partida: 1, fase: 1,
      var: [["30 W", 30], ["60 W", 60], ["120 W", 120], ["200 W", 200]] },
    { nome: "Compressor do resfriador de leite", w: 3000, h: 3, uso: 100, partida: 5, fase: 2,
      var: [["1 CV", 750], ["2 CV", 1500], ["3 CV", 2250], ["4 CV", 3000], ["5 CV", 3750], ["6 CV", 4500]] },
    { nome: "Aquecedor de água para limpeza", w: 2700, h: 0.5, uso: 100, partida: 1, fase: 1,
      var: [["2.000 W", 2000], ["2.700 W", 2700], ["4.000 W", 4000], ["6.000 W", 6000]] },
    { nome: "Bomba de água para dessedentação", w: 750, h: 4, uso: 100, partida: 6, fase: 1,
      var: [["0,5 CV", 375], ["1 CV", 750], ["2 CV", 1500], ["3 CV", 2250]] },
    { nome: "Exaustor / ventilação do galpão", w: 150, h: 4, uso: 100, partida: 6, fase: 1,
      var: [["150 W", 150], ["0,5 CV", 375], ["1 CV", 750]] }
  ];
  // Nome da linha com a variação: "Bomba de vácuo da ordenha (5 CV)".
  const rotuloVar = (a, w) => ((a.var || []).find(v => v[1] === w) || [])[0] || "";
  const nomeVar = (a, w) => rotuloVar(a, w) ? `${a.nome} (${rotuloVar(a, w)})` : a.nome;
  const catDe = c => /^l\d+$/.test(String(c.cat || "")) ? LEITERIA[Number(String(c.cat).slice(1))] : null;
  // Linha com CV (só motor personalizado): o campo CV define a potência (CV × 750 W).
  const cvBox = (c, i) => c.cv === undefined ? "" : `<input data-cvi="${i}" type="number" step="0.5" min="0" inputmode="decimal" value="${esc(String(c.cv ?? ""))}" aria-label="Potência em CV" title="Cavalos (CV): a potência vira CV × 750 W" style="width:72px">`;
  // ───────── Arranque (partida) dos motores · premissas e fontes no quadro "Premissas e fontes do arranque" ─────────
  // Ip/In = corrente de partida ÷ corrente nominal. Partida direta: WEG 5 a 8× (usamos 6, o "típico" da Cummins);
  // compressor de resfriador/geladeira ~5× (Copeland ZF06K4E, tanque de leite: 61 A ÷ 12,2 A). Soft-starter (≈3×) e
  // inversor de frequência (≈1,5×) dependem do ajuste: são estimativas.
  // O inversor limita corrente, então a partida conta em kVA: kVA rodando = W elétrico ÷ FP; partida = kVA × Ip/In.
  // CV é potência no eixo: a rede entrega CV × 750 W ÷ rendimento. W digitado é potência elétrica (da rede).
  const REND_MOTOR = 0.85, FP_MOTOR = 0.8;
  const METODOS = { direta: "Partida direta", soft: "Soft-starter (≈3×)", vfd: "Inversor de frequência (≈1,5×)" };
  const IPIN = { soft: 3, vfd: 1.5 };
  const eixoDe = c => c.cv !== undefined || (!!catDe(c) && /CV$/.test(rotuloVar(catDe(c), n(c.w))));
  function linhaCalc(c) {
    const ehMotor = n(c.partida) > 1 || !!c.metodo, eixo = eixoDe(c);
    const wEl = wCarga(c) / (eixo ? REND_MOTOR : 1), qtd = n(c.qtd), uso = c.uso === "" || c.uso == null ? 100 : n(c.uso);
    const kvaRun = wEl * qtd / (ehMotor ? FP_MOTOR : 1) / 1000, ipin = Math.max(1, n(c.partida) || 1);
    return { wEl, pot: wEl * qtd, kwh: wEl * qtd * n(c.h) * uso / 100 / 1000, kvaRun, kvaPartida: kvaRun * ipin, extraKva: kvaRun * (ipin - 1), ehMotor, eixo };
  }
  // Consumo da linha na falta (potência elétrica × qtd × horas × % de uso) e, nos motores, a partida em kVA.
  const kwhTxt = c => { const l = linhaCalc(c); return l.kwh > 0 ? `<small class="muted" style="white-space:nowrap;align-self:center">≈ ${num(l.kwh, 1)} kWh na falta${l.extraKva > 0 ? ` · partida ≈ ${num(l.kvaPartida, 1)} kVA` : ""}</small>` : ""; };
  // Inversor: só a potência. A marca/modelo vai escrita no "Inversor híbrido (nome na proposta)"; o fornecedor
  // se decide depois. Sem surto informado, usa 2× a nominal por 10 s, o comum nos híbridos (ex.: Deye SG04LP3/SG01LP1).
  const SURTO_PADRAO = 2, SURTO_S_PADRAO = 10;
  const fasesInv = d => String(d.inv_fases || "1");
  // Inversores cadastrados (datasheets WEG W20). surtoKva = o que a folha garante para partida/pico; s = por quanto tempo.
  // SIW200H S075: a partida de motor vem em LRA (110 A com bateria CB100 ≈ 24,2 kVA em 220 V; 69,8 A com uma CB050).
  // SIW400H: só o pico de 60 s (1,2× em 380/220 V); em rede 220/127 V a potência cai quase à metade.
  // Trifásico WEG: cada fase entrega 1/3 do total (corrente máxima por fase da folha).
  const WEG_INV = [
    { id: "weg-s075", nome: "WEG SIW200H S075 · 7,5 kW split-phase 110/220 V", nomeProposta: "WEG SIW200H S075 W20 (7,5 kW)", kw: 7.5, surtoKva: 24.2, s: 0, fases: 1, porFase: 1,
      nota: "partida de motor da folha: 110 A de LRA com bateria CB100 (≈ 24,2 kVA em 220 V); com uma CB050 só, 69,8 A (≈ 15,4 kVA) e o backup cai para 5,2 kW" },
    { id: "weg-t015-380", nome: "WEG SIW400H T015 · 15 kW trifásico, rede 380/220 V", nomeProposta: "WEG SIW400H T015 W20 (15 kW)", kw: 15, surtoKva: 18, s: 60, fases: 3, porFase: 1 / 3 },
    { id: "weg-t015-220", nome: "WEG SIW400H T015 · trifásico, rede 220/127 V (8,6 kVA)", nomeProposta: "WEG SIW400H T015 W20", kw: 8.6, surtoKva: 9.5, s: 60, fases: 3, porFase: 1 / 3 },
    { id: "weg-t030-380", nome: "WEG SIW400H T030 · 30 kW trifásico, rede 380/220 V", nomeProposta: "WEG SIW400H T030 W20 (30 kW)", kw: 30, surtoKva: 36, s: 60, fases: 3, porFase: 1 / 3 },
    { id: "weg-t030-220", nome: "WEG SIW400H T030 · trifásico, rede 220/127 V (17,3 kVA)", nomeProposta: "WEG SIW400H T030 W20", kw: 17.3, surtoKva: 19, s: 60, fases: 3, porFase: 1 / 3 }
  ];
  function invCampos(d) {
    const val = k => esc(N.campo(d[k] || ""));
    return `<div class="pr-inversor"><b>Potência do inversor híbrido</b> <span class="muted" style="font-size:12px">· a marca vai escrita no nome, acima; aqui é só para conferir a partida dos motores.</span>
      <div class="pr-inversor-campos">
        <label class="largo">Modelo<select id="prInvModelo"><option value="">Só a potência (sem modelo)</option>${WEG_INV.map(x => `<option value="${x.id}"${d.inv_preset === x.id ? " selected" : ""}>${esc(x.nome)}</option>`).join("")}</select></label>
        <label>Potência nominal (kW)<input data-inv="inv_kw" data-num="medida" inputmode="decimal" value="${val("inv_kw")}" placeholder="ex.: 12"></label>
        <label>Surto (× a nominal)<input data-inv="inv_surto" data-num="medida" inputmode="decimal" value="${val("inv_surto")}" placeholder="2 (padrão)"></label>
        <label>Tempo do surto (s)<input data-inv="inv_surto_s" data-num="dinheiro" inputmode="decimal" value="${val("inv_surto_s")}" placeholder="10 (padrão)"></label>
        <label>Inversores em paralelo<input data-inv="inv_qtd" data-num="dinheiro" inputmode="numeric" value="${val("inv_qtd") || 1}"></label>
        <label>Saída<select data-inv="inv_fases"><option value="1"${fasesInv(d) === "1" ? " selected" : ""}>Monofásica</option><option value="3"${fasesInv(d) === "3" ? " selected" : ""}>Trifásica</option></select></label>
      </div></div>`;
  }
  // Confere a potência digitada contra a lista: maior pico, contínuo (etapa mais pesada), partida (kVA) e a potência mínima.
  function checaInversor(d, k) {
    if (!k.linhas.length) return "";
    const sx = n(d.inv_surto) || SURTO_PADRAO, ss = n(d.inv_surto_s) || SURTO_S_PADRAO, padrao = !n(d.inv_surto);
    const q = Math.max(1, n(d.inv_qtd) || 1), kw = n(d.inv_kw) * q, surto = kw * sx, tri3 = fasesInv(d) === "3";
    const motores = k.linhas.filter(l => l.extraKva > 0).sort((a, b) => b.kvaPartida - a.kvaPartida);
    const tri = motores.some(l => l.eixo && wCarga(l) >= 3 * W_POR_CV - 1e-9);
    // Inversor trifásico: motor monofásico pega uma fase só (WEG: 1/3 do total; sem modelo, 50% como no Deye SG04LP3).
    const fr = n(d.inv_por_fase) || 0.5, porFase = tri3 ? surto * fr : 0;
    const tempo = n(d.inv_surto_s) ? ` por ${numx(n(d.inv_surto_s))} s` : d.inv_preset ? "" : ` por ${SURTO_S_PADRAO} s`;
    const modelo = WEG_INV.find(x => x.id === d.inv_preset);
    const soTri = porFase ? motores.filter(l => l.kvaPartida > porFase + 1e-9) : [];
    // Potência mínima para dar a partida sozinho com o surto informado (ou 2×).
    const kwMin = Math.ceil(Math.max(k.contKva, k.picoKva / sx) * 10) / 10;
    const item = (ok, txt) => `<li style="color:var(${ok ? "--ok" : "--bad"})">${ok ? "✓" : "✗"} ${txt}</li>`;
    const m = k.motorPico;
    const dica = m ? ` Com soft-starter ou inversor de frequência em <b>${esc(m.nome)}</b>, o pico cai bastante.${/vácuo/i.test(m.nome) ? " Na bomba de vácuo, o inversor de frequência ainda economiza energia." : ""}` : "";
    let html = `<div class="pr-inversor-check">`;
    if (motores.length) html += `<p style="margin:6px 0">Maior pico de partida: <b>${esc(motores[0].nome)}</b> · ${num(motores[0].kvaPartida, 1)} kVA${motores.length > 1 ? ` <span class="muted">(depois: ${motores.slice(1, 3).map(l => `${esc(l.nome)} ${num(l.kvaPartida, 1)} kVA`).join(" · ")})</span>` : ""}.</p>`;
    if (n(d.inv_kw) > 0) html += `<ul style="margin:6px 0;padding-left:18px;list-style:none">
        ${item(k.contKva <= kw + 1e-9, `Contínuo: a etapa mais pesada pede ${num(k.contKva, 1)} kVA; ${q > 1 ? `os ${q} inversores dão` : "o inversor dá"} ${num(kw, 1)} kW.`)}
        ${item(k.picoKva <= surto + 1e-9, `Partida: pico de ${num(k.picoKva, 1)} kVA; o surto é de ${num(surto, 1)} kVA${modelo ? tempo : ` (${numx(sx)}×${tempo}${padrao ? ", valor padrão: confira na folha do inversor" : ""})`}.${modelo && modelo.nota ? ` <span class="muted">(${esc(modelo.nota)})</span>` : ""}`)}
        ${tri && !tri3 ? `<li style="color:var(--bad)">⚠ Há motor de 3 CV ou mais: costuma ser trifásico (confira na placa). Inversor monofásico não aciona motor trifásico.</li>` : ""}
        ${soTri.length ? `<li style="color:var(--warn)">⚠ Só passa se ${soTri.map(l => `<b>${esc(l.nome)}</b>`).join(" e ")} ${soTri.length > 1 ? "forem trifásicos" : "for trifásico"} (confira na placa). Ligado numa fase só, o inversor dá cerca de ${num(porFase, 1)} kVA na partida (${modelo ? "nos WEG trifásicos, cada fase dá 1/3 do total" : "em híbridos trifásicos, cada fase dá de 1/3 a 1/2 do total: confira no modelo"}).</li>` : ""}</ul>`;
    else html += `<p style="margin:6px 0">Digite a potência do inversor no bloco "Bateria" para conferir a partida.</p>`;
    const wegOk = WEG_INV.filter(x => x.kw >= k.contKva - 1e-9 && x.surtoKva >= k.picoKva - 1e-9 && (!tri || x.fases === 3));
    html += `<p style="margin:0">${modelo ? "" : `Para dar a partida sozinho, com surto de ${numx(sx)}×: inversor de pelo menos <b>${num(kwMin, 1)} kW</b>${tri ? " trifásico" : ""}. `}${wegOk.length ? `WEG cadastrados que atendem: ${wegOk.map(x => `<b>${esc(x.nome)}</b>`).join("; ")}.` : "Nenhum WEG cadastrado atende sozinho."}${m && k.picoKva > k.contKva * 2.5 ? dica : ""}</p></div>`;
    return html;
  }
  const PREMISSAS_ARRANQUE = `<details class="pr-premissas"><summary>Premissas e fontes do arranque</summary><ul>
    <li><b>O que é o arranque:</b> na partida, um motor puxa várias vezes a corrente normal por alguns segundos. A lista usa Ip/In (corrente de partida ÷ corrente nominal); o valor certo está na placa ou na folha de dados do motor.</li>
    <li><b>Partida direta (motor de indução):</b> 5 a 8× a nominal segundo a WEG; usamos <b>6×</b>, o valor típico citado pela Cummins. Bomba de vácuo, bomba transferidora, bombas d'água, portão e exaustor.</li>
    <li><b>Compressores</b> (resfriador de leite, geladeira, freezer, ar convencional): <b>5×</b>. Ex.: compressor Copeland ZF06K4E, usado em tanque de leite: 61 A na partida ÷ 12,2 A rodando ≈ 5×.</li>
    <li><b>Soft-starter ≈ 3×</b> e <b>inversor de frequência ≈ 1,5×</b>: estimativas, dependem do ajuste do equipamento. Para gerador, a Cummins dimensiona carga com inversor de frequência em 1,4 a 2× a potência.</li>
    <li><b>Por que kVA:</b> o inversor híbrido limita corrente, e o motor parte com fator de potência baixo (0,3 a 0,5, segundo a Kohler). Por isso a partida é comparada em kVA: kVA rodando = W elétrico ÷ 0,8; partida = kVA rodando × Ip/In.</li>
    <li><b>CV → W:</b> CV é potência no eixo. A rede entrega CV × 750 W ÷ 0,85 (rendimento), cerca de 18% a mais que o número de placa. A potência digitada em W é tratada como potência elétrica.</li>
    <li><b>Pico de cada etapa:</b> tudo da etapa rodando + o maior motor partindo. Supõe que dois motores não partem no mesmo segundo; na instalação, garanta isso (partida escalonada).</li>
    <li><b>Surto do inversor:</b> se não for informado, usamos 2× a nominal por 10 s, o comum nos híbridos (ex.: Deye SG04LP3 e SG01LP1). O Growatt SPF 6000 ES Plus informa 12 kVA de surto, sem o tempo. Na compra, confira na folha do modelo escolhido.</li>
    <li><b>WEG cadastrados</b> (datasheets W20): SIW200H S075 (7,5 kW, split-phase 110/220 V) dá partida de motor de 110 A de LRA com bateria CB100 (≈ 24,2 kVA em 220 V); com uma CB050 só, 69,8 A (≈ 15,4 kVA) e backup de 5,2 kW. SIW400H T015 e T030: 15 e 30 kVA com pico de 18 e 36 kVA por 60 s em rede 380/220 V; em 220/127 V, 8,6 e 17,3 kVA com pico de 9,5 e 19 kVA. Nos trifásicos, cada fase entrega 1/3 do total.</li>
    <li><b>Motor de 3 CV ou mais</b> costuma ser trifásico: precisa de inversor trifásico.</li>
    <li><b>Motor monofásico em inversor trifásico</b> usa uma fase só. Em híbridos trifásicos como o Deye SG04LP3, cada fase entrega até 50% da nominal (no 12K, 6 kW por fase), então a partida dele tem de caber na metade do surto. Confira no modelo comprado.</li>
    <li>Isto é estimativa para orçamento, não dimensionamento elétrico: confirme placa dos motores, tensão, ligação e queda de tensão com o engenheiro.</li>
    <li><b>Fontes:</b> <a href="https://static.weg.net/medias/downloadcenter/hca/h01/WEG-dica-tecnica-soft-starters-50085124-pt.pdf" target="_blank" rel="noopener">WEG · soft-starters</a> ·
      <a href="https://mart.cummins.com/imagelibrary/data/assetfiles/0056648.pdf" target="_blank" rel="noopener">Cummins · partida de motores</a> ·
      <a href="https://resources.kohler.com/power/kohler/industrial/pdf/Sizing_Generators_for_Motor_Starting_WP.pdf" target="_blank" rel="noopener">Kohler · motor starting</a> ·
      <a href="https://www.energy.gov/sites/prod/files/2014/04/f15/avoid_nuisance_motorsys_ts6.pdf" target="_blank" rel="noopener">DOE · código de letra (kVA/CV)</a> ·
      <a href="https://deyeinverter.com/deyeinverter/2025/05/16/datasheet_sun-5-12k-sg04lp3.pdf" target="_blank" rel="noopener">Deye SG04LP3</a> ·
      <a href="https://www.deyeinverter.com/deyeinverter/2026/04/24/BDatasheetSUN-76-8K-SG01LP1-EU20260424en.pdf" target="_blank" rel="noopener">Deye SG01LP1</a> ·
      <a href="https://pv-magazine.com/2022/12/09/growatt-unveils-new-inverters-for-residential-off-grid-pv-systems" target="_blank" rel="noopener">Growatt SPF</a> ·
      <a href="https://www.wisconsinpublicservice.com/savings/business/vacuum-pump" target="_blank" rel="noopener">Inversor de frequência na bomba de vácuo</a></li>
  </ul></details>`;
  const UTIL_BAT = 0.9; // profundidade de descarga usada da bateria de lítio (90%)
  const EFIC_INV = 0.95; // perdas do inversor híbrido ao converter a bateria (CC) para a casa (CA)
  const ENTREGA = UTIL_BAT * EFIC_INV; // kWh que chegam aos aparelhos por kWh nominal de bateria (85,5%)
  const wCarga = c => n(c.btu) && n(c.fbtu) ? n(c.btu) * n(c.fbtu) : n(c.w);
  function calcCargas(d) {
    // Fase: cargas da mesma fase rodam juntas; fases diferentes rodam em sequência (ex.: ordenha, depois resfriador).
    // Sem fase informada, a carga entra na fase 1 (tudo junto, como antes).
    const linhas = (d.cargas || []).filter(c => n(c.qtd) > 0 && wCarga(c) > 0).map(c => ({ ...c, ...linhaCalc(c), wUn: wCarga(c), fase: n(c.fase) || 1 }));
    const fases = [...new Set(linhas.map(l => l.fase))].sort((a, b) => a - b).map(f => {
      const ls = linhas.filter(l => l.fase === f), maior = ls.reduce((m, l) => l.extraKva > (m ? m.extraKva : 0) ? l : m, null);
      return { f, potKw: ls.reduce((a, l) => a + l.pot, 0) / 1000, kva: ls.reduce((a, l) => a + l.kvaRun, 0), kwh: ls.reduce((a, l) => a + l.kwh, 0), h: Math.max(0, ...ls.map(l => n(l.h))), extraKva: maior ? maior.extraKva : 0, maior };
    });
    // Contínuo: a etapa mais pesada (etapas em sequência nunca ficam ligadas juntas). Com etapa única, é tudo ligado.
    const potKw = Math.max(0, ...fases.map(f => f.potKw)), contKva = Math.max(0, ...fases.map(f => f.kva));
    // Partida (kVA): em cada etapa, tudo rodando + o maior motor partindo (os motores não partem no mesmo segundo).
    const fPico = fases.reduce((m, f) => !m || f.kva + f.extraKva > m.kva + m.extraKva ? f : m, null);
    const picoKva = fPico ? fPico.kva + fPico.extraKva : 0, motorPico = fPico && fPico.maior ? fPico.maior : null;
    // Energia: soma de todas as etapas. Duração: as etapas rodam uma depois da outra, então somam as horas.
    const kwh = linhas.reduce((a, l) => a + l.kwh, 0), horas = fases.reduce((a, f) => a + f.h, 0);
    const mediaKw = horas ? kwh / horas : 0, porBat = n(d.bat_kwh) * ENTREGA;
    const nBat = porBat && kwh ? Math.ceil(kwh / porBat - 1e-9) : 0;
    return { linhas, fases: fases.length, potKw, contKva, picoKva, motorPico, kwh, horas, mediaKw, nBat, capAtual: n(d.bat_kwh) * (n(d.bat_qtd) || 1), precisaKwh: kwh / ENTREGA };
  }
  // O backup da proposta, num lugar só (PDF, WhatsApp e tela usam isto). Com aparelhos na calculadora, vale a lista
  // atual (a carga média e as horas dela); sem lista, vale o campo "Cargas essenciais (kW)".
  function backupDe(d) {
    const k = calcCargas(d), cap = n(d.bat_kwh) * (n(d.bat_qtd) || 1), entrega = cap * ENTREGA;
    const lista = k.linhas.length > 0, media = lista ? k.mediaKw : n(d.carga_critica_kw);
    const autonomia = media ? entrega / media : 0;
    return { k, lista, cap, entrega, media, autonomia, tudoKw: lista ? k.potKw : 0, picoKva: lista ? k.picoKva : 0,
      horas: k.horas, cobre: lista ? entrega + 1e-9 >= k.kwh : null, nBat: k.nBat };
  }
  // Autonomia com o solar ajudando (proposta solar + bateria). Simula a falta em passos de 6 min com o sol de um dia
  // médio: geração do mês ÷ 30, em curva de seno das 6h às 18h. A bateria começa cheia (o que ela entrega às cargas);
  // o sol vai direto às cargas com 96% e a sobra recarrega a bateria com 90% (ida e volta). A carga é a média da
  // lista o tempo todo, como na autonomia só bateria. Roda com a falta começando de manhã (7h) e ao anoitecer (18h).
  // h = horas até esvaziar; sem esvaziar em 7 dias de sol: "se mantém" (ou "mais de 7 dias", se ainda vai caindo).
  const EFIC_SOL = 0.96, EFIC_RECARGA = 0.9, DIAS_SIM = 7;
  function autonomiaSolarDe(d) {
    if (d.bat_modo === "bateria") return null;
    const kwp = n(d.qtd_modulos) * n(d.modulo_w) / 1000, solDia = kwp * n(d.fator_kwh_kwp) / 30, b = backupDe(d);
    if (!kwp || !solDia || !b.media || !b.entrega) return null;
    const solKw = t => { const h = t % 24; return h > 6 && h < 18 ? solDia * Math.PI / 24 * Math.sin(Math.PI * (h - 6) / 12) : 0; };
    const passo = 0.1;
    const sim = inicio => {
      let soc = b.entrega, socDia = [];
      for (let i = 0; i < DIAS_SIM * 24 / passo; i++) {
        const t = i * passo, sol = solKw(inicio + t + passo / 2) * EFIC_SOL, falta = b.media - sol;
        if (falta > 0) { soc -= falta * passo; if (soc <= 0) return { h: t + passo + soc / falta }; }
        else soc = Math.min(b.entrega, soc - falta * passo * EFIC_RECARGA);
        if ((i + 1) % (24 / passo) === 0) socDia.push(soc);
      }
      const [pen, ult] = socDia.slice(-2);
      return { h: null, caindo: ult < pen - 1e-6 };
    };
    return { kwp, solDia, consumoDia: b.media * 24, manha: sim(7), noite: sim(18) };
  }
  // Texto de um cenário: horas arredondadas para baixo (nunca promete a mais).
  const txtAut = r => r.h != null ? `${num(Math.floor(r.h * 10) / 10, 1)} h` : r.caindo ? "mais de 7 dias" : "se mantém enquanto houver sol";
  const novaDados = tipo => ({ ...COMUM, ...JSON.parse(JSON.stringify(PADRAO[tipo])), data: hoje() });
  const dadosDe = p => ({ ...novaDados(p.tipo), ...(p.dados && !Array.isArray(p.dados) ? p.dados : {}) });

  // ───────── cálculos ─────────
  // Conta com solar: o que não é compensado paga a tarifa cheia (inclui a taxa mínima da ligação); o compensado
  // ainda paga o fio B e encargos (Lei 14.300).
  // ───────── economia pela Lei 14.300/2022 e REN ANEEL 1.059/2023 ─────────
  // Fio B (TUSD de remuneração da rede) sobre a energia COMPENSADA, em escalonamento para GD II (conexão a partir de 2023):
  // 15% em 2023, 30% em 2024, 45% em 2025, 60% em 2026, 75% em 2027, 90% em 2028 e 100% a partir de 2029.
  // GD I (direito adquirido, protocolado até 07/01/2023) não paga Fio B sobre o compensado até 2045.
  const TRANSICAO = { 2023: 0.15, 2024: 0.30, 2025: 0.45, 2026: 0.60, 2027: 0.75, 2028: 0.90 };
  const fatorFioB = (ano, regra) => regra === "gd1" || ano < 2023 ? 0 : ano >= 2029 ? 1 : TRANSICAO[ano];
  const vazioOuE = (v, padrao) => v === "" || v == null ? padrao : n(v);
  // Tarifas com impostos (a ANEEL publica sem ICMS e PIS/COFINS): valor ÷ (1 − ICMS − PIS/COFINS).
  function tarifasEco(d) {
    const imp = 1 - (n(d.icms_pct) + n(d.pis_cofins_pct)) / 100, ci = v => imp > 0 ? v / imp : v;
    const a = d.aneel && d.aneel.postos ? d.aneel : null, P = a ? a.postos : {};
    const consumoB = n(d.consumo_kwh), ilum = n(d.ilum_publica);
    if (d.grupo === "A") {
      const fp = P.foraPonta || {}, pt = P.ponta || {};
      return {
        tarFp: vazioOuE(d.tar_fp, ci(n(fp.te) + n(fp.tusd))), tarP: vazioOuE(d.tar_p, ci(n(pt.te) + n(pt.tusd))),
        fioFp: vazioOuE(d.fio_fp, ci(n(fp.fioB))), fioP: vazioOuE(d.fio_p, ci(n(pt.fioB))),
        teFp: vazioOuE(d.te_fp, n(fp.te)), teP: vazioOuE(d.te_p, n(pt.te)),
        tarDem: vazioOuE(d.tar_demanda, ci(n(a && a.demanda))), ilum
      };
    }
    const u = P.unico || {};
    const tar = vazioOuE(d.tarifa_kwh, a ? ci(n(u.te) + n(u.tusd)) : consumoB ? Math.max(0, n(d.conta_atual) - ilum) / consumoB : 0);
    const fio = vazioOuE(d.fio_b_kwh, a && u.fioB != null ? ci(n(u.fioB)) : tar * (n(d.fio_b_parcela) || 28) / 100);
    return { tar, fio, ilum };
  }
  // Uma UC do Grupo B recebendo "credito" kWh (energia injetada ou créditos): o compensado paga Fio B, o resto a tarifa,
  // e vale o maior entre isso e o mínimo da ligação (sem duplicidade).
  function contaB(consRede, consTotal, disp, tar, fio, fat, reaj, ilum, credito) {
    const comp = Math.min(credito, consRede), naoComp = consRede - comp;
    const energia = naoComp * tar * reaj, fioV = comp * fio * fat * reaj, minimo = disp * tar * reaj;
    const minimoAplicado = minimo > energia + fioV;
    return { sem: consTotal * tar * reaj + ilum * reaj, com: Math.max(energia + fioV, minimo) + ilum * reaj, comp, naoComp, energia, fio: fioV, minimo, minimoAplicado, ilum: ilum * reaj, sobra: Math.max(0, credito - comp), disp };
  }
  // Uma UC do Grupo A: o crédito abate primeiro o fora de ponta; o que sobra abate a ponta pelo fator de ajuste (TE fp ÷ TE p).
  function contaA(cfpRede, cfpTotal, cp, t, fat, reaj, ilum, credito, demanda) {
    const compFp = Math.min(credito, cfpRede), sobra1 = credito - compFp;
    const ajuste = t.teP ? t.teFp / t.teP : 1;
    const compP = Math.min(cp, sobra1 * ajuste), sobra = Math.max(0, sobra1 - (ajuste ? compP / ajuste : 0));
    const dem = demanda * reaj;
    const energia = ((cfpRede - compFp) * t.tarFp + (cp - compP) * t.tarP) * reaj, fio = (compFp * t.fioFp + compP * t.fioP) * fat * reaj;
    return { sem: dem + (cfpTotal * t.tarFp + cp * t.tarP) * reaj + ilum * reaj, com: dem + energia + fio + ilum * reaj, comp: compFp + compP, compFp, compP, naoComp: (cfpRede - compFp) + (cp - compP), sobra, energia, fio, dem, ilum: ilum * reaj, minimo: 0, minimoAplicado: false, ajuste };
  }
  // Tarifas de uma UC beneficiária: as dela, ou as da UC principal quando é do mesmo grupo.
  function tarifasUc(d, u, t) {
    if ((u.grupo || "B") === "A") {
      const mesmo = d.grupo === "A";
      return { tarFp: vazioOuE(u.tar_fp, mesmo ? t.tarFp : 0), tarP: vazioOuE(u.tar_p, mesmo ? t.tarP : 0), fioFp: vazioOuE(u.fio_fp, mesmo ? t.fioFp : 0), fioP: vazioOuE(u.fio_p, mesmo ? t.fioP : 0),
        teFp: mesmo ? t.teFp : 1, teP: mesmo ? t.teP : 1, tarDem: vazioOuE(u.tar_demanda, mesmo ? t.tarDem : 0) };
    }
    const tar = vazioOuE(u.tarifa, d.grupo === "A" ? 0 : t.tar);
    return { tar, fio: vazioOuE(u.fio, d.grupo === "A" ? tar * (n(d.fio_b_parcela) || 28) / 100 : t.fio) };
  }
  const consumoUc = u => (u.grupo || "B") === "A" ? n(u.consumo_fp) + n(u.consumo_p) : n(u.consumo);
  // Conta de um mês no ano k (1 = primeiro ano), com e sem o sistema, somando a UC principal e as beneficiárias.
  function contaMes(d, t, geracaoMes, k, ano0) {
    const reaj = Math.pow(1 + n(d.reajuste) / 100, k - 1), ger = geracaoMes * Math.pow(1 - n(d.degradacao) / 100, k - 1);
    const s = n(d.simultaneidade) / 100, fat = fatorFioB(ano0 + k - 1, d.regra);
    let p;
    if (d.grupo === "A") {
      const cfp = n(d.consumo_fp), auto = Math.min(ger * s, cfp);
      p = contaA(cfp - auto, cfp, n(d.consumo_p), t, fat, reaj, t.ilum, ger - auto, n(d.demanda_kw) * t.tarDem);
      p.auto = auto;
    } else {
      const consumo = n(d.consumo_kwh), auto = Math.min(ger * s, consumo);
      p = contaB(consumo - auto, consumo, DISPONIBILIDADE[d.fase] || 50, t.tar, t.fio, fat, reaj, t.ilum, ger - auto);
      p.auto = auto;
    }
    p.fat = fat;
    // Créditos que sobraram na principal → beneficiárias, pelo rateio informado ou proporcional ao consumo.
    const ucs = (d.ucs || []).filter(u => consumoUc(u) > 0);
    const credito = p.sobra, comPct = ucs.some(u => u.rateio_pct !== "" && u.rateio_pct != null);
    const totalCons = ucs.reduce((a, u) => a + consumoUc(u), 0);
    const outras = ucs.map(u => {
      const pct = comPct ? n(u.rateio_pct) / 100 : (totalCons ? consumoUc(u) / totalCons : 0);
      const cr = credito * pct, tu = tarifasUc(d, u, t);
      const r = (u.grupo || "B") === "A" ? contaA(n(u.consumo_fp), n(u.consumo_fp), n(u.consumo_p), tu, fat, reaj, n(u.ilum), cr, n(u.demanda_kw) * tu.tarDem)
        : contaB(n(u.consumo), n(u.consumo), DISPONIBILIDADE[u.fase] || 50, tu.tar, tu.fio, fat, reaj, n(u.ilum), cr);
      return { nome: u.nome || "UC", grupo: u.grupo || "B", pct, credito: cr, ...r };
    });
    const usado = outras.reduce((a, u) => a + (u.credito - u.sobra), 0);
    return { ...p, principal: { sem: p.sem, com: p.com }, sem: p.sem + outras.reduce((a, u) => a + u.sem, 0), com: p.com + outras.reduce((a, u) => a + u.com, 0),
      ucs: outras, sobraPrincipal: p.sobra, sobra: Math.max(0, credito - usado) };
  }
  function calcSolar(d, tipo) {
    if (!d.eco_v2) return calcSolarAntigo(d, tipo);
    const kwp = r2(n(d.qtd_modulos) * n(d.modulo_w) / 1000);
    const geracao = Math.round(kwp * n(d.fator_kwh_kwp));
    const consumo = (d.grupo === "A" ? n(d.consumo_fp) + n(d.consumo_p) : n(d.consumo_kwh)) + (d.ucs || []).reduce((a, u) => a + consumoUc(u), 0);
    const t = tarifasEco(d), ano0 = n(d.ano_inicio) || new Date().getFullYear();
    const m1 = contaMes(d, t, geracao, 1, ano0);
    const conta = r2(m1.sem);
    const manual = d.custo_com_solar !== "" && d.custo_com_solar != null;
    const comSolar = manual ? n(d.custo_com_solar) : r2(m1.com);
    const mensal = r2(Math.max(0, conta - comSolar));
    const investimento = r2(n(d.valor_equip) + n(d.valor_impl) + (tipo === "bateria" ? n(d.valor_bateria) : 0)) || (d.avista !== "" && d.avista != null ? n(d.avista) : 0); // só o à vista preenchido: ele é o valor
    const anos = Math.max(5, Math.min(30, n(d.anos) || 25));
    const ajusteManual = manual ? comSolar - m1.com : 0;
    const porAno = []; let acum = 0, payback = null;
    for (let k = 1; k <= anos; k++) {
      const mk = contaMes(d, t, geracao, k, ano0);
      const e = r2(Math.max(0, mk.sem - (mk.com + ajusteManual)) * 12);
      const antes = acum; acum = r2(acum + e);
      if (payback == null && investimento > 0 && e > 0 && acum >= investimento) payback = (k - 1) + (investimento - antes) / e;
      porAno.push({ ano: k, anoCal: ano0 + k - 1, economia: e, acumulado: acum, fat: mk.fat });
    }
    const soma = k => r2(porAno.slice(0, k).reduce((s, x) => s + x.economia, 0));
    const avista = d.avista !== "" && d.avista != null ? n(d.avista) : investimento;
    const parcelas = listaParcelas(investimento, d.parcelas, d.juros_parcela);
    const autonomia = Math.floor(backupDe(d).autonomia * 10) / 10;
    return { eco: true, kwp, geracao, consumo, conta, tarifa: d.grupo === "A" ? t.tarFp : t.tar, t, m1, ano0, autoconsumo: Math.round(m1.auto), compensado: Math.round(m1.comp),
      comSolar, estimado: r2(m1.com), mensal, pct: conta ? mensal / conta : 0, investimento, porAno, ano1: soma(1), ano5: soma(5), ano20: soma(Math.min(20, anos)), total: soma(anos), anos, payback, avista, parcelas, autonomia, cobertura: consumo ? geracao / consumo : 0 };
  }
  function calcSolarAntigo(d, tipo) {
    const kwp = r2(n(d.qtd_modulos) * n(d.modulo_w) / 1000);
    const geracao = Math.round(kwp * n(d.fator_kwh_kwp));
    const consumo = n(d.consumo_kwh), conta = n(d.conta_atual);
    const tarifa = consumo ? conta / consumo : 0;
    const disp = DISPONIBILIDADE[d.fase] || 50;
    const autoconsumo = Math.round(Math.min(geracao * n(d.simultaneidade) / 100, consumo));
    const consumoRede = consumo - autoconsumo, injetada = geracao - autoconsumo;
    const compensado = Math.max(0, Math.min(injetada, consumoRede - disp));
    const estimado = r2((consumoRede - compensado) * tarifa + compensado * tarifa * n(d.fio_b_pct) / 100);
    const comSolar = d.custo_com_solar !== "" && d.custo_com_solar != null ? n(d.custo_com_solar) : estimado;
    const mensal = r2(Math.max(0, conta - comSolar));
    const investimento = r2(n(d.valor_equip) + n(d.valor_impl) + (tipo === "bateria" ? n(d.valor_bateria) : 0)) || (d.avista !== "" && d.avista != null ? n(d.avista) : 0); // só o à vista preenchido: ele é o valor
    const fator = (1 + n(d.reajuste) / 100) * (1 - n(d.degradacao) / 100);
    const anos = Math.max(5, Math.min(30, n(d.anos) || 25));
    const porAno = []; let acum = 0, payback = null;
    for (let k = 1; k <= anos; k++) {
      const e = r2(mensal * 12 * Math.pow(fator, k - 1));
      const antes = acum; acum = r2(acum + e);
      if (payback == null && investimento > 0 && e > 0 && acum >= investimento) payback = (k - 1) + (investimento - antes) / e;
      porAno.push({ ano: k, economia: e, acumulado: acum });
    }
    const soma = k => r2(porAno.slice(0, k).reduce((s, x) => s + x.economia, 0));
    const avista = d.avista !== "" && d.avista != null ? n(d.avista) : investimento;
    const parcelas = listaParcelas(investimento, d.parcelas, d.juros_parcela);
    const autonomia = Math.floor(backupDe(d).autonomia * 10) / 10;
    return { kwp, geracao, consumo, conta, tarifa, autoconsumo, compensado, comSolar, estimado, mensal, pct: conta ? mensal / conta : 0, investimento, porAno, ano1: soma(1), ano5: soma(5), ano20: soma(Math.min(20, anos)), total: soma(anos), anos, payback, avista, parcelas, autonomia, cobertura: consumo ? geracao / consumo : 0 };
  }
  // Proposta de bateria sem solar (backup puro): não há geração nem economia, só armazenamento e autonomia.
  const soBateria = p => p.tipo === "bateria" && (p.dados || {}).bat_modo === "bateria";
  const autonomiaDe = d => Math.floor(backupDe(d).autonomia * 10) / 10;
  function calcSoBateria(d) {
    const temAvista = d.avista !== "" && d.avista != null;
    // Só o à vista preenchido (sem valor por parte): ele vira o valor do sistema.
    const investimento = r2(n(d.valor_bateria) + n(d.valor_impl_bat)) || (temAvista ? n(d.avista) : 0);
    const avista = temAvista ? n(d.avista) : investimento;
    const parcelas = listaParcelas(investimento, d.parcelas, d.juros_parcela);
    return { soBateria: true, kwp: 0, geracao: 0, consumo: 0, conta: 0, mensal: 0, pct: 0, payback: null, investimento, avista, parcelas, autonomia: autonomiaDe(d), capKwh: n(d.bat_kwh) * (n(d.bat_qtd) || 1) };
  }
  // A obra por trás da proposta solar, pela planilha de custos de obra solar (views-obras.js): itens com cálculo
  // pelos parâmetros + os valores à mão (kit, estrutura…). Dá o preço sugerido (custos + margem por kWp) e o lucro
  // líquido do preço que está na proposta. Também é o orçamento detalhado da obra quando a proposta vira obra.
  const CUSTO_MANUAL = [["c_kit", "Sistema fotovoltaico (kit)"], ["c_estrutura", "Estrutura"], ["c_transformador", "Transformador"], ["c_padrao", "Padrão de entrada"], ["c_descarregamento", "Descarregamento"], ["c_conexao", "Conexão (concessionária)"], ["c_comissao", "Comissão"], ["c_terrenista", "Terrenista"]];
  function obraSolar(d, tipo) {
    const S = window.P3_OBRA_SOLAR; if (!S) return null;
    const kwp = r2(n(d.qtd_modulos) * n(d.modulo_w) / 1000);
    const o = { tipo: kwp >= 75 ? "Usina solar" : "Sistema solar residencial", kwp, modo: "detalhado", itens: [], lancamentos: [],
      solar: { instalacao: d.instalacao || d.c_instalacao || "telhado", km: n(d.c_km), viagens_eng: n(d.c_viagens_eng), viagens_equipe: n(d.c_viagens_equipe), pessoas: n(d.c_pessoas), dias: n(d.c_dias), margem_kwp: n(d.c_margem_kwp), faturamento: d.c_faturamento || "p3", imp_total: n(d.c_imp_total), imp_servico: n(d.c_imp_servico) } };
    S.aplicarModeloSolar(o);
    for (const [k, nome] of CUSTO_MANUAL) { const it = o.itens.find(i => i.item === nome); if (it) { it.qtd = 1; it.unit = n(d[k]); } }
    if (tipo === "bateria" && n(d.c_bateria)) o.itens.splice(1, 0, { categoria: "Equipamentos", item: "Baterias e inversor híbrido", unid: "un", qtd: 1, unit: n(d.c_bateria), imp: false, direto: true });
    const sugerido = S.calc(o).sugerido;
    const venda = r2(n(d.valor_equip) + n(d.valor_impl) + (tipo === "bateria" ? n(d.valor_bateria) : 0));
    o.valor_contratado = venda || null;
    return { obra: o, c: S.calc(o), sugerido, venda };
  }
  function calcEv(d) {
    const qtd = Math.max(1, n(d.qtd));
    const investimento = r2((d.investimento || []).reduce((s, l) => s + n(l.valor), 0));
    const software = r2(qtd * n(d.software_mensal)), manut = r2(qtd * n(d.manutencao_mensal));
    return { qtd, investimento, software, manut, fixoCom: r2(software + manut), fixoSem: software };
  }
  // Gestão de recarga: a taxa da P3 sai do faturamento e o restante fica com o cliente. Sem investimento.
  function calcGestao(d) {
    const taxa = Math.min(100, Math.max(0, n(d.taxa_pct))), exemplo = Math.max(0, n(d.exemplo)), taxaEx = r2(exemplo * taxa / 100);
    return { taxa, cliente: r2(100 - taxa), exemplo, taxaEx, clienteEx: r2(exemplo - taxaEx), qtd: Math.max(0, n(d.qtd)), investimento: 0 };
  }
  // Manutenção, igual à planilha CONTROLE O & M:
  //  custo preventiva = limpeza (R$ 10/8/6 por módulo até 50/200/acima) + visita (km × 2 + R$ 100) + preventiva por faixa de módulos;
  //  preço 3× = custo + 6% fiscal, + 60%, em 3 parcelas (arredondadas a R$ 5); plano à vista = custo + 50%;
  //  monitoramento = kWp × 10 + beneficiárias × 2,50 + 3,38 por ano → venda mensal arredondada a múltiplos de R$ 15;
  //  visita técnica avulsa = (R$ 100 ou R$ 5 por kW de inversor acima de 75 kW) + km + R$ 100; limpeza avulsa = R$ 15/módulo + 2 deslocamentos; ambos + 50%.
  function calcManut(d) {
    const kwp = n(d.kwp), mod = n(d.modulos) || kwp * 1000 / 550, km = n(d.km);
    const arr = v => d.arredondar ? Math.ceil(v / 5 - 1e-9) * 5 : r2(v);
    const limpeza = r2((mod <= 50 ? 10 : mod <= 200 ? 8 : 6) * mod);
    const visita = km > 0 ? km * 2 + 100 : 0;
    const prev = mod <= 20 ? 350 : mod <= 50 ? 500 : mod <= 100 ? 650 : mod <= 200 ? 800 : mod <= 300 ? 1000 : mod <= 500 ? 2000 : 2500;
    const custo = r2(limpeza + visita + prev), fiscal = r2(custo * (1 + n(d.fiscal_pct) / 100));
    const parcela3 = arr(fiscal * (1 + n(d.markup_3x) / 100) / 3), parcela12 = arr(fiscal * (1 + n(d.markup_3x) / 100) / 12);
    const avista = arr(custo * (1 + n(d.markup_anual) / 100));
    const plano = d.pag_3x ? parcela3 * 3 : d.pag_12x ? parcela12 * 12 : avista;
    const monitAnual = kwp * 10 + n(d.beneficiarias) * 2.5 + 3.38, monitCusto = r2(monitAnual / 12), monitVenda = Math.ceil(monitCusto / 10 - 1e-9) * 15;
    const inv = kwp / 1.4, desl = km > 0 ? km + 100 : 0;
    const visitaCusto = r2((inv <= 75 ? 100 : inv * 5) + desl), visitaPreco = arr(visitaCusto * (1 + n(d.markup_avulso) / 100));
    const limpezaCusto = r2(mod * 15 + desl * 2), limpezaPreco = arr(limpezaCusto * (1 + n(d.markup_avulso) / 100));
    const fis = 1 + n(d.fiscal_pct) / 100;
    const linhas = [];
    if (d.srv_preventiva) linhas.push({ k: "preventiva", nome: "Manutenção preventiva anual", preco: plano, custo: fiscal });
    if (d.srv_limpeza) linhas.push({ k: "limpeza", nome: "Limpeza dos módulos (avulsa)", preco: limpezaPreco, custo: r2(limpezaCusto * fis) });
    if (d.srv_visita) linhas.push({ k: "visita", nome: "Visita técnica / laudo (avulsa)", preco: visitaPreco, custo: r2(visitaCusto * fis) });
    if (d.srv_monitoramento) linhas.push({ k: "monitoramento", nome: "Monitoramento (12 meses)", preco: monitVenda * 12, custo: r2(monitCusto * 12) });
    const investimento = r2(linhas.reduce((s, l) => s + l.preco, 0)), custoTotal = r2(linhas.reduce((s, l) => s + l.custo, 0));
    const economiaAnual = r2((d.estrutura === "solo" ? 1550 : 1250) * kwp * n(d.tarifa_kwh));
    return { kwp, mod, km, limpeza, visita, prev, custo, fiscal, parcela3, parcela12, avista, plano, monitAnual, monitCusto, monitVenda, visitaCusto, visitaPreco, limpezaCusto, limpezaPreco,
      linhas, investimento, custoTotal, lucro: r2(investimento - custoTotal), economiaAnual, pctEconomia: economiaAnual ? plano / economiaAnual : 0 };
  }
  // Análise de energia (aluguel do analisador):
  //  custo do equipamento por dia = valor ÷ (vida × dias alugados por ano); diária = custo × (1 + margem) × (1 + fiscal), em R$ 10;
  //  semana = 7 diárias − desconto; mês = 30 diárias − desconto (preço preenchido na tela vale mais que o calculado);
  //  visita (instalar/retirar/trocar de equipamento) = (km × 2 × R$/km + horas × custo da hora) × (1 + margem do serviço) × (1 + fiscal);
  //  relatório = horas × valor da hora (+ horas por equipamento no modo por equipamento).
  const UN_DIAS = { dia: 1, semana: 7, mes: 30 }, UN_NOME = { dia: ["dia", "dias"], semana: ["semana", "semanas"], mes: ["mês", "meses"] };
  const unTxt = (q, u) => `${numx(q)} ${(UN_NOME[u] || UN_NOME.dia)[q === 1 ? 0 : 1]}`;
  function calcAnalisador(d) {
    const fis = 1 + n(d.fiscal_pct) / 100, arr10 = v => Math.ceil(v / 10 - 1e-9) * 10, arr = v => d.arredondar ? Math.ceil(v / 5 - 1e-9) * 5 : r2(v);
    const custoDia = r2(n(d.valor_equip) / Math.max(1, n(d.vida_anos) * n(d.dias_ano)));
    const diariaCalc = arr10(custoDia * (1 + n(d.margem_aluguel) / 100) * fis);
    const tab = {
      dia: d.preco_dia !== "" && d.preco_dia != null ? n(d.preco_dia) : diariaCalc,
      semana: d.preco_semana !== "" && d.preco_semana != null ? n(d.preco_semana) : arr10(diariaCalc * 7 * (1 - n(d.desc_semana) / 100)),
      mes: d.preco_mes !== "" && d.preco_mes != null ? n(d.preco_mes) : arr10(diariaCalc * 30 * (1 - n(d.desc_mes) / 100))
    };
    const porEquip = d.modo === "equipamento", eqs = (d.equipamentos || []).filter(e => String(e.nome || "").trim() || n(e.dias));
    const un = UN_DIAS[d.periodo_un] ? d.periodo_un : "semana", qtd = Math.max(1, n(d.periodo_qtd));
    const dias = porEquip ? eqs.reduce((s, e) => s + Math.max(1, n(e.dias)), 0) : qtd * UN_DIAS[un];
    const linhas = [];
    if (porEquip) {
      const aluguel = r2(dias * tab.dia);
      linhas.push({ k: "aluguel", nome: "Análise por equipamento", det: `${eqs.length} equipamento(s) · ${unTxt(dias, "dia")} de medição no total · ${brl(tab.dia)} por dia`, preco: aluguel, custo: r2(dias * custoDia) });
      if (eqs.length && n(d.preco_ponto)) linhas.push({ k: "pontos", nome: "Preparação de cada equipamento", det: `${eqs.length} × ${brl(n(d.preco_ponto))}: configuração e conferência das leituras`, preco: r2(eqs.length * n(d.preco_ponto)), custo: r2(eqs.length * n(d.custo_hora)) });
    } else {
      linhas.push({ k: "aluguel", nome: "Aluguel do analisador", det: `${unTxt(qtd, un)} de medição · ${brl(tab[un])} por ${UN_NOME[un][0]}`, preco: r2(qtd * tab[un]), custo: r2(dias * custoDia) });
    }
    const visitasAuto = porEquip ? Math.max(2, eqs.length + 1) : 2;
    const visitas = d.visitas !== "" && d.visitas != null ? Math.max(0, n(d.visitas)) : visitasAuto;
    const visitaCusto = r2(n(d.km) * 2 * n(d.km_custo) + n(d.horas_visita) * n(d.custo_hora));
    const visitaPreco = arr(visitaCusto * (1 + n(d.markup_servico) / 100) * fis);
    if (visitas && visitaPreco) linhas.push({ k: "visitas", nome: porEquip ? "Instalação, trocas e retirada" : "Instalação e retirada", det: `${num(visitas)} visita(s) técnica(s)${n(d.km) ? ` · ${num(n(d.km))} km até o local` : ""}`, preco: r2(visitas * visitaPreco), custo: r2(visitas * visitaCusto) });
    const horasRel = n(d.horas_relatorio) + (porEquip ? eqs.length * n(d.horas_rel_equip) : 0);
    if (horasRel) linhas.push({ k: "relatorio", nome: "Relatório técnico", det: porEquip ? `dados exportados e análise de cada equipamento` : "dados exportados, gráficos e análise", preco: arr(horasRel * n(d.valor_hora)), custo: r2(horasRel * n(d.custo_hora)) });
    if (d.art && n(d.art_valor)) linhas.push({ k: "art", nome: "ART do serviço", det: "Anotação de Responsabilidade Técnica (CREA)", preco: r2(n(d.art_valor)), custo: r2(n(d.art_valor)) });
    const investimento = r2(linhas.reduce((s, l) => s + l.preco, 0)), imposto = r2(investimento * n(d.fiscal_pct) / 100);
    const custoTotal = r2(linhas.reduce((s, l) => s + l.custo, 0) + imposto); // custos + imposto sobre a venda
    return { custoDia, diariaCalc, tab, porEquip, eqs, un, qtd, dias, visitas, visitasAuto, visitaCusto, visitaPreco, horasRel, linhas, investimento, custoTotal, imposto, lucro: r2(investimento - custoTotal) };
  }
  const calc = p => p.tipo === "arrendamento" ? AR.calc(dadosDe(p)) : p.tipo === "ev" ? calcEv(dadosDe(p)) : p.tipo === "gestao" ? calcGestao(dadosDe(p)) : p.tipo === "manutencao" ? calcManut(dadosDe(p)) : p.tipo === "analisador" ? calcAnalisador(dadosDe(p)) : soBateria(p) ? calcSoBateria(dadosDe(p)) : calcSolar(dadosDe(p), p.tipo);

  // ───────── a proposta (HTML das páginas) ─────────
  // Identidade P3 (28/12/2026): Floresta #2a381b, Osso #f6f5f0, Lima #92ac2a, Oliva #779246; Barlow Condensed e Barlow; cantos retos.
  const LOGO = (cor1, cor2) => `<svg class="logo" viewBox="0 0 2452 1066" role="img" aria-label="P3 Energy"><path fill="${cor1}" d="M0 0H1217V642H269V413H969V204H221V1066H0Z"/><path fill="${cor2}" d="M1300 0H2452V1066H1300V850H2256V204H1300ZM1300 413H2208V642H1300Z"/><path fill="${cor1}" d="M301 946L301 872L388 872L388 850L290 850L287 850L284 851L282 853L280 856L279 858L279 861L279 1055L279 1058L280 1060L282 1063L284 1065L287 1066L290 1066L391 1066L391 1044L301 1044L301 968L366 968L366 946ZM539 1060L541 1062L543 1064L546 1066L549 1066L557 1066L560 1065L562 1063L564 1060L565 1058L565 1055L565 850L543 850L543 1017L466 856L464 854L462 852L459 850L456 850L447 850L444 850L442 851L439 853L437 856L436 858L436 861L436 1066L458 1066L458 891ZM646 946L646 872L733 872L733 850L635 850L632 850L630 851L627 853L625 856L624 858L624 861L624 1055L624 1058L625 1060L627 1063L630 1065L632 1066L635 1066L736 1066L736 1044L646 1044L646 968L711 968L711 946ZM882 1066L907 1066L847 965L864 965L869 964L877 961L882 958L887 955L893 949L896 943L899 939L902 931L903 926L903 921L903 891L902 884L899 876L896 872L894 867L889 863L886 859L881 857L877 854L872 852L867 851L858 850L792 850L789 850L786 851L784 853L782 856L781 858L781 861L781 1066L803 1066L803 965L822 965ZM861 872L863 873L868 874L872 877L876 881L877 883L879 885L880 890L881 895L881 923L880 925L879 930L876 934L872 938L868 941L863 942L861 943L803 943L803 872ZM1086 894L1085 886L1083 880L1079 872L1076 866L1070 860L1064 857L1056 853L1050 851L1041 850L1000 850L991 851L986 852L981 854L976 857L969 863L965 866L962 871L959 876L957 881L955 889L955 894L955 1025L956 1030L957 1035L959 1040L962 1044L964 1049L968 1052L971 1056L976 1059L980 1061L985 1063L991 1065L996 1066L1042 1066L1050 1065L1055 1064L1061 1061L1065 1059L1072 1053L1077 1049L1079 1044L1083 1036L1085 1030L1086 1022L1086 966L1086 963L1085 960L1083 958L1080 956L1078 955L1075 955L1019 955L1019 977L1064 977L1064 1021L1063 1026L1062 1031L1059 1035L1055 1039L1053 1040L1051 1042L1046 1043L1041 1044L997 1044L992 1043L988 1040L984 1037L982 1035L981 1033L978 1029L977 1024L977 1021L977 895L978 890L979 885L981 883L984 879L988 876L992 873L997 872L1041 872L1044 872L1049 873L1053 876L1057 879L1060 883L1063 887L1064 892L1064 895L1064 917L1086 917ZM1188 949L1137 850L1112 850L1177 976L1177 1066L1199 1066L1199 976L1264 850L1239 850Z"/></svg>`;
  const CSS = `
    @font-face{font-family:"Barlow";src:url("fontes/barlow-400.woff2") format("woff2");font-weight:400;font-display:swap}
    @font-face{font-family:"Barlow";src:url("fontes/barlow-500.woff2") format("woff2");font-weight:500;font-display:swap}
    @font-face{font-family:"Barlow";src:url("fontes/barlow-600.woff2") format("woff2");font-weight:600;font-display:swap}
    @font-face{font-family:"Barlow";src:url("fontes/barlow-700.woff2") format("woff2");font-weight:700;font-display:swap}
    @font-face{font-family:"Barlow Condensed";src:url("fontes/barlow-condensed-600.woff2") format("woff2");font-weight:600 800;font-display:swap}
    :root{--esc:#2a381b;--ver:#5a6f35;--lim:#92ac2a;--off:#f6f5f0;--txt:#1b2412;--mut:#5f6858;--lin:#dedfd2;--cond:'Barlow Condensed','Arial Narrow','Roboto Condensed',sans-serif}
    *{box-sizing:border-box} html,body{margin:0;padding:0} body{font-family:Barlow,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:var(--txt);-webkit-print-color-adjust:exact;print-color-adjust:exact}
    .slide{position:relative;width:1440px;height:810px;overflow:hidden;background:var(--off);padding:44px 84px 60px;page-break-after:always;break-after:page}
    .slide.dark{background:var(--esc);color:#f6f5f0} .slide.dark .mut{color:#c3cab0}
    .kicker{font-size:20px;line-height:1.2;font-weight:500;color:var(--ver)} .dark .kicker{color:#c3cab0}
    h1,h2{font-family:var(--cond);font-weight:600;margin:6px 0 0;line-height:1}
    h1{font-size:124px;line-height:.9} h2{font-size:60px;max-width:1080px} h3{font-family:var(--cond);font-weight:600;font-size:27px;line-height:1.1;margin:0 0 10px}
    .traco{width:72px;height:8px;background:var(--lim);margin:14px 0 20px}
    .logo{position:absolute;top:48px;right:84px;width:128px;height:auto} .capa .logo{position:static;width:260px;display:block} .capa .pg{display:none} .capa h1+.traco{margin-top:26px}
    .pg{position:absolute;right:84px;bottom:30px;font-size:14px;color:var(--mut)} .dark .pg{color:#c3cab0}
    .rod{position:absolute;left:84px;bottom:30px;font-size:14px;color:var(--mut)} .dark .rod{color:#c3cab0}
    .mut{color:var(--mut)} p{font-size:21px;line-height:1.5;margin:0 0 14px}
    .grid{display:grid;gap:22px} .g2{grid-template-columns:1fr 1fr} .g3{grid-template-columns:repeat(3,1fr)} .g4{grid-template-columns:repeat(4,1fr)}
    .card{background:#fff;border:1px solid var(--lin);padding:22px 28px;font-size:18px;line-height:1.45} .dark .card{background:#3a4c27;border-color:#3a4c27}
    .card small{display:block;font-size:16px;color:var(--mut);font-weight:500;margin-bottom:8px} .dark .card small{color:#d5dac6}
    .card b.big{font-family:var(--cond);font-size:50px;font-weight:600;display:block;line-height:1;margin-bottom:6px}
    .card.lim,.dark .card.lim{background:var(--lim);border-color:var(--lim);color:#1b2412} .card.lim small,.dark .card.lim small,.card.lim .mut{color:#1b2412}
    .card.esc{background:var(--esc);border-color:var(--esc);color:#fff} .card.esc small{color:#d5dac6}
    .lista{list-style:none;padding:0;margin:0} .lista li{font-size:19px;line-height:1.4;padding:10px 0 10px 32px;border-bottom:1px solid var(--lin);position:relative}
    .dark .lista li{border-color:#4d6135} .lista li:before{content:"";position:absolute;left:4px;top:17px;width:14px;height:14px;background:var(--lim)} .lista.x li:before{background:#c0533f} .card.lim .lista li{border-color:#758a22} .card.lim .lista li:before{background:var(--esc)}
    table{border-collapse:collapse;width:100%;font-size:19px} td,th{padding:13px 16px;text-align:left;border-bottom:1px solid var(--lin)} th{font-size:16px;font-weight:500;color:var(--mut)}
    td.n,th.n{text-align:right;white-space:nowrap} tr.tot td{font-weight:700;font-size:23px;border-bottom:0;background:var(--esc);color:#fff}
    td small{display:block;font-size:15px;color:var(--mut);margin-top:4px}
    .stat{border-top:4px solid var(--lim);padding:12px 44px 0 0;margin-right:28px} .stat b{font-family:var(--cond);font-size:54px;line-height:1;font-weight:600;display:block;white-space:nowrap} .stat span{font-size:17px;color:#d5dac6}
    .passo{display:flex;gap:16px;align-items:center;font-size:20px} .passo i{font-style:normal;flex:0 0 44px;height:44px;background:var(--lim);color:#1b2412;display:grid;place-items:center;font-family:var(--cond);font-weight:600;font-size:24px}
    .foto{position:absolute;top:0;right:0;bottom:0;width:44%;background-size:cover;background-position:center}
    .barras{position:absolute;top:0;height:100%;width:auto} 
    .cli-logo{max-width:240px;max-height:110px;object-fit:contain;background:#fff;padding:10px;margin-top:6px}
    .nota{font-size:15px;color:var(--mut);margin-top:10px} .dark .nota{color:#c3cab0}
    @page{size:1440px 810px;margin:0}
    @media screen{body{background:#434d3c;padding:18px 0} .slide{margin:0 auto 18px}}`;

  function montar(p) {
    const d = dadosDe(p), c = calc(p), v = VENDEDORES[d.vendedor] || VENDEDORES.eduardo;
    const paginas = p.tipo === "arrendamento" ? AR.paginas(p, d, c, v, { topo, pe, capa, empresa, contato }) : p.tipo === "ev" ? paginasEv(p, d, c, v) : p.tipo === "gestao" ? paginasGestao(p, d, c, v) : p.tipo === "manutencao" ? paginasManut(p, d, c, v) : p.tipo === "analisador" ? paginasAnalisador(p, d, c, v) : paginasSolar(p, d, c, v);
    const total = String(paginas.length).padStart(2, "0");
    const corpo = paginas.map((pg, i) => pg.replace("{{PG}}", `${String(i + 1).padStart(2, "0")} / ${total}`)).join("");
    return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Proposta ${esc(p.numero || "")} ${esc(d.cliente || "")}</title><style>${CSS}</style></head><body>${corpo}</body></html>`;
  }
  const topo = (kicker, titulo, dark) => `${LOGO(dark ? "#f6f5f0" : "#779246", "#92ac2a")}<div class="kicker">${esc(kicker)}</div><h2>${titulo}</h2><div class="traco"></div>`;
  const pe = d => `<div class="rod">P3 Energy${d.cliente ? ` · ${esc(d.cliente)}` : ""}</div><div class="pg">{{PG}}</div>`;
  const capa = (p, d, titulo, sub, stats) => `
    <section class="slide dark capa">${d.foto_capa ? `<div class="foto" style="background-image:url('${d.foto_capa}')"></div><svg class="barras" style="left:806px" viewBox="0 0 172 810" aria-hidden="true"><path fill="#92ac2a" d="M0 0H172V155H0ZM0 314H135V488H0ZM0 647H172V810H0Z"/></svg>` : `<svg class="barras" style="left:900px" viewBox="0 0 540 810" aria-hidden="true"><path fill="#92ac2a" d="M0 0H540V155H0ZM0 314H540V488H0ZM0 647H540V810H0Z"/></svg>`}
      <div style="position:relative;max-width:${d.foto_capa ? "690px" : "780px"}">
        ${LOGO("#f6f5f0", "#92ac2a")}
        <div class="kicker" style="margin-top:44px;font-size:24px">${esc(d._kicker || "Proposta comercial")} · ${esc(mesAno(d.data))}${p.numero ? ` · ${esc(p.numero)}` : ""}</div>
        <h1>${titulo}</h1><div class="traco"></div>
        <p style="font-size:28px;margin:0">${esc(d.cliente || "Cliente")}</p><p class="mut" style="font-size:19px">${esc(sub)}</p>
        ${d.logo_cliente ? `<img class="cli-logo" src="${d.logo_cliente}" alt="">` : ""}
      </div>
      <div style="position:absolute;left:84px;bottom:66px;display:flex">${stats.map(([b, s]) => `<div class="stat"><b>${b}</b><span>${esc(s)}</span></div>`).join("")}</div>
      <div class="pg">{{PG}}</div></section>`;
  const empresa = d => `
    <section class="slide">${topo("A empresa", "P3 Energy")}
      <div class="grid g2" style="gap:60px">
        <div><p>Empresa paranaense de energia renovável fundada em 2021, com projetos personalizados em geração distribuída, mercado livre e mobilidade elétrica.</p>
          <p class="mut">Cuidamos de tudo — do planejamento à operação — com atendimento personalizado, equipe técnica especializada e equipamentos dos melhores fabricantes do mundo.</p>
          <div class="grid g2" style="margin-top:30px"><div class="card"><small>Estados</small><b class="big">5</b><span class="mut">PR · MT · MS · SC · SP</span></div><div class="card"><small>Desde</small><b class="big">2021</b><span class="mut">Ano de fundação</span></div></div></div>
        <div><h3 class="mut" style="font-size:18px;font-family:Barlow,'Segoe UI',sans-serif;font-weight:600">Linhas de serviço</h3><ul class="lista">
          <li><b>Energia solar fotovoltaica</b><br><span class="mut" style="font-size:15px">Projeto · Homologação · Instalação · Monitoramento</span></li>
          <li><b>GD compartilhada</b><br><span class="mut" style="font-size:15px">Assinatura de energia · Créditos compartilhados</span></li>
          <li><b>Mercado livre de energia (ACL)</b><br><span class="mut" style="font-size:15px">Migração e gestão para consumidores livres</span></li>
          <li><b>Armazenamento de energia (BESS)</b><br><span class="mut" style="font-size:15px">Baterias de lítio · Backup</span></li>
          <li><b>Mobilidade elétrica</b><br><span class="mut" style="font-size:15px">Eletropostos em Londrina, Maringá, Cascavel e mais</span></li></ul></div>
      </div>${pe(d)}</section>`;
  const contato = (d, v, passos, frase) => `
    <section class="slide dark">${topo("Cronograma", "Próximos passos", true)}
      <div class="grid ${passos.length > 4 ? "g3" : "g2"}" style="gap:22px 40px;margin-bottom:40px">${passos.map((s, i) => `<div class="passo"><i>${String(i + 1).padStart(2, "0")}</i><span>${esc(s)}</span></div>`).join("")}</div>
      <div class="card" style="display:flex;justify-content:space-between;align-items:center;gap:30px">
        <div><small>P3 Energy · contato</small><p style="margin:0;font-size:21px">${esc(frase)}</p>${d.fechamento ? `<p class="mut" style="margin:8px 0 0;font-size:17px">${esc(d.fechamento)}</p>` : ""}</div>
        <div style="text-align:right;font-size:19px;line-height:1.6;white-space:nowrap"><b>${esc(v.nome)}</b><br>${esc(v.tel)}<br><span style="color:#d5dac6">${esc(v.email)}</span></div>
      </div>
      <p class="mut" style="margin-top:20px;font-size:15px">P3 Energy · CNPJ ${CNPJ} · Proposta válida por ${n(d.validade_dias) || 15} dias a partir de ${esc(dataLonga(d.data))}.</p>
      <div class="pg">{{PG}}</div></section>`;

  function graficoRetorno(c) {
    const W = 1270, H = 270, ult = c.porAno[c.porAno.length - 1].acumulado, max = Math.max(c.investimento, ult, 1), bw = W / c.porAno.length;
    const y = v => H - (v / max) * (H - 16);
    const barras = c.porAno.map((a, i) => `<rect x="${i * bw + 3}" y="${y(a.acumulado)}" width="${bw - 6}" height="${H - y(a.acumulado)}" fill="${!c.investimento || a.acumulado >= c.investimento ? "#92ac2a" : "#5a6f35"}"/>${(i + 1) % 5 === 0 || i === 0 ? `<text x="${i * bw + bw / 2}" y="${H + 22}" font-size="15" text-anchor="middle" fill="#5f6858">ano ${a.ano}</text>` : ""}`).join("");
    const inv = c.investimento ? `<line x1="0" x2="${W}" y1="${y(c.investimento)}" y2="${y(c.investimento)}" stroke="#2a381b" stroke-width="2" stroke-dasharray="8 6"/><text x="6" y="${y(c.investimento) - 8}" font-size="15" fill="#2a381b" font-weight="700">Investimento ${brl(c.investimento)}</text>` : "";
    return `<svg viewBox="0 -10 ${W} ${H + 40}" width="100%" height="${H + 40}" role="img" aria-label="Economia acumulada ao longo dos anos">${barras}${inv}</svg>`;
  }

  // Como fica a conta com solar no 1º ano (Lei 14.300 / REN 1.059), linha a linha.
  function composicaoConta(d, c) {
    const m = c.m1, linhas = [];
    if (d.grupo === "A") {
      linhas.push(["Demanda contratada", `${numx(d.demanda_kw)} kW`, m.dem]);
      linhas.push(["Energia da rede não compensada", `${num(m.naoComp)} kWh`, m.energia]);
      linhas.push([`Fio B sobre a energia compensada (${Math.round(m.fat * 100)}% em ${c.ano0})`, `${num(m.comp)} kWh`, m.fio]);
    } else if (m.minimoAplicado) {
      linhas.push(["Mínimo da ligação (custo de disponibilidade)", `${num(m.disp)} kWh`, m.minimo]);
    } else {
      linhas.push(["Energia da rede não compensada", `${num(m.naoComp)} kWh`, m.energia]);
      linhas.push([`Fio B sobre a energia compensada (${Math.round(m.fat * 100)}% em ${c.ano0})`, `${num(m.comp)} kWh`, m.fio]);
    }
    if (m.ilum) linhas.push(["Iluminação pública", "", m.ilum]);
    if (m.ucs && m.ucs.length) {
      linhas.unshift(["UC principal", "onde fica o sistema", null]);
      for (const u of m.ucs) linhas.push([`${u.nome} (Grupo ${u.grupo})`, `recebe ${num(u.credito)} kWh em créditos (${num(u.pct * 100)}%) · compensa ${num(u.comp)} kWh${u.minimoAplicado ? " · paga o mínimo" : ""}`, u.com]);
    }
    const ag = d.aneel && d.aneel.agente ? `${d.aneel.agente} ${d.aneel.subgrupo}${d.grupo === "A" ? " " + d.aneel.modalidade : ""}` : "";
    return `<div><h3>Conta com solar · 1º ano</h3><table style="font-size:16px"><tbody>${linhas.map(([a, b, x]) => `<tr><td style="padding:${linhas.length > 5 ? 5 : 8}px 10px">${x == null ? `<b>${esc(a)}</b>` : esc(a)}${b ? `<small>${esc(b)}</small>` : ""}</td><td class="n" style="padding:${linhas.length > 5 ? 5 : 8}px 10px">${x == null ? "" : brl(x)}</td></tr>`).join("")}
      <tr class="tot"><td style="padding:9px 10px">Total por mês</td><td class="n" style="padding:9px 10px">${brl(c.estimado)}</td></tr></tbody></table>
</div>`;
  }
  function notaConta(d, c) {
    const m = c.m1, ag = d.aneel && d.aneel.agente ? `${d.aneel.agente} ${d.aneel.subgrupo}${d.grupo === "A" ? " " + d.aneel.modalidade : ""}` : "";
    return `<p class="nota" style="font-size:13px;line-height:1.4;margin-top:14px">Lei 14.300/2022 e REN ANEEL 1.059/2023${d.regra === "gd1" ? " (GD I: sem Fio B sobre o compensado)" : ": Fio B escalonado sobre a energia compensada"}; o mínimo da ligação não é cobrado em duplicidade.${m.sobra > 1 ? ` Sobram cerca de ${num(m.sobra)} kWh/mês em créditos (válidos por 60 meses).` : ""}${ag ? ` Tarifas: ${esc(ag)} (ANEEL), com ICMS ${numx(d.icms_pct)}% e PIS/COFINS ${numx(d.pis_cofins_pct)}%.` : ""}</p>`;
  }
  // Páginas da bateria: o armazenamento (capacidade, cargas, autonomia) e, se a calculadora tiver aparelhos,
  // a lista das cargas atendidas no backup.
  function slidesBateria(d, c, comSolar) {
    const capKwh = n(d.bat_kwh) * (n(d.bat_qtd) || 1), b = backupDe(d), k = b.k, sol = comSolar ? autonomiaSolarDe(d) : null;
    const h1 = v => num(Math.floor(v * 10) / 10, 1); // autonomia arredondada para baixo: nunca promete a mais
    const pgs = [`<section class="slide dark">${topo("Armazenamento de energia", "Energia quando a rede falta", true)}
      <div class="grid g3">
        <div class="card"><small>Capacidade</small><b class="big">${numx(capKwh)} kWh</b><span class="mut">${num(n(d.bat_qtd) || 1)} × ${numx(d.bat_kwh)} kWh · ${numx(r2(b.entrega))} kWh entregues às cargas</span></div>
        <div class="card"><small>Cargas no backup</small><b class="big">${num(b.media, 2)} kW</b><span class="mut">${b.lista ? `consumo médio · ${num(b.tudoKw, 1)} kW com tudo ligado` : "potência média atendida no backup"}</span></div>
        <div class="card lim"><small>Autonomia${sol ? " · só a bateria" : ""}</small><b class="big">${h1(b.autonomia)} h</b>${b.lista && b.cobre ? `<span>dá conta das ${numx(b.horas)} h de uso das cargas</span>` : !b.lista ? `<span>com as cargas essenciais ligadas</span>` : ""}${sol ? `<span style="display:block;margin-top:12px;padding-top:10px;border-top:1px solid rgba(0,0,0,.18)"><b>Com o solar ajudando</b><br>Luz cai de manhã: <b>${txtAut(sol.manha)}</b><br>Luz cai à noite: <b>${txtAut(sol.noite)}</b></span>` : ""}</div>
      </div>
      <ul class="lista" style="margin-top:28px"><li>Backup automático das cargas essenciais em quedas de energia</li>${comSolar ? "<li>Guarda a sobra do dia para usar à noite e no horário de ponta</li><li>O inversor híbrido gerencia solar, bateria e rede de forma automática</li>" : "<li>Recarrega pela rede e fica pronta para a próxima falta</li><li>Preparada para receber placas solares no futuro, se o inversor híbrido permitir</li>"}</ul>
      <p class="nota" style="color:#c3cab0">Autonomia estimada com ${num(UTIL_BAT * 100)}% da capacidade das baterias e ${num(EFIC_INV * 100)}% de eficiência do inversor; varia conforme o consumo real no momento da falta.${sol ? ` Com o solar: ${num(sol.solDia, 1)} kWh por dia em média (${num(sol.kwp, 2)} kWp), sol das 6h às 18h; em dias nublados a autonomia fica mais perto da de só a bateria.` : ""}</p>${pe(d)}</section>`];
    if (k.linhas.length && d.cargas_pdf !== false) {
      const muitas = k.linhas.length > 8, pad = muitas ? "6px 12px" : "9px 14px";
      pgs.push(`<section class="slide">${topo("Dimensionamento do backup", "O que fica ligado quando a energia cai")}
      <div class="grid" style="grid-template-columns:1.6fr 1fr;gap:40px">
        <table style="font-size:${muitas ? 15 : 17}px"><thead><tr><th style="padding:${pad}">Aparelho</th><th class="n" style="padding:${pad}">Qtd</th><th class="n" style="padding:${pad}">Potência</th><th class="n" style="padding:${pad}">Horas</th><th class="n" style="padding:${pad}">Energia</th></tr></thead><tbody>
          ${k.linhas.slice(0, 14).map(l => `<tr><td style="padding:${pad}">${esc(l.nome || "Aparelho")}${n(l.btu) ? ` <span class="mut">${num(l.btu)} BTU</span>` : ""}</td><td class="n" style="padding:${pad}">${num(l.qtd)}</td><td class="n" style="padding:${pad}">${num(l.pot)} W</td><td class="n" style="padding:${pad}">${numx(l.h)} h</td><td class="n" style="padding:${pad}">${numx(r2(l.kwh))} kWh</td></tr>`).join("")}
          <tr class="tot"><td style="padding:${pad}" colspan="4">Energia no período</td><td class="n" style="padding:${pad}">${numx(r2(k.kwh))} kWh</td></tr></tbody></table>
        <div class="grid" style="gap:16px;align-content:start">
          <div class="card"><small>${k.fases > 1 ? "Maior carga ligada junta" : "Tudo ligado ao mesmo tempo"}</small><b class="big">${num(k.potKw, 1)} kW</b><span class="mut">pico de ${num(k.picoKva, 1)} kVA na partida dos motores</span></div>
          <div class="card lim"><small>Baterias necessárias</small><b class="big">${num(k.precisaKwh, 1)} kWh</b><span>proposta: ${numx(capKwh)} kWh (${num(n(d.bat_qtd) || 1)} × ${numx(d.bat_kwh)} kWh)</span></div>
        </div>
      </div>
      <p class="nota">Geladeira, freezer e ar-condicionado contam só o tempo em que o compressor está ligado. Valores típicos de mercado; o consumo real depende dos aparelhos do local.</p>${pe(d)}</section>`);
    }
    return pgs;
  }
  // "As duas opções" na mesma proposta: solar + bateria × só bateria.
  function slideOpcoes(d, c) {
    const b = calcSoBateria(d), sol = autonomiaSolarDe(d);
    return `<section class="slide">${topo("Opções", "Duas formas de fazer")}
      <div class="grid g2" style="gap:32px">
        <div class="card lim" style="padding:30px"><small>Opção 1 · Solar + bateria</small><b class="big">${brl(c.investimento)}</b>
          <ul class="lista" style="margin-top:14px"><li>${num(c.kwp, 2)} kWp gerando cerca de ${num(c.geracao)} kWh/mês</li>${d.mostrar_economia === false ? "" : `<li>Economia de cerca de ${brl(c.mensal)} por mês na conta</li>`}<li>Backup de ${numx(b.capKwh)} kWh · cerca de ${num(b.autonomia, 1)} h só com a bateria${sol ? `; com o solar, ${txtAut(sol.noite)} se a falta começa à noite` : ""}</li></ul></div>
        <div class="card" style="padding:30px"><small>Opção 2 · Só bateria (sem solar)</small><b class="big">${brl(b.investimento)}</b>
          <ul class="lista" style="margin-top:14px"><li>Backup de ${numx(b.capKwh)} kWh · cerca de ${num(b.autonomia, 1)} h</li><li>Protege as cargas essenciais nas quedas de energia</li><li>Sem geração: a conta de luz não muda</li></ul></div>
      </div>
      <p class="nota">As condições de pagamento da opção 1 estão na próxima página. A opção 2: ${brl(b.avista)} à vista${b.parcelas.length ? ` ou ${b.parcelas.map(x => `${x.q}× de ${brl(x.valor)}`).join(", ")}` : ""}.</p>${pe(d)}</section>`;
  }
  // ───────── várias opções na mesma proposta ─────────
  // A proposta aberta é a opção 1; as outras vêm de "opcoes_de" (números do gerador) e ficam em p._opcoes,
  // carregadas pelo editor. Só solar e solar com bateria entram. Nada disso é gravado: cada opção segue editável na dela.
  const numerosOpcoes = d => [...new Set(String(d.opcoes_de || "").toUpperCase().match(/P3-\d{4}-\d{3}/g) || [])];
  const nomeOpcao = (o, d) => String(d.opcao_nome || "").trim() || String(d.cliente || "").split(" · ").slice(1).join(" · ").trim() || o.numero || "Opção";
  // Nome comprido no título da página: letra menor, para caber numa linha e não empurrar o texto até o rodapé.
  const tituloOpcao = (o, d) => { const nome = nomeOpcao(o, d); return nome.length > 36 ? `<span style="font-size:${Math.max(26, Math.floor(2250 / nome.length))}px">${esc(nome)}</span>` : esc(nome); };
  const opcoesDe = p => (p._opcoes || []).filter(o => o && (o.tipo === "solar" || o.tipo === "bateria") && !soBateria(o));
  async function carregarOpcoes(p) {
    const nums = numerosOpcoes(dadosDe(p)).filter(x => x !== p.numero);
    if (!nums.length) { p._opcoes = []; return []; }
    const todas = await leve("propostas", "id,numero"), faltam = [], lista = [];
    for (const nr of nums) {
      const x = todas.find(t => t.numero === nr);
      if (!x) { faltam.push(nr); continue; }
      const o = await api(`propostas/${encodeURIComponent(x.id)}`);
      if (o && (o.tipo === "solar" || o.tipo === "bateria") && !soBateria(o)) lista.push(o); else faltam.push(nr);
    }
    p._opcoes = lista;
    return faltam;
  }
  const temBateria = (o, d) => o.tipo === "bateria" && n(d.bat_qtd) > 0;
  function slideComparativo(p, d, c) {
    const todas = [p, ...opcoesDe(p)].map((o, i) => { const od = i ? dadosDe(o) : d; return { o, d: od, c: i ? calc(o) : c, nome: nomeOpcao(o, od) }; });
    const eco = d.mostrar_economia !== false;
    const card = (x, i) => `<div class="card ${i ? "" : "lim"}" style="padding:24px 24px"><small>Opção ${i + 1} · ${esc(x.nome)}</small><b class="big" style="font-size:34px">${brl(x.c.investimento)}</b>
      <ul class="lista" style="margin-top:10px"><li style="font-size:17px">${num(x.c.kwp, 2)} kWp · ${num(x.d.qtd_modulos)} módulos de ${num(x.d.modulo_w)} W</li>
        <li style="font-size:17px">Gera cerca de ${num(x.c.geracao)} kWh/mês (${Math.round(x.c.cobertura * 100)}% do consumo atual)</li>
        ${eco ? `<li style="font-size:17px">Economia de cerca de ${brl(x.c.mensal)} por mês${x.c.payback != null ? ` · se paga em ${num(x.c.payback, 1)} anos` : ""}</li>` : ""}
        <li style="font-size:17px">${temBateria(x.o, x.d) ? `Bateria de ${numx(n(x.d.bat_kwh) * n(x.d.bat_qtd))} kWh · cerca de ${num(autonomiaDe(x.d), 1)} h de backup` : `${esc(x.o.tipo === "bateria" ? x.d.inv_hibrido || "Inversor híbrido" : x.d.inversor)}${x.o.tipo === "bateria" ? ", pronto para receber bateria" : ""}`}</li></ul></div>`;
    return `<section class="slide">${topo("Opções", `${todas.length === 2 ? "Duas" : todas.length === 3 ? "Três" : todas.length} formas de fazer`)}
      <div class="grid" style="grid-template-columns:repeat(${todas.length},1fr);gap:22px">${todas.map(card).join("")}</div>
      <p class="nota">Consumo atual de ${num(c.consumo)} kWh/mês. As condições de pagamento de cada opção estão nas próximas páginas.</p>${pe(d)}</section>`;
  }
  function slideInvestimentoOpcao(o, i, dBase) {
    const d = dadosDe(o), c = calc(o), bat = temBateria(o, d), fp = formasPagamento(o, d, c);
    const det = [["Potência do sistema", `${num(c.kwp, 2)} kWp`], ["Módulos", `${num(d.qtd_modulos)} × ${num(d.modulo_w)} W ${d.modulo_marca}`], [o.tipo === "bateria" ? "Inversor híbrido" : "Inversor", o.tipo === "bateria" ? d.inv_hibrido : d.inversor], ["Geração média mensal", `${num(c.geracao)} kWh/mês`]];
    if (bat) det.push(["Baterias", `${num(n(d.bat_qtd))} × ${numx(d.bat_kwh)} kWh · ${d.bat_modelo}`]);
    return `<section class="slide">${topo(`Investimento · Opção ${i + 1}`, tituloOpcao(o, d))}
      <table style="font-size:16px;margin-bottom:18px"><tbody>${det.filter(x => x[1]).map(([a, b]) => `<tr><td class="mut" style="width:30%;padding:6px 12px">${esc(a)}</td><td style="padding:6px 12px"><b>${esc(b)}</b></td></tr>`).join("")}
        <tr class="tot"><td style="padding:9px 12px">Valor total do projeto</td><td class="n" style="padding:9px 12px">${brl(c.investimento)}</td></tr></tbody></table>
      ${cardsPagamento(fp)}
      <p class="nota" style="margin-top:10px">Tempo de execução: <b>${esc(d.prazo)}</b>. ${esc(d.pagamento_obs || "")} Parcelamento sujeito à aprovação.</p>${pe(dBase)}</section>`;
  }
  function paginasBateria(p, d, c, v) {
    const pgs = [];
    pgs.push(capa(p, d, "Armazenamento<br>de energia", d.cidade ? `${d.cidade} · ${dataLonga(d.data)}` : dataLonga(d.data),
      [[`${numx(c.capKwh)} kWh`, "Armazenamento"], [`${num(c.autonomia, 1)} h`, "Autonomia estimada"], [brl(c.investimento), "Investimento"]]));
    pgs.push(empresa(d));
    pgs.push(...slidesBateria(d, c, false));
    const det = [["Baterias", `${num(n(d.bat_qtd) || 1)} × ${numx(d.bat_kwh)} kWh · ${d.bat_modelo}`], ["Inversor híbrido", d.inv_hibrido], ["Capacidade total", `${numx(c.capKwh)} kWh`], ["Garantia das baterias", d.bat_garantia]];
    let itens = [["Sistema", `${d.bat_modelo} · ${d.inv_hibrido}`, n(d.valor_bateria)], ["Implantação", "Engenharia, instalação, quadro de cargas essenciais e comissionamento", n(d.valor_impl_bat)]].filter(x => x[2]);
    if (!itens.length && c.investimento) itens = [["Sistema + implantação", `Baterias, ${String(d.inv_hibrido || "inversor híbrido").toLowerCase()}, instalação e comissionamento`, c.investimento]];
    const fp = formasPagamento(p, d, c);
    pgs.push(`<section class="slide">${topo("Investimento", "O sistema e as condições")}
      <div class="grid g2" style="gap:40px">
        <table style="font-size:16px"><tbody>${det.filter(x => x[1]).map(([a, b]) => `<tr><td class="mut" style="width:38%;padding:7px 12px">${esc(a)}</td><td style="padding:7px 12px"><b>${esc(b)}</b></td></tr>`).join("")}</tbody></table>
        <table style="font-size:16px"><tbody>${itens.map(([a, b, x]) => `<tr><td style="padding:7px 12px"><b>${esc(a)}</b><small style="font-size:13px">${esc(b)}</small></td><td class="n" style="padding:7px 12px">${brl(x)}</td></tr>`).join("") || `<tr><td class="mut">Preencha os valores.</td><td></td></tr>`}
          <tr class="tot"><td style="padding:9px 12px">Valor total</td><td class="n" style="padding:9px 12px">${brl(c.investimento)}</td></tr></tbody></table>
      </div>
      <h3 style="margin:14px 0 8px;font-size:18px;font-family:Barlow,'Segoe UI',sans-serif;font-weight:600;color:var(--mut)">Formas de pagamento</h3>
      ${cardsPagamento(fp)}
      <p class="nota" style="margin-top:10px">Tempo de execução: <b>${esc(d.prazo)}</b>. Parcelamento sujeito à aprovação.</p>${pe(d)}</section>`);
    pgs.push(contato(d, v, ["Levantamento das cargas essenciais", "Assinatura do contrato", "Aquisição dos equipamentos", "Montagem do quadro de cargas essenciais", "Instalação e comissionamento", "Teste de falta de energia"], "Estamos prontos para garantir a sua energia."));
    return pgs;
  }
  function paginasSolar(p, d, c, v) {
    if (c.soBateria) return paginasBateria(p, d, c, v);
    const bat = p.tipo === "bateria", capKwh = n(d.bat_kwh) * (n(d.bat_qtd) || 1);
    const pgs = [], extras = opcoesDe(p), o1 = extras.length ? " · Opção 1" : "";
    pgs.push(capa(p, extras.length ? { ...d, _kicker: `Proposta comercial · ${extras.length + 1} opções` } : d, bat ? "Energia solar<br>com bateria" : "Energia solar", d.cidade ? `${d.cidade} · ${dataLonga(d.data)}` : dataLonga(d.data),
      [[`${num(c.kwp, 2)} kWp`, "Potência do sistema"], [`${num(c.geracao)} kWh`, "Geração média mensal"], ...(d.mostrar_economia === false ? [] : [[`${Math.round(c.pct * 100)}%`, "Economia na conta"]])].concat(bat ? [[`${numx(capKwh)} kWh`, "Armazenamento"]] : [])));
    pgs.push(empresa(d));
    if (d.mostrar_economia !== false) pgs.push(`<section class="slide">${topo("Estudo de consumo" + o1, "Simulação de economia")}
      <div class="grid g3">
        <div class="card"><small>Custo sem solar (estimado)</small><b class="big">${brl(c.conta)}</b><span class="mut">por mês · ${num(c.consumo)} kWh</span></div>
        <div class="card"><small>Custo com solar (estimado)</small><b class="big">${brl(c.comSolar)}</b><span class="mut">por mês · taxa mínima e encargos</span></div>
        <div class="card lim"><small>Economia projetada</small><b class="big">${brl(c.mensal)}</b><span>por mês · cerca de ${Math.round(c.pct * 100)}%</span></div>
      </div>
      <div class="grid g2" style="margin-top:28px;gap:40px">
        <div><h3>Energia</h3><ul class="lista"><li>Consumo médio: <b>${num(c.consumo)} kWh/mês</b></li><li>Geração projetada: <b>${num(c.geracao)} kWh/mês</b></li><li>Cobertura do consumo: <b>${Math.round(c.cobertura * 100)}%</b></li>${c.autoconsumo ? `<li>Consumido na hora (simultaneidade ${numx(d.simultaneidade)}%): <b>${num(c.autoconsumo)} kWh/mês</b></li>` : ""}</ul>${c.eco ? notaConta(d, c) : ""}</div>
        ${c.eco ? composicaoConta(d, c) : `<div><h3>Projeto</h3><ul class="lista"><li>Potência do sistema: <b>${num(c.kwp, 2)} kWp</b></li><li>${esc(`${num(d.qtd_modulos)} módulos ${d.modulo_marca} ${num(d.modulo_w)} W`)}</li><li>${esc(bat ? d.inv_hibrido : d.inversor)}</li></ul></div>`}
      </div>${pe(d)}</section>`);
    if (d.mostrar_economia !== false) pgs.push(`<section class="slide">${topo("Retorno do investimento" + o1, "Retorno ao longo dos anos")}
      <div class="grid g4">
        <div class="card"><small>Economia 1º ano</small><b class="big">${brl(c.ano1)}</b></div>
        <div class="card"><small>Economia 5 anos</small><b class="big">${brl(c.ano5)}</b></div>
        <div class="card"><small>Economia ${Math.min(20, c.anos)} anos</small><b class="big">${brl(c.ano20)}</b></div>
        <div class="card esc"><small>Payback estimado</small><b class="big">${c.payback != null ? `${num(c.payback, 1)} anos` : "—"}</b></div>
      </div>
      <div style="margin-top:24px">${graficoRetorno(c)}</div>
      <p class="nota">Economia acumulada em ${c.anos} anos: ${brl(c.total)}. Valores estimados com ${num(d.reajuste, 1)}% de reajuste anual da tarifa e ${num(d.degradacao, 1)}% de perda de rendimento dos módulos por ano${c.eco && d.regra !== "gd1" ? ", com o Fio B sobre a energia compensada subindo conforme a Lei 14.300 (até 100% em 2029)" : ""}.</p>${pe(d)}</section>`);
    const det = [["Potência do sistema", `${num(c.kwp, 2)} kWp`], ["Módulos", `${num(d.qtd_modulos)} × ${num(d.modulo_w)} W ${d.modulo_marca}`], [bat ? "Inversor híbrido" : "Inversor", bat ? d.inv_hibrido : d.inversor], ["Geração média mensal", `${num(c.geracao)} kWh/mês`], ["Estrutura", d.estrutura]];
    if (bat) det.push(["Baterias", `${num(n(d.bat_qtd) || 1)} × ${numx(d.bat_kwh)} kWh · ${d.bat_modelo}`]);
    pgs.push(`<section class="slide">${topo("Detalhamento do projeto" + o1, extras.length ? tituloOpcao(p, d) : "O sistema")}
      <div class="grid" style="grid-template-columns:1.35fr 1fr;gap:40px">
        <table><tbody>${det.filter(x => x[1]).map(([a, b]) => `<tr><td class="mut" style="width:40%">${esc(a)}</td><td><b>${esc(b)}</b></td></tr>`).join("")}</tbody></table>
        <div class="grid" style="gap:16px;align-content:start">
          <div class="card lim"><small>Garantia dos módulos</small>${esc(d.garantia_modulo)}</div>
          <div class="card"><small>Garantia do inversor</small>${esc(d.garantia_inversor)}</div>
          ${bat ? `<div class="card"><small>Garantia das baterias</small>${esc(d.bat_garantia)}</div>` : ""}
        </div>
      </div>${pe(d)}</section>`);
    if (bat) pgs.push(...slidesBateria(d, c, true));
    if (bat && d.bat_modo === "ambas") pgs.push(slideOpcoes(d, c));
    if (extras.length) pgs.push(slideComparativo(p, d, c));
    const itens = [["Equipamentos", "Módulos, inversor, estrutura e materiais", n(d.valor_equip)], ...(bat ? [["Baterias", `${d.bat_modelo} · ${d.inv_hibrido}`, n(d.valor_bateria)]] : []), ["Projeto e implantação", "Engenharia, homologação, instalação e materiais complementares", n(d.valor_impl)]].filter(x => x[2]);
    const fp = formasPagamento(p, d, c);
    if (fp.separado) pgs.push(`<section class="slide">${topo("Investimento" + o1, extras.length ? tituloOpcao(p, d) : "Condições comerciais")}
      <table style="font-size:18px"><tbody>
        ${itens.map(([a, b, x]) => `<tr><td style="padding:6px 16px"><b>${esc(a)}</b><small>${esc(b)}</small></td><td class="n" style="padding:6px 16px">${brl(x)}</td></tr>`).join("")}
        <tr class="tot"><td style="padding:8px 16px">Valor total do projeto</td><td class="n" style="padding:8px 16px">${brl(c.investimento)}</td></tr></tbody></table>
      <h3 style="margin:14px 0 8px;font-size:18px;font-family:Barlow,'Segoe UI',sans-serif;font-weight:600;color:var(--mut)">Formas de pagamento · cada parte separada${fp.mostrarJunto ? " ou o sistema completo" : ""}</h3>
      ${cardsPagamento(fp)}
      <p class="nota" style="margin-top:10px">Tempo de execução: <b>${esc(d.prazo)}</b>. ${esc(d.pagamento_obs || "")} Parcelamento sujeito à aprovação.</p>${pe(d)}</section>`);
    else pgs.push(`<section class="slide">${topo("Investimento" + o1, extras.length ? tituloOpcao(p, d) : "Condições comerciais")}
      <div class="grid" style="grid-template-columns:1.3fr 1fr;gap:44px">
        <div><table><thead><tr><th>Item</th><th class="n">Valor</th></tr></thead><tbody>
          ${itens.map(([a, b, x]) => `<tr><td><b>${esc(a)}</b><small>${esc(b)}</small></td><td class="n">${brl(x)}</td></tr>`).join("") || `<tr><td class="mut">Preencha os valores do projeto.</td><td></td></tr>`}
          <tr class="tot"><td>Valor total do projeto</td><td class="n">${brl(c.investimento)}</td></tr></tbody></table>
          <p class="nota">Tempo de execução: <b>${esc(d.prazo)}</b>. ${esc(d.pagamento_obs || "")}</p></div>
        <div class="grid" style="gap:16px;align-content:start">
          <div class="card lim"><small>À vista</small><b class="big">${brl(fp.junto.avista)}</b>${fp.junto.avista < fp.junto.valor ? `<span>desconto de ${brl(fp.junto.valor - fp.junto.avista)}</span>` : ""}</div>
          ${fp.junto.parcelas.length ? `<div class="card"><small>Parcelado</small>${fp.junto.parcelas.map(x => `<div style="font-size:21px;padding:3px 0">${x.q}× <b>${brl(x.valor)}</b></div>`).join("")}<span class="mut" style="font-size:15px">sujeito à aprovação</span></div>` : ""}
        </div>
      </div>${pe(d)}</section>`);
    extras.forEach((o, i) => pgs.push(slideInvestimentoOpcao(o, i + 1, d)));
    if (d.layout_img) pgs.push(`<section class="slide">${topo("Implantação", "Layout projetado")}<div style="position:absolute;left:84px;right:84px;top:220px;bottom:70px;background:#fff url('${d.layout_img}') center/contain no-repeat;border:1px solid var(--lin)"></div>${pe(d)}</section>`);
    pgs.push(contato(d, v, ["Validação do projeto executivo", "Assinatura do contrato", "Homologação na concessionária", "Aquisição dos equipamentos", "Instalação e comissionamento", "Vistoria e conexão à rede"], "Estamos prontos para dar início ao seu projeto de energia."));
    return pgs;
  }

  // ───────── formas de pagamento ─────────
  // Por parte (solar: equipamentos, baterias e implantação; EV: cada linha do investimento), cada uma com seu
  // à vista (vazio = o valor) e seu parcelado (acréscimo % sobre o valor), e também tudo junto.
  const listaParcelas = (base, txt, juros) => !(base > 0) ? [] : String(txt || "").split(/[,;\s]+/).map(Number).filter(x => x > 1).map(q => ({ q, valor: r2(base * (1 + n(juros) / 100) / q) }));
  const vazioOu = (v, padrao) => v === "" || v == null ? padrao : n(v);
  function formasPagamento(p, d, c) {
    const grupos = p.tipo === "ev"
      ? (d.investimento || []).filter(l => n(l.valor)).map(l => ({ nome: l.descricao || "Item", valor: n(l.valor), avista: vazioOu(l.avista, n(l.valor)), parcelas: listaParcelas(n(l.valor), l.parcelas, l.juros) }))
      : (c.soBateria ? [["Sistema", n(d.valor_bateria), d.avista_bat, d.parcelas_bat, d.juros_bat], ["Implantação", n(d.valor_impl_bat), d.avista_impl, d.parcelas_impl, d.juros_impl]]
        : [["Equipamentos", n(d.valor_equip), d.avista_equip, d.parcelas_equip, d.juros_equip], ...(p.tipo === "bateria" ? [["Baterias", n(d.valor_bateria), d.avista_bat, d.parcelas_bat, d.juros_bat]] : []), ["Implantação", n(d.valor_impl), d.avista_impl, d.parcelas_impl, d.juros_impl]])
        .filter(g => g[1]).map(([nome, valor, av, par, j]) => ({ nome, valor, avista: vazioOu(av, valor), parcelas: listaParcelas(valor, par, j) }));
    // Sem valores por parte, mas com o à vista preenchido: o parcelado sai do à vista (antes saía R$ 0).
    const baseJunto = c.investimento || vazioOu(d.avista, 0);
    const junto = { junto: true, nome: p.tipo === "ev" ? "Investimento total" : "Sistema + implantação", valor: baseJunto, avista: vazioOu(d.avista, baseJunto), parcelas: listaParcelas(baseJunto, d.parcelas, d.juros_parcela) };
    const separado = !!d.pag_separado && grupos.length > 1;
    return { grupos, junto, separado, mostrarJunto: !separado || d.pag_junto !== false };
  }
  const cardPagamento = (g, destaque) => `<div class="card ${destaque ? "lim" : ""}" style="padding:16px 22px"><small>${esc(g.nome)}${!g.junto ? ` · ${brl(g.valor)}` : ""}</small>
    <b class="big" style="font-size:30px;white-space:nowrap">${brl(g.avista)}</b><span ${destaque ? "" : 'class="mut"'} style="font-size:15px">à vista${g.avista < g.valor ? ` · desconto de ${brl(g.valor - g.avista)}` : ""}</span>
    ${g.parcelas.length ? `<div style="margin-top:10px;font-size:18px;line-height:1.55">${g.parcelas.map(x => `ou ${x.q}× <b>${brl(x.valor)}</b>`).join("<br>")}</div>` : ""}</div>`;
  const cardsPagamento = fp => { const cards = [...(fp.separado ? fp.grupos.map(g => cardPagamento(g, false)) : []), ...(fp.mostrarJunto ? [cardPagamento(fp.junto, true)] : [])]; return `<div class="grid" style="grid-template-columns:repeat(${cards.length},1fr);gap:16px">${cards.join("")}</div>`; };
  const textoForma = g => `${g.nome}${!g.junto ? ` (${brl(g.valor)})` : ""}: ${brl(g.avista)} à vista${g.parcelas.length ? ` ou ${g.parcelas.map(x => `${x.q}× de ${brl(x.valor)}`).join(", ")}` : ""}`;

  function paginasEv(p, d, c, v) {
    const q = c.qtd, pl = (x, s, pp) => `${x} ${x > 1 ? pp : s}`;
    const pgs = [];
    pgs.push(capa(p, d, "Carregador<br>veicular", d.cidade ? `${d.cidade} · ${dataLonga(d.data)}` : dataLonga(d.data),
      [[pl(q, "ponto", "pontos"), "de recarga"], [`${numx(d.potencia_kw)} kW`, `${d.corrente} por carregador`], [brl(c.investimento), "investimento"]]));
    pgs.push(empresa(d));
    const objetivo = d.objetivo || `Implantar ${pl(q, "ponto", "pontos")} de recarga ${d.corrente} de ${numx(d.potencia_kw)} kW, com infraestrutura elétrica dedicada e conexão a partir do ponto de espera${d.cliente ? ` do cliente ${d.cliente}` : ""}. A proposta prioriza execução direta, segurança operacional e preparo para acompanhamento de uso desde o início da operação.`;
    const escopo = [`${pl(q, `carregador ${d.corrente} ${numx(d.potencia_kw)} kW`, `carregadores ${d.corrente} ${numx(d.potencia_kw)} kW`)}${d.modelo ? ` · ${d.modelo}` : ""}`];
    if (d.clamper) escopo.push(`${q} Mobi Smart Clamper`);
    if (d.quadro) escopo.push(`1 quadro dedicado para ${q > 1 ? "os carregadores" : "o carregador"}`);
    escopo.push("Proteção dedicada");
    if (d.desligamento) escopo.push(pl(q, "dispositivo de desligamento rápido", "dispositivos de desligamento rápido"));
    escopo.push(...linhas(d.escopo_extra));
    pgs.push(`<section class="slide">${topo("Objetivo e escopo", "Implantação simples, segura e pronta para operar")}
      <div class="grid g2" style="gap:56px">
        <div><p style="font-size:22px">${esc(objetivo)}</p><div class="card esc" style="margin-top:18px"><small>Conexão</small>${esc(d.conexao)}</div></div>
        <div><h3>Escopo de implantação</h3><ul class="lista">${escopo.map(x => `<li>${esc(x)}</li>`).join("")}</ul>
          <p class="nota">A implantação contempla montagem, interligação elétrica, proteção, configuração inicial, testes e comissionamento.</p></div>
      </div>${pe(d)}</section>`);
    if (d.justificativa) pgs.push(`<section class="slide">${topo("Solução técnica", esc(d.justificativa_titulo || "Por que esta solução"))}
      <div style="columns:2;column-gap:56px">${linhas(d.justificativa).map(l => /^[-•]/.test(l) ? `<p style="font-size:18px;margin:0 0 7px;padding-left:22px;position:relative;break-inside:avoid"><span style="position:absolute;left:0;color:var(--lim)">■</span>${esc(l.replace(/^[-•]\s*/, ""))}</p>` : `<p style="font-size:18px;margin:8px 0 8px;break-inside:avoid"><b>${esc(l)}</b></p>`).join("")}</div>${pe(d)}</section>`);
    if (d.operacao) pgs.push(`<section class="slide dark">${topo("Operação de recarga", "Controle operacional", true)}
      <p style="max-width:1080px">A operação é gerida pela P3, com controle dos carregadores, monitoramento remoto, suporte técnico e acompanhamento das sessões de recarga. A cobrança pelo aplicativo organiza o uso, registra os pagamentos e gera relatórios de desempenho, receita e demanda.</p>
      <div class="grid g2" style="gap:56px;margin-top:16px">
        <div><h3 style="color:var(--lim)">Gestão P3</h3><ul class="lista"><li>Gestão operacional e financeira da recarga</li><li>Relatórios e análises operacionais</li><li>Controle de disponibilidade e performance dos equipamentos</li><li>Suporte técnico${d.cliente ? ` para ${esc(d.cliente)}` : ""}</li><li>Monitoramento em tempo real dos carregamentos</li></ul></div>
        <div><h3 style="color:var(--lim)">Serviço de cobrança (app)</h3><ul class="lista"><li>Software e monitoramento remoto</li><li>Gateway de pagamento e carteira digital</li><li>Cobrança automática por aplicativo, cartão e Pix</li><li>Suporte técnico para o cliente final</li></ul></div>
      </div>${pe(d)}</section>`);
    const inv = (d.investimento || []).filter(l => l.descricao || n(l.valor));
    pgs.push(`<section class="slide">${topo("Valores", "Investimento e custos")}
      <div class="grid" style="grid-template-columns:1.25fr 1fr;gap:44px">
        <div><h3>Investimento · ${pl(q, "carregador", "carregadores")}</h3><table><tbody>
          ${inv.map(l => `<tr><td><b>${esc(l.descricao)}</b>${l.detalhe ? `<small>${esc(l.detalhe)}</small>` : ""}</td><td class="n">${brl(n(l.valor))}</td></tr>`).join("")}
          <tr class="tot"><td>Investimento total</td><td class="n">${brl(c.investimento)}</td></tr></tbody></table>
          ${linhas(d.pagamento).length ? `<h3 style="margin-top:24px">Condições de pagamento</h3>${linhas(d.pagamento).map(l => `<div style="font-size:18px;padding:4px 0">• ${esc(l)}</div>`).join("")}` : ""}</div>
        <div>${d.operacao ? `<h3>Custos fixos mensais</h3><table><tbody>
          <tr><td>Software de gestão<small>${brl(n(d.software_mensal))} por carregador</small></td><td class="n">${brl(c.software)}</td></tr>
          ${n(d.manutencao_mensal) ? `<tr><td>Manutenção preventiva P3${d.manutencao_opcional ? " (opcional)" : ""}<small>${brl(n(d.manutencao_mensal))} por carregador</small></td><td class="n">${brl(c.manut)}</td></tr>` : ""}
          <tr class="tot"><td>Total fixo mensal</td><td class="n">${brl(n(d.manutencao_mensal) ? c.fixoCom : c.fixoSem)}</td></tr></tbody></table>
          ${n(d.manutencao_mensal) && d.manutencao_opcional ? `<p class="nota">Sem a manutenção preventiva: ${brl(c.fixoSem)} por mês.</p>` : ""}
          ${linhas(d.variaveis).length ? `<h3 style="margin-top:20px">Custos variáveis</h3>${linhas(d.variaveis).map(l => `<div style="font-size:17px;padding:4px 0">• ${esc(l)}</div>`).join("")}` : ""}` : ""}</div>
      </div>${pe(d)}</section>`);
    // Formas de pagamento: página própria quando há pagamento por linha ou parcelado no total.
    const fp = formasPagamento(p, d, c);
    if (fp.separado || fp.junto.parcelas.length || fp.junto.avista < fp.junto.valor) pgs.push(`<section class="slide">${topo("Investimento", "Formas de pagamento")}
      ${cardsPagamento(fp)}
      ${linhas(d.pagamento).length ? `<h3 style="margin:26px 0 8px">Condições</h3>${linhas(d.pagamento).map(l => `<div style="font-size:18px;padding:4px 0">• ${esc(l)}</div>`).join("")}` : ""}
      <p class="nota">Parcelamento sujeito à aprovação.</p>${pe(d)}</section>`);
    // Manutenção só aparece nas responsabilidades quando está nos valores.
    const respP3 = linhas(d.resp_p3).filter(l => !(/manuten/i.test(l) && (!d.operacao || !n(d.manutencao_mensal))));
    pgs.push(`<section class="slide">${topo("Responsabilidades", "Papéis de implantação")}
      <div class="grid g2" style="gap:44px">
        <div class="card"><h3 style="color:var(--ver)">P3 Energy</h3><ul class="lista">${respP3.map(l => `<li>${esc(l)}${/manuten/i.test(l) && d.manutencao_opcional ? " (opcional)" : ""}</li>`).join("")}</ul></div>
        <div class="card"><h3 style="color:var(--ver)">${esc(d.cliente || "Cliente")}</h3><ul class="lista">${linhas(d.resp_cliente).map(l => `<li>${esc(l)}</li>`).join("")}</ul></div>
      </div>${pe(d)}</section>`);
    pgs.push(contato(d, v, ["Validação do ponto de espera e da alimentação disponível", "Aprovação da proposta comercial", "Execução da instalação elétrica, proteções e comissionamento", d.operacao ? "Entrada em operação com software ativo e acompanhamento de uso" : "Entrega técnica e início da operação"], "Estrutura pronta para controle, geração de dados, manutenção recorrente e futura expansão."));
    return pgs;
  }

  // "Título: detalhe" em cada linha (o detalhe é opcional).
  const comDetalhe = s => linhas(s).map(l => { const i = l.indexOf(":"); return i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^./, x => x.toUpperCase())] : [l, ""]; });
  function paginasGestao(p, d, c, v) {
    const pct = x => `${numx(x)}%`, cli = d.cliente || "Cliente", itens = comDetalhe(d.inclusos), fora = linhas(d.exclusos), pgs = [];
    pgs.push(capa(p, d, "Gestão<br>de recarga", `Operação dos carregadores de veículos elétricos${d.cidade ? ` · ${d.cidade}` : ""}`,
      [[pct(c.taxa), "taxa única sobre o faturamento"], [pct(c.cliente), "do faturamento fica com o cliente"], ...(c.qtd ? [[num(c.qtd), c.qtd > 1 ? "carregadores" : "carregador"]] : [])]));
    pgs.push(empresa(d));
    const obj = linhas(d.objetivo);
    pgs.push(`<section class="slide dark">${topo("O que está incluso", `Tudo dentro de uma taxa de ${pct(c.taxa)}`, true)}
      ${(obj.length ? obj : [`A P3 assume a operação da recarga: contrata a plataforma, cuida da cobrança e acompanha o dia a dia. O cliente não contrata nem paga nada disso à parte.`]).map(l => `<p style="max-width:1080px">${esc(l)}</p>`).join("")}
      <div class="grid g2" style="margin-top:26px">${itens.map(([t, x]) => `<div class="card"><h3 style="color:var(--lim);${x ? "" : "margin:0"}">${esc(t)}</h3>${esc(x)}</div>`).join("")}</div>${pe(d)}</section>`);
    pgs.push(`<section class="slide">${topo("Valores", "Como o faturamento se divide")}
      <div style="display:flex;height:120px;overflow:hidden;margin-bottom:30px">
        ${c.taxa ? `<div style="flex:${c.taxa} 0 190px;background:var(--lim);color:var(--esc);padding:20px 24px"><b style="font-family:var(--cond);font-weight:600;font-size:48px;line-height:1;display:block">${pct(c.taxa)}</b><span style="font-size:17px">P3 Energy</span></div>` : ""}
        ${c.cliente ? `<div style="flex:${c.cliente} 0 190px;background:var(--esc);color:#fff;padding:20px 24px"><b style="font-family:var(--cond);font-weight:600;font-size:48px;line-height:1;display:block">${pct(c.cliente)}</b><span style="font-size:17px">${esc(cli)}</span></div>` : ""}
      </div>
      <div class="grid g2" style="gap:44px">
        <div>${c.exemplo ? `<h3>Exemplo: ${brl(c.exemplo)} em recargas</h3><table><tbody>
          <tr><td>Faturamento das recargas</td><td class="n">${brl(c.exemplo)}</td></tr>
          <tr><td>Taxa de gestão da P3 (${pct(c.taxa)})${itens.length ? `<small>${itens.map(([t]) => esc(t)).join(" · ")}</small>` : ""}</td><td class="n">− ${brl(c.taxaEx)}</td></tr>
          <tr class="tot"><td>Fica com o cliente</td><td class="n">${brl(c.clienteEx)}</td></tr></tbody></table>
          <p class="nota">Valores ilustrativos, não são projeção de faturamento.${fora.length ? " A parte do cliente é antes dos itens não inclusos." : ""}</p>` : `<p>A taxa é calculada sobre o faturamento das recargas. Sem recarga, não há cobrança.</p>`}</div>
        <div>${fora.length ? `<h3>Não incluso na taxa</h3><ul class="lista x">${fora.map(l => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}</div>
      </div>${pe(d)}</section>`);
    pgs.push(`<section class="slide">${topo("Responsabilidades", "Quem cuida do quê")}
      <div class="grid g2" style="gap:44px">
        <div class="card"><h3 style="color:var(--ver)">P3 Energy</h3><ul class="lista">${linhas(d.resp_p3).map(l => `<li>${esc(l)}</li>`).join("")}</ul></div>
        <div class="card"><h3 style="color:var(--ver)">${esc(cli)}</h3><ul class="lista">${linhas(d.resp_cliente).map(l => `<li>${esc(l)}</li>`).join("")}</ul></div>
      </div>${pe(d)}</section>`);
    pgs.push(contato(d, v, ["Aprovação da proposta", "Assinatura do contrato de gestão", "Contratação da plataforma e configuração dos carregadores", "Início da operação, com cobrança e nota fiscal pela plataforma"], "Uma taxa só, com a operação da recarga por conta da P3."));
    return pgs;
  }

  // Formas de pagamento da preventiva: o à vista sempre aparece; o parcelado em 3× (padrão) e/ou 12×.
  function formasManut(d, c) {
    const f = [{ rot: "À vista", valor: brl(c.avista), sub: "pagamento único", texto: brl(c.avista) }];
    if (d.pag_3x || !d.pag_12x) f.push({ rot: "Parcelado em 3×", valor: `3× ${brl(c.parcela3)}`, sub: `total de ${brl(c.parcela3 * 3)}`, texto: `3× de ${brl(c.parcela3)}` });
    if (d.pag_12x) f.push({ rot: "Parcelado em 12×", valor: `12× ${brl(c.parcela12)}`, sub: `total de ${brl(c.parcela12 * 12)}`, texto: `12× de ${brl(c.parcela12)}` });
    return f;
  }
  function paginasManut(p, d, c, v) {
    const g = n(d.garantia_meses) || 3, pgs = [];
    pgs.push(capa(p, d, "Manutenção<br>preventiva", `Manutenção inteligente da sua energia solar${d.cidade ? ` · ${d.cidade}` : ""}`,
      [[`${numx(c.kwp)} kWp`, "Potência instalada"], [`${Math.round(c.mod)}`, "Módulos"], [`${g} meses`, "de garantia nos serviços"]]));
    pgs.push(empresa(d));
    pgs.push(`<section class="slide">${topo("Por que fazer", "Tenha o melhor desempenho do seu sistema")}
      <div class="grid g2" style="gap:56px">
        <div><p>A <b>manutenção preventiva</b> é essencial para manter a eficiência e a durabilidade do sistema de energia solar. Inspeções e ajustes regulares evitam falhas maiores e garantem a segurança e o desempenho da usina.</p>
          <p class="mut">Fazemos a manutenção completa, com inspeção técnica e limpeza programada, protegendo o seu investimento e prolongando a vida útil do sistema.</p>
          ${c.economiaAnual ? `<div class="card lim" style="margin-top:18px"><small>Seu sistema economiza cerca de</small><b class="big">${brl(c.economiaAnual)}/ano</b>${d.srv_preventiva && c.pctEconomia ? `<span>A manutenção preventiva representa ${num(c.pctEconomia * 100, 1)}% disso.</span>` : ""}</div>` : ""}</div>
        <div class="grid" style="gap:16px;align-content:start">
          <div class="card"><small>Eficiência</small>Preserva a eficiência do sistema e a geração de energia.</div>
          <div class="card"><small>Segurança</small>Evita falhas, paradas e custos inesperados.</div>
          <div class="card esc"><small>Durabilidade</small>Prolonga a vida útil dos módulos, do inversor e da estrutura.</div>
        </div>
      </div>${pe(d)}</section>`);
    pgs.push(`<section class="slide dark">${topo("O que fazemos", "Manutenção completa, com check-list", true)}
      <div class="grid g3">
        <div class="card"><small>Visita técnica</small><p style="font-size:19px;margin:0">Visita com check-list completo e garantia de ${g} meses sobre os serviços.</p></div>
        <div class="card"><small>Inversor e terminais</small><p style="font-size:19px;margin:0">Limpeza da carcaça e dos exaustores do inversor e limpeza e reaperto dos terminais elétricos.</p></div>
        <div class="card lim"><small>Estrutura</small><p style="font-size:19px;margin:0">Revisão da força mecânica das estruturas, fixadores, grampos e terminais.</p></div>
      </div>
      ${d.srv_monitoramento ? `<div class="card" style="margin-top:20px"><small>Monitoramento</small><p style="font-size:19px;margin:0">Acompanhamento da geração todos os meses, com alerta quando o sistema produz menos do que deveria.</p></div>` : ""}
      ${pe(d)}</section>`);
    pgs.push(`<section class="slide">${topo("Escopo", "Serviços e itens exclusos")}
      <div class="grid g2" style="gap:44px">
        <div class="card"><h3 style="color:var(--ver)">Serviços</h3><ul class="lista">${linhas(d.inclusos).map(l => `<li>${esc(l)}</li>`).join("")}<li>Garantia de ${g} meses na execução dos serviços</li></ul></div>
        <div class="card"><h3 style="color:#a23b2a">Itens exclusos</h3><ul class="lista x">${linhas(d.exclusos).map(l => `<li>${esc(l)}</li>`).join("")}</ul></div>
      </div>${pe(d)}</section>`);
    const formas = formasManut(d, c);
    pgs.push(`<section class="slide">${topo("Investimento", "Sua manutenção")}
      <div class="grid" style="grid-template-columns:1fr 1.3fr;gap:40px">
        <div class="grid" style="gap:16px;align-content:start">
          <div class="card"><small>Cliente</small><b style="font-size:22px">${esc(d.cliente || "—")}</b>${d.endereco || d.cidade ? `<div class="mut">${esc([d.endereco, d.cidade].filter(Boolean).join(" · "))}</div>` : ""}</div>
          <div class="card esc"><small>Potência instalada</small><b class="big">${numx(c.kwp)} kWp</b><span>${Math.round(c.mod)} módulos · ${d.estrutura === "solo" ? "solo" : "telhado"}</span></div>
          <div class="card"><small>Consultor</small>${esc(v.nome)} · ${esc(v.tel)}</div>
        </div>
        <div><table><thead><tr><th>Serviço</th><th class="n">Investimento</th></tr></thead><tbody>
          ${d.srv_preventiva ? `<tr><td><b>Manutenção preventiva</b><small>visita anual com check-list, limpeza dos módulos, inversor e estrutura</small></td><td class="n"><b style="font-size:24px">${brl(c.avista)}</b><small>à vista · ou parcelado (abaixo)</small></td></tr>` : ""}
          ${d.srv_monitoramento ? `<tr><td><b>Monitoramento da geração</b><small>acompanhamento mensal com alertas</small></td><td class="n"><b style="font-size:24px">${brl(c.monitVenda)}/mês</b></td></tr>` : ""}
          ${d.srv_limpeza ? `<tr><td><b>Limpeza dos módulos</b><small>avulsa, ${Math.round(c.mod)} módulos</small></td><td class="n"><b style="font-size:24px">${brl(c.limpezaPreco)}</b></td></tr>` : ""}
          ${d.srv_visita ? `<tr><td><b>Visita técnica / laudo</b><small>avulsa, com relatório</small></td><td class="n"><b style="font-size:24px">${brl(c.visitaPreco)}</b></td></tr>` : ""}
        </tbody></table>
        ${d.srv_preventiva ? `<h3 style="margin:22px 0 10px;font-size:18px;font-family:Barlow,'Segoe UI',sans-serif;font-weight:600;color:var(--mut)">Escolha a forma de pagamento da preventiva</h3>
        <div class="grid g${formas.length}" style="gap:14px">${formas.map((f, i) => `<div class="card ${i === 0 ? "lim" : ""}"><small>${esc(f.rot)}</small><b class="big" style="white-space:nowrap;font-size:${formas.length > 2 ? 29 : 36}px">${esc(f.valor)}</b><span ${i ? 'class="mut"' : ""}>${esc(f.sub)}</span></div>`).join("")}</div>` : ""}
        <p class="nota">Valores para uma visita por ano. Deslocamentos e limpezas adicionais são orçados à parte.</p></div>
      </div>${pe(d)}</section>`);
    pgs.push(contato(d, v, ["Aprovação da proposta", "Agendamento da visita técnica", "Execução da manutenção com check-list", "Relatório do sistema e próxima visita"], "Seu sistema protegido e gerando o máximo, todos os anos."));
    return pgs;
  }

  // Páginas da análise de energia (aluguel do analisador).
  function paginasAnalisador(p, d, c, v) {
    const pgs = [], bi = !!d.geracao_propria;
    const periodoTxt = c.porEquip ? `${c.eqs.length} equipamento(s)` : unTxt(c.qtd, c.un);
    pgs.push(capa(p, d, "Análise<br>de energia", `Medição com analisador de energia e relatório técnico${d.cidade ? ` · ${d.cidade}` : ""}`,
      [[periodoTxt, c.porEquip ? "analisados um a um" : "de medição contínua"], [bi ? "Bidirecional" : "Consumo", bi ? "consumo e geração própria" : "fluxo da rede para a carga"], ["Relatório", "técnico com a análise"]]));
    pgs.push(empresa(d));
    const obj = linhas(d.objetivo);
    pgs.push(`<section class="slide">${topo("Por que medir", "Conheça a sua energia de verdade")}
      <div class="grid g2" style="gap:56px">
        <div>${obj.length ? obj.map(l => `<p>${esc(l)}</p>`).join("") : `<p>A <b>análise de energia</b> registra, minuto a minuto, como a energia chega e é usada na sua instalação. Com os dados na mão, as decisões deixam de ser estimativa.</p>
          <p class="mut">O analisador fica instalado no quadro durante o período combinado e grava todas as grandezas elétricas; no fim, exportamos os dados e entregamos o relatório com a análise.</p>`}</div>
        <ul class="lista">
          <li>Dimensionar com precisão energia solar, baterias ou carregadores de veículos elétricos</li>
          <li>Conferir a demanda contratada e o fator de potência (evitar multa de reativo)</li>
          <li>Encontrar equipamentos que consomem demais ou fora do horário</li>
          <li>Investigar quedas, oscilações de tensão e desligamentos</li>
          ${bi ? "<li>Ver quanto da geração própria é consumido na hora e quanto vai para a rede</li>" : "<li>Comprovar problemas na rede junto à concessionária</li>"}
        </ul>
      </div>${pe(d)}</section>`);
    pgs.push(`<section class="slide dark">${topo("O que medimos", "Todas as grandezas da energia", true)}
      <div class="grid g3">
        <div class="card"><small>Tensão</small><p style="font-size:19px;margin:0">Por fase, com mínimos, máximos e oscilações ao longo do período.</p></div>
        <div class="card"><small>Corrente</small><p style="font-size:19px;margin:0">Por fase, com os picos de partida e o desequilíbrio entre fases.</p></div>
        <div class="card lim"><small>Potência e energia</small><p style="font-size:19px;margin:0">Ativa, reativa e aparente; consumo em kWh e demanda ao longo do dia.</p></div>
        <div class="card"><small>Fator de potência</small><p style="font-size:19px;margin:0">Mostra a energia reativa e o risco de cobrança extra na conta.</p></div>
        <div class="card"><small>Frequência</small><p style="font-size:19px;margin:0">Estabilidade da rede durante toda a medição.</p></div>
        <div class="card ${bi ? "lim" : ""}"><small>${bi ? "Fluxo bidirecional" : "Histórico"}</small><p style="font-size:19px;margin:0">${bi ? "Mede nos dois sentidos: o que vem da rede e o que a geração própria injeta." : "Registro contínuo de tudo, para ver o comportamento por hora e por dia."}</p></div>
      </div>
      <p class="mut" style="margin-top:22px;font-size:17px">${[d.equip_modelo && d.equip_modelo !== "Analisador de energia" ? `Equipamento: ${esc(d.equip_modelo)}` : "", d.equip_corrente ? esc(d.equip_corrente) : ""].filter(Boolean).map(x => x + " · ").join("")}Garras de tensão e TCs instalados no quadro, sem interromper a operação sempre que possível.</p>
      ${pe(d)}</section>`);
    if (c.porEquip && c.eqs.length) {
      const grande = c.eqs.length > 10;
      pgs.push(`<section class="slide">${topo("Escopo", "Equipamentos analisados")}
        <div class="grid g2" style="gap:${grande ? 10 : 14}px 28px">${c.eqs.map((e, i) => `<div class="passo" style="font-size:${grande ? 17 : 20}px"><i style="${grande ? "flex-basis:34px;height:34px;font-size:14px" : ""}">${String(i + 1).padStart(2, "0")}</i><span><b>${esc(e.nome || `Equipamento ${i + 1}`)}</b> · ${unTxt(Math.max(1, n(e.dias)), "dia")} de medição</span></div>`).join("")}</div>
        <p class="nota">Um analisador por vez: a cada troca, a equipe muda as garras e os TCs para o próximo equipamento.</p>${pe(d)}</section>`);
    }
    pgs.push(`<section class="slide">${topo("Investimento", "Sua análise de energia")}
      <div class="grid" style="grid-template-columns:1fr 1.5fr;gap:40px">
        <div class="grid" style="gap:16px;align-content:start">
          <div class="card"><small>Cliente</small><b style="font-size:22px">${esc(d.cliente || "—")}</b>${d.endereco || d.cidade ? `<div class="mut">${esc([d.endereco, d.cidade].filter(Boolean).join(" · "))}</div>` : ""}</div>
          <div class="card esc"><small>${c.porEquip ? "Análise por equipamento" : "Período de medição"}</small><b class="big">${esc(periodoTxt)}</b><span>${c.porEquip ? `${unTxt(c.dias, "dia")} de medição no total` : bi ? "medição bidirecional" : "medição contínua"}</span></div>
          ${linhas(d.pagamento).length ? `<div class="card"><small>Pagamento</small>${linhas(d.pagamento).map(esc).join("<br>")}</div>` : ""}
        </div>
        <div><table><thead><tr><th>Item</th><th class="n">Valor</th></tr></thead><tbody>
          ${c.linhas.map(l => `<tr><td><b>${esc(l.nome)}</b><small>${esc(l.det)}</small></td><td class="n">${brl(l.preco)}</td></tr>`).join("")}
          <tr class="tot"><td>Total</td><td class="n">${brl(c.investimento)}</td></tr></tbody></table>
          ${c.porEquip ? "" : `<p class="nota">Tabela do aluguel: ${brl(c.tab.dia)} por dia · ${brl(c.tab.semana)} por semana · ${brl(c.tab.mes)} por mês. Dias a mais são cobrados pela diária.</p>`}</div>
      </div>${pe(d)}</section>`);
    pgs.push(`<section class="slide">${topo("Condições", "Responsabilidades")}
      <div class="grid g2" style="gap:44px">
        <div class="card"><h3 style="color:var(--ver)">P3 Energy</h3><ul class="lista">${linhas(d.resp_p3).map(l => `<li>${esc(l)}</li>`).join("")}</ul></div>
        <div class="card"><h3 style="color:var(--esc)">Cliente</h3><ul class="lista">${linhas(d.resp_cliente).map(l => `<li>${esc(l)}</li>`).join("")}</ul></div>
      </div>
      ${n(d.reposicao) ? `<p class="nota">Valor de reposição do analisador e dos TCs: ${brl(n(d.reposicao))}, cobrado em caso de dano, furto ou perda enquanto o equipamento estiver no local.</p>` : ""}${pe(d)}</section>`);
    pgs.push(contato(d, v, ["Aprovação da proposta", "Agendamento da instalação", c.porEquip ? "Medição de cada equipamento" : "Medição durante o período", "Retirada e entrega do relatório"], "Decisões de energia com base em dados medidos."));
    return pgs;
  }

  // ───────── texto para mandar junto com o PDF no WhatsApp ─────────
  // Um texto curto por tipo, com os números da proposta, a validade e quem está mandando.
  function textoWhats(p) {
    const d = dadosDe(p), c = calc(p), v = VENDEDORES[d.vendedor] || VENDEDORES.eduardo;
    const eu = v.nome.split(" ")[0];
    const validade = (() => { const x = new Date((d.data || hoje()) + "T12:00:00"); x.setDate(x.getDate() + (n(d.validade_dias) || 15)); return x.toLocaleDateString("pt-BR"); })();
    const para = d.cliente ? ` para ${d.cliente}` : "", nr = p.numero ? ` ${p.numero}` : "";
    const msg = [`Olá! Tudo bem? Aqui é o ${eu}, da P3 Energy.`, ""];
    if (c.soBateria) {
      const k = calcCargas(d);
      msg.push(`Segue em anexo a proposta${nr} do sistema de baterias${para} 🔋`, "",
        `*O sistema*`,
        `• ${num(n(d.bat_qtd) || 1)} × ${numx(d.bat_kwh)} kWh (${d.bat_modelo}) com ${d.inv_hibrido}: ${numx(c.capKwh)} kWh armazenados`,
        `• Quando a energia cai, mantém as cargas essenciais (${num(backupDe(d).media, 2)} kW em média) ligadas por cerca de ${num(c.autonomia, 1)} h`,
        ...(k.linhas.length ? [`• Cargas no backup: ${k.linhas.map(l => `${num(l.qtd)} ${l.nome}`).join(", ")}`] : []),
        `• Garantia das baterias: ${d.bat_garantia}`);
      if (d.prazo) msg.push(`• Prazo de execução: ${d.prazo}`);
      msg.push("", `*Investimento*`);
      { const fp = formasPagamento(p, d, c); msg.push(...[...(fp.separado ? fp.grupos : []), ...(fp.mostrarJunto ? [fp.junto] : [])].map(g => `• ${textoForma(g)}`)); }
    } else if (p.tipo === "solar" || p.tipo === "bateria") {
      const bat = p.tipo === "bateria", capKwh = n(d.bat_kwh) * (n(d.bat_qtd) || 1);
      msg.push(`Segue em anexo a proposta${nr} do sistema de energia solar${bat ? " com baterias" : ""}${para} ☀️`, "",
        `*O sistema*`,
        `• ${num(c.kwp, 2)} kWp: ${num(d.qtd_modulos)} módulos ${d.modulo_marca} de ${num(d.modulo_w)} W e ${bat ? d.inv_hibrido : d.inversor}`,
        `• Geração média de cerca de ${num(c.geracao)} kWh por mês (${Math.round(c.cobertura * 100)}% do consumo de ${num(c.consumo)} kWh${(d.ucs || []).length ? `, somando ${(d.ucs || []).length + 1} unidades consumidoras` : ""})`);
      if (bat) { const sol = autonomiaSolarDe(d); msg.push(`• ${numx(capKwh)} kWh em baterias (${d.bat_modelo}): quando a energia cai, mantêm as cargas essenciais ligadas por cerca de ${num(c.autonomia, 1)} h só com a bateria${sol ? `; com o solar ajudando, ${txtAut(sol.manha)} se a falta começa de manhã e ${txtAut(sol.noite)} se começa à noite` : ""}`); }
      msg.push("", `*O que está incluso*`,
        `• Projeto e homologação na concessionária`,
        `• Equipamentos, estrutura${d.estrutura ? ` (${String(d.estrutura).toLowerCase()})` : ""} e materiais`,
        `• Instalação completa, testes e ligação do sistema`,
        `• Garantia dos módulos: ${d.garantia_modulo}`,
        `• Garantia do inversor: ${d.garantia_inversor}`);
      if (d.prazo) msg.push(`• Prazo de execução: ${d.prazo}`);
      msg.push("", d.mostrar_economia === false ? `*Investimento*` : `*Economia e investimento*`,
        ...(d.mostrar_economia === false ? [] : [`• Conta de luz de ${brl(c.conta)} para cerca de ${brl(c.comSolar)} por mês: economia de ${brl(c.mensal)} (${Math.round(c.pct * 100)}%)`]),
        ...(() => { const fp = formasPagamento(p, d, c); return fp.separado ? [`• Investimento total de ${brl(c.investimento)}. Formas de pagamento:`, ...fp.grupos.map(g => `  – ${textoForma(g)}`), ...(fp.mostrarJunto ? [`  – ${textoForma(fp.junto)}`] : [])] : (() => { const j = fp.junto, ult = j.parcelas[j.parcelas.length - 1]; return [`• Investimento de ${brl(j.valor)}${j.avista < j.valor ? ` (à vista ${brl(j.avista)})` : ""}${ult ? `, ou em até ${ult.q}× de ${brl(ult.valor)}` : ""}`]; })(); })());
      if (c.payback != null && d.mostrar_economia !== false) msg.push(`• O sistema se paga em cerca de ${num(c.payback, 1)} anos, e em ${c.anos} anos a economia passa de ${brl(c.total)}`);
      if (bat && d.bat_modo === "ambas") { const b = calcSoBateria(d); msg.push("", `*Opção 2: só a bateria (sem solar)*`, `• ${numx(b.capKwh)} kWh de backup, cerca de ${num(b.autonomia, 1)} h, por ${brl(b.investimento)}${b.avista < b.investimento ? ` (à vista ${brl(b.avista)})` : ""}`, `• Não gera energia: protege nas quedas, mas a conta de luz não muda`); }
      const extras = opcoesDe(p);
      if (extras.length) {
        msg.push("", `*As ${extras.length + 1} opções*`, `• Opção 1 · ${nomeOpcao(p, d)}: ${num(c.kwp, 2)} kWp, ${num(c.geracao)} kWh/mês, ${brl(c.investimento)}`);
        extras.forEach((o, i) => { const od = dadosDe(o), oc = calc(o); msg.push(`• Opção ${i + 2} · ${nomeOpcao(o, od)}: ${num(oc.kwp, 2)} kWp, ${num(oc.geracao)} kWh/mês${temBateria(o, od) ? `, bateria de ${numx(n(od.bat_kwh) * n(od.bat_qtd))} kWh` : ""}, ${brl(oc.investimento)}${od.mostrar_economia === false ? "" : ` (economia de cerca de ${brl(oc.mensal)}/mês)`}`); });
      }
    } else if (p.tipo === "ev") {
      const q = c.qtd, escopo = [`${q} ${q > 1 ? "carregadores" : "carregador"} ${d.corrente} de ${numx(d.potencia_kw)} kW${d.modelo ? ` (${d.modelo})` : ""}`];
      if (d.clamper) escopo.push(`${q} Mobi Smart Clamper`);
      if (d.quadro) escopo.push(`Quadro dedicado com proteção para ${q > 1 ? "os carregadores" : "o carregador"}`);
      if (d.desligamento) escopo.push(`${q} ${q > 1 ? "botões" : "botão"} de desligamento rápido (emergência)`);
      escopo.push(...linhas(d.escopo_extra), "Montagem, ligação elétrica, configuração, testes e comissionamento");
      msg.push(`Segue em anexo a proposta${nr} de implantação de recarga para veículos elétricos${para} ⚡`, "",
        `*O que está incluso*`, ...escopo.map(x => `• ${x}`));
      if (d.conexao) msg.push(`• ${d.conexao}`);
      if (d.operacao) msg.push("", `*Operação pela P3*`,
        `• Gestão dos carregadores, monitoramento em tempo real e suporte técnico`,
        `• Cobrança automática pelo aplicativo, com cartão e Pix, e relatórios de uso e receita`,
        `• Custo fixo de ${brl(c.fixoSem)} por mês (software)${n(d.manutencao_mensal) ? ` + ${brl(c.manut)} de manutenção preventiva${d.manutencao_opcional ? " (opcional)" : ""}` : ""}`);
      if (d.operacao && linhas(d.variaveis).length) msg.push(...linhas(d.variaveis).map(x => `• ${x}`));
      msg.push("", `*Investimento*`, `• ${brl(c.investimento)} na implantação`);
      { const fp = formasPagamento(p, d, c); if (fp.separado || fp.junto.parcelas.length) msg.push(...[...(fp.separado ? fp.grupos : []), ...(fp.mostrarJunto ? [fp.junto] : [])].map(g => `• ${textoForma(g)}`)); }
      if (linhas(d.pagamento).length) msg.push(...linhas(d.pagamento).map(x => `• ${x}`));
    } else if (p.tipo === "gestao") {
      msg.push(`Segue em anexo a proposta${nr} de gestão dos carregadores de veículos elétricos${para} ⚡`, "",
        `*Taxa única de ${numx(c.taxa)}% sobre o faturamento, com tudo isto incluso*`, ...linhas(d.inclusos).map(x => `• ${x}`), "",
        `*Como fica*`, `• ${numx(c.cliente)}% do faturamento fica com o cliente`,
        ...(c.exemplo ? [`• Exemplo: a cada ${brl(c.exemplo)} em recargas, ${brl(c.clienteEx)} para o cliente e ${brl(c.taxaEx)} de taxa`] : []));
      if (linhas(d.exclusos).length) msg.push("", `Não incluso: ${linhas(d.exclusos).map(x => x.charAt(0).toLowerCase() + x.slice(1)).join("; ")}.`);
    } else if (p.tipo === "manutencao") {
      msg.push(`Segue em anexo a proposta${nr} de manutenção${para}, para o sistema de ${numx(c.kwp)} kWp (${Math.round(c.mod)} módulos) 🔧`, "");
      if (d.srv_preventiva) {
        msg.push(`*Manutenção preventiva (1 visita por ano)*`, ...linhas(d.inclusos).map(x => `• ${x}`), `• Garantia de ${n(d.garantia_meses) || 3} meses nos serviços`, "",
          `*Investimento da preventiva (escolha a forma)*`, ...formasManut(d, c).map(f => `• ${f.rot}: ${f.texto}`));
      }
      const extras = [d.srv_monitoramento && `• Monitoramento da geração, com alerta quando o sistema produz menos: ${brl(c.monitVenda)} por mês`, d.srv_limpeza && `• Limpeza dos módulos (avulsa): ${brl(c.limpezaPreco)}`, d.srv_visita && `• Visita técnica / laudo com relatório (avulsa): ${brl(c.visitaPreco)}`].filter(Boolean);
      if (extras.length) msg.push("", `*Outros serviços*`, ...extras);
      if (linhas(d.exclusos).length) msg.push("", `Não inclui: ${linhas(d.exclusos).map(x => x.charAt(0).toLowerCase() + x.slice(1)).join("; ")}.`);
      if (d.srv_preventiva && c.economiaAnual) msg.push("", `O sistema economiza cerca de ${brl(c.economiaAnual)} por ano. A manutenção mantém essa economia, evita paradas e prolonga a vida útil dos equipamentos.`);
    }
    if (p.tipo === "arrendamento") msg.push(...AR.whats(d, c, nr, para));
    if (p.tipo === "analisador") {
      msg.push(`Segue em anexo a proposta${nr} de análise de energia${para} 📊`, "",
        `*Como funciona*`,
        `• Instalamos o analisador de energia${[d.equip_modelo !== "Analisador de energia" && d.equip_modelo, d.equip_corrente].filter(Boolean).length ? ` (${[d.equip_modelo !== "Analisador de energia" && d.equip_modelo, d.equip_corrente].filter(Boolean).join(", ")})` : ""} no quadro, com as garras de tensão e os TCs`,
        c.porEquip ? `• Medimos ${c.eqs.length} equipamento(s), um por vez: ${c.eqs.map(e => `${e.nome || "equipamento"} (${unTxt(Math.max(1, n(e.dias)), "dia")})`).join(", ")}` : `• Ele grava tudo durante ${unTxt(c.qtd, c.un)}`,
        `• Registra tensão, corrente, potências, fator de potência, frequência e o histórico completo${d.geracao_propria ? ", nos dois sentidos (consumo e geração própria)" : ""}`,
        `• No fim, retiramos o equipamento, exportamos os dados e entregamos o relatório técnico`, "",
        `*Investimento*`, ...c.linhas.map(l => `• ${l.nome}: ${brl(l.preco)}`), `• *Total: ${brl(c.investimento)}*`);
      if (linhas(d.pagamento).length) msg.push("", `*Pagamento*`, ...linhas(d.pagamento).map(x => `• ${x}`));
    }
    msg.push("", `A proposta vale até ${validade}. Qualquer dúvida, é só me chamar por aqui. Posso te ligar para explicar os detalhes?`, "", `${v.nome} · P3 Energy`, v.tel);
    return msg.join("\n");
  }
  function mostrarWhats(p) {
    window.P3.modal("Texto para o WhatsApp", `<p class="muted" style="margin:0 0 8px;font-size:12.5px">Mande junto com o PDF. Dá para ajustar o texto antes de copiar.</p>
      <textarea id="prWhats" rows="16" style="width:100%;font:inherit;font-size:14px">${esc(textoWhats(p))}</textarea>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn primary" id="prWhatsCopiar">Copiar</button><a class="btn" id="prWhatsZap" target="_blank" rel="noopener">Abrir no WhatsApp</a></div>`);
    const bgs = document.querySelectorAll(".modal-bg"), bg = bgs[bgs.length - 1];
    const ta = $("#prWhats", bg), zap = $("#prWhatsZap", bg);
    const atual = () => { zap.href = `https://wa.me/?text=${encodeURIComponent(ta.value)}`; };
    ta.oninput = atual; atual();
    $("#prWhatsCopiar", bg).onclick = async () => {
      try { await navigator.clipboard.writeText(ta.value); } catch (_) { ta.select(); document.execCommand("copy"); }
      toast("Texto copiado.", "ok");
    };
  }

  // ───────── imprimir (PDF) ─────────
  const imprimir = p => imprimirHtml(montar(p), `Proposta P3 - ${dadosDe(p).cliente || p.numero || ""}`);

  // Foto/logo para dentro da proposta: reduz e guarda como imagem embutida.
  function imagem(file, max) {
    return new Promise((ok, erro) => {
      const img = new Image(), url = URL.createObjectURL(file);
      img.onload = () => {
        const s = Math.min(1, max / Math.max(img.width, img.height)), cv = document.createElement("canvas");
        cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
        const png = /png|svg/.test(file.type);
        const ctx = cv.getContext("2d"); if (!png) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height); }
        ctx.drawImage(img, 0, 0, cv.width, cv.height); URL.revokeObjectURL(url);
        ok(cv.toDataURL(png ? "image/png" : "image/jpeg", 0.82));
      };
      img.onerror = () => { URL.revokeObjectURL(url); erro(new Error("Não consegui abrir a imagem.")); };
      img.src = url;
    });
  }

  // ───────── lista ─────────
  async function render(main, params) {
    if (params && params[0]) return editor(main, params[0], params[1]);
    main.innerHTML = `<div class="loading">Carregando as propostas…</div>`;
    const ainda = window.P3.vez();
    let lista;
    try { lista = await leve("propostas", "id,numero,tipo,cliente,cidade,status,valor_total,obra_id,criado_em,data:dados->>data,validade_dias:dados->>validade_dias,taxa_pct:dados->>taxa_pct"); }
    catch (e) { if (ainda()) main.innerHTML = `<div class="note bad">${esc(e.message)}</div>`; return; }
    if (!ainda()) return;
    lista = lista.map(p => { const d = p.dados || {}; return { ...p, data: p.data || d.data || "", validade_dias: p.validade_dias ?? d.validade_dias, taxa_pct: p.taxa_pct ?? d.taxa_pct }; })
      .sort((a, b) => String(b.criado_em).localeCompare(String(a.criado_em)));
    lista.forEach(p => { p.venceu = vencida(p); });
    const soma = s => lista.filter(p => p.status === s).reduce((t, p) => t + n(p.valor_total), 0), conta = s => lista.filter(p => p.status === s).length;
    const vencidas = lista.filter(p => p.venceu).length;
    main.innerHTML = `
      <div class="head"><div><p class="kicker">Comercial</p><h1>Propostas</h1><p>Proposta da P3 Energy para carregador EV, gestão de recarga, energia solar, solar com bateria, manutenção, análise de energia (aluguel do analisador) ou arrendamento de usina (a partir da Projeção), com os cálculos prontos e o PDF no padrão da P3.</p></div>
        <div class="actions">${Object.entries(TIPOS).map(([k, l]) => `<a class="btn ${k === "solar" ? "primary" : ""}" href="${k === "arrendamento" ? "#/projecao" : `#/propostas/nova/${k}`}">+ ${esc(l)}</a>`).join("")}</div></div>
      <div class="kpis">${window.P3.kpi("Propostas", String(lista.length), `${conta("enviada")} enviada(s) aguardando`, "lead")}${window.P3.kpi("Em negociação", brl(soma("enviada")), vencidas ? `${vencidas} com a validade vencida` : "enviadas")}${window.P3.kpi("Aceitas", brl(soma("aceita")), `${conta("aceita")} proposta(s)`)}</div>
      <div class="ob-filtros" style="margin-top:16px">
        <div class="ob-chips" id="prChips">${[["", "Todas", lista.length], ...Object.entries(STATUS).map(([k, [l]]) => [k, l, conta(k)]), ["vencida", "Vencidas", vencidas]].filter(([k, , q]) => !k || q || filtro.status === k).map(([k, l, q]) => `<button type="button" class="btn sm" data-st="${k}">${esc(l)} (${q})</button>`).join("")}</div>
        <select id="prTipo" aria-label="Tipo de proposta">${opts(Object.entries(TIPOS), filtro.tipo, "Todos os tipos")}</select>
        <input id="prBusca" type="search" placeholder="Buscar cliente, número ou cidade…" aria-label="Buscar proposta" value="${esc(filtro.busca)}">
      </div>
      <div class="table-wrap"><table><thead><tr><th>Nº</th><th>Cliente</th><th>Tipo</th><th>Cidade</th><th>Data</th><th class="n">Valor</th><th>Situação</th><th></th></tr></thead><tbody id="prLinhas"></tbody></table></div>`;
    const linha = p => { const [l, k] = STATUS[p.status] || [p.status, ""]; return `<tr class="clickable" data-go="${window.P3.rota("propostas", p.id)}"><td style="white-space:nowrap">${esc(p.numero || "—")}</td><td><b>${esc(p.cliente || "(sem nome)")}</b></td><td>${esc(TIPOS[p.tipo])}</td><td>${esc(p.cidade || "")}</td><td>${fmt.data(p.data)}${p.venceu ? `<small class="neg">venceu em ${fmt.data(p.venceu)}</small>` : ""}</td><td class="n">${p.tipo === "arrendamento" ? `<span class="muted">sem venda</span>` : p.tipo === "gestao" ? `${numx(p.taxa_pct)}% do faturamento` : brl(p.valor_total)}</td>
      <td>${window.P3.badge(l, k)}${p.venceu ? " " + window.P3.badge("Vencida", "bad") : ""}${p.obra_id ? ` ${window.P3.ver.obra(p.obra_id, "Ver a obra")}` : ""}</td><td class="right"><button type="button" class="btn ghost sm" data-agendar="${esc(p.id)}">Agendar</button></td></tr>`; };
    // Só as linhas são refeitas a cada filtro: quem está digitando na busca não perde o lugar.
    const mostrar = () => {
      const q = semAcento(filtro.busca).trim();
      const vis = lista.filter(p => (!filtro.status || (filtro.status === "vencida" ? p.venceu : p.status === filtro.status)) && (!filtro.tipo || p.tipo === filtro.tipo) && (!q || semAcento(`${p.numero} ${p.cliente} ${p.cidade}`).includes(q)));
      $$("[data-st]", main).forEach(b => { b.classList.toggle("primary", b.dataset.st === filtro.status); b.setAttribute("aria-pressed", b.dataset.st === filtro.status); });
      $("#prLinhas", main).innerHTML = vis.map(linha).join("") || `<tr><td colspan="8" class="empty">${lista.length ? "Nenhuma proposta com esses filtros." : "Nenhuma proposta ainda. Comece por um dos botões acima."}</td></tr>`;
      // Agendar a execução: abre a tarefa já ligada a esta proposta (vira cobrança quando for concluída).
      $$("[data-agendar]", main).forEach(b => b.onclick = () => window.P3_TAREFAS.agendar("proposta", b.dataset.agendar));
    };
    $$("[data-st]", main).forEach(b => b.onclick = () => { filtro.status = b.dataset.st; mostrar(); });
    $("#prTipo", main).onchange = e => { filtro.tipo = e.target.value; mostrar(); };
    $("#prBusca", main).oninput = e => { filtro.busca = e.target.value; mostrar(); };
    mostrar();
  }
  const filtro = { status: "", tipo: "", busca: "" };
  // Enviada e com a validade passada: devolve o dia em que venceu (ou "").
  function vencida(p, dia = hoje()) {
    if (p.status !== "enviada" || !/^\d{4}-\d{2}-\d{2}/.test(p.data || "")) return "";
    const f = new Date(p.data.slice(0, 10) + "T12:00:00Z"); f.setUTCDate(f.getUTCDate() + (n(p.validade_dias) || COMUM.validade_dias));
    const ate = f.toISOString().slice(0, 10); return ate < dia ? ate : "";
  }

  // ───────── editor ─────────
  async function editor(main, id, tipoNovo) {
    const ainda = window.P3.vez();
    let p;
    if (id === "nova") {
      if (!TIPOS[tipoNovo]) return window.P3.go("#/propostas");
      if (tipoNovo === "arrendamento") return window.P3.go("#/projecao"); // os números vêm de lá
      p = { tipo: tipoNovo, status: "rascunho", dados: novaDados(tipoNovo) };
      if (!["ev", "gestao", "manutencao", "analisador"].includes(tipoNovo)) Object.assign(p.dados, { simultaneidade: 30, fator_kwh_kwp: GER_PADRAO.telhado, eco_v2: true, ano_inicio: new Date().getFullYear() });
    } else {
      main.innerHTML = `<div class="loading">Abrindo a proposta…</div>`;
      try { p = await api(`propostas/${encodeURIComponent(id)}`); } catch (e) { if (ainda()) main.innerHTML = `<div class="note bad">${esc(e.message)} <a href="#/propostas">Voltar às propostas</a></div>`; return; }
      if (!ainda()) return;
      p.dados = dadosDe(p);
    }
    const d = p.dados;
    let sujo = false, gravando = false;
    window.P3.guardar(() => sujo || gravando);
    // Nestes, ponto sozinho é casa decimal ("0.875"); nos demais (R$, kWh, quantidades), "1.500" é mil e quinhentos.
    const MEDIDAS = new Set(["kwp", "potencia_kw", "carga_critica_kw", "fio_b_parcela", "demanda_kw", "bat_kwh", "fator_kwh_kwp", "c_margem_kwp", "tarifa_kwh", "fio_b_kwh", "tar_demanda", "tar_fp", "tar_p", "fio_fp", "fio_p", "te_fp", "te_p", "km_custo",
      "fio_b_pct", "simultaneidade", "icms_pct", "pis_cofins_pct", "juros_parcela", "juros_equip", "juros_bat", "juros_impl", "reajuste", "degradacao", "c_imp_total", "c_imp_servico", "fiscal_pct", "markup_3x", "markup_anual", "markup_avulso", "markup_servico", "margem_aluguel", "desc_semana", "desc_mes", "taxa_pct"]);
    const campo = (k, rot, tipo = "text", extra = "") => {
      if (tipo === "area") return `<label class="f wide">${rot}<textarea data-k="${k}" rows="${extra || 3}">${esc(d[k] ?? "")}</textarea></label>`;
      if (tipo === "check") return `<label class="f pr-check"><span><input type="checkbox" data-k="${k}" ${d[k] ? "checked" : ""}> ${rot}</span></label>`;
      return `<label class="f">${rot}<input data-k="${k}" ${tipo === "num" ? `inputmode="decimal" data-num="${MEDIDAS.has(k) ? "medida" : "dinheiro"}"` : `type="${tipo}"`} value="${esc(tipo === "num" ? N.campo(d[k]) : d[k] ?? "")}" ${extra}></label>`;
    };
    const escolha = (k, rot, lista) => `<label class="f">${rot}<select data-k="${k}">${opts(lista, d[k])}</select></label>`;
    const img = (k, rot, ajuda) => `<label class="f wide">${rot}<span class="pr-img">${d[k] ? `<img src="${d[k]}" alt="">` : ""}<input type="file" accept="image/*" data-img="${k}">${d[k] ? `<button type="button" class="btn ghost sm" data-tirar="${k}">Tirar</button>` : ""}</span><small>${ajuda}</small></label>`;
    const bloco = (titulo, html, aberto = true) => `<details class="pr-bloco" ${aberto ? "open" : ""}><summary>${titulo}</summary><div class="grid-form">${html}</div></details>`;
    // Proposta de bateria: "solar" = some no modo só bateria; "bat" = só aparece quando há a opção só bateria.
    const marca = (m, html) => html.replace(/^(\s*)<(details|label|p) /, `$1<$2 data-m="${m}" `);

    const comum = bloco("Cliente e proposta", `
      ${campo("cliente", "Cliente")}${campo("cidade", "Cidade")}${campo("data", "Data", "date")}${campo("validade_dias", "Validade (dias)", "num")}
      ${escolha("vendedor", "Contato na proposta", Object.entries(VENDEDORES).map(([k, x]) => [k, x.nome]))}
      ${img("logo_cliente", "Logo do cliente", "Aparece na capa (opcional).")}${img("foto_capa", "Foto da capa", "Foto do local ou do projeto (opcional).")}
      ${campo("fechamento", "Frase final (opcional)", "area", 2)}`);
    const blocoBat = () => p.tipo !== "bateria" ? "" : bloco("Bateria", `
        ${escolha("bat_modo", "O que vai na proposta", [["solar", "Solar + bateria"], ["bateria", "Só bateria (sem solar)"], ["ambas", "As duas opções na mesma proposta"]])}
        <p class="muted wide" style="margin:0;font-size:12px">Para mandar em propostas separadas: salve esta, toque em Duplicar e troque a opção na cópia.</p>
        ${campo("bat_qtd", "Quantidade de baterias", "num")}${campo("bat_kwh", "Capacidade de cada (kWh)", "num")}${campo("bat_modelo", "Modelo")}
        ${campo("inv_hibrido", "Inversor híbrido (nome na proposta)")}${campo("carga_critica_kw", "Cargas essenciais (kW) — só sem a calculadora", "num")}${campo("bat_garantia", "Garantia das baterias")}
        <div class="wide" id="prInversor"></div>
        <p class="muted wide" style="margin:0;font-size:12px">Os valores ficam em "Investimento e condições".</p>`)
      + bloco("Calculadora de cargas do backup", `<div class="wide" id="prCargas"></div>`);
    const solar = () => blocoBat() + marca("solar", d.eco_v2 ? blocoEco() : bloco("Consumo e conta", `
        <div class="wide note" style="font-size:12.5px">Esta proposta usa o cálculo antigo. <button type="button" class="btn sm" id="prEcoV2">Usar o cálculo da Lei 14.300</button></div>
        <div class="wide"><label class="btn sm" for="prFatura">Ler fatura da Copel (PDF)</label><input type="file" id="prFatura" accept="application/pdf,.pdf" hidden> <span class="muted" id="prFaturaMsg" style="font-size:12.5px">${esc(d.fatura_info || "Puxa o consumo médio dos 12 meses, a tarifa real e o tipo de ligação.")}</span></div>
        ${campo("consumo_kwh", "Consumo médio (kWh/mês)", "num")}${campo("conta_atual", "Conta atual (R$/mês)", "num")}
        ${escolha("fase", "Ligação", [["mono", "Monofásica (30 kWh)"], ["bi", "Bifásica (50 kWh)"], ["tri", "Trifásica (100 kWh)"]])}
        ${campo("fio_b_pct", "Fio B e encargos sobre o compensado (%)", "num")}
        ${campo("simultaneidade", "Simultaneidade (% da geração usada na hora)", "num")}${campo("custo_com_solar", "Custo com solar (R$/mês) — vazio = calcular", "num")}`))
      + marca("solar", bloco("Sistema", `
        ${escolha("instalacao", "Instalação", [["telhado", "Telhado"], ["solo", "Solo"]])}${campo("qtd_modulos", "Quantidade de módulos", "num")}${campo("modulo_w", "Potência do módulo (W)", "num")}${campo("modulo_marca", "Marca do módulo")}
        ${p.tipo === "bateria" ? "" : campo("inversor", "Inversor")}
        <label class="f">Geração (kWh por kWp ao mês)<span style="display:flex;gap:6px"><input data-k="fator_kwh_kwp" inputmode="decimal" data-num="medida" value="${esc(N.campo(d.fator_kwh_kwp))}"><button type="button" class="btn sm" id="prGeracao" title="Calcula pela cidade (dados de satélite)">Pela cidade</button></span></label>
        ${campo("estrutura", "Estrutura")}${campo("garantia_modulo", "Garantia dos módulos", "area", 2)}${campo("garantia_inversor", "Garantia do inversor", "area", 2)}
        ${img("layout_img", "Layout projetado", "Imagem do layout dos módulos (opcional): vira uma página.")}`))
      + marca("solar", bloco("Custo da obra (planilha solar · não sai no PDF)", `
        ${campo("c_km", "Distância até a obra (km, ida)", "num")}
        ${campo("c_viagens_eng", "Viagens da engenharia", "num")}${campo("c_viagens_equipe", "Viagens da equipe", "num")}${campo("c_pessoas", "Pessoas na equipe", "num")}${campo("c_dias", "Dias de obra (hospedagem)", "num")}
        ${campo("c_kit", "Custo do kit fotovoltaico (R$)", "num")}${p.tipo === "bateria" ? campo("c_bateria", "Custo das baterias e inversor híbrido (R$)", "num") : ""}${campo("c_estrutura", "Estrutura (R$)", "num")}${campo("c_transformador", "Transformador (R$)", "num")}
        ${campo("c_padrao", "Padrão de entrada (R$)", "num")}${campo("c_descarregamento", "Descarregamento (R$)", "num")}${campo("c_conexao", "Conexão (R$)", "num")}${campo("c_comissao", "Comissão (R$)", "num")}${campo("c_terrenista", "Terrenista (R$)", "num")}
        ${campo("c_margem_kwp", "Margem P3 (R$/kWp)", "num")}${escolha("c_faturamento", "Faturamento", [["p3", "Tudo pela P3 (5,93%)"], ["direto", "Kit direto ao cliente (16,33% no serviço)"]])}
        ${campo("c_imp_total", "% imposto · tudo pela P3", "num")}${campo("c_imp_servico", "% imposto · NF de serviço", "num")}
        <div class="wide"><button type="button" class="btn sm primary" id="prCustos">Calcular preço pela planilha</button><p class="muted" id="prLucro" style="margin:8px 0 0;font-size:12.5px;white-space:pre-line"></p></div>`))
      + bloco("Investimento e condições", `
        ${marca("solar", campo("valor_equip", "Equipamentos (R$)", "num"))}${p.tipo === "bateria" ? campo("valor_bateria", "Sistema: baterias e inversor híbrido (R$)", "num") : ""}${marca("solar", campo("valor_impl", p.tipo === "bateria" ? "Implantação com solar (R$)" : "Projeto e implantação (R$)", "num"))}${p.tipo === "bateria" ? marca("bat", campo("valor_impl_bat", "Implantação só da bateria (R$)", "num")) : ""}
        ${campo("pag_separado", "Pagamento separado (cada parte à vista ou parcelada)", "check")}${campo("pag_junto", "Mostrar também o sistema + implantação", "check")}${marca("solar", '<p class="muted wide" style="margin:4px 0 0;font-size:12px;font-weight:600">Equipamentos</p>')}${marca("solar", campo("avista_equip", "À vista (R$) — vazio = valor", "num"))}${marca("solar", campo("parcelas_equip", "Parcelas (ex.: 3, 6, 12)"))}${marca("solar", campo("juros_equip", "Acréscimo no parcelado (%)", "num"))}${p.tipo === "bateria" ? `<p class="muted wide" style="margin:4px 0 0;font-size:12px;font-weight:600">Sistema (baterias e inversor)</p>${campo("avista_bat", "À vista (R$) — vazio = valor", "num")}${campo("parcelas_bat", "Parcelas")}${campo("juros_bat", "Acréscimo no parcelado (%)", "num")}` : ""}<p class="muted wide" style="margin:4px 0 0;font-size:12px;font-weight:600">Implantação</p>${campo("avista_impl", "À vista (R$) — vazio = valor", "num")}${campo("parcelas_impl", "Parcelas (ex.: 3)")}${campo("juros_impl", "Acréscimo no parcelado (%)", "num")}<p class="muted wide" style="margin:4px 0 0;font-size:12px;font-weight:600">Sistema + implantação (valor total)</p>${campo("avista", "À vista (R$) — vazio = valor total", "num")}${campo("parcelas", "Parcelas (ex.: 3, 6, 12)")}${campo("juros_parcela", "Acréscimo no parcelado (%)", "num")}
        ${campo("prazo", "Tempo de execução")}${campo("pagamento_obs", "Observação das condições", "area", 2)}
        ${marca("solar", campo("reajuste", "Reajuste da tarifa ao ano (%)", "num"))}${marca("solar", campo("degradacao", "Perda dos módulos ao ano (%)", "num"))}${marca("solar", campo("anos", "Anos da projeção", "num"))}`)
      + marca("solar", bloco("Outras opções na mesma proposta", `
        ${campo("opcao_nome", "Nome desta opção (opção 1)")}${campo("opcoes_de", "Juntar as propostas (números, ex.: P3-2026-044, P3-2026-045)")}
        <p class="muted wide" style="margin:0;font-size:12px">Cada número vira uma opção a mais no PDF, com o comparativo e as condições de cada uma. Os valores de cada opção se editam na proposta dela.</p>`, !!d.opcoes_de));
    const manut = () => bloco("Sistema do cliente", `
        ${campo("kwp", "Potência (kWp)", "num")}${campo("modulos", "Módulos — vazio = kWp ÷ 550 W", "num")}
        ${escolha("estrutura", "Estrutura", [["telhado", "Telhado"], ["solo", "Solo"]])}${campo("km", "Distância até o cliente (km, ida)", "num")}
        ${campo("beneficiarias", "UCs beneficiárias (monitoramento)", "num")}${campo("endereco", "Endereço")}`)
      + bloco("Serviços e pagamento", `
        ${campo("srv_preventiva", "Manutenção preventiva anual", "check")}${campo("srv_monitoramento", "Monitoramento mensal", "check")}
        ${campo("srv_limpeza", "Limpeza dos módulos (avulsa)", "check")}${campo("srv_visita", "Visita técnica / laudo (avulsa)", "check")}
        ${campo("pag_3x", "Oferecer parcelado em 3×", "check")}${campo("pag_12x", "Oferecer parcelado em 12×", "check")}<p class="muted wide" style="margin:0;font-size:12px">O preço à vista sempre aparece na proposta, ao lado do parcelado.</p>
        ${campo("garantia_meses", "Garantia dos serviços (meses)", "num")}`)
      + bloco("Calculadora (planilha de O&M · não sai no PDF)", `
        ${campo("fiscal_pct", "Custo fiscal (%)", "num")}${campo("markup_3x", "Margem no parcelado (%)", "num")}${campo("markup_anual", "Margem à vista / plano anual (%)", "num")}
        ${campo("markup_avulso", "Margem dos avulsos (%)", "num")}${campo("tarifa_kwh", "Tarifa para a economia (R$/kWh)", "num")}${campo("arredondar", "Arredondar preços para R$ 5", "check")}
        <p class="muted wide" id="prManut" style="margin:4px 0 0;font-size:12.5px;white-space:pre-line"></p>`)
      + bloco("Textos", `${campo("inclusos", "Serviços inclusos (um por linha)", "area", 6)}${campo("exclusos", "Itens exclusos (um por linha)", "area", 4)}`, false);
    // Análise de energia: "am" marca o que só aparece num modo (periodo / equipamento).
    const soModo = (m, html) => html.replace(/^(\s*)<(label|div|p) /, `$1<$2 data-am="${m}" `);
    const analisador = () => bloco("Analisador e medição", `
        ${campo("equip_modelo", "Analisador (nome na proposta)")}${campo("equip_corrente", "Faixa de corrente / TCs (ex.: TCs até 1.000 A) — vazio = não mostra")}
        ${campo("geracao_propria", "Cliente tem geração própria (medição bidirecional)", "check")}${campo("endereco", "Endereço")}
        ${escolha("modo", "Como cobrar", [["periodo", "Por período (dia, semana ou mês)"], ["equipamento", "Por equipamento analisado"]])}
        ${soModo("periodo", escolha("periodo_un", "Período", [["dia", "Dia"], ["semana", "Semana"], ["mes", "Mês"]]))}${soModo("periodo", campo("periodo_qtd", "Quantidade do período", "num"))}
        ${soModo("equipamento", `<div class="wide" id="prEqs"></div>`)}
        ${campo("objetivo", "Objetivo da medição — vazio = texto automático (um parágrafo por linha)", "area", 3)}`)
      + bloco("Preços", `
        ${campo("preco_dia", "Diária (R$) — vazio = calculada", "num")}${campo("preco_semana", "Semana (R$) — vazio = calculada", "num")}${campo("preco_mes", "Mês (R$) — vazio = calculado", "num")}
        ${campo("km", "Distância até o cliente (km, ida)", "num")}${campo("visitas", "Visitas técnicas — vazio = automático", "num")}${soModo("equipamento", campo("preco_ponto", "Taxa extra por equipamento (R$) — opcional; as trocas já entram nas visitas", "num"))}
        ${campo("horas_relatorio", "Horas do relatório", "num")}${soModo("equipamento", campo("horas_rel_equip", "Horas de relatório por equipamento", "num"))}${campo("valor_hora", "Valor da hora técnica (R$)", "num")}
        ${campo("art", "Incluir ART", "check")}${campo("art_valor", "Valor da ART (R$)", "num")}${campo("reposicao", "Valor de reposição do analisador (R$) — vazio = não mostra", "num")}
        ${campo("pagamento", "Condições de pagamento (uma por linha)", "area", 2)}`)
      + bloco("Calculadora (custo do analisador · não sai no PDF)", `
        ${campo("valor_equip", "Valor do analisador + TCs (R$)", "num")}${campo("vida_anos", "Vida útil (anos)", "num")}${campo("dias_ano", "Dias alugados por ano", "num")}
        ${campo("margem_aluguel", "Margem sobre o custo do aluguel (%)", "num")}${campo("desc_semana", "Desconto da semana sobre 7 diárias (%)", "num")}${campo("desc_mes", "Desconto do mês sobre 30 diárias (%)", "num")}
        ${campo("km_custo", "Custo do km rodado (R$)", "num")}${campo("custo_hora", "Custo da hora técnica (R$)", "num")}${campo("horas_visita", "Horas por visita", "num")}
        ${campo("markup_servico", "Margem das visitas (%)", "num")}${campo("fiscal_pct", "Imposto sobre a venda (%) — confirmar com o contador", "num")}${campo("arredondar", "Arredondar para R$ 5", "check")}
        <p class="muted wide" id="prAnal" style="margin:4px 0 0;font-size:12.5px;white-space:pre-line"></p>`)
      + bloco("Responsabilidades", `${campo("resp_p3", "P3 Energy (uma por linha)", "area", 4)}${campo("resp_cliente", "Cliente (uma por linha)", "area", 4)}`, false);
    // Consumo e conta pela Lei 14.300: Grupo B ou A, tarifas da ANEEL (distribuidora/subgrupo) ou da fatura, impostos e regra.
    const so = (g, html) => html.replace(/^<label class="f/, `<label data-g="${g}" class="f`);
    const blocoEco = () => bloco("Consumo, tarifas e economia", `
        ${campo("mostrar_economia", "Mostrar a economia na proposta (desmarque se ainda não há dados de consumo e custo)", "check")}
        ${escolha("grupo", "Grupo", [["B", "Grupo B (baixa tensão)"], ["A", "Grupo A (média tensão)"]])}
        <label class="f">Distribuidora<input data-k="distribuidora" list="prDistrib" value="${esc(d.distribuidora || "")}" placeholder="COPEL-DIS"><datalist id="prDistrib"></datalist></label>
        ${so("B", escolha("subgrupo", "Subgrupo", [["B1", "B1 residencial"], ["B2", "B2 rural"], ["B3", "B3 comercial/industrial"]]))}
        ${so("A", escolha("subgrupo_a", "Subgrupo A", [["A4", "A4 (2,3 a 25 kV)"], ["A3a", "A3a (30 a 44 kV)"], ["A3", "A3 (69 kV)"], ["A2", "A2 (88 a 138 kV)"]]))}
        ${so("A", escolha("modalidade", "Modalidade", [["Verde", "Verde"], ["Azul", "Azul"]]))}
        <div class="wide"><button type="button" class="btn sm" id="prAneel">Buscar tarifas na ANEEL</button> <span class="muted" id="prAneelMsg" style="font-size:12.5px">${esc(d.aneel && d.aneel.info || "TE, TUSD e Fio B vigentes da distribuidora (sem impostos; os impostos abaixo entram por cima).")}</span></div>
        ${campo("icms_pct", "ICMS (%)", "num")}${campo("pis_cofins_pct", "PIS/COFINS (%)", "num")}
        <div class="wide" data-gb="B"><label class="btn sm" for="prFatura">Ler fatura da Copel (PDF)</label><input type="file" id="prFatura" accept="application/pdf,.pdf" hidden> <select data-k="fatura_uso" aria-label="O que usar da fatura">${opts([["tudo", "Usar tudo (consumo, tarifa, ligação)"], ["tarifa", "Só o custo do kWh (projetar outro consumo)"]], d.fatura_uso)}</select> <span class="muted" id="prFaturaMsg" style="font-size:12.5px">${esc(d.fatura_info || "")}</span></div>
        ${so("B", campo("consumo_kwh", "Consumo médio (kWh/mês)", "num"))}${so("B", escolha("fase", "Ligação", [["mono", "Monofásica (mín. 30 kWh)"], ["bi", "Bifásica (mín. 50 kWh)"], ["tri", "Trifásica (mín. 100 kWh)"]]))}
        ${so("B", campo("tarifa_kwh", "Tarifa com impostos (R$/kWh) — vazio = ANEEL", "num"))}${so("B", campo("fio_b_kwh", "Fio B com impostos (R$/kWh) — vazio = ANEEL", "num"))}
        ${so("A", campo("demanda_kw", "Demanda contratada (kW)", "num"))}${so("A", campo("tar_demanda", "Tarifa da demanda (R$/kW) — vazio = ANEEL", "num"))}
        ${so("A", campo("consumo_fp", "Consumo fora de ponta (kWh/mês)", "num"))}${so("A", campo("consumo_p", "Consumo na ponta (kWh/mês)", "num"))}
        ${so("A", campo("tar_fp", "Tarifa fora de ponta c/ impostos — vazio = ANEEL", "num"))}${so("A", campo("tar_p", "Tarifa na ponta c/ impostos — vazio = ANEEL", "num"))}
        ${so("A", campo("fio_fp", "Fio B fora de ponta c/ impostos — vazio = ANEEL", "num"))}${so("A", campo("fio_p", "Fio B na ponta c/ impostos — vazio = ANEEL", "num"))}
        ${campo("ilum_publica", "Iluminação pública (R$/mês)", "num")}${campo("simultaneidade", "Simultaneidade (% da geração usada na hora)", "num")}
        ${escolha("regra", "Regra da geração distribuída", [["gd2", "GD II · Lei 14.300 (paga Fio B escalonado)"], ["gd1", "GD I · direito adquirido (sem Fio B até 2045)"]])}${campo("ano_inicio", "Ano de início da operação", "num")}
        ${campo("custo_com_solar", "Conta com solar (R$/mês) — vazio = calcular", "num")}
        <div class="wide"><p style="margin:6px 0 4px;font-weight:600;font-size:13px">Outras unidades consumidoras (recebem os créditos que sobram)</p><div id="prUcs"></div></div>
        <p class="muted wide" id="prEco" style="margin:2px 0 0;font-size:12.5px;white-space:pre-line"></p>`);
    const ev = () => bloco("Carregadores", `
        ${campo("qtd", "Quantidade", "num")}${escolha("corrente", "Tipo", [["AC", "AC"], ["DC", "DC"]])}${campo("potencia_kw", "Potência (kW)", "num")}${campo("modelo", "Modelo")}
        ${campo("clamper", "Mobi Smart Clamper (um por carregador)", "check")}${campo("quadro", "Quadro dedicado", "check")}${campo("desligamento", "Desligamento rápido (um por carregador)", "check")}${campo("operacao", "Incluir operação e cobrança pelo app", "check")}
        ${campo("conexao", "Conexão", "area", 2)}${campo("escopo_extra", "Outros itens do escopo (um por linha)", "area", 3)}
        ${campo("objetivo", "Objetivo — vazio = texto automático", "area", 3)}`)
      + bloco("Solução técnica (opcional)", `${campo("justificativa_titulo", "Título")}${campo("justificativa", "Texto (uma ideia por linha; comece com - para tópico)", "area", 6)}`, !!d.justificativa)
      + bloco("Valores", `<div class="wide" id="prInv"></div>
        ${campo("software_mensal", "Software por carregador (R$/mês)", "num")}${campo("manutencao_mensal", "Manutenção preventiva por carregador (R$/mês)", "num")}${campo("manutencao_opcional", "Manutenção é opcional", "check")}
        ${campo("variaveis", "Custos variáveis (um por linha)", "area", 2)}${campo("pagamento", "Condições de pagamento (uma por linha)", "area", 3)}${campo("pag_separado", "Pagamento separado por linha (à vista ou parcelado)", "check")}${campo("pag_junto", "Mostrar também o investimento total", "check")}<p class="muted wide" style="margin:4px 0 0;font-size:12px;font-weight:600">Investimento total</p>${campo("avista", "À vista (R$) — vazio = valor total", "num")}${campo("parcelas", "Parcelas (ex.: 3, 6, 12) — vazio = sem parcelado")}${campo("juros_parcela", "Acréscimo no parcelado (%)", "num")}`)
      + bloco("Responsabilidades", `${campo("resp_p3", "P3 Energy (uma por linha)", "area", 5)}${campo("resp_cliente", "Cliente (uma por linha)", "area", 4)}`, false);

    const gestao = () => bloco("Taxa e serviços", `
        ${campo("taxa_pct", "Taxa de gestão (% do faturamento)", "num")}${campo("qtd", "Carregadores do cliente (0 = não mostra)", "num")}${campo("exemplo", "Faturamento do exemplo (R$) (0 = não mostra)", "num")}
        ${campo("objetivo", "Apresentação (vazio = texto automático)", "area", 3)}
        ${campo("inclusos", "Incluso na taxa (um por linha, no formato Título: detalhe)", "area", 5)}${campo("exclusos", "Não incluso na taxa (um por linha)", "area", 4)}`)
      + bloco("Responsabilidades", `${campo("resp_p3", "P3 Energy (uma por linha)", "area", 5)}${campo("resp_cliente", "Cliente (uma por linha)", "area", 4)}`, false);

    const arrendamento = () => bloco("Números da projeção", `
        <p class="wide" style="margin:0;font-size:13px">${esc(AR.resumo(d, AR.calc(d)))}</p>
        <p class="muted wide" style="margin:0;font-size:12.5px">São os números do dia em que a proposta foi criada. O valor do dono e a margem da P3 não entram.</p>
        ${d.projecao_id ? `<div class="wide inline"><a class="btn sm" href="${window.P3.rota("projecao", d.projecao_id)}">Abrir a projeção</a><button type="button" class="btn sm" id="prProjecao">Atualizar pela projeção</button></div>` : ""}
        ${campo("mostrar_meses", "Mostrar a tabela mês a mês", "check")}${campo("mostrar_anos", "Mostrar a economia em 5 anos", "check")}
        ${campo("objetivo", "Como funciona — vazio = texto automático", "area", 3)}`)
      + bloco("Contrato (campo vazio não aparece na proposta)", `
        ${campo("prazo_contrato", "Prazo do contrato", "text", 'placeholder="Ex.: 12 meses"')}${campo("reajuste_contrato", "Reajuste", "text", 'placeholder="Ex.: anual, pelo IPCA"')}${campo("inicio_previsto", "Início previsto")}
        ${campo("pagamento", "Pagamento e outras condições (uma por linha)", "area", 3)}`)
      + bloco("Responsabilidades", `${campo("resp_p3", "P3 Energy (uma por linha)", "area", 4)}${campo("resp_cliente", "Cliente (uma por linha)", "area", 4)}`, false);

    main.innerHTML = `
      <div class="head"><div><p class="kicker"><a href="#/propostas">Propostas</a> · ${esc(TIPOS[p.tipo])}</p><h1>${esc(p.numero || "Nova proposta")}</h1><p id="prResumo"></p></div>
        <div class="actions"><select id="prStatus" aria-label="Situação">${opts(Object.entries(STATUS).map(([k, [l]]) => [k, l]), p.status)}</select>
          <button class="btn" id="prWhatsBtn">Texto p/ WhatsApp</button><button class="btn" id="prPdf">Gerar PDF</button><button class="btn primary" id="prSalvar">Salvar</button></div></div>
      <div class="pr-ed">
        <div class="pr-form">${comum}${p.tipo === "arrendamento" ? arrendamento() : p.tipo === "ev" ? ev() : p.tipo === "gestao" ? gestao() : p.tipo === "manutencao" ? manut() : p.tipo === "analisador" ? analisador() : solar()}
          <div class="pr-acoes">${p.id && p.status === "aceita" && !p.obra_id && !["arrendamento", "gestao"].includes(p.tipo) ? `<button class="btn" id="prObra">Virar obra</button>` : ""}${p.obra_id ? `<a class="btn" href="${window.P3.rota("obras", p.obra_id)}">Abrir a obra</a>` : ""}${p.id && !["analisador", "arrendamento", "gestao"].includes(p.tipo) && ["aceita", "executada"].includes(p.status) ? `<a class="btn" href="#/laudos/proposta/${encodeURIComponent(p.id)}">Relatório técnico</a>` : ""}${p.id ? `<button class="btn ghost" id="prCopia">Duplicar</button><button class="btn ghost danger" id="prExcluir">Excluir</button>` : ""}</div></div>
        <div class="pr-prev"><iframe id="prFrame" title="Prévia da proposta"></iframe></div>
      </div>`;

    const frame = $("#prFrame", main);
    const ajustarZoom = () => { const doc = frame.contentDocument; if (doc && doc.documentElement) doc.documentElement.style.zoom = String(frame.clientWidth / 1480); };
    let timer = null;
    const atualizar = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        if (!frame.isConnected) return; // já saiu do editor
        const y = frame.contentWindow ? frame.contentWindow.scrollY : 0;
        frame.onload = () => { ajustarZoom(); frame.contentWindow.scrollTo(0, y); };
        frame.srcdoc = montar(p);
        const c = calc(p);
        const cm = $("#prManut", main);
        if (cm && p.tipo === "manutencao") cm.textContent = [
          `Preventiva — custo: limpeza ${brl(c.limpeza)} (${num(c.mod, 1)} módulos) + visita ${brl(c.visita)} + preventiva ${brl(c.prev)} = ${brl(c.custo)}; com fiscal ${brl(c.fiscal)}.`,
          `Preço: 3× ${brl(c.parcela3)} (${brl(c.parcela3 * 3)}) · 12× ${brl(c.parcela12)} · à vista ${brl(c.avista)}.`,
          `Monitoramento: custo ${brl(c.monitCusto)}/mês → venda ${brl(c.monitVenda)}/mês. Limpeza avulsa: custo ${brl(c.limpezaCusto)} → ${brl(c.limpezaPreco)}. Visita avulsa: custo ${brl(c.visitaCusto)} → ${brl(c.visitaPreco)}.`,
          `Proposta: ${brl(c.investimento)} · custo com fiscal ${brl(c.custoTotal)} · lucro ${brl(c.lucro)}${c.investimento ? ` (${num(c.lucro / c.investimento * 100, 1)}%)` : ""}.`
        ].join("\n");
        const ca = $("#prAnal", main);
        if (ca && p.tipo === "analisador") ca.textContent = [
          `Custo do analisador: ${brl(c.custoDia)} por dia alugado → diária calculada ${brl(c.diariaCalc)}. Tabela usada: dia ${brl(c.tab.dia)} · semana ${brl(c.tab.semana)} · mês ${brl(c.tab.mes)}.`,
          `Visita: custo ${brl(c.visitaCusto)} → ${brl(c.visitaPreco)} cada · ${num(c.visitas)} visita(s)${d.visitas === "" || d.visitas == null ? " (automático)" : ""}. Relatório: ${numx(c.horasRel)} h.`,
          `Proposta: ${brl(c.investimento)} · imposto ${brl(c.imposto)} · custos ${brl(r2(c.custoTotal - c.imposto))} · lucro ${brl(c.lucro)}${c.investimento ? ` (${num(c.lucro / c.investimento * 100, 1)}%)` : ""}.`
        ].join("\n");
        $("#prResumo", main).textContent = p.tipo === "arrendamento" ? AR.resumo(d, c) : p.tipo === "gestao"
          ? `${d.cliente || "Cliente"} · taxa de ${numx(c.taxa)}% do faturamento · ${numx(c.cliente)}% fica com o cliente`
          : p.tipo === "analisador"
          ? `${d.cliente || "Cliente"} · ${c.porEquip ? `${c.eqs.length} equipamento(s), ${unTxt(c.dias, "dia")}` : unTxt(c.qtd, c.un)} · ${brl(c.investimento)} · lucro ${brl(c.lucro)}`
          : p.tipo === "manutencao"
          ? `${d.cliente || "Cliente"} · ${numx(c.kwp)} kWp · ${Math.round(c.mod)} módulos · ${c.linhas.map(l => l.nome.split(" (")[0]).join(" + ") || "nenhum serviço"} · ${brl(c.investimento)} · lucro ${brl(c.lucro)}`
          : p.tipo === "ev"
          ? `${d.cliente || "Cliente"} · ${c.qtd} carregador(es) · investimento ${brl(c.investimento)}${d.operacao ? ` · fixo mensal ${brl(n(d.manutencao_mensal) ? c.fixoCom : c.fixoSem)}` : ""}`
          : soBateria(p) ? `${d.cliente || "Cliente"} · ${num(n(d.bat_qtd) || 1)} × ${numx(d.bat_kwh)} kWh de bateria · ${brl(c.investimento)}`
          : `${d.cliente || "Cliente"} · ${num(c.kwp, 2)} kWp · ${num(c.geracao)} kWh/mês · economia ${brl(c.mensal)}/mês (${Math.round(c.pct * 100)}%) · ${brl(c.investimento)} · payback ${c.payback != null ? num(c.payback, 1) + " anos" : "—"}`;
        const ec = $("#prEco", main);
        if (ec && c.eco) {
          const m = c.m1, t = c.t;
          ec.textContent = [
            d.grupo === "A" ? `Tarifas c/ impostos: fora de ponta R$ ${num(t.tarFp, 3)} · ponta R$ ${num(t.tarP, 3)} · Fio B fp R$ ${num(t.fioFp, 3)} / p R$ ${num(t.fioP, 3)} · demanda R$ ${num(t.tarDem, 2)}/kW`
              : `Tarifa c/ impostos R$ ${num(t.tar, 3)}/kWh · Fio B R$ ${num(t.fio, 3)}/kWh (${t.tar ? Math.round(t.fio / t.tar * 100) : 0}% da tarifa)`,
            `Mês 1 (${c.ano0}): gera ${num(c.geracao)} kWh · usa na hora ${num(m.auto)} · compensa ${num(m.comp)} · da rede sem compensar ${num(m.naoComp)}${m.sobra > 1 ? ` · sobra ${num(m.sobra)} em créditos` : ""}`,
            `Conta sem solar ${brl(c.conta)} → com solar ${brl(c.estimado)}${m.minimoAplicado ? " (vale o mínimo da ligação)" : ` (Fio B ${Math.round(m.fat * 100)}%: ${brl(m.fio)})`} · economia ${brl(c.mensal)}/mês`,
            ...(m.ucs && m.ucs.length ? [`Créditos que sobram na principal: ${num(m.sobraPrincipal)} kWh → ${m.ucs.map(u => `${u.nome || "UC"} ${num(u.credito)} kWh (conta ${brl(u.com)})`).join(" · ")}${m.sobra > 1 ? ` · ainda sobram ${num(m.sobra)} kWh` : ""}`] : []),
            `Economia por ano: ${c.porAno.slice(0, 5).map(x => `${x.anoCal} ${brl(x.economia)}`).join(" · ")}`
          ].join("\n");
        }
        // Custo e lucro da obra (só na tela): o preço que está na proposta contra a planilha de obra solar.
        const lucro = $("#prLucro", main), os = (p.tipo === "solar" || p.tipo === "bateria") && obraSolar(d, p.tipo);
        if (lucro && os) {
          const k = os.c, kwp = n(os.obra.kwp);
          lucro.textContent = `Custos da obra ${brl(k.sub)} + margem ${brl(k.margemP3)} = preço sugerido ${brl(os.sugerido)}${kwp ? ` (${brl(os.sugerido / kwp)}/kWp)` : ""}.`
            + (os.venda ? `\nNa proposta: ${brl(os.venda)} · imposto ${brl(k.imposto)} · lucro líquido ${brl(k.lucro)} (${num(k.margem * 100, 1)}%).` : "\nToque em \"Calcular preço pela planilha\" para preencher os valores da proposta.");
          lucro.style.color = os.venda && k.lucro < 0 ? "var(--bad)" : "";
        }
      }, 250);
    };
    const NUMS = new Set(["validade_dias", "consumo_kwh", "conta_atual", "fio_b_pct", "qtd_modulos", "modulo_w", "fator_kwh_kwp", "valor_equip", "valor_impl", "juros_parcela", "reajuste", "degradacao", "anos", "bat_qtd", "bat_kwh", "carga_critica_kw", "valor_bateria", "valor_impl_bat", "qtd", "potencia_kw", "software_mensal", "manutencao_mensal",
      "c_km", "c_viagens_eng", "c_viagens_equipe", "c_pessoas", "c_dias", "c_margem_kwp", "c_imp_total", "c_imp_servico", "c_kit", "c_bateria", "c_estrutura", "c_transformador", "c_padrao", "c_descarregamento", "c_conexao", "c_comissao", "c_terrenista",
      "kwp", "km", "beneficiarias", "simultaneidade", "icms_pct", "pis_cofins_pct", "fio_b_parcela", "ilum_publica", "ano_inicio", "demanda_kw", "consumo_fp", "consumo_p", "juros_equip", "juros_bat", "juros_impl", "garantia_meses", "fiscal_pct", "markup_3x", "markup_anual", "markup_avulso", "tarifa_kwh",
      "periodo_qtd", "preco_ponto", "horas_relatorio", "horas_rel_equip", "valor_hora", "art_valor", "valor_equip", "vida_anos", "dias_ano", "margem_aluguel", "desc_semana", "desc_mes", "km_custo", "custo_hora", "horas_visita", "markup_servico", "taxa_pct", "exemplo"]);
    const OPCIONAL = new Set(["tarifa_kwh", "fio_b_kwh", "tar_demanda", "tar_fp", "tar_p", "fio_fp", "fio_p", "te_fp", "te_p", "avista", "custo_com_solar", "modulos", "avista_equip", "avista_bat", "avista_impl", "preco_dia", "preco_semana", "preco_mes", "visitas", "reposicao"]);
    $$("[data-k]", main).forEach(el => {
      el.oninput = el.onchange = () => {
        const k = el.dataset.k;
        d[k] = el.type === "checkbox" ? el.checked : NUMS.has(k) ? lerNum(el) : OPCIONAL.has(k) ? (el.value.trim() === "" ? "" : lerNum(el)) : el.value;
        sujo = true; atualizar();
        if (k === "pag_separado" && p.tipo === "ev") desenharInv();
        if (k === "instalacao") ajustarGeracao();
        if (k === "grupo") mostrarGrupo();
        if (k === "bat_modo") mostrarModo();
        if (k === "modo" && p.tipo === "analisador") { if (d.modo === "equipamento" && !(d.equipamentos || []).length) d.equipamentos = [{ nome: "", dias: 1 }]; desenharEqs(); mostrarModoAn(); }
        if (["bat_kwh", "bat_qtd", "bat_modo"].includes(k)) resumoCargas();
        if (k === "fatura_uso") aplicarFatura();
      };
    });
    $$("[data-img]", main).forEach(el => el.onchange = async () => {
      const f = el.files[0]; if (!f) return;
      try {
        d[el.dataset.img] = await imagem(f, el.dataset.img === "logo_cliente" ? 600 : 1600); sujo = true; atualizar();
        const box = el.closest(".pr-img"); let im = $("img", box); if (!im) { im = document.createElement("img"); box.prepend(im); } im.src = d[el.dataset.img];
      } catch (e) { toast(e.message, "bad"); }
    });
    $$("[data-tirar]", main).forEach(b => b.onclick = () => { d[b.dataset.tirar] = ""; sujo = true; const im = $("img", b.closest(".pr-img")); if (im) im.remove(); b.remove(); atualizar(); });

    // Linhas do investimento (EV): descrição, detalhe e valor.
    const desenharInv = () => {
      const box = $("#prInv", main); if (!box) return;
      box.innerHTML = `<div class="pr-inv-t">Investimento</div>${d.investimento.map((l, i) => `<div class="pr-inv"><input data-i="${i}" data-c="descricao" value="${esc(l.descricao)}" placeholder="Item" aria-label="Item"><input data-i="${i}" data-c="detalhe" value="${esc(l.detalhe)}" placeholder="Detalhe (opcional)" aria-label="Detalhe"><input data-i="${i}" data-c="valor" inputmode="decimal" data-num="dinheiro" value="${esc(N.campo(l.valor || ""))}" placeholder="R$" aria-label="Valor"><button type="button" class="btn ghost sm" data-del="${i}" aria-label="Tirar linha">✕</button></div>${d.pag_separado ? `<div class="pr-inv pr-inv2"><input data-i="${i}" data-c="avista" inputmode="decimal" data-num="dinheiro" value="${esc(N.campo(l.avista))}" placeholder="À vista (vazio = valor)" aria-label="À vista"><input data-i="${i}" data-c="parcelas" value="${esc(l.parcelas || "")}" placeholder="Parcelas (ex.: 3, 6)" aria-label="Parcelas"><input data-i="${i}" data-c="juros" inputmode="decimal" data-num="medida" value="${esc(N.campo(l.juros))}" placeholder="Acréscimo %" aria-label="Acréscimo"><span></span></div>` : ""}`).join("")}
        <button type="button" class="btn sm" id="prInvMais">+ Linha</button> <b style="margin-left:8px">Total: <span id="prInvTot">${brl(calcEv(d).investimento)}</span></b>`;
      $$("[data-i]", box).forEach(el => el.oninput = () => { const l = d.investimento[Number(el.dataset.i)]; l[el.dataset.c] = el.dataset.c === "valor" || el.dataset.c === "juros" ? lerNum(el) : el.dataset.c === "avista" ? (el.value.trim() === "" ? "" : lerNum(el)) : el.value; $("#prInvTot", box).textContent = brl(calcEv(d).investimento); sujo = true; atualizar(); });
      $$("[data-del]", box).forEach(b => b.onclick = () => { d.investimento.splice(Number(b.dataset.del), 1); desenharInv(); sujo = true; atualizar(); });
      $("#prInvMais", box).onclick = () => { d.investimento.push({ descricao: "", detalhe: "", valor: 0 }); desenharInv(); };
    };
    if (p.tipo === "ev") desenharInv();

    // Análise por equipamento: nome e dias de medição de cada um.
    const desenharEqs = () => {
      const box = $("#prEqs", main); if (!box) return;
      if (!Array.isArray(d.equipamentos)) d.equipamentos = [];
      box.innerHTML = `<div class="pr-inv-t">Equipamentos a analisar</div>${d.equipamentos.map((e, i) => `<div class="pr-inv"><input data-e="${i}" data-c="nome" value="${esc(e.nome || "")}" placeholder="Equipamento (ex.: compressor 1)" aria-label="Equipamento"><input data-e="${i}" data-c="dias" inputmode="decimal" data-num="dinheiro" value="${esc(N.campo(e.dias))}" placeholder="Dias" aria-label="Dias de medição"><span></span><button type="button" class="btn ghost sm" data-edel="${i}" aria-label="Tirar equipamento">✕</button></div>`).join("")}
        <button type="button" class="btn sm" id="prEqMais">+ Equipamento</button>`;
      $$("[data-e]", box).forEach(el => el.oninput = () => { const e = d.equipamentos[Number(el.dataset.e)]; e[el.dataset.c] = el.dataset.c === "dias" ? lerNum(el) : el.value; sujo = true; atualizar(); });
      $$("[data-edel]", box).forEach(b => b.onclick = () => { d.equipamentos.splice(Number(b.dataset.edel), 1); desenharEqs(); sujo = true; atualizar(); });
      $("#prEqMais", box).onclick = () => { d.equipamentos.push({ nome: "", dias: 1 }); desenharEqs(); sujo = true; atualizar(); const ins = $$("[data-c='nome']", box); if (ins.length) ins[ins.length - 1].focus(); };
    };
    const mostrarModoAn = () => { $$("[data-am]", main).forEach(el => { el.style.display = el.dataset.am === (d.modo === "equipamento" ? "equipamento" : "periodo") ? "" : "none"; }); };
    if (p.tipo === "analisador") { desenharEqs(); mostrarModoAn(); }

    // Modo da proposta de bateria: esconde o que é só do solar (ou só da opção sem solar).
    const mostrarModo = () => {
      const modo = p.tipo === "bateria" ? d.bat_modo || "solar" : "solar";
      $$("[data-m]", main).forEach(el => { el.style.display = (el.dataset.m === "solar" ? modo !== "bateria" : modo !== "solar") ? "" : "none"; });
    };
    // Inversor híbrido (bloco Bateria): modelo da lista ou personalizado, e se ele aguenta a partida dos motores.
    const compatInversor = () => {
      const el = $("#prInvCompat", main); if (!el) return;
      const k = calcCargas(d);
      el.innerHTML = k.linhas.length ? checaInversor(d, k) : `<p class="muted" style="margin:8px 0 0;font-size:12.5px">Adicione os aparelhos na "Calculadora de cargas do backup" (logo abaixo) para conferir se o inversor aguenta a partida dos motores.</p>`;
    };
    const desenharInversor = () => {
      const box = $("#prInversor", main); if (!box) return;
      box.innerHTML = `${invCampos(d)}<div id="prInvCompat"></div>`;
      $$("[data-inv]", box).forEach(el => { el[el.tagName === "SELECT" ? "onchange" : "oninput"] = () => {
        d[el.dataset.inv] = el.tagName === "SELECT" ? el.value : lerNum(el);
        // Mexeu num número: deixa de ser o modelo cadastrado.
        if (d.inv_preset) { d.inv_preset = ""; d.inv_por_fase = ""; const sm = $("#prInvModelo", box); if (sm) sm.value = ""; }
        sujo = true; resumoCargas(); atualizar();
      }; });
      const sm = $("#prInvModelo", box);
      if (sm) sm.onchange = () => {
        const x = WEG_INV.find(i => i.id === sm.value); d.inv_preset = x ? x.id : ""; d.inv_por_fase = x ? x.porFase : "";
        if (x) {
          Object.assign(d, { inv_kw: x.kw, inv_surto: Math.round(x.surtoKva / x.kw * 10000) / 10000, inv_surto_s: x.s || "", inv_fases: String(x.fases) });
          // O nome da proposta só é preenchido se ainda estiver no padrão (não apaga o que foi escrito).
          if (!d.inv_hibrido || d.inv_hibrido === "Inversor híbrido") { d.inv_hibrido = x.nomeProposta; poe("inv_hibrido", d.inv_hibrido); }
        }
        sujo = true; desenharInversor(); resumoCargas(); atualizar();
      };
      compatInversor();
    };
    // Calculadora de cargas: aparelhos (do catálogo ou livres) → potência, pico, energia e quantas baterias.
    const resumoCargas = () => {
      compatInversor();
      const box = $("#prCargasRes", main); if (!box) return;
      const b = backupDe(d), k = b.k;
      if (!k.linhas.length) { box.innerHTML = `<span class="muted">Adicione os aparelhos que devem continuar ligados quando a energia cair. Sem aparelhos, a autonomia usa o campo "Cargas essenciais (kW)".</span>`; return; }
      const falta = !b.cobre;
      box.innerHTML = `<div class="pr-carga-kpis">
          <div><small>${k.fases > 1 ? "Maior etapa ligada" : "Tudo ligado"}</small><b>${num(k.potKw, 2)} kW</b></div>
          <div><small>Pico na partida</small><b>${num(k.picoKva, 1)} kVA</b></div>
          <div><small>Energia no período</small><b>${num(k.kwh, 2)} kWh</b></div>
          <div><small>Carga média</small><b>${num(k.mediaKw, 2)} kW</b></div>
        </div>
        <p style="margin:8px 0 4px">Precisa de <b>${num(k.precisaKwh, 1)} kWh</b> de bateria (${num(UTIL_BAT * 100)}% de descarga e ${num(EFIC_INV * 100)}% de eficiência do inversor) → <b>${k.nBat} × ${numx(d.bat_kwh)} kWh</b>. Inversor: pelo menos <b>${num(k.contKva, 1)} kVA</b> contínuos e <b>${num(k.picoKva, 1)} kVA</b> na partida.</p>
        <p style="margin:0;${falta ? "color:var(--bad)" : ""}">Na proposta hoje: ${numx(b.cap)} kWh entregam ${num(b.entrega, 1)} kWh → ${falta ? `faltam ${num(k.kwh - b.entrega, 1)} kWh para as ${numx(k.horas)} h; dura cerca de ${num(Math.floor(b.autonomia * 10) / 10, 1)} h` : `atende as ${numx(k.horas)} h (autonomia de cerca de ${num(Math.floor(b.autonomia * 10) / 10, 1)} h nessa carga)`}. A proposta usa sempre esta lista.</p>
        ${(() => { const sol = p.tipo === "bateria" ? autonomiaSolarDe(d) : null; return sol ? `<p style="margin:6px 0 0">Com o solar (${num(sol.solDia, 1)} kWh/dia em média, ${num(sol.kwp, 2)} kWp; carga de ${num(sol.consumoDia, 1)} kWh/dia): falta que começa de manhã → <b>${txtAut(sol.manha)}</b>; à noite → <b>${txtAut(sol.noite)}</b>.</p>` : ""; })()}
        <div style="margin-top:8px;display:flex;gap:8px;flex-wrap:wrap;align-items:center"><button type="button" class="btn sm primary" id="prCargasUsar">Usar na proposta (${k.nBat} bateria${k.nBat > 1 ? "s" : ""} · ${num(k.mediaKw, 2)} kW)</button>
          <label class="pr-check" style="margin:0"><span><input type="checkbox" id="prCargasPdf" ${d.cargas_pdf !== false ? "checked" : ""}> Mostrar a lista de cargas no PDF</span></label></div>
        ${checaInversor(d, k)}`;
      $("#prCargasUsar", box).onclick = () => {
        d.bat_qtd = Math.max(1, k.nBat); d.carga_critica_kw = r2(k.mediaKw);
        poe("bat_qtd", d.bat_qtd); poe("carga_critica_kw", d.carga_critica_kw);
        sujo = true; atualizar(); resumoCargas(); toast(`Baterias: ${d.bat_qtd} × ${numx(d.bat_kwh)} kWh · cargas ${num(d.carga_critica_kw, 2)} kW.`, "ok");
      };
      $("#prCargasPdf", box).onchange = e => { d.cargas_pdf = e.target.checked; sujo = true; atualizar(); };
    };
    const desenharCargas = () => {
      const box = $("#prCargas", main); if (!box) return;
      if (!Array.isArray(d.cargas)) d.cargas = [];
      const v = x => esc(N.campo(x));
      // Motores: como parte (direta, soft-starter, inversor de frequência) e Ip/In editável.
      const partidaBox = (c, i) => !(n(c.partida) > 1 || c.metodo) ? "" : `<select data-cmet="${i}" aria-label="Como o motor parte" title="Como o motor parte">${Object.entries(METODOS).map(([key, r]) => `<option value="${key}"${(c.metodo || "direta") === key ? " selected" : ""}>${r}</option>`).join("")}</select><span class="pr-carga-un pr-carga-ip"><input data-ci="${i}" data-cc="partida" data-num="medida" inputmode="decimal" value="${v(c.partida)}" aria-label="Corrente de partida (vezes a nominal)" title="Corrente de partida ÷ corrente nominal (Ip/In). Confira na placa ou na folha de dados do motor."><i>×</i></span>`;
      box.innerHTML = `${d.cargas.length ? `<div class="pr-carga pr-carga-h"><span>Aparelho</span><span>Qtd</span><span>Potência</span><span>Horas</span><span title="Parte do tempo em que o aparelho puxa energia (compressor liga e desliga)">% uso</span><span title="1 = liga junto com as outras cargas da mesma etapa; 2 = só depois da etapa 1 terminar">Etapa</span><span></span></div>` : ""}
        ${d.cargas.map((c, i) => `<div class="pr-carga">
          <span class="pr-carga-nome"><input data-ci="${i}" data-cc="nome" value="${esc(c.nome || "")}" aria-label="Aparelho">${cvBox(c, i)}${(() => {
            const a = catDe(c); if (!a || !a.var) return "";
            const sel = rotuloVar(a, n(c.w));
            return `<select data-cvar="${i}" aria-label="Variação de ${esc(a.nome)}">${a.var.map(x => `<option value="${x[1]}"${x[0] === sel ? " selected" : ""}>${esc(x[0])}${/W$/.test(x[0]) ? "" : ` · ${num(x[1])} W`}</option>`).join("")}${sel ? "" : `<option value="" selected>Outra · ${num(n(c.w))} W</option>`}</select>`;
          })()}${partidaBox(c, i)}${kwhTxt(c)}</span>
          <input data-ci="${i}" data-cc="qtd" data-num="dinheiro" inputmode="decimal" value="${v(c.qtd)}" aria-label="Quantidade">
          <span class="pr-carga-un"><input data-ci="${i}" data-cc="${n(c.fbtu) ? "btu" : "w"}" data-num="dinheiro" inputmode="decimal" value="${v(n(c.fbtu) ? c.btu : c.w)}" aria-label="${n(c.fbtu) ? "BTU" : "Watts"}"><i>${n(c.fbtu) ? "BTU" : "W"}</i></span>
          <input data-ci="${i}" data-cc="h" data-num="medida" inputmode="decimal" value="${v(c.h)}" aria-label="Horas ligado na falta">
          <input data-ci="${i}" data-cc="uso" data-num="medida" inputmode="decimal" value="${v(c.uso)}" aria-label="% do tempo puxando energia">
          <input data-ci="${i}" data-cc="fase" data-num="dinheiro" inputmode="numeric" value="${v(n(c.fase) || 1)}" aria-label="Etapa (ordem de uso: 1 liga junto; 2 depois da 1)" title="1 = liga junto com as outras da etapa 1; 2 = só depois da etapa 1">
          <button type="button" class="btn ghost sm" data-cdel="${i}" aria-label="Tirar aparelho">✕</button></div>`).join("")}
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:6px 0 2px"><select id="prCargaAdd" aria-label="Adicionar aparelho"><option value="">+ Adicionar aparelho…</option><optgroup label="Residencial e geral">${APARELHOS.map((a, j) => `<option value="a${j}">${esc(a.nome)}${a.btu ? " (BTU)" : ` · ${num(a.w)} W`}</option>`).join("")}</optgroup><optgroup label="Leiteria">${LEITERIA.map((a, j) => `<option value="l${j}">${esc(a.nome)}${a.var ? ` · ${a.var.map(x => x[0]).join(" / ")}` : ` · ${num(a.w)} W`}</option>`).join("")}</optgroup><optgroup label="Personalizado"><option value="m">Motor em CV (você digita os cavalos)</option></optgroup></select>
          ${d.cargas.length ? `<span class="muted" style="font-size:12px">Horas = tempo ligado durante a falta de energia.</span>` : ""}</div>
        <div id="prCargasRes" class="pr-carga-res"></div>
        ${d.cargas.length ? PREMISSAS_ARRANQUE : ""}`;
      $$("[data-ci]", box).forEach(el => el.oninput = () => {
        const c = d.cargas[Number(el.dataset.ci)], k = el.dataset.cc;
        c[k] = k === "nome" ? el.value : lerNum(el);
        if (k === "partida" && (c.metodo || "direta") === "direta") c.pdir = c.partida;
        sujo = true; resumoCargas(); atualizar();
      });
      $$('[data-cc="w"]', box).forEach(el => { const c = d.cargas[Number(el.dataset.ci)] || {}, a = catDe(c); if (!a) return;
        el.onchange = () => { if (String(c.nome || "").startsWith(`${a.nome} (`)) c.nome = nomeVar(a, n(c.w)); desenharCargas(); };
      });
      $$("[data-cvar]", box).forEach(el => el.onchange = () => {
        const c = d.cargas[Number(el.dataset.cvar)], a = catDe(c), w = n(el.value); if (!a || !w) return;
        // Troca o nome só se ele ainda é o automático (não apaga o que o usuário escreveu).
        if (!c.nome || c.nome === a.nome || c.nome === nomeVar(a, n(c.w))) c.nome = nomeVar(a, w);
        c.w = w; sujo = true; desenharCargas(); atualizar();
      });
      $$("[data-cvi]", box).forEach(el => el.onchange = () => {
        const c = d.cargas[Number(el.dataset.cvi)], cv = N.valor(el.value, "medida"); if (!c || !cv) return;
        if (!c.nome || /^Motor /.test(c.nome)) c.nome = `Motor ${numx(cv)} CV`;
        c.cv = cv; c.w = Math.round(cv * W_POR_CV); sujo = true; desenharCargas(); atualizar();
      });
      $$("[data-cmet]", box).forEach(el => el.onchange = () => {
        const c = d.cargas[Number(el.dataset.cmet)]; if (!c) return;
        if ((c.metodo || "direta") === "direta") c.pdir = n(c.partida);
        c.metodo = el.value; c.partida = el.value === "direta" ? (n(c.pdir) || 6) : IPIN[el.value];
        sujo = true; desenharCargas(); atualizar();
      });
      $$("[data-cdel]", box).forEach(b => b.onclick = () => { d.cargas.splice(Number(b.dataset.cdel), 1); sujo = true; desenharCargas(); atualizar(); });
      $("#prCargaAdd", box).onchange = e => {
        const v = String(e.target.value || ""), a = v === "m" ? MOTOR_CV : v[0] === "l" ? LEITERIA[Number(v.slice(1))] : APARELHOS[Number(v.slice(1))]; if (!a) return;
        d.cargas.push({ nome: v === "m" ? "Motor 1 CV" : nomeVar(a, a.w), cat: v[0] === "l" ? v : "", ...(v === "m" ? { cv: 1 } : {}), qtd: 1, w: a.w || 0, btu: a.btu || "", fbtu: a.fbtu || "", h: a.h, uso: a.uso, partida: a.partida, pdir: a.partida, fase: a.fase || 1 });
        sujo = true; desenharCargas(); atualizar();
        const q = $$('[data-cc="qtd"]', box); if (q.length) q[q.length - 1].select();
      };
      resumoCargas();
    };
    desenharCargas();
    desenharInversor();

    // Preço pela planilha de obra solar: equipamentos = kit; baterias = custo delas; o resto do preço sugerido
    // (implantação, projeto, logística, demais itens e a margem P3) vai em "Projeto e implantação".
    const bc = $("#prCustos", main);
    if (bc) bc.onclick = () => {
      const os = obraSolar(d, p.tipo);
      if (!os) return toast("Abra a tela Obras uma vez e tente de novo.", "bad");
      if (!n(os.obra.kwp)) return toast("Preencha os módulos para ter a potência (kWp).", "bad");
      d.valor_equip = r2(n(d.c_kit));
      if (p.tipo === "bateria") d.valor_bateria = r2(n(d.c_bateria));
      d.valor_impl = r2(Math.max(0, os.sugerido - d.valor_equip - (p.tipo === "bateria" ? d.valor_bateria : 0)));
      for (const k of ["valor_equip", "valor_impl", "valor_bateria"]) { const el = $(`[data-k="${k}"]`, main); if (el) el.value = N.campo(d[k]); }
      sujo = true; atualizar(); toast(`Preço pela planilha: ${brl(os.sugerido)}.`, "ok");
    };
    // Telhado × solo: usa a geração da cidade (se já buscou) ou o padrão da planilha da P3.
    const ajustarGeracao = () => {
      const k = d.instalacao === "solo" ? "solo" : "telhado", outra = k === "solo" ? "telhado" : "solo";
      const daCidade = n(d["ger_" + k]);
      if (daCidade) d.fator_kwh_kwp = daCidade;
      else if (!n(d.fator_kwh_kwp) || [105, GER_PADRAO[outra]].includes(n(d.fator_kwh_kwp))) d.fator_kwh_kwp = GER_PADRAO[k];
      const el = $('[data-k="fator_kwh_kwp"]', main); if (el) el.value = N.campo(d.fator_kwh_kwp);
      atualizar();
    };
    // Grupo A × B: mostra só os campos do grupo escolhido.
    const mostrarGrupo = () => { $$("[data-g], [data-gb]", main).forEach(l => { l.style.display = (l.dataset.g || l.dataset.gb) === (d.grupo || "B") ? "" : "none"; }); };
    const poe = (k, v) => { const el = $(`[data-k="${k}"]`, main); if (el) el.value = typeof v === "number" ? N.campo(v) : (v ?? ""); };
    // Fatura da Copel: consumo médio do histórico (12 meses), tarifa real sem a iluminação pública e tipo de ligação.
    // "Só o custo do kWh" usa a tarifa e a iluminação, e deixa o consumo livre para projetar outro tamanho.
    const aplicarFatura = () => {
      const f = d.fat; if (!f) return;
      if (d.eco_v2) { d.tarifa_kwh = r2(f.tarifa * 1000) / 1000; d.ilum_publica = f.ilum; poe("tarifa_kwh", d.tarifa_kwh); poe("ilum_publica", d.ilum_publica); }
      if (!d.eco_v2 || d.fatura_uso !== "tarifa") {
        d.consumo_kwh = f.consumo; poe("consumo_kwh", f.consumo);
        if (f.fase) { d.fase = f.fase; poe("fase", f.fase); }
        if (!d.eco_v2) { d.conta_atual = r2(f.consumo * f.tarifa + f.ilum); poe("conta_atual", d.conta_atual); }
      }
    };
    const fat = $("#prFatura", main);
    if (fat) fat.onchange = async e => {
      const arq = e.target.files[0]; e.target.value = ""; if (!arq) return;
      const msg = $("#prFaturaMsg", main); msg.textContent = "Lendo a fatura…";
      try {
        const r = await api("ler-pdf", { method: "POST", raw: true, body: arq, headers: { "X-Nome": encodeURIComponent(arq.name || "fatura.pdf"), "X-So-Ler": "1" } });
        if (!r.ok) throw new Error(r.erro || "Não consegui ler a fatura.");
        const f = r.campos || {};
        const hist = (f.historico || []).map(h => n(h.kwh)).filter(x => x > 0);
        const consumo = hist.length >= 3 ? Math.round(hist.reduce((a, b) => a + b, 0) / hist.length) : n(f.consumoKwh);
        if (!consumo) throw new Error("A fatura não trouxe o consumo em kWh.");
        const ilum = n(f.iluminacaoPublica);
        const tarifa = n(f.consumoKwh) ? Math.max(0, (n(f.semUsina) || n(f.total)) - ilum) / n(f.consumoKwh) : 0;
        d.fat = { consumo, tarifa, ilum, fase: { monofasico: "mono", bifasico: "bi", trifasico: "tri" }[f.fase] || "" };
        if (!d.cliente && f.titular) { d.cliente = f.titular; poe("cliente", d.cliente); }
        if ((!d.cidade || d.cidade === "Londrina") && f.cidade) { d.cidade = f.cidade; poe("cidade", d.cidade); }
        d.fatura_info = `Fatura ${f.referencia || ""}${f.uc || f.ucConces ? ` · UC ${f.uc || f.ucConces}` : ""}: consumo médio ${num(consumo)} kWh${hist.length >= 3 ? ` (${hist.length} meses)` : ""} · tarifa R$ ${num(tarifa, 3)}/kWh com impostos${ilum ? ` · iluminação ${brl(ilum)}` : ""}.`;
        aplicarFatura();
        msg.textContent = d.fatura_info; sujo = true; atualizar(); toast("Fatura lida. Confira os números.", "ok");
      } catch (err) { msg.textContent = err.message; toast(err.message, "bad"); }
    };
    // Tarifas da ANEEL pela distribuidora e subgrupo.
    let distribuidoras = null;
    const dl = $("#prDistrib", main), di = $('[data-k="distribuidora"]', main);
    if (di) di.addEventListener("focus", async () => {
      if (distribuidoras) return;
      try { distribuidoras = (await api("tarifas-aneel", { method: "POST", body: {} })).distribuidoras || []; dl.innerHTML = distribuidoras.map(x => `<option value="${esc(x)}">`).join(""); } catch (_) { distribuidoras = []; }
    });
    const bA = $("#prAneel", main);
    if (bA) bA.onclick = async () => {
      const msg = $("#prAneelMsg", main), sub = d.grupo === "A" ? (d.subgrupo_a || "A4") : (d.subgrupo || "B1");
      if (!d.distribuidora) return toast("Escolha a distribuidora.", "bad");
      bA.disabled = true; msg.textContent = "Buscando na ANEEL…";
      try {
        const r = await api("tarifas-aneel", { method: "POST", body: { agente: d.distribuidora, subgrupo: sub, modalidade: d.grupo === "A" ? d.modalidade : "Convencional" } });
        const P = r.postos || {}, f3 = v => num(v, 4);
        const partes = Object.entries(P).map(([k, x]) => `${{ unico: "", foraPonta: "fora de ponta: ", ponta: "ponta: ", intermediario: "intermediário: " }[k] || ""}TE ${f3(x.te)} + TUSD ${f3(x.tusd)}${x.fioB != null ? ` (Fio B ${f3(x.fioB)})` : ""}`);
        r.info = `${r.agente} ${r.subgrupo}${d.grupo === "A" ? " " + r.modalidade : ""} · vigente desde ${fmt.data(r.vigencia.inicio)} · R$/kWh sem impostos: ${partes.join(" · ")}${r.demanda ? ` · demanda R$ ${num(r.demanda, 2)}/kW` : ""}.`;
        d.aneel = r; msg.textContent = r.info; sujo = true; atualizar(); toast("Tarifas da ANEEL carregadas.", "ok");
      } catch (err) { msg.textContent = err.message; toast(err.message, "bad"); }
      finally { bA.disabled = false; }
    };
    // Proposta antiga: passa a usar o cálculo da Lei 14.300 (a tarifa vem da conta que já estava nela).
    const up = $("#prEcoV2", main);
    if (up) up.onclick = async () => {
      d.eco_v2 = true; if (!d.ano_inicio) d.ano_inicio = new Date().getFullYear();
      if (d.tarifa_kwh === "" && n(d.consumo_kwh)) d.tarifa_kwh = r2(n(d.conta_atual) / n(d.consumo_kwh) * 1000) / 1000;
      try { if (p.id) { await salvar(); editor(main, p.id); } else editor(main, "nova", p.tipo); } catch (err) { toast(err.message, "bad"); }
    };
    mostrarGrupo();
    mostrarModo();
    // Unidades consumidoras extras: nome, grupo, consumo, ligação, tarifa e Fio B (vazio = da principal), iluminação e rateio.
    const desenharUcs = () => {
      const box = $("#prUcs", main); if (!box) return;
      d.ucs = Array.isArray(d.ucs) ? d.ucs : [];
      const inp = (i, k, ph) => `<input data-u="${i}" data-uc="${k}" ${k === "nome" ? "" : `inputmode="decimal" data-num="${/^(tar|fio|demanda|rateio)/.test(k) ? "medida" : "dinheiro"}"`} value="${esc(k === "nome" ? d.ucs[i][k] : N.campo(d.ucs[i][k]))}" placeholder="${esc(ph)}" aria-label="${esc(ph)}">`;
      box.innerHTML = d.ucs.map((u, i) => `<div class="pr-bloco" style="padding:8px 10px;margin-bottom:6px"><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:6px">
          ${inp(i, "nome", "Nome da UC")}<select data-u="${i}" data-uc="grupo" aria-label="Grupo">${opts([["B", "Grupo B"], ["A", "Grupo A"]], u.grupo || "B")}</select>
          ${(u.grupo || "B") === "A" ? inp(i, "consumo_fp", "Consumo fora de ponta (kWh)") + inp(i, "consumo_p", "Consumo ponta (kWh)") + inp(i, "demanda_kw", "Demanda (kW)") + inp(i, "tar_fp", "Tarifa fp (vazio = principal)") + inp(i, "tar_p", "Tarifa p (vazio = principal)")
            : inp(i, "consumo", "Consumo (kWh/mês)") + `<select data-u="${i}" data-uc="fase" aria-label="Ligação">${opts([["mono", "Monofásica"], ["bi", "Bifásica"], ["tri", "Trifásica"]], u.fase || "bi")}</select>` + inp(i, "tarifa", "Tarifa (vazio = principal)") + inp(i, "fio", "Fio B (vazio = principal)")}
          ${inp(i, "ilum", "Iluminação (R$)")}${inp(i, "rateio_pct", "Rateio % (vazio = proporcional)")}
        </div><p style="margin:4px 0 0"><button type="button" class="btn ghost sm danger" data-utira="${i}">Tirar</button></p></div>`).join("") + `<button type="button" class="btn sm" id="prUcMais">+ Unidade consumidora</button>`;
      $$("[data-uc]", box).forEach(el => { el.oninput = el.onchange = () => {
        const u = d.ucs[Number(el.dataset.u)], k = el.dataset.uc;
        u[k] = ["nome", "grupo", "fase"].includes(k) ? el.value : (el.value.trim() === "" ? "" : lerNum(el));
        sujo = true; atualizar(); if (k === "grupo") desenharUcs();
      }; });
      $$("[data-utira]", box).forEach(b => b.onclick = () => { d.ucs.splice(Number(b.dataset.utira), 1); sujo = true; desenharUcs(); atualizar(); });
      $("#prUcMais", box).onclick = () => { d.ucs.push({ nome: "", grupo: "B", consumo: "", fase: "bi", tarifa: "", fio: "", ilum: "", rateio_pct: "" }); desenharUcs(); };
    };
    desenharUcs();
    const g = $("#prGeracao", main);
    if (g) g.onclick = async () => {
      if (!d.cidade) return toast("Preencha a cidade.", "bad");
      g.disabled = true; g.textContent = "Buscando…";
      try {
        const r = await api(`geracao-local?local=${encodeURIComponent(d.cidade)}&perdas=14`);
        d.ger_telhado = Math.round((r.telhado ? r.telhado.anual : r.anual * 1300 / 1450) / 12 * 10) / 10;
        d.ger_solo = Math.round((r.solo ? r.solo.anual : r.anual) / 12 * 10) / 10;
        d.fator_kwh_kwp = d.instalacao === "solo" ? d.ger_solo : d.ger_telhado;
        poe("fator_kwh_kwp", d.fator_kwh_kwp);
        toast(`${r.local}: telhado ${num(d.ger_telhado, 1)} e solo ${num(d.ger_solo, 1)} kWh por kWp ao mês. Usando ${d.instalacao === "solo" ? "solo" : "telhado"}.`, "ok"); sujo = true; atualizar();
      } catch (e) { toast(e.message, "bad"); }
      finally { g.disabled = false; g.textContent = "Pela cidade"; }
    };

    // Proposta nova que ganhou endereço: entra no lugar de "nova" no histórico (Voltar vai para a lista).
    const irPara = novo => location.replace(window.P3.rota("propostas", novo));
    const salvar = async () => {
      window.P3_OBRAS.conferirNumeros(main);
      const c = calc(p);
      const corpo = { tipo: p.tipo, cliente: d.cliente || null, cidade: d.cidade || null, vendedor: (VENDEDORES[d.vendedor] || {}).nome || null, status: $("#prStatus", main).value, valor_total: c.investimento, dados: d };
      sujo = false; gravando = true; // o que for digitado enquanto grava volta a contar como não salvo
      try { return p.id ? await api(`propostas/${encodeURIComponent(p.id)}`, { method: "PUT", body: corpo }) : await criarNumerado("propostas", "P3", corpo); }
      catch (e) { sujo = true; throw e; } finally { gravando = false; }
    };
    $("#prSalvar", main).onclick = async e => {
      const b = e.currentTarget; b.disabled = true;
      try { const r = await salvar(); toast("Proposta salva.", "ok"); if (!ainda()) return; if (sujo) { p.id = r.id; p.numero = r.numero; } else if (!p.id) irPara(r.id); else editor(main, p.id); }
      catch (err) { toast(err.message, "bad"); } finally { b.disabled = false; }
    };
    $("#prStatus", main).onchange = () => { sujo = true; };
    const bP = $("#prProjecao", main);
    if (bP) bP.onclick = async () => {
      bP.disabled = true;
      try {
        const pj = await api(`projecoes/${encodeURIComponent(d.projecao_id)}`).catch(() => null);
        if (!pj) throw new Error("A projeção desta proposta não existe mais. Os números guardados continuam valendo.");
        const PJ = window.P3_PROJECAO, r = PJ.projetar(pj.contas || [], pj.params || {});
        d.projecao = AR.numerosDe(r, PJ.porAnos(pj.contas || [], pj.params || {}, 5), pj.params || {});
        await salvar(); toast("Números atualizados e proposta salva.", "ok"); if (ainda()) editor(main, p.id);
      } catch (e) { toast(e.message, "bad"); } finally { bP.disabled = false; }
    };
    $("#prWhatsBtn", main).onclick = () => mostrarWhats(p);
    $("#prPdf", main).onclick = async () => {
      try {
        if (sujo || !p.id) {
          const r = await salvar();
          if (!p.id) { p.id = r.id; p.numero = r.numero; if (ainda()) irPara(r.id); }
        }
      } catch (err) { return toast(err.message, "bad"); }
      if (!window.P3_PDF_CELULAR.ehCelular()) toast("Na janela de impressão, escolha \"Salvar como PDF\".", "ok"); imprimir(p);
    };
    const obra = $("#prObra", main);
    if (obra) obra.onclick = async () => {
      const c = calc(p);
      const tipoObra = p.tipo === "manutencao" ? "Manutenção" : p.tipo === "analisador" ? "Outros" : p.tipo === "ev" ? (d.corrente === "DC" ? "Eletroposto DC" : "Carregador EV comercial") : c.kwp >= 75 ? "Usina solar" : "Sistema solar residencial";
      if (!await confirmar("Virar obra", `Cria a obra "${esc(d.cliente || p.numero)}" (${esc(tipoObra)}) com venda de ${brl(c.investimento)} na tela Obras. Continuar?`, "Criar obra")) return;
      obra.disabled = true;
      try {
        // Primeiro grava o que está na tela: a obra nasce com os mesmos números da proposta.
        if (sujo) await salvar();
        const atual = await api(`propostas/${encodeURIComponent(p.id)}`);
        if (atual.obra_id) { toast("Esta proposta já virou obra.", "ok"); return window.P3.go(window.P3.rota("obras", atual.obra_id)); }
        // Obra criada antes que ficou sem a ligação (a internet caiu no meio): liga em vez de criar outra.
        const ligadas = new Set((await leve("propostas", "id,obra_id")).map(x => x.obra_id).filter(Boolean));
        const solta = p.numero && (await api("obras")).find(x => x.origem === "proposta" && !ligadas.has(x.id) && String(x.obs || "").includes(`Gerada da proposta ${p.numero}.`));
        if (solta && await confirmar("Já existe uma obra", `A obra <b>${esc(solta.nome)}</b> já foi criada a partir desta proposta. Ligar as duas?`, "Ligar")) {
          await api(`propostas/${encodeURIComponent(p.id)}`, { method: "PUT", body: { obra_id: solta.id } });
          toast("Proposta ligada à obra.", "ok"); return window.P3.go(window.P3.rota("obras", solta.id));
        }
        if (solta) return; // sem ligar, não cria uma segunda obra da mesma proposta
        const corpo = { nome: d.cliente || p.numero, contratante: p.tipo === "ev" ? "terceiro" : "p3", tipo: tipoObra, cidade: d.cidade, vendedor: (VENDEDORES[d.vendedor] || {}).nome, status: "andamento", modo: "simples", venda: c.investimento, kwp: p.tipo === "ev" || p.tipo === "analisador" ? null : c.kwp, custo: p.tipo === "manutencao" || p.tipo === "analisador" ? c.custoTotal || null : null, carregadores_dc: p.tipo === "ev" && d.corrente === "DC" ? c.qtd : null, carregadores_ac: p.tipo === "ev" && d.corrente === "AC" ? c.qtd : null, potencia_kw: p.tipo === "ev" ? n(d.potencia_kw) * c.qtd : null, data_inicio: hoje(), origem: "proposta", obs: `Gerada da proposta ${p.numero}.` };
        // Solar: a obra já nasce com o orçamento detalhado da planilha de obra solar e o valor da proposta como contratado.
        const os = (p.tipo === "solar" || p.tipo === "bateria") && !soBateria(p) && obraSolar(d, p.tipo);
        if (os) Object.assign(corpo, { modo: "detalhado", itens: os.obra.itens.filter(i => n(i.qtd) * n(i.unit)), solar: os.obra.solar, valor_contratado: c.investimento, custo: os.c.custo || null });
        const o = await api("obras", { method: "POST", body: corpo });
        await api(`propostas/${encodeURIComponent(p.id)}`, { method: "PUT", body: { obra_id: o.id } });
        toast("Obra criada.", "ok"); if (ainda()) window.P3.go(window.P3.rota("obras", o.id));
      } catch (e) { toast(e.message, "bad"); } finally { obra.disabled = false; }
    };
    const copia = $("#prCopia", main);
    if (copia) copia.onclick = async () => {
      try {
        const nome = d.cliente ? `${d.cliente} (cópia)` : "";
        window.P3_OBRAS.conferirNumeros(main);
        const r = await criarNumerado("propostas", "P3", { tipo: p.tipo, cliente: nome || null, cidade: d.cidade, vendedor: p.vendedor, status: "rascunho", valor_total: calc(p).investimento, dados: { ...d, cliente: nome, data: hoje() } });
        toast("Cópia criada.", "ok"); window.P3.go(`#/propostas/${encodeURIComponent(r.id)}`);
      } catch (e) { toast(e.message, "bad"); }
    };
    const exc = $("#prExcluir", main);
    if (exc) exc.onclick = async () => {
      if (!await confirmar("Excluir proposta", `Excluir a proposta ${esc(p.numero || "")}${d.cliente ? ` de ${esc(d.cliente)}` : ""}?`, "Excluir")) return;
      try { await api(`propostas/${encodeURIComponent(p.id)}`, { method: "DELETE" }); sujo = false; toast("Proposta excluída.", "ok"); window.P3.go("#/propostas"); }
      catch (e) { toast(e.message, "bad"); }
    };
    aoRedimensionar(ajustarZoom);
    atualizar();
    // Opções de outras propostas: carrega ao abrir e quando a lista de números muda.
    const opcoes = async () => {
      try { const faltam = await carregarOpcoes(p); if (faltam.length) toast(`Não achei como opção: ${faltam.join(", ")} (precisa ser proposta solar ou solar com bateria).`, "bad"); }
      catch (e) { toast(e.message, "bad"); }
      if (ainda()) atualizar();
    };
    const campoOpcoes = $('[data-k="opcoes_de"]', main);
    if (campoOpcoes) campoOpcoes.addEventListener("change", opcoes);
    if (numerosOpcoes(d).length) opcoes();
  }

  // Ajuste da prévia ao tamanho da janela: vale só para o editor aberto (não acumula um a cada proposta).
  let ajuste = null;
  const aoRedimensionar = fn => { if (ajuste) window.removeEventListener("resize", ajuste); ajuste = fn; window.addEventListener("resize", fn); };
  // Peças do visual da P3 usadas também pelos relatórios técnicos (views-laudos.js).
  const imprimirHtml = (html, titulo) => { const cel = window.P3_PDF_CELULAR, { toast } = window.P3; if (cel.ehCelular()) return cel.baixar(html, titulo, t => toast(t, "ok")).catch(e => toast(e.message || "Não consegui montar o PDF.", "bad")); const f = document.createElement("iframe"); f.style.cssText = "position:fixed;width:0;height:0;border:0;left:-9999px"; f.onload = async () => { try { await f.contentDocument.fonts.ready; } catch (e) { /* segue sem esperar a fonte */ } const t = document.title; document.title = titulo; f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => { document.title = t; f.remove(); }, 60000); }; f.srcdoc = html; document.body.appendChild(f); };
  window.P3_PROPOSTA = { montar, calcSolar, calcEv, calc, dadosDe, textoWhats, vencida, leve, criarNumerado, visual: { aoRedimensionar, CSS, LOGO, topo, pe, capa, contato, empresa, imagem, imprimirHtml, VENDEDORES, CNPJ, dataLonga, mesAno, numx, num, linhas, hoje } };
  window.P3.register("propostas", { render });
})();

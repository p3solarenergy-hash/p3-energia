// Controle dos relatórios enviados: quem recebe o de qual mês e se já foi. Cada cliente/dono diz no cadastro de qual mês
// é o relatório que vai (rel_atraso): o padrão é o mês anterior; há cliente que recebe o de 2 meses atrás.
// Não tem tela própria: aparece no Fechamento, em Envios e pagamentos, nos Relatórios, nas Tarefas, nas fichas de cliente e dono e no Painel.
(function () {
  "use strict";
  const { api, db, M } = window.P3;
  const F = window.P3_FECHAR, dados = F.dados;
  const mesHoje = () => window.P3.hoje().slice(0, 7);
  const atraso = p => p.rel_atraso == null || p.rel_atraso === "" ? 1 : Number(p.rel_atraso);
  const campo = tipo => tipo === "cliente" ? "cliente_id" : "dono_id";

  // Quem recebe relatório todo mês (atraso negativo no cadastro = não recebe).
  function pessoas() {
    const D = db();
    return [...D.clientes.map(c => ({ tipo: "cliente", id: c.id, nome: c.nome, atraso: atraso(c) })),
      ...D.donos.filter(d => D.usinas.some(u => u.dono_id === d.id)).map(d => ({ tipo: "dono", id: d.id, nome: d.nome, atraso: atraso(d) }))].filter(p => p.atraso >= 0);
  }
  const enviosDe = (tipo, id) => dados.envios.filter(e => e.tipo === tipo && e[campo(tipo)] === id);
  const enviado = (tipo, id, ref) => enviosDe(tipo, id).find(e => e.referencia === ref) || null;
  const noPortal = (tipo, id, ref) => dados.pubs.some(x => x.tipo === tipo && x[campo(tipo)] === id && x.de <= ref && x.ate >= ref);

  // Cada pessoa com o mês do relatório devido no mês de envio.
  const linhas = mesEnvio => pessoas().map(p => { const ref = M.addMonths(mesEnvio, -p.atraso); return { ...p, ref, enviado: enviado(p.tipo, p.id, ref) }; });

  // Todos, com a situação do relatório de um mês de referência.
  const doMes = ref => pessoas().map(p => ({ ...p, ref, enviado: enviado(p.tipo, p.id, ref) }));

  // Para a tela de Relatórios: o que vale para esta pessoa no mês corrente.
  const situacao = (tipo, id, mesEnvio) => dados.carregado ? linhas(mesEnvio || mesHoje()).find(l => l.tipo === tipo && l.id === id) || null : null;

  // Olha a base na hora: a ponte do WhatsApp ou outra pessoa pode ter marcado o mesmo envio antes.
  const naBase = async (tipo, id, ref) => (await api("envios")).filter(e => e.tipo === tipo && e[campo(tipo)] === id && e.referencia === ref);
  async function marcar(tipo, id, ref, mesEnvio) {
    if (!(await naBase(tipo, id, ref)).length)
      await api("envios", { method: "POST", body: { tipo, [campo(tipo)]: id, referencia: ref, mes_envio: mesEnvio || mesHoje(), enviado_em: window.P3.hoje() } });
    await F.carregar();
  }
  // Tira todas as marcas daquele relatório: há envios antigos gravados duas vezes, e sobrando um ele continuaria "enviado".
  async function desfazer(tipo, id, ref) {
    for (const e of await naBase(tipo, id, ref)) await api(`envios/${encodeURIComponent(e.id)}`, { method: "DELETE" });
    await F.carregar();
  }

  window.P3_ENVIOS = { carregar: forcar => forcar ? F.carregar() : F.garantir(), situacao, marcar, desfazer, linhas, doMes, noPortal };
  window.P3.envios = { marcar };
  // O checklist antigo mora agora em Envios e pagamentos.
  window.P3.desviar("envios", () => "#/linha");
})();

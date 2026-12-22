/*
  No lugar de um servidor: as telas continuam chamando fetch("/api/..."), e aqui cada rota é atendida
  no navegador, direto no Supabase. Sem sessão válida, responde 401 e a tela manda para o login.
*/
(function () {
  "use strict";
  const { Base } = window.P3_BASE;
  const { Servico } = window.P3_SERVICO;
  const sb = window.supabase.createClient(window.P3_CONFIG.url, window.P3_CONFIG.chave);
  window.P3_SB = sb; // a tela de Engenharia usa o mesmo login
  const base = new Base(sb), servico = new Servico(base);
  const R = window.P3_RELATORIOS, F = window.P3_FINANCEIRO, C = window.P3_CONFERENCIA;
  const CRUD = new Set(["donos", "clientes", "usinas", "ucs", "vinculos", "faturas", "usina_mes", "projecoes", "custos", "custos_fixos", "obras", "nf_regras", "notas_fiscais", "propostas", "tarefas", "agendas_google", "agenda_eventos", "laudos", "p3_contas", "creditos_lotes", "creditos_mov", "envios", "fechamento_marcas", "envios_vistos"]);
  const COPIAS = "copias", BUCKET = "p3", MANTER_COPIAS = 30, SEIS_HORAS = 6 * 3600 * 1000;
  const r2 = window.P3_MOTOR.r2;
  const num = v => window.P3_NUM.valor(v);
  const hoje = () => new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
  // Tempo real: avisa a tela quando outra pessoa (ou a ponte do WhatsApp) muda uma tabela.
  // aoEstado recebe "ligado" ou "caido"; a função devolvida desliga o canal.
  window.P3_AO_VIVO = {
    assinar(tabelas, aoMudar, aoEstado) {
      const canal = sb.channel("p3-ao-vivo-" + Math.random().toString(36).slice(2, 8));
      for (const tabela of tabelas) {
        canal.on("postgres_changes", { event: "*", schema: "public", table: tabela }, ev => aoMudar(tabela, ev));
      }
      canal.subscribe(st => {
        if (!aoEstado) return;
        if (st === "SUBSCRIBED") aoEstado("ligado");
        else if (st === "CHANNEL_ERROR" || st === "TIMED_OUT" || st === "CLOSED") aoEstado("caido");
      });
      return () => { sb.removeChannel(canal); };
    }
  };
  const prontos = new Map(); // relatórios prontos para imprimir: nome → HTML

  // A gestão é só da P3. Dono e cliente vão para o portal; sem perfil, volta ao login.
  // (As regras do banco já bloqueiam os dados; isto só leva cada um para a tela certa.)
  sb.rpc("meu_perfil").then(r => {
    // Falha de rede não é falta de acesso: fica na tela, e a carga da base mostra o erro com "tentar de novo".
    if (r.error) { console.error("Perfil:", r.error.message); return; }
    const p = (r.data && r.data[0]) || null;
    if (p) base.definirUsuario(p.nome || p.email);
    if (!p) location.replace("login.html"); else if (p.papel !== "admin") location.replace("portal.html");
  });

  // Tarefas vão sozinhas para o Google (evento na Agenda ou item no Google Tarefas) quando a ponte está ligada.
  // Roda depois de salvar, sem segurar a tela; se falhar, a tarefa fica salva e o erro aparece nela.
  let ponteGoogle = null;
  const ponteLigada = async () => {
    if (ponteGoogle === null) { const r = await sb.from("google_ponte").select("id").eq("id", "principal").maybeSingle(); ponteGoogle = !!(r.data); }
    return ponteGoogle;
  };
  window.P3_PONTE_MUDOU = () => { ponteGoogle = null; };
  const enviarGoogle = async corpo => {
    const r = await sb.functions.invoke("google-gravar", { body: corpo });
    if (r.error) { let msg = r.error.message; try { msg = (await r.error.context.json()).erro || msg; } catch (_) { } throw new Error(msg); }
    return r.data;
  };
  async function googleTarefa(t, antes) {
    try {
      if (!await ponteLigada()) return;
      const marcar = campos => sb.from("tarefas").update(campos).eq("id", (t || antes).id);
      // Excluída na P3: some do Google também.
      if (!t) { await enviarGoogle({ acao: "excluir", tipo: antes.google_tipo || "tarefa", id: antes.google_id }); return; }
      const tipo = t.tipo === "evento" ? "evento" : "tarefa";
      let gid = antes && antes.google_tipo === tipo ? antes.google_id : null;
      // Mudou de tarefa para evento (ou o contrário): apaga o item antigo do outro lado.
      if (antes && antes.google_id && antes.google_tipo && antes.google_tipo !== tipo) await enviarGoogle({ acao: "excluir", tipo: antes.google_tipo, id: antes.google_id });
      if (tipo === "evento" && !t.prazo) { await marcar({ google_erro: "Evento precisa de data para ir à Agenda." }); return; }
      const descricao = [t.descricao, t.responsavel && `Responsável: ${t.responsavel}`, t.categoria && `Categoria: ${t.categoria}`, "Plataforma P3 Energy"].filter(Boolean).join("\n");
      const r = await enviarGoogle({ acao: "gravar", tipo, id: gid, titulo: t.titulo, descricao, data: t.prazo, hora: t.hora, duracao: t.duracao, concluida: t.status === "concluida" });
      await marcar({ google_id: r.id || gid, google_tipo: tipo, google_erro: null });
    } catch (e) {
      if (t) await sb.from("tarefas").update({ google_erro: String(e.message || e).slice(0, 300) }).eq("id", t.id);
      if (window.P3) window.P3.toast(`Salvo na P3, mas não foi para o Google: ${e.message}`, "bad");
    }
  }
  window.P3_GOOGLE = { enviar: enviarGoogle, tarefa: googleTarefa };

  // Pipeline: relatório/proposta → tarefa ou evento → executado → cobrança. Ao concluir uma tarefa com valor a
  // cobrar, nasce a conta a receber no Financeiro P3 (uma só: reabrir e concluir de novo não duplica).
  async function cobrarTarefa(t) {
    if (!t || t.status !== "concluida" || !(Number(t.cobrar_valor) > 0) || t.cobranca_id) return;
    const d = new Date(Date.now() - 3 * 3600 * 1000); d.setUTCDate(d.getUTCDate() + (t.cobrar_dias == null ? 7 : Number(t.cobrar_dias) || 0));
    let origem = "";
    if (t.origem_tipo === "obra" && t.origem_id) { const o = await base.get("obras", t.origem_id).catch(() => null); if (o) origem = `Obra ${o.nome}`; }
    else if (t.origem_tipo && t.origem_id) { const o = await base.get(t.origem_tipo === "laudo" ? "laudos" : "propostas", t.origem_id).catch(() => null); if (o) origem = `${t.origem_tipo === "laudo" ? "Relatório técnico" : "Proposta"} ${o.numero || ""}`.trim(); }
    const conta = await base.insert("p3_contas", {
      tipo: "receber", descricao: `Cobrança: ${t.titulo}`, categoria: t.origem_tipo === "proposta" ? "Obras" : "Serviços",
      contraparte: t.cliente || null, por_conta: "p3", valor: t.cobrar_valor, vencimento: d.toISOString().slice(0, 10), status: "aberto",
      documento: origem || null, tarefa_id: t.id, obs: `Gerada ao concluir a tarefa "${t.titulo}"${origem ? ` (${origem})` : ""}.`
    }, `Cobrança gerada pela tarefa concluída: ${t.titulo}`);
    await sb.from("tarefas").update({ cobranca_id: conta.id }).eq("id", t.id);
    if (window.P3) window.P3.toast(`Cobrança de ${Number(t.cobrar_valor).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} criada no Financeiro P3.`, "ok");
  }

  async function garantirUcGeradora(u) {
    if (!u.uc_geradora && !u.uc_geradora_conces) return;
    const uc = await base.findUc(u.uc_geradora, u.uc_geradora_conces);
    if (!uc) await base.insert("ucs", { numero: u.uc_geradora || null, numero_conces: u.uc_geradora_conces || null, usina_geradora_id: u.id, descricao: `Geradora · ${u.nome}`, ativa: 1 }, `UC geradora da ${u.nome}`);
    else if (uc.usina_geradora_id !== u.id && !uc.cliente_id) await base.update("ucs", uc.id, { usina_geradora_id: u.id });
  }

  const htmlDe = async (tipo, q) => tipo === "projecao" ? R.projecao(await base.get("projecoes", q.id)) : R.render(await base.snapshot(), tipo, q);
  const nomeDe = async (tipo, q) => {
    if (tipo !== "projecao") return R.nomeArquivo(await base.snapshot(), tipo, q);
    const pj = (await base.get("projecoes", q.id)) || {};
    return `Projecao - ${String(pj.cliente || pj.nome || "").replace(/[\\/:*?"<>|]+/g, " ").trim()}.pdf`;
  };

  async function fazerCopia(motivo) {
    const stamp = new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);
    const nome = `p3-${stamp}-${motivo}.json`;
    const blob = new Blob([JSON.stringify(await base.exportar())], { type: "application/json" });
    const r = await sb.storage.from(BUCKET).upload(`${COPIAS}/${nome}`, blob, { contentType: "application/json" });
    if (r.error) throw new Error(`Não consegui guardar a cópia: ${r.error.message}`);
    return nome;
  }
  const listarCopias = async () => {
    const r = await sb.storage.from(BUCKET).list(COPIAS, { limit: 1000, sortBy: { column: "name", order: "desc" } });
    if (r.error) throw new Error(r.error.message);
    return r.data.filter(x => x.name.endsWith(".json")).map(x => ({ nome: x.name, tamanho: (x.metadata && x.metadata.size) || 0, em: x.created_at }));
  };
  // Cópia automática a cada 6 horas de uso, mantendo as mais recentes (as manuais ficam).
  async function copiaAutomatica() {
    const lista = await listarCopias();
    const ultima = lista.find(x => !x.nome.endsWith("-manual.json"));
    if (ultima && Date.now() - new Date(ultima.em).getTime() < SEIS_HORAS) return;
    await fazerCopia("periodico");
    const velhas = lista.filter(x => !x.nome.endsWith("-manual.json")).slice(MANTER_COPIAS - 1).map(x => `${COPIAS}/${x.nome}`);
    if (velhas.length) await sb.storage.from(BUCKET).remove(velhas);
  }

  async function atender(m, p, q, corpo, blob, cab) {
    if (m === "GET" && p[0] === "estado") {
      const estado = await base.snapshot();
      copiaAutomatica().catch(e => console.error("Cópia automática falhou:", e.message));
      return { ...estado, hoje: hoje() };
    }
    if (m === "GET" && p[0] === "info") return { pastas: { dados: "nuvem (Supabase)", backups: "nuvem (Supabase)" }, navegadorPdf: "navegador" };
    if (m === "GET" && p[0] === "conferencia") return C.conferir(await base.snapshot(), hoje());
    if (m === "GET" && p[0] === "auditoria") return base.auditoria(q.limit);
    // Tarifas homologadas da ANEEL (TE, TUSD, Fio B) por distribuidora e subgrupo; sem "agente", a lista de distribuidoras.
    if (m === "POST" && p[0] === "tarifas-aneel") {
      const r = await sb.functions.invoke("tarifas-aneel", { body: corpo || {} });
      if (r.error) throw new Error("Não consegui falar com a ANEEL agora.");
      if (r.data.erro) throw new Error(r.data.erro);
      return r.data;
    }
    if (m === "GET" && p[0] === "geracao-local") {
      const perdas = Number(q.perdas) || 14;
      const r = await sb.functions.invoke("geracao-local", { body: { local: q.local, perdas } });
      if (r.error) throw new Error("Não consegui calcular a geração deste local agora.");
      if (r.data.erro) throw new Error(r.data.erro);
      return r.data;
    }
    if (m === "POST" && p[0] === "ler-pdf") {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      if (!bytes.length) throw new Error("Arquivo vazio.");
      return servico.ler(bytes, decodeURIComponent(cab["X-Nome"] || "fatura.pdf"), cab["X-So-Ler"] === "1");
    }
    if (m === "POST" && p[0] === "lancar") return { resultados: await servico.lancar(corpo.itens || []) };
    if (m === "POST" && p[0] === "conferir-arquivo") return servico.conferirArquivo();
    if (m === "PUT" && p[0] === "fechamento") {
      const { usina_id, competencia, ...dados } = corpo;
      if (!usina_id || !competencia) throw new Error("Informe a usina e a competência.");
      return base.upsertUsinaMes(usina_id, competencia, dados);
    }
    if (m === "POST" && p[0] === "custos" && p[1] === "gerar") {
      const novos = F.gerarDoMes(await base.all("custos_fixos"), await base.all("custos"), corpo.competencia)
        .filter(c => !Array.isArray(corpo.usina_ids) || corpo.usina_ids.includes(c.usina_id)); // sem lista, lança de todas
      for (const c of novos) await base.insert("custos", c);
      return { criados: novos.length };
    }
    if (m === "PUT" && p[0] === "config") {
      for (const [k, v] of Object.entries(corpo)) if (["usuario", "empresa"].includes(k)) { await base.setConfig(k, v); if (k === "usuario" && !base.usuarioDoLogin) base.usuario = v || "P3"; }
      await base.audit("alterar", "config", null, `Configuração: ${Object.keys(corpo).join(", ")}`, null, corpo);
      return { ok: true };
    }
    if (p[0] === "backups") {
      if (m === "GET") return listarCopias();
      if (m === "POST" && !p[1]) { const nome = await fazerCopia("manual"); await base.audit("backup", null, null, `Backup manual: ${nome}`); return { nome }; }
      if (m === "POST" && p[1] === "restaurar") {
        const r = await sb.storage.from(BUCKET).download(`${COPIAS}/${corpo.nome}`);
        if (r.error) throw new Error("Backup não encontrado.");
        const dados = JSON.parse(await r.data.text());
        const antes = await fazerCopia("antes-de-restaurar");
        await base.restaurar(dados);
        await base.audit("restaurar", null, null, `Base restaurada do backup ${corpo.nome}. A base anterior foi guardada em ${antes}.`);
        return { ok: true, anterior: antes };
      }
    }
    if (m === "POST" && p[0] === "relatorio" && p[1] === "pdf") {
      const { tipo, ...d } = corpo;
      const nome = await nomeDe(tipo, d);
      prontos.set(nome, await htmlDe(tipo, d));
      await base.audit("relatorio", null, null, `PDF gerado: ${nome}`, null, { tipo, ...d });
      return { nome, caminho: nome };
    }
    // Publica o relatório no portal do cliente/dono (substitui o mesmo período, se já publicado).
    if (m === "POST" && p[0] === "publicar") {
      const { tipo, ...d } = corpo;
      if (!["cliente", "dono"].includes(tipo)) throw new Error("Só extratos de cliente e de dono vão para o portal.");
      const db = await base.snapshot();
      const html = R.render(db, tipo, d);
      const alvo = tipo === "cliente" ? (db.clientes.find(c => c.id === d.cliente_id) || {}).nome : (db.donos.find(x => x.id === d.dono_id) || {}).nome;
      const titulo = `${tipo === "cliente" ? "Relatório de economia" : "Extrato do proprietário"} · ${d.de === d.ate ? window.P3_MOTOR.monthLong(d.de) : `${window.P3_MOTOR.monthLong(d.de)} a ${window.P3_MOTOR.monthLong(d.ate)}`}`;
      const linha = { tipo, cliente_id: tipo === "cliente" ? d.cliente_id : null, dono_id: tipo === "dono" ? d.dono_id : null, de: d.de, ate: d.ate, titulo, html, resumo: R.resumo(db, tipo, d), publicado_em: new Date().toISOString() };
      const r = await sb.from("publicacoes").upsert(linha, { onConflict: "tipo,cliente_id,dono_id,de,ate" }).select("id").single();
      if (r.error) throw new Error(`Não consegui publicar: ${r.error.message}`);
      await base.audit("publicar", "publicacoes", r.data.id, `Publicado no portal: ${titulo} · ${alvo || ""}`);
      return { id: r.data.id, titulo };
    }
    if (p[0] === "publicacoes") {
      if (m === "GET") { const r = await sb.from("publicacoes").select("id, tipo, cliente_id, dono_id, de, ate, titulo, publicado_em").order("publicado_em", { ascending: false }); if (r.error) throw r.error; return r.data; }
      if (m === "DELETE" && p[1]) { const r = await sb.from("publicacoes").delete().eq("id", p[1]); if (r.error) throw r.error; await base.audit("excluir", "publicacoes", p[1], "Relatório retirado do portal"); return { ok: true }; }
    }
    // Logins de donos e clientes: tudo passa pela função "acessos", que confere se quem pede é admin.
    if (m === "POST" && p[0] === "acessos") {
      const r = await sb.functions.invoke("acessos", { body: corpo });
      if (r.error) { let msg = r.error.message; try { msg = (await r.error.context.json()).erro || msg; } catch (_) { } throw new Error(msg); }
      return r.data;
    }
    // Comprovantes das obras (PDF e fotos): ficam no Storage privado, em obras/<id da obra>/.
    if (m === "POST" && p[0] === "anexo") {
      if (!blob || !blob.size) throw new Error("Arquivo vazio.");
      if (blob.size > 15 * 1024 * 1024) throw new Error("Arquivo grande demais (máximo de 15 MB).");
      // NFs das usinas vão para notas/<usina>/; comprovantes das obras, para obras/<obra>/.
      const usina = String(cab["X-Usina"] || "").replace(/[^\w-]/g, "");
      const obra = String(cab["X-Obra"] || "").replace(/[^\w-]/g, "");
      // Boletos e comprovantes das contas da P3 vão para financeiro/<grupo da conta>/.
      const conta = String(cab["X-Conta"] || "").replace(/[^\w-]/g, "");
      if (!obra && !usina && !conta) throw new Error("Escolha a obra.");
      const nome = decodeURIComponent(cab["X-Nome"] || "comprovante").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w.-]+/g, "_").slice(-80);
      const caminho = conta ? `financeiro/${conta}/${Date.now()}-${nome}` : usina ? `notas/${usina}/${Date.now()}-${nome}` : `obras/${obra}/${Date.now()}-${nome}`;
      const r = await sb.storage.from(BUCKET).upload(caminho, blob, { contentType: blob.type || "application/octet-stream" });
      if (r.error) throw new Error(`Não consegui guardar o arquivo: ${r.error.message}`);
      return { caminho };
    }
    if (m === "GET" && p[0] === "anexo") {
      if (!/^(obras|notas|financeiro)\/[\w-]+\/[\w.-]+$/.test(String(q.caminho || ""))) throw new Error("Arquivo inválido.");
      const r = await sb.storage.from(BUCKET).createSignedUrl(q.caminho, 600);
      if (r.error) throw new Error("Arquivo não encontrado.");
      return { url: r.data.signedUrl };
    }
    // Ponte com a plataforma da Uby: traz as obras em Projeto / Em obra e o andamento das etapas (só leitura lá).
    // Créditos na Uby: kWh compensado por mês numa UC (só leitura).
    if (m === "POST" && p[0] === "ponte-uby-creditos") {
      const r = await sb.functions.invoke("ponte-uby-creditos", { body: corpo || {} });
      if (r.error) { let msg = r.error.message; try { msg = (await r.error.context.json()).erro || msg; } catch (_) { } throw new Error(msg); }
      return r.data;
    }
    if (m === "POST" && p[0] === "ponte-uby") {
      const r = await sb.functions.invoke("ponte-uby", { body: {} });
      if (r.error) { let msg = r.error.message; try { msg = (await r.error.context.json()).erro || msg; } catch (_) { } throw new Error(msg); }
      return r.data;
    }
    // Agendas do Google: a função "agenda-google" busca o .ics de cada agenda cadastrada (só admin).
    if (m === "GET" && p[0] === "agenda-google") {
      const r = await sb.functions.invoke("agenda-google", { body: q.trabalho === "1" ? { so_trabalho: true } : {} });
      if (r.error) { let msg = r.error.message; try { msg = (await r.error.context.json()).erro || msg; } catch (_) { } throw new Error(msg); }
      return r.data;
    }
    // Ponte com o Google (gravar tarefas e eventos): ver se está ligada, testar e guardar o endereço do script.
    if (p[0] === "google-ponte") {
      if (m === "GET") { const r = await sb.from("google_ponte").select("conta, atualizado_em").eq("id", "principal").maybeSingle(); return { conectado: !!r.data, conta: r.data && r.data.conta }; }
      if (m === "POST") {
        const url = String(corpo.url || "").trim(), segredo = String(corpo.segredo || "");
        const t = await enviarGoogle({ acao: "testar", url, segredo });
        const r = await sb.from("google_ponte").upsert({ id: "principal", url, segredo, conta: t.conta || null, atualizado_em: new Date().toISOString() });
        if (r.error) throw new Error(r.error.message);
        window.P3_PONTE_MUDOU();
        await base.audit("alterar", "google_ponte", "principal", `Google conectado (${t.conta || "conta"}): tarefas e eventos vão sozinhos para lá`);
        return { conectado: true, conta: t.conta };
      }
      if (m === "DELETE") { await sb.from("google_ponte").delete().eq("id", "principal"); window.P3_PONTE_MUDOU(); await base.audit("excluir", "google_ponte", "principal", "Google desconectado"); return { conectado: false }; }
    }
    if (m === "POST" && p[0] === "abrir-pasta") throw new Error("Na versão online não há pasta para abrir: os PDFs e os backups ficam guardados na nuvem.");
    if (CRUD.has(p[0])) {
      const t = p[0], id = p[1];
      if (m === "GET" && !id) return base.all(t);
      if (m === "GET") { const r = await base.get(t, id); if (!r) throw new Error("Não encontrado."); return r; }
      if (m === "POST" && !id) {
        const b = { ...corpo };
        if (t === "faturas" && !b.competencia && b.uc_id && b.referencia) { const uc = await base.get("ucs", b.uc_id); b.competencia = window.P3_MOTOR.addMonths(b.referencia, (uc && uc.defasagem) || 0); }
        if (t === "faturas" && b.total != null && b.valor_creditos != null) b.sem_usina = r2(num(b.total) + num(b.valor_creditos));
        if (t === "faturas" && !b.origem) b.origem = "manual";
        const r = await base.insert(t, b);
        if (t === "usinas") await garantirUcGeradora(r);
        if (t === "tarefas") { googleTarefa(r, null); await cobrarTarefa(r); }
        return r;
      }
      if (m === "PUT" && id) {
        const b = { ...corpo };
        const cur = t === "faturas" ? await base.get("faturas", id) : null;
        // Mudou a referência ou a UC: o mês de competência acompanha (referência + defasagem da UC).
        if (cur && !b.competencia && ((b.referencia && b.referencia !== cur.referencia) || (b.uc_id && b.uc_id !== cur.uc_id))) {
          const uc = await base.get("ucs", b.uc_id || cur.uc_id);
          b.competencia = window.P3_MOTOR.addMonths(b.referencia || cur.referencia, (uc && uc.defasagem) || 0);
        }
        if (cur && (b.total != null || b.valor_creditos != null)) {
          b.sem_usina = r2(num(b.total != null ? b.total : cur.total) + num(b.valor_creditos != null ? b.valor_creditos : cur.valor_creditos));
        }
        const antes = t === "tarefas" ? await base.get(t, id) : null;
        const r = await base.update(t, id, b);
        if (t === "usinas") await garantirUcGeradora(r);
        if (t === "tarefas") { googleTarefa(r, antes); await cobrarTarefa(r); }
        return r;
      }
      if (m === "DELETE" && id && t === "tarefas") {
        const antes = await base.get(t, id);
        const r = await base.remove(t, id);
        if (antes && antes.google_id) googleTarefa(null, antes);
        return r;
      }
      if (m === "DELETE" && id) return base.remove(t, id);
    }
    // Fichas concluídas (obra entregue, assunto resolvido): ficam na config como {id_da_ficha: "data ISO"},
    // assim a ficha que o Claude reescreve às 7h não perde a marca. concluida=false reabre.
    if (p[0] === "cerebro" && p[1] === "concluidas") {
      const ler = async () => { try { return JSON.parse(await base.getConfig("cerebro_fichas_concluidas") || "{}") || {}; } catch (_) { return {}; } };
      if (m === "GET") return ler();
      if (m === "PUT") {
        const id = String(corpo.id || "").slice(0, 120);
        if (!id) throw new Error("Informe a ficha.");
        const mapa = await ler();
        if (corpo.concluida) mapa[id] = new Date().toISOString(); else delete mapa[id];
        await base.setConfig("cerebro_fichas_concluidas", JSON.stringify(mapa));
        await base.audit("alterar", "cerebro_fichas", id, `Ficha ${corpo.concluida ? "concluída" : "reaberta"}: ${String(corpo.nome || id).slice(0, 120)}`);
        return mapa;
      }
    }
    // Cérebro: o que passou nos grupos de trabalho do WhatsApp (só leitura), fichas vivas e resumo do dia.
    if (m === "GET" && p[0] === "cerebro") {
      const ok = r => { if (r.error) throw new Error(r.error.message); return r.data; };
      if (p[1] === "buscar") return ok(await sb.rpc("cerebro_buscar", { q: String(q.q || "").slice(0, 200), limite: 80 }));
      if (p[1] === "grupos") return ok(await sb.from("whatsapp_atividade").select("*").order("ultima", { ascending: false, nullsFirst: false }));
      if (p[1] === "conversa") {
        let c = sb.from("whatsapp_mensagens").select("id, autor, autor_nome, texto, transcricao, tipo, midia, enviado_em").eq("grupo_jid", q.jid).order("enviado_em", { ascending: false }).limit(150);
        if (q.ate) c = c.lte("enviado_em", q.ate);
        return ok(await c).reverse();
      }
      if (p[1] === "ponte") return ok(await sb.from("whatsapp_ponte_status").select("perfil, nome, conectado, qr, erro, enviadas, atualizado_em").order("perfil"));
      if (p[1] === "fichas") return ok(await sb.from("cerebro_fichas").select("*").order("atualizado_em", { ascending: false }));
      if (p[1] === "resumos") return ok(await sb.from("cerebro_resumos").select("*").order("dia", { ascending: false }).limit(14));
      if (p[1] === "midia") {
        if (!/^whatsapp\/[\w.-]+\/[\w.-]+$/.test(String(q.caminho || ""))) throw new Error("Arquivo inválido.");
        const r = await sb.storage.from(BUCKET).createSignedUrl(q.caminho, 600);
        if (r.error) throw new Error("Arquivo não encontrado.");
        return { url: r.data.signedUrl };
      }
    }
    throw new Error("Rota não encontrada.");
  }

  const resposta = (status, dados) => ({ status, ok: status < 400, headers: { get: () => "application/json" }, json: async () => dados, text: async () => JSON.stringify(dados) });
  const original = window.fetch.bind(window);
  window.fetch = async (url, o = {}) => {
    if (typeof url !== "string" || !url.startsWith("/api/")) return original(url, o);
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return resposta(401, { erro: "Entre com a senha." });
    const [c, qs] = url.replace(/^\/api\//, "").split("?");
    try {
      const corpo = o.body && !(o.body instanceof Blob) ? JSON.parse(o.body) : undefined;
      return resposta(200, await atender(o.method || "GET", c.split("/").map(decodeURIComponent), Object.fromEntries(new URLSearchParams(qs || "")), corpo, o.body instanceof Blob ? o.body : null, o.headers || {}));
    } catch (e) {
      console.error(e);
      return resposta(e.sessao ? 401 : 400, { erro: e.message || String(e) });
    }
  };

  // PDF: o navegador imprime o relatório; em "Destino", escolha "Salvar como PDF".
  window.P3_IMPRIMIR = nome => {
    const html = prontos.get(nome);
    if (!html) { if (window.P3) window.P3.toast("Gere o PDF de novo.", "bad"); return; }
    const f = document.createElement("iframe");
    f.style.cssText = "position:fixed;width:0;height:0;border:0;left:-9999px";
    f.onload = () => { const titulo = document.title; document.title = nome.replace(/\.pdf$/i, ""); f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => { document.title = titulo; f.remove(); }, 60000); };
    f.srcdoc = html.replace(/<title>[^<]*<\/title>/, `<title>${nome.replace(/\.pdf$/i, "").replace(/[<&]/g, "")}</title>`);
    document.body.appendChild(f);
  };

  document.addEventListener("click", async e => {
    const a = e.target.closest && e.target.closest("a[href^='/api/'], a#sair");
    if (!a) return;
    e.preventDefault();
    if (a.id === "sair") { await sb.auth.signOut(); location.href = "login.html"; return; }
    const url = new URL(a.getAttribute("href"), location.href);
    if (url.pathname.startsWith("/api/relatorio/arquivo")) return window.P3_IMPRIMIR(url.searchParams.get("caminho"));
    const id = decodeURIComponent(url.pathname.split("/").pop());
    let d;
    try { d = await servico.baixarDocumento(id); } catch (err) { return window.P3 && window.P3.toast(`Não consegui abrir o PDF: ${err.message}`, "bad"); }
    if (!d) return window.P3 && window.P3.toast("PDF não encontrado.", "bad");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(d.blob);
    link.download = d.nome;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  });

  // Prévia dos relatórios: a tela pede /relatorio/tipo?...; aqui o HTML é montado no navegador.
  const previas = () => document.querySelectorAll("iframe.preview[src^='/relatorio/']").forEach(async f => {
    const [c, qs] = f.getAttribute("src").split("?");
    f.removeAttribute("src");
    const q = Object.fromEntries(new URLSearchParams(qs || ""));
    if (q.anonimo) q.anonimo = q.anonimo === "1" || q.anonimo === "true";
    try { f.srcdoc = await htmlDe(c.split("/")[2], q); }
    catch (e) { f.srcdoc = `<p style="font-family:sans-serif;padding:20px">${String(e.message).replace(/</g, "&lt;")}</p>`; }
  });
  new MutationObserver(previas).observe(document.documentElement, { childList: true, subtree: true });
})();

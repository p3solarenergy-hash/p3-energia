/* Busca geral (Ctrl+K): acha usina, cliente, UC, dono, obra, proposta, tarefa, conta, nota ou tela e abre direto nela. */
(function (raiz) {
  "use strict";
  // Compara sem acento, sem maiúscula e sem pontuação de número ("00012345-6789" acha "000123456789").
  const simples = s => String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const soNumeros = s => String(s == null ? "" : s).replace(/\D/g, "");

  /* itens: [{ tipo, titulo, sub, href, chave }]. Todas as palavras precisam aparecer.
     Vem primeiro o que começa com o texto digitado; tarefa já feita fica por último. */
  function procurar(itens, texto, limite = 24) {
    const palavras = simples(texto).split(/\s+/).filter(Boolean);
    if (!palavras.length) return [];
    const digitos = soNumeros(texto), porNumero = digitos.length >= 4 && !/[a-z]/i.test(texto);
    const achados = [];
    itens.forEach((it, ordem) => {
      const titulo = simples(it.titulo), tudo = `${titulo} ${simples(it.sub)} ${simples(it.tipo)} ${simples(it.chave)}`;
      const bate = palavras.every(p => tudo.includes(p)) || (porNumero && soNumeros(`${it.titulo} ${it.chave || ""}`).includes(digitos));
      if (!bate) return;
      const p = palavras[0];
      achados.push({ it, ordem, peso: (it.feita ? 4 : 0) + (titulo.startsWith(p) ? 0 : titulo.split(/[\s·-]+/).some(w => w.startsWith(p)) ? 1 : titulo.includes(p) ? 2 : 3) });
    });
    return achados.sort((a, b) => a.peso - b.peso || a.ordem - b.ordem).slice(0, limite).map(a => a.it);
  }

  if (typeof module === "object" && module.exports) { module.exports = { procurar }; return; }

  const P3 = raiz.P3, { $, $$, esc, fmt, api } = P3;
  let extras = null, extrasEm = 0; // obras, propostas, tarefas… não vêm na base carregada: busca uma vez e guarda por 1 minuto

  const telas = () => $$("#sub a[data-r]").map(a => ({
    tipo: "Tela", href: a.getAttribute("href"),
    titulo: [...a.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join("").trim()
  }));
  function daBase() {
    const D = P3.db(); if (!D) return [];
    return [
      ...D.usinas.map(u => ({ tipo: "Usina", titulo: u.nome, sub: P3.nomeDono(u.dono_id), href: P3.rota("usinas", u.id) })),
      ...D.clientes.map(c => ({ tipo: "Cliente", titulo: c.nome, sub: c.documento || "", href: P3.rota("clientes", c.id) })),
      ...D.donos.map(d => ({ tipo: "Dono", titulo: d.nome, sub: "", href: P3.rota("donos", d.id) })),
      ...D.ucs.map(u => ({ tipo: "UC", titulo: P3.ucNum(u), sub: [u.descricao, u.cliente_id && P3.nomeCliente(u.cliente_id)].filter(Boolean).join(", "), chave: `${u.numero || ""} ${u.numero_conces || ""}`, href: P3.rota("clientes", "uc", u.id) }))
    ];
  }
  async function carregarExtras() {
    if (extras && Date.now() - extrasEm < 60000) return extras;
    const leves = raiz.P3_PROPOSTA && raiz.P3_PROPOSTA.leve, listar = t => (leves && (t === "propostas" || t === "laudos") ? leves(t, "id,numero,cliente,cidade") : api(t)); // sem as fotos
    const tentar = (t, fn) => listar(t).then(l => l.map(fn)).catch(() => []);
    const partes = await Promise.all([
      tentar("obras", o => ({ tipo: "Obra", titulo: o.nome, sub: [o.cidade, o.tipo].filter(Boolean).join(", "), href: P3.rota("obras", o.id) })),
      tentar("tarefas", t => ({ tipo: t.status === "concluida" ? "Tarefa feita" : "Tarefa", feita: t.status === "concluida", titulo: t.titulo, sub: [t.cliente, t.responsavel, t.prazo && fmt.data(t.prazo)].filter(Boolean).join(", "), href: P3.rota("tarefas", t.id) })),
      tentar("propostas", p => ({ tipo: "Proposta", titulo: p.cliente || p.numero || "Proposta sem nome", sub: [p.numero, p.cidade].filter(Boolean).join(", "), href: P3.rota("propostas", p.id) })),
      tentar("laudos", l => ({ tipo: "Relatório técnico", titulo: l.cliente || l.numero || "Relatório", sub: [l.numero, l.cidade].filter(Boolean).join(", "), href: P3.rota("laudos", l.id) })),
      tentar("p3_contas", c => ({ tipo: "Conta", titulo: c.descricao, sub: [c.contraparte, fmt.brl(c.valor), c.vencimento && fmt.data(c.vencimento)].filter(Boolean).join(", "), href: P3.rota("financeiro-p3", c.id) })),
      tentar("notas_fiscais", n => ({ tipo: n.tipo === "boleto" ? "Boleto" : "Nota fiscal", titulo: n.numero ? `Nº ${n.numero}` : (n.tomador || "Sem número"), sub: [n.numero && n.tomador, fmt.mes(n.referencia || n.competencia), fmt.brl(n.valor)].filter(Boolean).join(", "), href: P3.rota("notas", n.id) }))
    ]);
    extras = partes.flat().sort((a, b) => !!a.feita - !!b.feita); extrasEm = Date.now();
    return extras;
  }

  let aberta = null;
  function abrir() {
    if (aberta || !P3.db()) return;
    const antes = document.activeElement, bg = document.createElement("div");
    bg.className = "busca-bg";
    bg.innerHTML = `<div class="busca" role="dialog" aria-modal="true" aria-label="Buscar em tudo">
      <label class="busca-campo"><svg class="i" aria-hidden="true"><use href="#i-busca"/></svg><input type="text" role="combobox" aria-expanded="true" aria-controls="buscaLista" aria-label="O que você procura" placeholder="Usina, cliente, UC, obra, tarefa, nota…" autocomplete="off" spellcheck="false"></label>
      <ul class="busca-lista" id="buscaLista" role="listbox" aria-label="Resultados"></ul><div class="busca-vazio" hidden></div></div>`;
    document.body.appendChild(bg);
    const campo = $("input", bg), ul = $("ul", bg), vazio = $(".busca-vazio", bg);
    let itens = [...daBase(), ...telas()], sel = 0, carregando = true;
    const fechar = () => { bg.remove(); aberta = null; document.removeEventListener("keydown", tecla, true); if (antes && antes.isConnected) antes.focus({ preventScroll: true }); };
    const marcar = i => {
      const li = $$("li", ul); if (!li.length) return campo.removeAttribute("aria-activedescendant");
      sel = (i + li.length) % li.length;
      li.forEach((x, k) => x.setAttribute("aria-selected", k === sel));
      campo.setAttribute("aria-activedescendant", li[sel].id); li[sel].scrollIntoView({ block: "nearest" });
    };
    const desenhar = () => {
      const texto = campo.value.trim(), achados = texto ? procurar(itens, texto) : telas();
      ul.innerHTML = achados.map((a, i) => `<li role="option" id="busca-${i}"><a href="${esc(a.href)}" tabindex="-1"><b>${esc(a.titulo)}</b><span>${esc(a.tipo)}</span>${a.sub ? `<small>${esc(a.sub)}</small>` : ""}</a></li>`).join("");
      vazio.hidden = achados.length > 0;
      vazio.textContent = carregando ? "Procurando…" : `Nada encontrado para "${texto}". Tente só uma parte do nome ou o número.`;
      marcar(0);
    };
    const ir = novaAba => {
      const a = $$("li a", ul)[sel]; if (!a) return;
      const h = a.getAttribute("href"); fechar();
      if (novaAba) window.open(h, "_blank", "noopener"); else P3.go(h);
    };
    function tecla(e) {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fechar(); }
      else if (e.key === "ArrowDown") { e.preventDefault(); marcar(sel + 1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); marcar(sel - 1); }
      else if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); ir(e.ctrlKey || e.metaKey); }
      else if (e.key === "Tab") { e.preventDefault(); campo.focus(); }
    }
    document.addEventListener("keydown", tecla, true);
    bg.addEventListener("mousedown", e => { if (e.target === bg) fechar(); });
    ul.addEventListener("click", e => { const li = e.target.closest("li"); if (!li || e.ctrlKey || e.metaKey) return; e.preventDefault(); sel = $$("li", ul).indexOf(li); ir(false); });
    campo.addEventListener("input", desenhar);
    aberta = { fechar };
    desenhar(); campo.focus();
    carregarExtras().then(x => { if (!aberta || !bg.isConnected) return; itens = [...daBase(), ...x, ...telas()]; carregando = false; if (campo.value.trim()) desenhar(); });
  }

  document.addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); aberta ? aberta.fechar() : abrir(); } });
  document.addEventListener("click", e => { if (e.target.closest("[data-buscar]")) abrir(); });
  raiz.P3_BUSCA = { abrir, procurar };
})(typeof window !== "undefined" ? window : globalThis);

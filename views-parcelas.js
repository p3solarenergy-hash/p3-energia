// Formulário "Serviço parcelado": um só lugar para lançar o que a P3 vai receber em parcelas.
(function () {
  "use strict";
  const { $, esc, fmt, modal, formData, toast } = window.P3;
  const P = window.P3_PARCELAS;
  const num = v => { const s = String(v || "").trim(); return Number(/,/.test(s) ? s.replace(/\./g, "").replace(",", ".") : s); };

  async function lancar(padrao) {
    const P3 = window.P3, db = P3.state.db, v = { quem: "dono", vezes: 2, inicio: P3.mesAtual(), dia: 10, ...(padrao || {}) };
    const op = (lista, sel) => lista.map(([k, r]) => `<option value="${esc(k)}"${k === sel ? " selected" : ""}>${esc(r)}</option>`).join("");
    const html = `<div class="grid-form">
      <label class="f wide">Serviço<input name="descricao" value="${esc(v.descricao || "")}" placeholder="Ex.: Manutenção dos inversores"></label>
      <label class="f">Valor total (R$)<input name="total" inputmode="decimal" placeholder="Ex.: 6.000,00"></label>
      <label class="f">Parcelas<input name="vezes" inputmode="numeric" value="${esc(v.vezes)}"></label>
      <label class="f">Mês da 1ª parcela<input name="inicio" type="month" value="${esc(v.inicio)}"></label>
      <label class="f">Quem paga<select name="quem" id="spQuem">${op([["dono", "Dono de uma usina (sai do repasse)"], ["outro", "Cliente ou outra pessoa"]], v.quem)}</select></label>
      <label class="f wide" data-q="dono">Usina<select name="usina_id">${op([["", "Escolha"], ...db.usinas.map(u => [u.id, `${u.nome} · ${P3.nomeDono(u.dono_id)}`])], v.usina_id || "")}</select></label>
      <label class="f" data-q="outro">Nome de quem paga<input name="contraparte" value="${esc(v.contraparte || "")}"></label>
      <label class="f" data-q="outro">Dia do vencimento<input name="dia" inputmode="numeric" value="${esc(v.dia)}"></label>
      </div><p class="muted" id="spPrevia" style="margin:10px 0 0;font-size:13px"></p>`;
    let gravadas = 0, total = 0;
    const p = modal("Serviço parcelado", html, {
      wide: true, saveLabel: "Lançar parcelas",
      onSave: async bg => {
        const d = formData(bg);
        const pl = P.plano({ ...d, total: num(d.total), grupo: `sp_${Date.now().toString(36)}` });
        total = pl.linhas.length;
        // Se uma parcela falhar, as já gravadas ficam: tentar de novo continua da que faltou, sem duplicar.
        for (; gravadas < total; gravadas++) await P3.save(pl.tabela, pl.linhas[gravadas]);
      }
    });
    const bg = $(".modal-bg");
    const atualizar = () => {
      const d = formData(bg);
      bg.querySelectorAll("[data-q]").forEach(el => el.style.display = el.dataset.q === d.quem ? "" : "none");
      try {
        const pl = P.plano({ ...d, descricao: d.descricao || "Serviço", total: num(d.total) });
        const l = pl.linhas, mes = x => fmt.mesLongo(x.competencia || x.vencimento.slice(0, 7));
        $("#spPrevia").textContent = `${l.length} parcela(s) de ${fmt.brl(l[0].valor)}, de ${mes(l[0])} a ${mes(l[l.length - 1])}. ${pl.tabela === "custos" ? "Entram como custo da usina em cada mês." : "Entram em “A receber” no Financeiro P3."}`;
      } catch (e) { $("#spPrevia").textContent = e.message; }
    };
    bg.addEventListener("input", atualizar); bg.addEventListener("change", atualizar); atualizar();
    const ok = await p;
    if (ok) toast(`${total} parcela(s) lançada(s).`, "ok");
    if (ok || gravadas) await P3.load();
    return ok;
  }

  window.P3.servicoParcelado = lancar;
})();

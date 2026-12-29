// PDF das propostas e relatórios técnicos no celular. A impressão do Android/iPhone não respeita as páginas 16:9
// (1440×810) e solta folhas em branco; aqui cada página do documento vira uma folha do arquivo, que é baixado direto.
// No computador nada muda: continua a janela de impressão. As duas bibliotecas só são carregadas na hora do uso.
(function () {
  "use strict";
  const LIBS = [
    ["html2canvas", "https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js", "sha512-BNaRQnYJYiPSqHHDb58B0yaPfCu+Wgds8Gp/gU33kqBtgNS4tSPHuGibyoeqMV/TJlSKda6FXzoEyYGjTe+vXA=="],
    ["jspdf", "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js", "sha512-qZvrmS2ekKPF2mSznTQsxqPgnpkI4DNTlrdUmTzrDgektczlKNRRhy5X5AAOnx5S09ydFYWWNSfcEqDTTHgtNA=="]
  ];
  const LARG = 1440, ALT = 810, FOLHA = [1080, 607.5]; // px da página → pontos da folha (16:9)

  const ehCelular = (nav = navigator) => /Android|iPhone|iPad|iPod/i.test(nav.userAgent) || (nav.maxTouchPoints > 1 && /Macintosh/.test(nav.userAgent));
  const nomeArquivo = titulo => `${String(titulo || "documento").replace(/[\/\\:*?"<>|\n]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "documento"}.pdf`;
  const carregar = ([global, src, integridade]) => window[global] ? Promise.resolve() : new Promise((ok, erro) => {
    const s = document.createElement("script");
    s.src = src; s.integrity = integridade; s.crossOrigin = "anonymous"; s.onload = ok;
    s.onerror = () => { s.remove(); erro(new Error("Não consegui montar o PDF. Confira a internet e tente de novo.")); };
    document.head.appendChild(s);
  });

  // A biblioteca que fotografa a página some com desenho SVG solto (posição absoluta): o logo das páginas e as barras da capa.
  // Cada um vai para dentro de uma caixa no mesmo lugar e do mesmo tamanho, que ela desenha certo.
  function fixarDesenhos(doc) {
    const ver = doc.defaultView;
    for (const svg of doc.querySelectorAll(".slide svg")) {
      const est = ver.getComputedStyle(svg); if (est.position !== "absolute") continue;
      let pai = svg.parentElement; while (!pai.matches(".slide") && ver.getComputedStyle(pai).position === "static") pai = pai.parentElement;
      const r = svg.getBoundingClientRect(), b = pai.getBoundingClientRect(), caixa = doc.createElement("div");
      caixa.style.cssText = `position:absolute;left:${r.left - b.left - pai.clientLeft}px;top:${r.top - b.top - pai.clientTop}px;width:${r.width}px;height:${r.height}px;z-index:${est.zIndex};margin:0`;
      svg.replaceWith(caixa); caixa.appendChild(svg);
      svg.style.cssText = `position:static;display:block;margin:0;width:${r.width}px;height:${r.height}px`;
    }
  }

  let fazendo = false;
  async function baixar(html, titulo, aviso = () => {}) {
    if (fazendo) return; // segundo toque enquanto monta
    fazendo = true;
    const f = document.createElement("iframe");
    try {
      aviso("Montando o PDF…");
      for (const l of LIBS) await carregar(l);
      f.style.cssText = `position:fixed;left:-20000px;top:0;width:${LARG}px;height:${ALT}px;border:0;visibility:hidden`;
      const pronto = new Promise(ok => { f.onload = ok; });
      f.srcdoc = html; document.body.appendChild(f); await pronto;
      const doc = f.contentDocument;
      try { await doc.fonts.ready; } catch (_) { /* segue sem esperar a fonte */ }
      await Promise.all([...doc.images].map(i => i.complete ? 0 : new Promise(ok => { i.onload = i.onerror = ok; })));
      fixarDesenhos(doc);
      const paginas = [...doc.querySelectorAll(".slide")];
      if (!paginas.length) throw new Error("Não há página para colocar no PDF.");
      const pdf = new window.jspdf.jsPDF({ orientation: "landscape", unit: "pt", format: FOLHA, compress: true });
      for (const [i, el] of paginas.entries()) {
        if (i) { pdf.addPage(FOLHA, "landscape"); aviso(`Montando o PDF… ${i + 1} de ${paginas.length}`); }
        const cv = await window.html2canvas(el, { scale: 1.5, width: LARG, height: ALT, windowWidth: LARG, windowHeight: ALT, backgroundColor: "#ffffff", logging: false, useCORS: true });
        pdf.addImage(cv.toDataURL("image/jpeg", 0.9), "JPEG", 0, 0, FOLHA[0], FOLHA[1]);
        cv.width = cv.height = 0; // devolve a memória antes da próxima página
      }
      const nome = nomeArquivo(titulo), a = document.createElement("a");
      a.href = URL.createObjectURL(pdf.output("blob")); a.download = nome;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      aviso(`PDF baixado: ${nome}`);
    } finally { f.remove(); fazendo = false; }
  }

  const API = { ehCelular, nomeArquivo, baixar, FOLHA };
  if (typeof module !== "undefined" && module.exports) module.exports = API; else window.P3_PDF_CELULAR = API;
})();

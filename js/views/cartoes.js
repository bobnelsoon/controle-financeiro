// Tela: Cartões — fatura do mês por cartão, com todos os gastos (importados da planilha + novos)
"use strict";

const ViewCartoes = (() => {
  // Abre na fatura vigente: gastos do mês atual são pagos no mês seguinte,
  // então a fatura "em aberto" é a do próximo mês.
  let mesSel = U.ymAdd(U.ymHoje(), 1);

  function abrirConta(acc) {
    const isNew = !acc;
    acc = acc || { id: U.id(), name: "", type: "cartao", dueDay: null, limit: null };
    UI.modal(isNew ? "Novo cartão/conta" : "Editar " + acc.name, `
      <label class="fld"><span>Nome</span><input type="text" name="nome" value="${U.esc(acc.name)}" required></label>
      <div class="fld-2">
        <label class="fld"><span>Dia de fechamento</span>
          <input type="number" name="fechamento" min="1" max="31" value="${acc.closingDay ?? ""}" placeholder="ex.: 30"></label>
        <label class="fld"><span>Dia do vencimento</span>
          <input type="number" name="dia" min="1" max="31" value="${acc.dueDay ?? ""}"></label>
      </div>
      <p class="muted" style="font-size:12px">Compras feitas <b>depois</b> do dia de fechamento já entram na
      <b>fatura seguinte</b> automaticamente. Deixe o fechamento em branco se não quiser usar.</p>
      <label class="fld"><span>Limite (R$, opcional)</span>
        <input type="text" name="limite" value="${acc.limit != null ? String(acc.limit).replace(".", ",") : ""}" inputmode="decimal"></label>
    `, (form) => {
      acc.name = form.nome.value.trim();
      if (!acc.name) return false;
      acc.dueDay = form.dia.value ? Number(form.dia.value) : null;
      acc.closingDay = form.fechamento.value ? Number(form.fechamento.value) : null;
      acc.limit = U.parseMoney(form.limite.value);
      if (isNew) Store.state.accounts.push(acc);
      Store.save();
      App.render();
    });
  }

  // Adiar/pular fatura: empurra a fatura escolhida e as seguintes 1 mês pra frente (parcelas deslizam,
  // avulsas acumulam, o mês pulado fica sem fatura). Sem juros. Tem desfazer.
  function abrirAdiarFatura(a) {
    const yms = [...new Set((Store.state.cardTx || [])
      .filter(t => t.accountId === a.id && /^\d{4}-\d{2}$/.test(t.ym || ""))
      .map(t => t.ym))].sort();
    if (!yms.length) {
      UI.modal("Adiar fatura — " + a.name, `<p class="empty">Esse cartão não tem faturas pra adiar.</p>`, () => true, { okLabel: "Ok" });
      return;
    }
    const vig = Store.faturaVigenteYm();
    const def = yms.includes(vig) ? vig : (yms.find(y => y >= vig) || yms[yms.length - 1]);
    const opts = yms.map(y => `<option value="${y}" ${y === def ? "selected" : ""}>${U.ymLabel(y)}</option>`).join("");
    const ov = UI.modal("Adiar fatura — " + a.name, `
      <p class="muted" style="font-size:12.5px;margin-top:0">Pular um mês: empurra esta fatura e as seguintes <b>1 mês</b> pra frente. As <b>parcelas deslizam juntas</b> (cada compra termina 1 mês depois) e as compras avulsas <b>acumulam</b> na fatura seguinte. <b>Sem juros</b> — só muda o mês. (Dá pra desfazer.)</p>
      <label class="fld"><span>Fatura que você pulou</span>
        <select name="ym">${opts}</select></label>
      <div id="adiar-previa" class="muted" style="font-size:12.5px"></div>
    `, (form) => {
      Store.adiarFatura(a.id, form.ym.value);
      App.render();
    }, { okLabel: "Adiar fatura" });
    const sele = ov.querySelector('select[name="ym"]');
    const prev = ov.querySelector("#adiar-previa");
    function calc() {
      const sel = sele.value;
      const n = (Store.state.cardTx || []).filter(t => t.accountId === a.id && /^\d{4}-\d{2}$/.test(t.ym || "") && t.ym >= sel).length;
      const paga = Store.faturaPaga(a.id, sel);
      prev.innerHTML = `<b>${n}</b> lançamento(s) vão deslizar +1 mês. <b>${U.ymLabel(sel)}</b> fica sem fatura.`
        + (paga ? `<br><span class="neg">⚠️ Essa fatura está marcada como paga — normalmente você pula uma fatura NÃO paga.</span>` : "");
    }
    sele.addEventListener("change", calc);
    calc();
  }

  // Previsto do dia a dia do cartão: META PADRÃO (todos os meses) + ajuste POR MÊS (opcional). O previsto
  // de um mês = valor do mês (se setado) → meta padrão → média automática. Vira o previsto no card e no fluxo.
  function abrirPrevistoCartao() {
    const man = Store.previstoCartao();
    const semRS = v => U.brl(v).replace("R$", "").trim();
    const vig = Store.faturaVigenteYm();
    const meses = [];
    for (let i = 0; i < 12; i++) meses.push(U.ymAdd(vig, i)); // vigente + 11 meses à frente
    const mapMes = Store.previstoCartaoMesMap();
    const linhasMes = meses.map(ym => {
      const pm = mapMes[ym];
      const val = (typeof pm === "number" && pm > 0) ? semRS(pm) : "";
      return `<div style="display:flex;align-items:center;gap:8px;margin:4px 0">
        <span style="flex:1;font-size:13px">${U.ymLabel(ym)}</span>
        <input type="text" data-ym="${ym}" inputmode="decimal" placeholder="padrão" value="${val}"
          style="width:120px;text-align:right">
      </div>`;
    }).join("");
    const ov = UI.modal("Previsto do dia a dia do cartão", `
      <p class="muted" style="font-size:12.5px;margin-top:0">Previsto = o que você planeja gastar por mês no dia a dia (<b>fora as parcelas</b>). Vira o previsto no card e no fluxo, no lugar da média automática.</p>
      <label class="fld"><span>Meta padrão — vale pra todos os meses (vazio = média automática)</span>
        <input type="text" name="v" inputmode="decimal" placeholder="ex.: 2.300,00" value="${man != null ? semRS(man) : ""}"></label>
      <div style="font-weight:600;font-size:12.5px;margin:10px 0 2px">Ajuste por mês (opcional)</div>
      <p class="muted" style="font-size:11.5px;margin:0 0 6px">Deixe <b>vazio</b> pra usar a meta padrão naquele mês. Preencha só os meses que forem diferentes.</p>
      <div style="max-height:260px;overflow:auto">${linhasMes}</div>
    `, (form) => {
      Store.setPrevistoCartao(U.parseMoney(form.v.value));
      ov.querySelectorAll("input[data-ym]").forEach(i => Store.setPrevistoCartaoMes(i.dataset.ym, U.parseMoney(i.value)));
      App.render();
    }, { okLabel: "Salvar previsto", extraBtn: `<button type="button" class="pcv-auto btn-danger" style="margin-right:auto">Limpar tudo (automático)</button>` });
    const btnAuto = ov.querySelector(".pcv-auto");
    if (btnAuto) btnAuto.addEventListener("click", () => {
      UI.confirmar("Limpar a meta padrão e todos os ajustes por mês? O previsto volta pra média automática.", () => {
        Store.setPrevistoCartao(null);
        Object.keys(Store.previstoCartaoMesMap()).forEach(ym => Store.setPrevistoCartaoMes(ym, null));
        App.render();
      });
    });
  }

  // Último cartão usado = cartão do lançamento mais recente (por data; empate = o inserido depois).
  // Ignora lançamentos de cartões que não existem mais.
  function ultimoCartaoUsado() {
    let best = null;
    for (const t of (Store.state.cardTx || [])) {
      if (!Store.state.accounts.some(a => a.id === t.accountId && a.type === "cartao")) continue;
      if (!best || String(t.date || "").localeCompare(String(best.date || "")) >= 0) best = t;
    }
    return best ? best.accountId : null;
  }

  // Último cartão usado PARA PEDÁGIO = cartão do registro só-pedágio mais recente (por data).
  function ultimoCartaoPedagio() {
    const ents = ((Store.state.fuel && Store.state.fuel.entries) || [])
      .filter(e => e.liters == null && e.cardId && e.payment === "cartao")
      .sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));
    const cid = ents.length ? ents[ents.length - 1].cardId : null;
    return (cid && Store.state.accounts.some(a => a.id === cid && a.type === "cartao")) ? cid : null;
  }

  // opts.pedagio = abre já como recarga de pedágio (cartão de pedágio + checkbox marcado + à vista).
  function abrirNovaCompra(accountId, opts) {
    const pedagioIni = !!(opts && opts.pedagio);
    // Sem cartão específico: abre no ÚLTIMO cartão utilizado (ou no de pedágio, quando é recarga).
    const contaInicial = accountId
      || (pedagioIni && ultimoCartaoPedagio())
      || ultimoCartaoUsado()
      || (Store.state.accounts[0] && Store.state.accounts[0].id);
    const contas = Store.state.accounts.map(a =>
      `<option value="${a.id}" ${a.id === contaInicial ? "selected" : ""}>${U.esc(a.name)}</option>`).join("");
    const faturaInicial = Store.faturaDaCompra(contaInicial, U.hojeISO());
    const ov = UI.modal(pedagioIni ? "Nova recarga de pedágio" : "Nova compra no cartão", `
      <label class="fld"><span>Cartão</span><select name="conta">${contas}</select></label>
      <label class="fld"><span>Descrição</span><input type="text" name="desc" required placeholder="ex.: mercado, posto..." value="${pedagioIni ? "Pedágio" : ""}"></label>
      <label class="fld"><span>Valor total da compra (R$)</span>
        <input type="text" name="valor" required inputmode="decimal" placeholder="ex.: 250,00" value="${pedagioIni ? "350,00" : ""}"></label>
      <div class="fld-2">
        <label class="fld"><span>Parcelas (1 = à vista)</span><input type="number" name="parcelas" value="1" min="1" max="48"></label>
        <label class="fld"><span>Data da compra</span><input type="date" name="data" value="${U.hojeISO()}"></label>
      </div>
      <label class="fld"><span>Fatura de</span><input type="month" name="fatura" value="${faturaInicial}"></label>
      <p class="muted" style="font-size:12px" id="compra-nota-fatura">A fatura é escolhida automaticamente pelo <b>dia de fechamento</b> do cartão (dá pra ajustar). Parcelas caem nas faturas seguintes; o item "Cartão (fatura)" do Fluxo Anual atualiza sozinho.</p>
      <p class="muted" style="font-size:12px;display:none" id="compra-nota-pedagio">🛣️ Além da fatura, cria um registro de <b>pedágio</b> no Combustível (aba Abastecimentos, "só pedágio" 💳) — entra no pedágio do mês/total e na previsão. É à vista (sem parcelas). Excluir a compra tira o pedágio de lá também.</p>
    `, (form) => {
      const total = U.parseMoney(form.valor.value);
      if (total == null || !form.desc.value.trim()) return false;
      const ehPedagio = pedagioIni; // pedágio só pelo atalho Adicionar → 🛣️ Pedágio (sem checkbox no form)
      const n = ehPedagio ? 1 : Math.max(1, Number(form.parcelas.value) || 1); // recarga de pedágio é à vista
      const vParc = Math.round((Math.abs(total) / n) * 100) / 100;
      const base = form.fatura.value || mesSel;
      const groupId = n > 1 ? U.id() : null; // liga as parcelas para excluir todas de uma vez
      let primeiroTxId = null;
      for (let i = 0; i < n; i++) {
        const txId = U.id();
        if (i === 0) primeiroTxId = txId;
        const tx = {
          id: txId,
          ym: U.ymAdd(base, i),
          accountId: form.conta.value,
          desc: form.desc.value.trim() + (n > 1 ? ` ${String(i + 1).padStart(2, "0")}/${String(n).padStart(2, "0")}` : ""),
          value: vParc,
          date: form.data.value || null
        };
        if (groupId) tx.groupId = groupId;
        Store.addCardTx(tx);
      }
      // Recarga de pedágio: cria um registro "só pedágio" no Combustível, vinculado à compra do cartão.
      if (ehPedagio) {
        Store.addFuel({
          date: form.data.value || U.hojeISO(),
          odometer: null, liters: null, pricePerLiter: null, total: null, fuelType: null,
          local: form.desc.value.trim(), toll: Math.abs(total), obs: "Recarga de pedágio (cartão)",
          full: false, payment: "cartao", cardId: form.conta.value, linkCardTxId: primeiroTxId
        });
      }
      App.render();
    });

    // Recarga de pedágio (só pelo atalho): esconde parcelas (é à vista) e mostra a nota do pedágio.
    if (pedagioIni) {
      const parcLabel = ov.querySelector('input[name="parcelas"]').closest("label");
      if (parcLabel) parcLabel.style.display = "none";
      ov.querySelector('#compra-nota-pedagio').style.display = "";
    }

    // A "Fatura de" segue o dia de fechamento do cartão escolhido e a data da compra,
    // a menos que o usuário edite o campo manualmente.
    const contaSel = ov.querySelector('select[name="conta"]');
    const dataEl = ov.querySelector('input[name="data"]');
    const faturaEl = ov.querySelector('input[name="fatura"]');
    let faturaEditada = false;
    faturaEl.addEventListener("input", () => { faturaEditada = true; });
    function recalcFatura() { if (!faturaEditada) faturaEl.value = Store.faturaDaCompra(contaSel.value, dataEl.value); }
    contaSel.addEventListener("change", recalcFatura);
    dataEl.addEventListener("change", recalcFatura);
  }

  // Card "Passei do previsto?": por FATURA, barra empilhada FIXO (parcelas) + DIA A DIA (variável),
  // com o TOTAL PREVISTO marcado (tracejado). Verde = variável dentro; vermelho = passou; azul = fatura
  // vigente (parcial); listrado = previsão (mês futuro). Uma linha (mês) do card.
  function cpvRowHTML(l, pct) {
    const nomeMes = U.MESES[U.ymParse(l.ym).m - 1];
    const tag = l.isAtual ? ` <span class="atual">EM ANDAMENTO</span>`
      : l.futuro ? ` <span class="atual" style="color:var(--muted)">PREVISÃO</span>` : "";
    // segmentos: fixo (roxo) + dia a dia (cor pelo status)
    const segDia = l.futuro ? "seg-fut" : (l.status === "over" ? "seg-o" : l.status === "under" ? "seg-u" : "seg-p");
    const fixoSeg = l.fixo > 0 ? `<span class="cpv-seg seg-fix" style="width:${pct(l.fixo)}%"></span>` : "";
    const diaSeg = (l.diaReal > 0) ? `<span class="cpv-seg ${segDia}" style="width:${pct(l.diaReal)}%"></span>` : "";
    // Modelo 2: na fatura VIGENTE, mostra o "dia a dia previsto ainda não gasto" como faixa listrada
    // depois do real (o real sólido vai "comendo" essa faixa conforme você gasta). Só quando real < previsto.
    const prevGap = (l.isAtual && l.diaPrev != null && l.diaPrev > l.diaReal) ? (l.diaPrev - l.diaReal) : 0;
    const prevSeg = prevGap > 0 ? `<span class="cpv-seg seg-fut" title="dia a dia previsto (ainda não gasto)" style="width:${pct(prevGap)}%"></span>` : "";
    const marker = (!l.futuro && l.totalPrev != null) ? `<span class="cpv-mark" style="left:${pct(l.totalPrev)}%"></span>` : "";
    let status, scls = l.status;
    if (l.futuro) { status = `~${U.brl(l.total)}`; scls = "nobase"; }
    else if (l.status === "over") status = `⚠️ variável passou +${U.brl(l.diff)}`;
    else if (l.status === "under") status = `✅ dentro −${U.brl(Math.abs(l.diff))}`;
    else if (l.status === "prog") status = l.falta > 0 ? `no ritmo · falta ~${U.brl(l.falta)}` : `no ritmo`;
    else status = "sem base ainda";
    const fixoTxt = `<b style="color:var(--fixo)">fixo ${U.brl(l.fixo)}</b>`;
    let numL, numR;
    if (l.futuro) {
      numL = `${fixoTxt} + dia a dia ~${U.brl(l.diaReal || 0)} (estimado)`;
      numR = `fatura prevista`;
    } else if (l.isAtual) {
      numL = `${fixoTxt} + dia a dia ${U.brl(l.diaReal)} <span class="muted">(parcial)</span>`;
      numR = l.totalPrev != null ? `previsto ${U.brl(l.totalPrev)}` : "sem meses anteriores";
    } else {
      numL = `${fixoTxt} + dia a dia ${U.brl(l.diaReal)} = <b>${U.brl(l.total)}</b>`;
      numR = l.totalPrev != null ? `previsto ${U.brl(l.totalPrev)}` : "sem meses anteriores";
    }
    return `
      <div class="cpv-row">
        <div class="cpv-top"><span class="cpv-name">${nomeMes}${tag}</span><span class="cpv-status ${scls}">${status}</span></div>
        <div class="cpv-track">${fixoSeg}${diaSeg}${prevSeg}${marker}</div>
        <div class="cpv-nums"><span>${numL}</span><span>${numR}</span></div>
      </div>`;
  }
  const CPV_LEG = `
    <div class="cpv-leg">
      <span><i class="i-fix"></i>fixo (parcelas)</span>
      <span><i class="i-u"></i>dia a dia dentro</span>
      <span><i class="i-o"></i>passou</span>
      <span><i class="i-p"></i>fatura vigente</span>
      <span><i class="i-fut"></i>previsão</span>
      <span><i class="i-mk"></i>total previsto</span>
    </div>`;

  // opts.compact = versão do Dashboard: fatura vigente à mostra, meses anteriores + próximos minimizados
  // (toque abre). Sem opts = versão completa (aba Cartões): tudo aberto. Devolve "" se não há dados.
  function previsaoCard(opts) {
    const compact = !!(opts && opts.compact);
    const { linhas, futuras } = Store.cartaoPrevistoRealizado(3, 3);
    if (!linhas.length) return "";
    const todas = linhas.concat(futuras);
    const max = Math.max(...todas.map(l => Math.max(l.total || 0, l.totalPrev || 0))) * 1.06 || 1;
    const pct = v => Math.min(100, Math.max(0, (v / max) * 100));
    const man = Store.previstoCartao();
    const SUB = man != null
      ? `fixo (parcelas) + dia a dia (variável) por fatura · previsto = <b>sua meta R$ ${U.brl(man).replace("R$", "").trim()}/mês</b>`
      : `fixo (parcelas) + dia a dia (variável) por fatura · previsto = média do dia a dia dos meses anteriores`;
    if (!compact) {
      return `
        <div class="card mb">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
            <b style="font-size:15px">💳 Cartão — fixo + variável + previsão</b>
            <button class="btn-sm" id="cpv-previsto-edit" title="Definir o previsto do dia a dia">🎯 previsto: ${man != null ? U.brl(man) + " (meta)" : "automático"} ✎</button>
          </div>
          <div class="muted" style="font-size:12px;margin:2px 0 4px">${SUB}</div>
          ${linhas.map(l => cpvRowHTML(l, pct)).join("")}
          ${futuras.length ? `<div class="cpv-sep">Próximos meses (previsão)</div>${futuras.map(l => cpvRowHTML(l, pct)).join("")}` : ""}
          ${CPV_LEG}
        </div>`;
    }
    // Compacto: só a fatura vigente visível; anteriores + próximos + legenda abrem no toque.
    const atual = linhas.filter(l => l.isAtual);
    const anteriores = linhas.filter(l => !l.isAtual);
    const atualHTML = atual.length ? atual.map(l => cpvRowHTML(l, pct)).join("")
      : `<p class="muted" style="font-size:12.5px;margin:6px 0">Sem gasto no cartão nesta fatura ainda.</p>`;
    const temMais = anteriores.length || futuras.length;
    const maisHTML = temMais ? `
      <button type="button" class="dv-head" id="cpv-toggle" aria-expanded="false">
        <span class="chev">▸</span>
        <span class="dv-head-txt"><span style="font-weight:600;font-size:13px">Ver histórico e previsão</span>
          <span class="muted" style="font-size:11.5px">últimos ${anteriores.length} + próximos ${futuras.length} meses</span></span>
      </button>
      <div id="cpv-body" class="dv-body" hidden>
        ${anteriores.length ? `<div class="cpv-sep">Meses anteriores</div>${anteriores.map(l => cpvRowHTML(l, pct)).join("")}` : ""}
        ${futuras.length ? `<div class="cpv-sep">Próximos meses (previsão)</div>${futuras.map(l => cpvRowHTML(l, pct)).join("")}` : ""}
        ${CPV_LEG}
      </div>`
      : CPV_LEG;
    return `
      <div class="card mt">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
          <b style="font-size:15px">💳 Cartão — fixo + variável</b>
          <a href="#cartoes" class="muted" style="font-size:12px;text-decoration:none">ver todos →</a>
        </div>
        <div class="muted" style="font-size:12px;margin:2px 0 6px">parcelas (fixo) + dia a dia · previsto = média dos meses anteriores</div>
        ${atualHTML}
        ${maisHTML}
      </div>`;
  }

  // Liga o toggle "Meses anteriores" da versão compacta (chamado pelo Dashboard após render).
  function ligarPrevisao(root) {
    const t = root.querySelector("#cpv-toggle");
    if (!t) return;
    t.addEventListener("click", () => {
      const body = root.querySelector("#cpv-body");
      const abrir = body.hidden;
      body.hidden = !abrir;
      t.classList.toggle("open", abrir);
      t.setAttribute("aria-expanded", abrir);
    });
  }

  function render(root) {
    const st = Store.state;
    const totalGeral = Store.faturaTotal(mesSel, null);

    root.innerHTML = `
      <div class="page-head">
        <h1>Cartões</h1>
        <input type="month" id="sel-mes" value="${mesSel}">
        <span class="tag num">Total das faturas: <b class="${totalGeral > 0 ? "neg" : ""}">${U.brl(totalGeral)}</b></span>
        <div class="spacer"></div>
        <button class="btn-primary" id="btn-compra">+ Compra no cartão</button>
        <button id="btn-nova">+ Cartão</button>
      </div>
      <p class="muted" style="font-size:12.5px;margin-top:-8px">
        A fatura é identificada pelo <b>mês em que é paga</b>: um gasto feito agora entra na fatura do mês seguinte.
        Por isso a tela abre na <b>fatura vigente</b> (${U.MESES[U.ymParse(mesSel).m - 1]}), que reúne os gastos do mês anterior.
        O total abastece o item <b>Cartão (fatura)</b> do Fluxo Anual.</p>
      ${previsaoCard()}
      <div id="card-list"></div>`;

    root.querySelector("#sel-mes").addEventListener("change", e => { mesSel = e.target.value; App.render(); });
    root.querySelector("#btn-nova").addEventListener("click", () => abrirConta(null));
    root.querySelector("#btn-compra").addEventListener("click", () => abrirNovaCompra(null));
    const bPrevisto = root.querySelector("#cpv-previsto-edit");
    if (bPrevisto) bPrevisto.addEventListener("click", abrirPrevistoCartao);

    const list = root.querySelector("#card-list");
    let algum = false;

    for (const a of st.accounts) {
      const txs = Store.cardTxDoMes(mesSel, a.id).sort((x, y) => (x.date || "") < (y.date || "") ? -1 : 1);
      const fatura = txs.reduce((s, t) => s + t.value, 0);
      if (!txs.length && a.type !== "cartao") continue;
      algum = algum || txs.length > 0;

      const paga = Store.faturaPaga(a.id, mesSel);
      const restante = Store.faturaRestante(mesSel, a.id);
      const _la = Store.lastAdiar();
      const podeDesfazerAdiar = !!(_la && _la.accountId === a.id);
      let btnPagar = "";
      if (paga) {
        btnPagar = `<span class="chip pago">✓ paga</span>`
          + (restante > 0.005 ? `<button class="btn-sm pagar">Pagar restante</button>` : "")
          + `<button class="btn-sm desfazer">Desfazer</button>`;
      } else if (Math.abs(fatura) > 0.005) {
        btnPagar = `<button class="btn-sm btn-pay pagar">✓ Pagar fatura</button>`;
      }

      const card = U.el(`
        <div class="card mb">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
            <div>
              <b style="font-size:15px">💳 ${U.esc(a.name)}</b>
              <span class="muted" style="font-size:12px">${a.closingDay ? " · fecha dia " + a.closingDay : ""}${a.dueDay ? " · vence dia " + a.dueDay : ""}</span>
            </div>
            <div class="row-gap">
              <span class="tag num">Fatura ${U.ymLabel(mesSel)}: <b>${U.brl(fatura)}</b></span>
              ${paga ? `<span class="tag num muted">pago: ${U.brl(paga.value)}</span>` : ""}
              ${a.limit ? `<span class="tag num">Limite ${U.brl(a.limit)}</span>` : ""}
              ${btnPagar}
              <button class="btn-sm add">+ Compra</button>
              <button class="btn-sm adiar" title="Pular/adiar a fatura 1 mês">Adiar fatura</button>
              ${podeDesfazerAdiar ? `<button class="btn-sm desf-adiar" title="Desfazer o último adiamento">↩ Desfazer adiamento</button>` : ""}
              <button class="btn-sm ed">Editar</button>
            </div>
          </div>
          <details ${txs.length && txs.length <= 60 ? "" : ""}>
            <summary style="cursor:pointer" class="muted mt">${txs.length} lançamento(s) nesta fatura</summary>
            <table class="tbl mt">
              <thead><tr><th>Data</th><th>Descrição</th><th class="num">Valor</th><th></th></tr></thead>
              <tbody></tbody>
            </table>
          </details>
        </div>`);

      const tbody = card.querySelector("tbody");
      const tollDe = (txId) => ((Store.state.fuel && Store.state.fuel.entries) || []).find(e => e.linkCardTxId === txId && e.liters == null);
      for (const t of txs) {
        const ehPed = !!tollDe(t.id);
        const tr = U.el(`
          <tr>
            <td>${t.date ? U.dataBR(t.date) : "—"}</td>
            <td>${U.esc(t.desc)}${ehPed ? ' <span title="Pedágio (sincronizado com o Combustível)">🛣️</span>' : ""}</td>
            <td class="num ${t.value < 0 ? "pos" : ""}">${U.brl(t.value)}</td>
            <td><button class="btn-sm btn-danger rm" title="Excluir">✕</button></td>
          </tr>`);
        tr.querySelector(".rm").addEventListener("click", () => {
          const parcelas = Store.cardTxParcelas(t);
          if (parcelas.length > 1) {
            const n = parcelas.length;
            const totalParc = parcelas.reduce((s, p) => s + p.value, 0);
            const ov = UI.modal("Excluir compra parcelada",
              `<p>Esta compra tem <b>${n} parcela(s)</b> espalhadas por vários meses (total ${U.brl(totalParc)}).</p>
               <p>Quer excluir <b>todas as ${n} parcelas</b> ou só esta parcela desta fatura?</p>`,
              () => { Store.removeCardTxIds(parcelas.map(p => p.id)); App.render(); return true; },
              { okLabel: `Excluir todas as ${n} parcelas`, extraBtn: `<button type="button" class="btn-so-esta">Só esta parcela</button>` });
            ov.querySelector(".btn-so-esta").addEventListener("click", () => {
              Store.removeCardTx(t.id);
              UI.closeModal();
              App.render();
            });
          } else {
            UI.confirmar(`Excluir "${t.desc}" da fatura de ${U.ymLabel(mesSel)}?`, () => {
              Store.removeCardTx(t.id);
              App.render();
            });
          }
        });
        tbody.appendChild(tr);
      }

      card.querySelector(".add").addEventListener("click", () => abrirNovaCompra(a.id));
      card.querySelector(".adiar").addEventListener("click", () => abrirAdiarFatura(a));
      const bDesfAdiar = card.querySelector(".desf-adiar");
      if (bDesfAdiar) bDesfAdiar.addEventListener("click", () => {
        const la = Store.lastAdiar();
        const de = la ? U.ymLabel(la.fromYm) : "";
        UI.confirmar(`Desfazer o adiamento da fatura de ${a.name} (a partir de ${de})?\n\nAs faturas voltam 1 mês pra trás, como estavam antes.`,
          () => { Store.desfazerAdiar(); App.render(); });
      });
      card.querySelector(".ed").addEventListener("click", () => abrirConta(a));
      const bPagar = card.querySelector(".pagar");
      if (bPagar) bPagar.addEventListener("click", () => {
        UI.confirmar(
          `Marcar a fatura de ${a.name} (${U.ymLabel(mesSel)}, ${U.brl(fatura)}) como paga?\n\nO valor sai do Saldo em conta (o dinheiro saiu) e some do "a pagar" no Fluxo e no Dashboard.`,
          () => { Store.pagarFatura(a.id, mesSel); App.render(); });
      });
      const bDesfazer = card.querySelector(".desfazer");
      if (bDesfazer) bDesfazer.addEventListener("click", () => {
        UI.confirmar(`Desfazer o pagamento da fatura de ${a.name} (${U.ymLabel(mesSel)})? O valor volta para o saldo e para o "a pagar".`,
          () => { Store.desfazerFatura(a.id, mesSel); App.render(); });
      });
      list.appendChild(card);
    }

    if (!algum && !st.accounts.length) list.innerHTML = `<div class="card"><p class="empty">Nenhum cartão cadastrado.</p></div>`;
  }

  return { render, abrirNovaCompra, previsaoCard, ligarPrevisao };
})();

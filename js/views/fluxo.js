// Tela: Fluxo Anual — grade de receitas/despesas por mês, no formato da planilha
"use strict";

const ViewFluxo = (() => {
  // ano aberto do Fluxo. Começa null e, na 1ª render, segue o ANO DO MÊS DE TRABALHO (App.mesRef) —
  // assim, se o usuário já está trabalhando em 2027, o Fluxo abre em 2027. O seletor muda na sessão.
  let ano = null;

  function cellHTML(item, ymStr) {
    if (!Store.inRangeRaw(item, ymStr)) {
      const c = Store.getCell(item.id, ymStr);
      if (!c) return { txt: "", cls: "fora" };
    }
    const c = Store.getCell(item.id, ymStr);
    if (c && c.status && c.status !== "PENDENTE") {
      const cls = c.status === "PAGO" ? "pago" : "recebido";
      return { txt: `<span class="chip ${cls}">${c.status}</span>`, cls: "" };
    }
    const v = Store.plannedValue(item, ymStr);
    if (v == null) return { txt: "", cls: "" };
    const fmt = v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return { txt: `<span class="${U.clsValor(v)}">${fmt}</span>`, cls: "" };
  }

  function abrirEditorCelula(item, ymStr) {
    const c = Store.getCell(item.id, ymStr) || {};
    const vAtual = c.value != null ? String(c.value).replace(".", ",") : "";
    const statusAtual = c.status || "PENDENTE";
    const padrao = item.defaultValue != null && Store.inRangeRaw(item, ymStr)
      ? `<p class="muted" style="margin:0 0 8px">Valor padrão: ${U.brl(item.defaultValue)} — deixe em branco para usá-lo.</p>` : "";

    UI.modal(`${item.name} — ${U.ymLabel(ymStr)}`, `
      ${padrao}
      <label class="fld"><span>Valor deste mês (R$)</span>
        <input type="text" name="valor" value="${U.esc(vAtual)}" placeholder="ex.: -1.250,00" inputmode="decimal">
      </label>
      <label class="fld"><span>Situação</span>
        <div class="status-btns">
          <button type="button" data-st="PENDENTE" class="${statusAtual === "PENDENTE" ? "on" : ""}">Pendente</button>
          <button type="button" data-st="PAGO" class="${statusAtual === "PAGO" ? "on" : ""}">Pago</button>
          <button type="button" data-st="RECEBIDO" class="${statusAtual === "RECEBIDO" ? "on" : ""}">Recebido</button>
        </div>
        <input type="hidden" name="status" value="${statusAtual}">
      </label>
      <p class="muted" style="font-size:12px">Marcar como Pago/Recebido tira o valor da projeção de saldo (como na planilha) e registra que o mês foi quitado. Use <b>Limpar</b> para desfazer (volta a Pendente e apaga o valor do mês).</p>
    `, (form) => {
      const valor = U.parseMoney(form.valor.value);
      const status = form.status.value === "PENDENTE" ? null : form.status.value;
      const data = {};
      if (valor != null) data.value = valor;
      if (status) data.status = status;
      Store.setCell(item.id, ymStr, Object.keys(data).length ? data : null);
      App.render();
    }, {
      okLabel: "Salvar",
      // Só oferece "Limpar" se já houver algo salvo na célula (valor ou Pago/Recebido).
      extraBtn: (c.value != null || c.status) ? `<button type="button" class="clear-cell">Limpar</button>` : ""
    });

    document.querySelectorAll(".status-btns button").forEach(b => {
      b.addEventListener("click", () => {
        document.querySelectorAll(".status-btns button").forEach(x => x.classList.remove("on"));
        b.classList.add("on");
        document.querySelector('input[name="status"]').value = b.dataset.st;
      });
    });

    // Limpar: apaga a célula (remove valor e Pago/Recebido, desfazendo o efeito no saldo).
    const btnLimpar = document.querySelector(".clear-cell");
    if (btnLimpar) btnLimpar.addEventListener("click", () => {
      Store.setCell(item.id, ymStr, null);
      UI.closeModal();
      App.render();
    });
  }

  function selectDia(atual, kind) {
    const rotulo = kind === "receita" ? "Dia do recebimento" : "Dia do vencimento";
    let opts = `<option value="">(sem dia definido)</option>`;
    for (let d = 1; d <= 31; d++) opts += `<option value="${d}" ${String(atual) === String(d) ? "selected" : ""}>dia ${d}</option>`;
    opts += `<option value="ultimo" ${atual === "ultimo" ? "selected" : ""}>último dia útil do mês</option>`;
    return `<label class="fld"><span>${rotulo}</span><select name="dia">${opts}</select></label>`;
  }

  function lerDia(form) {
    const v = form.dia.value;
    return v === "" ? null : v === "ultimo" ? "ultimo" : Number(v);
  }

  function abrirNovoItem(kind) {
    UI.modal(kind === "receita" ? "Nova receita fixa" : "Nova despesa fixa", `
      <label class="fld"><span>Nome</span><input type="text" name="nome" required></label>
      <label class="fld"><span>Categoria</span>${UI.selectCategorias("cat", kind === "receita" ? "outros" : "moradia")}</label>
      <label class="fld"><span>Valor mensal (R$) — deixe em branco se variar mês a mês</span>
        <input type="text" name="valor" placeholder="ex.: 350,00" inputmode="decimal"></label>
      ${selectDia(null, kind)}
      <label class="fld"><span>Começa em</span><input type="month" name="inicio" value="${U.ymHoje()}"></label>
      <label class="fld"><span>Termina em (opcional)</span><input type="month" name="fim"></label>
    `, (form) => {
      const nome = form.nome.value.trim();
      if (!nome) return false;
      let v = U.parseMoney(form.valor.value);
      if (v != null) v = kind === "despesa" ? -Math.abs(v) : Math.abs(v);
      Store.state.flowItems.push({
        id: U.id(), name: nome, kind, categoryId: form.cat.value,
        defaultValue: v, startMonth: form.inicio.value || U.ymHoje(),
        endMonth: form.fim.value || null, note: "", dueDay: lerDia(form)
      });
      Store.save();
      App.render();
    });
  }

  // Lê os campos do form de item para um objeto (usado no Salvar e no "Aplicar aos próximos meses").
  function lerItemForm(form) {
    return { nome: form.nome.value.trim(), cat: form.cat.value, valorRaw: form.valor.value,
      dia: lerDia(form), inicio: form.inicio.value, fim: form.fim.value };
  }
  // Aplica os campos lidos ao item. Retorna false se faltar o nome.
  function aplicarItemForm(item, vals) {
    if (!vals.nome) return false;
    item.name = vals.nome;
    item.categoryId = vals.cat;
    const v = U.parseMoney(vals.valorRaw);
    item.defaultValue = v == null ? null : (item.kind === "despesa" ? -Math.abs(v) : Math.abs(v));
    item.dueDay = vals.dia;
    item.startMonth = vals.inicio || item.startMonth;
    item.endMonth = vals.fim || null;
    return true;
  }
  // Células deste item com valor digitado à mão a partir de `desde` que ainda NÃO foram
  // marcadas como Pago/Recebido (essas ficam intactas — já mexeram no saldo).
  function cellsComValorManual(item, desde) {
    return Object.keys(Store.state.flowCells).filter(k => {
      if (!k.startsWith(item.id + "|")) return false;
      const ym = k.split("|")[1];
      if (U.ymCmp(ym, desde) < 0) return false;
      const c = Store.state.flowCells[k];
      return c && c.value != null && c.status !== "PAGO" && c.status !== "RECEBIDO";
    });
  }

  function abrirEditarItem(item) {
    UI.modal("Editar item: " + item.name, `
      <label class="fld"><span>Nome</span><input type="text" name="nome" required value="${U.esc(item.name)}"></label>
      <label class="fld"><span>Categoria</span>${UI.selectCategorias("cat", item.categoryId)}</label>
      <label class="fld"><span>Valor mensal padrão (R$) — em branco se variar</span>
        <input type="text" name="valor" inputmode="decimal"
          value="${item.defaultValue != null ? String(Math.abs(item.defaultValue)).replace(".", ",") : ""}"></label>
      ${selectDia(item.dueDay, item.kind)}
      <label class="fld"><span>Começa em</span><input type="month" name="inicio" value="${item.startMonth || ""}"></label>
      <label class="fld"><span>Termina em (opcional)</span><input type="month" name="fim" value="${item.endMonth || ""}"></label>
      <p class="muted" style="font-size:12px">Mudou o valor? <b>Salvar</b> troca só o padrão (meses com valor digitado à mão continuam como estão).
      <b>Aplicar aos próximos meses</b> troca o padrão e limpa os valores à mão a partir do mês de trabalho, deixando o novo padrão valer (não mexe em meses já marcados como Pago/Recebido).</p>
    `, (form) => {
      if (!aplicarItemForm(item, lerItemForm(form))) return false;
      Store.save();
      App.render();
    }, { extraBtn: `<button type="button" class="aplicar-prox">Aplicar aos próximos meses</button>` });

    const btnAplicar = document.querySelector(".aplicar-prox");
    if (btnAplicar) btnAplicar.addEventListener("click", () => {
      const form = document.querySelector(".overlay form");
      const vals = lerItemForm(form);
      const vParsed = U.parseMoney(vals.valorRaw);
      if (!vals.nome) return;
      if (vParsed == null) { alert("Informe um valor padrão para aplicar aos próximos meses."); return; }
      const desde = App.mesRef();
      const valorDef = item.kind === "despesa" ? -Math.abs(vParsed) : Math.abs(vParsed);
      const alvos = cellsComValorManual(item, desde);
      UI.closeModal();
      UI.confirmar(
        `Aplicar ${U.brl(valorDef)} como padrão de "${vals.nome}" a partir de ${U.ymLabel(desde)}?` +
        (alvos.length ? ` Isso limpa ${alvos.length} mês(es) com valor digitado à mão (não mexe nos marcados como Pago/Recebido).` : ""),
        () => {
          aplicarItemForm(item, vals);
          for (const k of alvos) Store.setCell(item.id, k.split("|")[1], null);
          Store.save();
          App.render();
        });
    });
  }

  function removerItem(item) {
    UI.confirmar(`Excluir "${item.name}" e todos os seus valores mensais?`, () => {
      Store.state.flowItems = Store.state.flowItems.filter(i => i.id !== item.id);
      for (const k of Object.keys(Store.state.flowCells)) {
        if (k.startsWith(item.id + "|")) delete Store.state.flowCells[k];
      }
      Store.save();
      App.render();
    });
  }

  function linhaItem(item, meses, ymAtual) {
    const tr = document.createElement("tr");
    const diaTxt = U.labelVencimento(item.dueDay);
    const td0 = U.el(`<td style="cursor:pointer" title="${U.esc(item.name)}${diaTxt ? " — " + diaTxt : ""} (clique para editar)">${U.esc(item.name)}${diaTxt ? ` <span class="muted" style="font-size:10px">· ${diaTxt.replace("último dia útil", "últ. útil")}</span>` : ""}<button class="del-item" title="Excluir item">✕</button></td>`);
    td0.addEventListener("click", () => abrirEditarItem(item));
    td0.querySelector(".del-item").addEventListener("click", e => { e.stopPropagation(); removerItem(item); });
    tr.appendChild(td0);
    for (const ymStr of meses) {
      const { txt, cls } = cellHTML(item, ymStr);
      const td = U.el(`<td class="val ${cls} num">${txt}</td>`);
      if (cls !== "fora" || true) td.addEventListener("click", () => abrirEditorCelula(item, ymStr));
      tr.appendChild(td);
    }
    return tr;
  }

  function render(root) {
    const st = Store.state;
    if (ano == null) ano = U.ymParse(App.mesRef()).y; // abre no ano do mês de trabalho
    const meses = [];
    for (let m = 1; m <= 12; m++) meses.push(U.ym(ano, m));
    const ymAtual = App.mesRef(); // destaca a coluna do mês de trabalho

    root.innerHTML = `
      <div class="page-head">
        <h1>Fluxo Anual</h1>
        <select id="sel-ano"></select>
        <div class="spacer"></div>
        <button id="btn-nova-receita">+ Receita fixa</button>
        <button id="btn-nova-despesa">+ Despesa fixa</button>
      </div>
      <div class="card fluxo-wrap">
        <table class="fluxo">
          <thead><tr><th>Item</th>${meses.map(mm =>
            `<th class="${mm === ymAtual ? "mes-atual" : ""}">${U.MESES_ABREV[U.ymParse(mm).m - 1]}</th>`).join("")}</tr></thead>
          <tbody id="fluxo-body"></tbody>
        </table>
      </div>
      <p class="muted" style="font-size:12px">Clique em uma célula para editar o valor do mês ou marcar como Pago/Recebido.</p>`;

    // seletor de ano
    const sel = root.querySelector("#sel-ano");
    const anoIni = st.settings.anoInicial;
    const anos = new Set();
    for (let a = anoIni; a <= anoIni + 6; a++) anos.add(a);
    anos.add(ano); // garante que o ano de trabalho esteja na lista mesmo fora da faixa
    [...anos].sort((x, y) => x - y).forEach(a => {
      sel.appendChild(U.el(`<option value="${a}" ${a === ano ? "selected" : ""}>${a}</option>`));
    });
    sel.addEventListener("change", () => { ano = Number(sel.value); App.render(); });
    root.querySelector("#btn-nova-receita").addEventListener("click", () => abrirNovoItem("receita"));
    root.querySelector("#btn-nova-despesa").addEventListener("click", () => abrirNovoItem("despesa"));

    const body = root.querySelector("#fluxo-body");
    const receitas = st.flowItems.filter(i => i.kind === "receita");
    const despesas = st.flowItems.filter(i => i.kind === "despesa");

    // Cascata: saldo na conta que passa de um mês pro outro. cascata[ym] = { ini, end }.
    const cascata = Store.fluxoCascataSerie(ano);
    const fmtCel = v => v == null ? "" : v.toLocaleString("pt-BR", { maximumFractionDigits: 0 });

    // Linha "Saldo na conta" NO TOPO (acima do Salário): saldo no COMEÇO do mês. No mês atual é o
    // saldo do Dashboard; nos próximos, é o valor final do mês anterior (só valor, sem Pago/Recebido).
    const trSaldoIni = U.el(`<tr class="total"><td>Saldo na conta</td></tr>`);
    for (const mm of meses) {
      const v = cascata[mm] ? cascata[mm].ini : null;
      trSaldoIni.appendChild(U.el(`<td class="num ${v == null ? "" : U.clsValor(v)}" style="text-align:right">${fmtCel(v)}</td>`));
    }
    body.appendChild(trSaldoIni);

    body.appendChild(U.el(`<tr class="grupo"><td>RECEITAS</td>${meses.map(() => "<td></td>").join("")}</tr>`));
    for (const it of receitas) body.appendChild(linhaItem(it, meses, ymAtual));

    // Linha (só leitura) dos EMPRÉSTIMOS a receber — vêm da aba Empréstimos (não são flowItems), mas
    // já entram na cascata via loansAReceberMes; aqui é só pra ficar tudo visível no fluxo. Mostra o
    // que ainda falta receber (parcelas ABERTAS) por mês; marcar como recebido é na aba Empréstimos.
    if (st.loans.some(l => (l.items || []).length)) {
      const trEmp = U.el(`<tr><td style="cursor:pointer" title="Empréstimos a receber — editar/receber na aba Empréstimos">💠 Empréstimo <span class="muted" style="font-size:10px">· a receber</span></td></tr>`);
      for (const mm of meses) {
        const v = Store.loansAReceberMes(mm);
        trEmp.appendChild(U.el(`<td class="num ${v > 0 ? "pos" : "muted"}" style="text-align:right">${v > 0 ? v.toLocaleString("pt-BR", { maximumFractionDigits: 0 }) : ""}</td>`));
      }
      trEmp.querySelector("td").addEventListener("click", () => { location.hash = "#emprestimos"; });
      body.appendChild(trEmp);
    }

    body.appendChild(U.el(`<tr class="grupo"><td>DESPESAS</td>${meses.map(() => "<td></td>").join("")}</tr>`));
    for (const it of despesas) body.appendChild(linhaItem(it, meses, ymAtual));

    // "Resultado do mês" = saldo na conta (início) + receitas − despesas = SALDO NO FIM DO MÊS.
    // Vira o "Saldo na conta" do mês seguinte (cascata). Igual ao "No fim de <mês>" do Dashboard.
    const trTotal = U.el(`<tr class="total"><td>Resultado do mês</td></tr>`);
    for (const mm of meses) {
      const v = cascata[mm] ? cascata[mm].end : null;
      trTotal.appendChild(U.el(`<td class="num ${v == null ? "" : U.clsValor(v)}" style="text-align:right">${fmtCel(v)}</td>`));
    }
    body.appendChild(trTotal);

    // Abre já rolado no MÊS DE TRABALHO (atual): a 1ª coluna (Item) é fixa, então posicionamos o mês
    // logo depois dela em vez de começar em janeiro. Só rola pra frente (se o mês estiver à direita).
    const wrap = root.querySelector(".fluxo-wrap");
    const thMes = root.querySelector(".fluxo th.mes-atual");
    const thItem = root.querySelector(".fluxo th:first-child");
    if (wrap && thMes) {
      const itemW = thItem ? thItem.offsetWidth : 0;
      const delta = thMes.getBoundingClientRect().left - wrap.getBoundingClientRect().left - itemW - 4;
      if (delta > 0) wrap.scrollLeft += delta;
    }
  }

  return { render };
})();

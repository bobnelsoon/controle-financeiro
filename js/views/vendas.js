// Controle de Vendas — cálculo de lote fracionado, estoque, vendas e despesas
// Dados em Store.state.vendas = { lotes, saidas, despesas }; entram no backup e na sincronização.
"use strict";

const VendasUI = (() => {
  let rascunho = null; // lote em edição na calculadora (valores como texto digitado)
  let mes = null;      // mês do resultado ("" = todos)

  // "0.350" é decimal: parseMoney leria como milhar (350)
  const num = t => /^\s*0\.\d+\s*$/.test(t) ? Number(t) : U.parseMoney(t);
  const cent = v => Math.round((v + Number.EPSILON) * 100) / 100;
  const gr = v => v.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " g";
  const campo = v => v == null ? "" : String(v).replace(".", ",");
  const pct = (l, v) => v > 0 ? (l / v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "—";
  function hoje() {
    const d = new Date();
    return U.ym(d.getFullYear(), d.getMonth() + 1) + "-" + String(d.getDate()).padStart(2, "0");
  }

  function dados() {
    const st = Store.state;
    if (!st.vendas) st.vendas = { lotes: [], saidas: [], despesas: [] };
    return st.vendas;
  }
  // Troca de aba (rota) e redesenha
  function ir(rota) { history.replaceState(null, "", "#" + rota); App.render(); }
  function gravar() { Store.save(); App.render(); }

  // ---------- Cálculos ----------
  const custoUn = (lote, f) => f.peso * lote.custoGrama + lote.embalagem;
  const vendidas = f => dados().saidas.filter(s => s.fracaoId === f.id).reduce((t, s) => t + s.qtd, 0);

  function calcular(l) {
    const r = { compra: l.gramas * l.custoGrama, usadas: 0, embalagens: 0, custo: 0, venda: 0 };
    for (const f of l.fracoes) {
      r.usadas += f.peso * f.qtd;
      r.embalagens += l.embalagem * f.qtd;
      r.custo += custoUn(l, f) * f.qtd;
      r.venda += f.preco * f.qtd;
    }
    r.sobra = Math.round((l.gramas - r.usadas) * 1e6) / 1e6;
    r.gasto = cent(r.compra + r.embalagens);
    r.custo = cent(r.custo);
    r.venda = cent(r.venda);
    r.lucro = cent(r.venda - r.custo);
    return r;
  }

  // ---------- Calculadora ----------
  const fracaoVazia = () => ({ id: U.id(), nome: "", peso: "", preco: "", qtd: "" });
  const novoRascunho = () => ({ id: null, data: hoje(), nome: "", gramas: "", custoGrama: "", embalagem: "0,10", fracoes: [fracaoVazia(), fracaoVazia()] });

  // Converte o rascunho em números; devolve { lote } ou { erro }
  function lerRascunho() {
    const d = rascunho, n = num;
    const l = {
      id: d.id, data: d.data || hoje(), nome: d.nome.trim(), gramas: n(d.gramas), custoGrama: n(d.custoGrama), embalagem: n(d.embalagem) || 0,
      fracoes: d.fracoes.filter(f => f.nome.trim() || f.peso || f.preco || f.qtd)
        .map(f => ({ id: f.id, nome: f.nome.trim(), peso: n(f.peso), preco: n(f.preco), qtd: n(f.qtd) }))
    };
    if (!(l.gramas > 0) || !(l.custoGrama >= 0) || l.custoGrama === null) return { erro: "Informe quantas gramas comprou e o preço por grama." };
    if (l.embalagem < 0) return { erro: "O custo da embalagem não pode ser negativo." };
    if (!l.fracoes.length) return { erro: "Informe pelo menos um tamanho de item." };
    for (const f of l.fracoes) {
      if (!(f.peso > 0) || !(f.preco > 0) || !(f.qtd > 0) || !Number.isInteger(f.qtd)) {
        return { erro: "Em cada item, preencha o peso, o preço de venda e a quantidade (número inteiro)." };
      }
      if (!f.nome) f.nome = "Item de " + gr(f.peso);
    }
    const r = calcular(l);
    if (r.sobra < 0) return { erro: `Faltam ${gr(-r.sobra)}: os itens usam ${gr(r.usadas)} e você tem ${gr(l.gramas)}.` };
    return { lote: l, r };
  }

  const stat = (t, v, sub = "", cls = "") =>
    `<div class="card stat"><div class="stat-label">${t}</div><div class="stat-value num ${cls}">${v}</div>${sub ? `<div class="stat-sub">${sub}</div>` : ""}</div>`;

  function resultadoHTML() {
    const { erro, lote: l, r } = lerRascunho();
    if (erro) return `<p class="muted" role="status">${U.esc(erro)}</p>`;
    return `
      <div class="cards-grid">
        ${stat("Gasto total", U.brl(r.gasto), `${U.brl(r.compra)} em material + ${U.brl(r.embalagens)} em embalagens`)}
        ${stat("Valor das vendas", U.brl(r.venda), "vendendo todos os itens")}
        ${stat("Lucro dos itens", U.brl(r.lucro), `margem ${pct(r.lucro, r.venda)}`, U.clsValor(r.lucro))}
        ${stat("Sobra de material", gr(r.sobra), `vale ${U.brl(r.sobra * l.custoGrama)} de custo`)}
      </div>
      <div class="vendas-scroll"><table class="tbl">
        <thead><tr><th>Item</th><th class="num">Qtd</th><th class="num">Custo un.</th><th class="num">Venda un.</th><th class="num">Lucro un.</th><th class="num">Custo total</th><th class="num">Venda total</th><th class="num">Lucro total</th></tr></thead>
        <tbody>${l.fracoes.map(f => {
          const c = custoUn(l, f), lu = f.preco - c;
          return `<tr><td>${U.esc(f.nome)}</td><td class="num">${f.qtd}</td><td class="num">${U.brl(c)}</td><td class="num">${U.brl(f.preco)}</td>
            <td class="num ${U.clsValor(lu)}">${U.brl(lu)}</td><td class="num">${U.brl(c * f.qtd)}</td><td class="num">${U.brl(f.preco * f.qtd)}</td><td class="num ${U.clsValor(lu)}">${U.brl(lu * f.qtd)}</td></tr>`;
        }).join("")}</tbody></table></div>`;
  }

  function renderCalcular(box) {
    if (!rascunho) rascunho = novoRascunho();
    const d = rascunho;
    const inp = (k, rot, ph, dec = true) => `<label class="fld"><span>${rot}</span><input type="text" data-k="${k}" value="${U.esc(d[k])}" placeholder="${ph}" ${dec ? 'inputmode="decimal"' : ""}></label>`;
    box.innerHTML = `
      <div class="card mb">
        <h2 class="section">${d.id ? "Editar lote" : "Compra"}</h2>
        <div class="vendas-campos">
          ${inp("nome", "Material", "Nome", false)}
          ${inp("gramas", "Gramas compradas", "100")}
          ${inp("custoGrama", "Preço por grama (R$)", "32,00")}
          ${inp("embalagem", "Embalagem por unidade (R$)", "0,10")}
          <label class="fld"><span>Data</span><input type="date" data-k="data" value="${U.esc(d.data)}"></label>
        </div>
        <h2 class="section mt">Itens fracionados</h2>
        <div id="fracoes"></div>
        <p class="muted">Ao mudar o peso ou as gramas, a compra é dividida em quantidades iguais. Você pode ajustar a quantidade depois.</p>
        <button type="button" id="add-fracao">+ Outro tamanho</button>
      </div>
      <div class="card mb"><h2 class="section">Resultado</h2><div id="resultado"></div></div>
      <div class="row-gap">
        <button class="btn-primary" id="salvar-lote">${d.id ? "Salvar alterações" : "Salvar no estoque"}</button>
        <button id="limpar-lote">${d.id ? "Cancelar edição" : "Limpar"}</button>
      </div>`;

    const atualizar = () => {
      box.querySelector("#resultado").innerHTML = resultadoHTML();
      box.querySelector("#salvar-lote").disabled = !!lerRascunho().erro;
    };
    // Mudou o peso ou as gramas: divide a compra em quantidades iguais de cada tamanho.
    // Depois disso a quantidade pode ser ajustada à mão, até a próxima mudança de peso.
    const distribuir = () => {
      const gramas = num(d.gramas), comPeso = d.fracoes.filter(f => num(f.peso) > 0);
      const soma = comPeso.reduce((t, f) => t + num(f.peso), 0);
      if (!(gramas > 0) || !(soma > 0)) return;
      const qtd = String(Math.floor(gramas / soma + 1e-9));
      const linhas = box.querySelectorAll(".vendas-fracao");
      for (const f of comPeso) {
        f.qtd = qtd;
        linhas[d.fracoes.indexOf(f)].querySelector('[data-f="qtd"]').value = qtd;
      }
    };
    const lista = box.querySelector("#fracoes");
    for (const f of d.fracoes) {
      const c = (k, rot, ph, modo) => `<label class="fld"><span>${rot}</span><input type="text" data-f="${k}" value="${U.esc(f[k])}" placeholder="${ph}" ${modo ? `inputmode="${modo}"` : ""}></label>`;
      const row = U.el(`<div class="vendas-fracao">
        ${c("nome", "Nome", "Item de 20")}${c("peso", "Peso (g)", "0,35", "decimal")}${c("preco", "Vendo por (R$)", "18,00", "decimal")}${c("qtd", "Quantidade", "50", "numeric")}
        <button type="button" class="btn-sm btn-danger" aria-label="Remover este tamanho">✕</button></div>`);
      row.addEventListener("input", e => { f[e.target.dataset.f] = e.target.value; if (e.target.dataset.f === "peso") distribuir(); atualizar(); });
      row.querySelector("button").addEventListener("click", () => {
        if (vendidas(f)) { UI.modal("Não dá para remover", "<p>Este item já tem vendas registradas.</p>", () => true, { okLabel: "Entendi" }); return; }
        d.fracoes = d.fracoes.filter(x => x !== f);
        App.render();
      });
      lista.appendChild(row);
    }
    box.querySelectorAll("[data-k]").forEach(i => i.addEventListener("input", () => { d[i.dataset.k] = i.value; if (i.dataset.k === "gramas") distribuir(); atualizar(); }));
    box.querySelector("#add-fracao").addEventListener("click", () => { d.fracoes.push(fracaoVazia()); App.render(); });
    box.querySelector("#limpar-lote").addEventListener("click", () => {
      const editando = d.id;
      rascunho = null;
      if (editando) ir("vendas-estoque"); else App.render();
    });
    box.querySelector("#salvar-lote").addEventListener("click", salvarLote);
    atualizar();
  }

  function salvarLote() {
    const { erro, lote } = lerRascunho();
    if (erro) return;
    const v = dados();
    const pos = v.lotes.findIndex(x => x.id === lote.id);
    // Um item com vendas não pode sumir nem ficar com quantidade menor que a já vendida
    const antigas = pos >= 0 ? v.lotes[pos].fracoes : [];
    const ruim = antigas.find(a => vendidas(a) > ((lote.fracoes.find(f => f.id === a.id) || {}).qtd || 0));
    if (ruim) {
      UI.modal("Quantidade menor que a vendida", `<p>Você já vendeu ${vendidas(ruim)} de "${U.esc(ruim.nome)}". Informe pelo menos essa quantidade.</p>`, () => true, { okLabel: "Entendi" });
      return;
    }
    if (!lote.nome) lote.nome = "Lote de " + U.dataBR(lote.data);
    if (pos >= 0) v.lotes[pos] = lote;
    else { lote.id = U.id(); v.lotes.push(lote); }
    rascunho = null;
    Store.save();
    ir("vendas-estoque");
  }

  // ---------- Estoque ----------
  function vender(lote, f) {
    const resta = f.qtd - vendidas(f);
    const ov = UI.modal("Vender: " + f.nome, `
      <p class="muted">Restam ${resta} no estoque.</p>
      <label class="fld"><span>Quantidade</span><input type="number" name="qtd" value="1" min="1" max="${resta}" step="1" required></label>
      <label class="fld"><span>Preço de cada um (R$)</span><input type="text" name="preco" value="${campo(f.preco)}" inputmode="decimal" required></label>
      <label class="fld"><span>Data</span><input type="date" name="data" value="${hoje()}" required></label>
      <p class="neg" id="erro-venda" role="alert"></p>`, form => {
      const qtd = Number(form.qtd.value), preco = num(form.preco.value);
      if (!Number.isInteger(qtd) || qtd < 1 || qtd > resta || !(preco >= 0) || preco === null) {
        ov.querySelector("#erro-venda").textContent = "Confira a quantidade e o preço.";
        return false;
      }
      dados().saidas.push({ id: U.id(), loteId: lote.id, fracaoId: f.id, data: form.data.value, qtd, valor: cent(qtd * preco) });
      gravar();
    }, { okLabel: "Registrar venda" });
  }

  function renderEstoque(box) {
    const v = dados();
    if (!v.lotes.length) { box.innerHTML = `<div class="card"><p class="empty">Nenhum lote salvo. Faça o cálculo e clique em "Salvar no estoque".</p></div>`; return; }
    for (const l of [...v.lotes].sort((a, b) => b.data.localeCompare(a.data))) {
      const r = calcular(l);
      const card = U.el(`
        <div class="card mb">
          <div class="row-gap" style="justify-content:space-between">
            <div><b style="font-size:15px">${U.esc(l.nome)}</b>
              <div class="muted">${U.dataBR(l.data)} · ${gr(l.gramas)} a ${U.brl(l.custoGrama)}/g · sem fracionar: <b>${gr(r.sobra)}</b></div></div>
            <div class="row-gap"><button class="btn-sm ed">Editar</button><button class="btn-sm btn-danger rm">Excluir</button></div>
          </div>
          <div class="vendas-scroll mt"><table class="tbl"><thead><tr><th>Item</th><th class="num">Peso</th><th class="num">Preço</th><th class="num">Vendidos</th><th class="num">Restam</th><th></th></tr></thead><tbody></tbody></table></div>
        </div>`);
      for (const f of l.fracoes) {
        const vend = vendidas(f), resta = f.qtd - vend;
        const tr = U.el(`<tr><td>${U.esc(f.nome)}</td><td class="num">${gr(f.peso)}</td><td class="num">${U.brl(f.preco)}</td><td class="num">${vend}</td>
          <td class="num"><b>${resta}</b> de ${f.qtd}</td><td class="num"><button class="btn-sm" ${resta ? "" : "disabled"}>${resta ? "Vender" : "Esgotado"}</button></td></tr>`);
        tr.querySelector("button").addEventListener("click", () => vender(l, f));
        card.querySelector("tbody").appendChild(tr);
      }
      card.querySelector(".ed").addEventListener("click", () => {
        rascunho = { ...l, gramas: campo(l.gramas), custoGrama: campo(l.custoGrama), embalagem: campo(l.embalagem),
          fracoes: l.fracoes.map(f => ({ ...f, peso: campo(f.peso), preco: campo(f.preco), qtd: campo(f.qtd) })) };
        ir("vendas");
      });
      card.querySelector(".rm").addEventListener("click", () => {
        const n = v.saidas.filter(s => s.loteId === l.id).length;
        UI.confirmar(`Excluir o lote "${l.nome}"?` + (n ? ` As vendas registradas dele (${n}) também serão apagadas.` : ""), () => {
          const d = dados();
          d.lotes = d.lotes.filter(x => x.id !== l.id);
          d.saidas = d.saidas.filter(s => s.loteId !== l.id);
          if (rascunho && rascunho.id === l.id) rascunho = null;
          gravar();
        });
      });
      box.appendChild(card);
    }
  }

  // ---------- Resultado (vendas e despesas) ----------
  function novaDespesa() {
    const ov = UI.modal("Nova despesa", `
      <label class="fld"><span>Descrição</span><input type="text" name="desc" required></label>
      <label class="fld"><span>Valor (R$)</span><input type="text" name="valor" inputmode="decimal" required></label>
      <label class="fld"><span>Data</span><input type="date" name="data" value="${hoje()}" required></label>
      <p class="muted">Não lance aqui o material nem a embalagem dos lotes: eles já entram no custo.</p>
      <p class="neg" id="erro-desp" role="alert"></p>`, form => {
      const valor = num(form.valor.value);
      if (!form.desc.value.trim() || !(valor > 0)) { ov.querySelector("#erro-desp").textContent = "Informe a descrição e um valor maior que zero."; return false; }
      dados().despesas.push({ id: U.id(), data: form.data.value, desc: form.desc.value.trim(), valor: cent(valor) });
      gravar();
    });
  }

  function renderResultado(box) {
    const v = dados();
    if (mes === null) mes = hoje().slice(0, 7);
    const noMes = x => !mes || x.data.slice(0, 7) === mes;
    const porData = (a, b) => b.data.localeCompare(a.data);
    const saidas = v.saidas.filter(noMes).sort(porData).map(s => {
      const l = v.lotes.find(x => x.id === s.loteId), f = l && l.fracoes.find(x => x.id === s.fracaoId);
      return { ...s, nome: f ? f.nome : "—", lote: l ? l.nome : "—", custo: f ? cent(custoUn(l, f) * s.qtd) : 0 };
    });
    const desp = v.despesas.filter(noMes).sort(porData);
    const soma = (a, k) => cent(a.reduce((t, x) => t + x[k], 0));
    const venda = soma(saidas, "valor"), custo = soma(saidas, "custo"), td = soma(desp, "valor"), liq = cent(venda - custo - td);
    box.innerHTML = `
      <div class="row-gap mb">
        <label>Mês <input type="month" id="v-mes" value="${mes}"></label>
        <button id="v-todos" ${mes ? "" : "disabled"}>Ver tudo</button>
        <button class="btn-primary" id="v-desp">+ Despesa</button>
      </div>
      <div class="cards-grid">
        ${stat("Vendas", U.brl(venda), `${soma(saidas, "qtd")} itens`)}
        ${stat("Custo dos vendidos", U.brl(custo), "material + embalagem")}
        ${stat("Outras despesas", U.brl(td))}
        ${stat("Lucro líquido", U.brl(liq), `margem ${pct(liq, venda)}`, U.clsValor(liq))}
      </div>
      <div class="grid-2">
        <div class="card"><h2 class="section">Vendas</h2><div class="vendas-scroll">${saidas.length ? `<table class="tbl"><thead><tr><th>Data</th><th>Item</th><th class="num">Qtd</th><th class="num">Venda</th><th class="num">Lucro</th><th></th></tr></thead><tbody>
          ${saidas.map(s => `<tr><td>${U.dataBR(s.data)}</td><td>${U.esc(s.nome)}<div class="muted">${U.esc(s.lote)}</div></td><td class="num">${s.qtd}</td><td class="num">${U.brl(s.valor)}</td><td class="num ${U.clsValor(s.valor - s.custo)}">${U.brl(s.valor - s.custo)}</td><td class="num"><button class="btn-sm btn-danger" data-lista="saidas" data-id="${s.id}" aria-label="Excluir venda">✕</button></td></tr>`).join("")}</tbody></table>` : `<p class="empty">Nenhuma venda no período.</p>`}</div></div>
        <div class="card"><h2 class="section">Despesas</h2>${desp.length ? desp.map(d => `<div class="list-row"><span class="grow">${U.esc(d.desc)}<div class="muted">${U.dataBR(d.data)}</div></span><span class="num">${U.brl(d.valor)}</span><button class="btn-sm btn-danger" data-lista="despesas" data-id="${d.id}" aria-label="Excluir despesa">✕</button></div>`).join("") : `<p class="empty">Nenhuma despesa no período.</p>`}</div>
      </div>`;
    box.querySelector("#v-mes").addEventListener("change", e => { mes = e.target.value; App.render(); });
    box.querySelector("#v-todos").addEventListener("click", () => { mes = ""; App.render(); });
    box.querySelector("#v-desp").addEventListener("click", novaDespesa);
    box.querySelectorAll("[data-lista]").forEach(b => b.addEventListener("click", () => {
      const k = b.dataset.lista;
      UI.confirmar(k === "saidas" ? "Excluir esta venda? Os itens voltam para o estoque." : "Excluir esta despesa?", () => {
        dados()[k] = dados()[k].filter(x => x.id !== b.dataset.id);
        gravar();
      });
    }));
  }

  // Cada aba do controle é uma view com render(root)
  const tela = (titulo, corpo) => ({
    render(root) {
      root.innerHTML = `<div class="page-head"><h1>${titulo}</h1></div><div id="vendas-box"></div>`;
      corpo(root.querySelector("#vendas-box"));
    }
  });

  return {
    calcular: tela("Calcular lote", renderCalcular),
    estoque: tela("Estoque", renderEstoque),
    resultado: tela("Vendas e despesas", renderResultado)
  };
})();

const ViewVendasCalcular = VendasUI.calcular;
const ViewVendasEstoque = VendasUI.estoque;
const ViewVendasResultado = VendasUI.resultado;

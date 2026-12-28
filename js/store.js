// Persistência (localStorage) + modelo de dados + dados iniciais importados da planilha
"use strict";

const Store = (() => {
  const KEY = "controle-financeiro-v1";
  let state = null;
  let loadingState = false; // true durante load/migração: um save aí NÃO conta como alteração do usuário

  // ---------- Dados iniciais (importados de "1-Controle Financeiro 2026 Official 1207.xlsx") ----------
  // A versão publicada na internet define window.SEED_VAZIO = true e começa sem nenhum dado:
  // tudo chega pela sincronização (os dados pessoais não vão no código publicado).
  function seedVazio() {
    return {
      version: 6,
      settings: { anoInicial: 2026, conta: null },
      categories: categoriasPadrao(),
      accounts: [],
      flowItems: [],
      flowCells: {},
      transactions: [],
      loans: [],
      budgets: {},
      cardTx: [],
      faturasPagas: {},
      investments: { assets: [], fixed: [], quotes: {}, quotesManual: {}, dividends: {}, history: [] },
      fuel: { entries: [], vehicle: defaultVehicle(), maintenance: [] }
    };
  }

  function defaultVehicle() {
    return { modelo: "", tanque: null, pneu: "", revisaoKm: null, consumoAlcool: null, consumoGasolina: null };
  }

  function categoriasPadrao() {
    return [
      { id: "sal",     name: "Salário" },
      { id: "alugueis", name: "Aluguéis" },
      { id: "empfeitos", name: "Empréstimos concedidos" },
      { id: "moradia", name: "Moradia" },
      { id: "contas",  name: "Contas & Serviços" },
      { id: "saude",   name: "Saúde" },
      { id: "cartao",  name: "Cartão de Crédito" },
      { id: "invest",  name: "Investimentos" },
      { id: "impostos", name: "Impostos" },
      { id: "transporte", name: "Transporte" },
      { id: "mercado", name: "Mercado" },
      { id: "lazer",   name: "Lazer" },
      { id: "outros",  name: "Outros" }
    ];
  }

  function seed() { return seedVazio(); }

  // ---------- Importação da aba "Cartão 2026" ----------
  const CARD_NAME_MAP = { "C6": "banco c6", "ITAU": "itau", "MERCADO PAGO": "mercado pago", "SANTANDER": "santander", "AMAZOM": "amazon", "SICOOB": "sicoob" };

  function normName(s) {
    return String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
  }

  function findAccountByCardName(accounts, cardName) {
    const alvo = CARD_NAME_MAP[cardName] || normName(cardName);
    let acc = accounts.find(a => normName(a.name) === alvo);
    if (!acc) acc = accounts.find(a => normName(a.name).includes(alvo) || alvo.includes(normName(a.name)));
    return acc || null;
  }

  function buildCardTx(accounts) {
    if (typeof CARTAO_IMPORT === "undefined") return [];
    const txs = [];
    for (const [ym, card, desc, value, date] of CARTAO_IMPORT) {
      let acc = findAccountByCardName(accounts, card);
      if (!acc) {
        acc = { id: U.id(), name: card, type: "cartao", dueDay: null, limit: null };
        accounts.push(acc);
      }
      txs.push({ id: U.id(), ym, accountId: acc.id, desc, value, date: date || null });
    }
    return txs;
  }

  // Dias de vencimento/recebimento informados pelo usuário (16/07/2026)
  const DIAS_VENCIMENTO = {};

  function aplicarDiasVencimento(items) {
    for (const it of items) {
      if (DIAS_VENCIMENTO[it.name] != null && it.dueDay == null) it.dueDay = DIAS_VENCIMENTO[it.name];
    }
  }

  // Migra dados salvos de versões anteriores sem perder edições do usuário
  function migrate(st) {
    if (!st.version || st.version < 2) {
      st.settings.conta = st.settings.conta || null;
      // marca o item da fatura como automático e remove os valores fixos futuros
      const itCartao = st.flowItems.find(i => i.name === "Cartão (fatura)");
      if (itCartao) {
        itCartao.autoCartao = true;
        itCartao.note = "Somado automaticamente da tela Cartões";
        for (const ymStr of ["2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]) {
          const k = itCartao.id + "|" + ymStr;
          const c = st.flowCells[k];
          if (c && c.value != null && !c.status) delete st.flowCells[k];
        }
      }
      if (!st.cardTx) st.cardTx = buildCardTx(st.accounts);
      st.version = 2;
    }
    if (st.version < 3) {
      if (!st.investments) st.investments = seedInvestments();
      st.version = 3;
    }
    if (st.version < 4) {
      aplicarDiasVencimento(st.flowItems);
      // cartões: todos vencem dia 1 (informado pelo usuário)
      for (const a of st.accounts) if (a.type === "cartao") a.dueDay = 1;
      st.version = 4;
    }
    if (st.version < 5) {
      // O saldo em conta passa a ser atualizado automaticamente. O valor já informado é tratado
      // como "atual no momento da atualização": só movimentos NOVOS (Pago/Recebido e lançamentos
      // pix feitos daqui pra frente) mexem no saldo — nada do histórico é reaplicado retroativamente.
      if (st.settings.conta && st.settings.conta.valor != null && !st.settings.conta.at) {
        st.settings.conta.at = new Date().toISOString();
      }
      for (const t of (st.transactions || [])) {
        if (!t.createdAt) t.createdAt = (t.date || U.hojeISO()) + "T12:00:00.000Z";
      }
      // Ativos ganham "preço médio pago" para calcular ganho/perda
      if (st.investments && st.investments.assets) {
        for (const a of st.investments.assets) if (a.avgPrice === undefined) a.avgPrice = null;
      }
      st.version = 5;
    }
    if (st.version < 6) {
      // Novo controle: Combustível (consumo). Só acrescenta o campo, nada existente muda.
      if (!st.fuel) st.fuel = { entries: [] };
      st.version = 6;
    }
    // Perfil do veículo + manutenção do controle Combustível (idempotente; só acrescenta).
    if (st.fuel) {
      if (st.fuel.vehicle === undefined || st.fuel.vehicle === null) st.fuel.vehicle = defaultVehicle();
      if (!Array.isArray(st.fuel.maintenance)) st.fuel.maintenance = [];
    }
    // Faturas pagas por cartão/mês (idempotente).
    if (!st.faturasPagas || typeof st.faturasPagas !== "object") st.faturasPagas = {};
    // Dividendos dos ativos (idempotente).
    if (st.investments && !st.investments.dividends) st.investments.dividends = {};
    // Dividendos lançados manualmente pelo usuário (idempotente).
    if (st.investments && !st.investments.dividendsManual) st.investments.dividendsManual = {};
    // Cotações informadas à mão pelo usuário (idempotente): para tickers que as fontes automáticas não
    // trazem (ex.: Fiagro AAZQ11). Têm PRIORIDADE sobre a busca automática e não são sobrescritas.
    if (st.investments && !st.investments.quotesManual) st.investments.quotesManual = {};
    // Histórico de aportes por ativo (idempotente; só acrescenta). Ativos existentes ganham um
    // registro-base "posição inicial" com a posição atual, pra sempre haver um ponto de partida.
    if (st.investments && st.investments.assets) {
      for (const a of st.investments.assets) {
        if (a.aportes === undefined) {
          a.aportes = (a.qty > 0)
            ? [{ id: U.id(), date: null, qty: a.qty, price: a.avgPrice, avgBefore: null, avgAfter: a.avgPrice, qtyBefore: 0, qtyAfter: a.qty, kind: "inicial" }]
            : [];
        }
      }
    }
    // Mês a partir do qual os dados do fluxo são reais (antes disso não havia automação) — usado no
    // gráfico Receita × Despesa para não projetar meses velhos. Padrão: mês em que este app rodou 1ª vez.
    if (st.settings && st.settings.fluxoDesde === undefined) st.settings.fluxoDesde = U.ymHoje();
    return st;
  }

  // ---------- Persistência ----------
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) {
        loadingState = true;
        try { state = migrate(JSON.parse(raw)); save(); }
        finally { loadingState = false; }
        return;
      }
    } catch (e) { console.error("Erro lendo dados salvos:", e); loadingState = false; }
    state = seed();
    save();
  }

  function save() {
    localStorage.setItem(KEY, JSON.stringify(state));
    // Salvar durante o carregamento/migração NÃO conta como alteração do usuário — senão o app
    // recém-aberto se marca como "o mais novo" e sobrescreve o cofre com dados velhos.
    if (!loadingState && typeof Sync !== "undefined") Sync.onLocalSave(); // agenda envio para o outro aparelho
  }

  // ---------- Fluxo anual ----------
  function inRangeRaw(item, ymStr) {
    if (item.startMonth && U.ymCmp(ymStr, item.startMonth) < 0) return false;
    if (item.endMonth && U.ymCmp(ymStr, item.endMonth) > 0) return false;
    return true;
  }

  function getCell(itemId, ymStr) { return state.flowCells[itemId + "|" + ymStr] || null; }

  // Valor efetivamente movimentado por uma célula (usa o valor informado, o automático do
  // cartão ou o valor padrão do item). Usado para debitar/creditar a conta ao marcar Pago/Recebido.
  function effectiveCellValue(item, ymStr, cell) {
    if (cell && cell.value != null) return cell.value;
    if (item && item.autoCartao) { const v = autoCartaoValue(ymStr); if (v != null) return v; }
    if (item && inRangeRaw(item, ymStr)) return item.defaultValue;
    return null;
  }

  function setCell(itemId, ymStr, data) {
    const k = itemId + "|" + ymStr;
    if (!data || (data.value == null && !data.status && !data.note)) { delete state.flowCells[k]; save(); return; }
    // Ao marcar Pago/Recebido, registra o instante da quitação e o valor movimentado,
    // para que o Saldo em conta seja debitado/creditado automaticamente.
    if (data.status && data.status !== "PENDENTE") {
      const prev = state.flowCells[k];
      const jaQuitado = prev && prev.status && prev.status !== "PENDENTE" && prev.settledAt;
      data.settledAt = jaQuitado ? prev.settledAt : new Date().toISOString();
      const item = state.flowItems.find(i => i.id === itemId);
      data.settledValue = effectiveCellValue(item, ymStr, data);
    }
    state.flowCells[k] = data;
    save();
  }

  // ---------- Fatura de cartão (lançamentos da tela Cartões) ----------
  function cardTxDoMes(ymStr, accountId) {
    return (state.cardTx || []).filter(t => t.ym === ymStr && (!accountId || t.accountId === accountId));
  }
  function faturaTotal(ymStr, accountId) {
    return cardTxDoMes(ymStr, accountId).reduce((s, t) => s + t.value, 0);
  }
  // Em qual fatura (mês de pagamento) uma compra cai, considerando o dia de FECHAMENTO do cartão.
  // Regra: compra até o dia de fechamento → fatura do mês seguinte; DEPOIS do fechamento → fatura
  // dali a dois meses (já entrou na fatura seguinte). Sem dia de fechamento, cai no padrão (mês+1).
  function faturaDaCompra(accountId, dataISO) {
    const acc = (state.accounts || []).find(a => a.id === accountId);
    const base = dataISO && /^\d{4}-\d{2}-\d{2}$/.test(dataISO) ? dataISO : U.hojeISO();
    const ym = base.slice(0, 7);
    const dia = Number(base.slice(8, 10));
    const fech = acc && acc.closingDay ? Number(acc.closingDay) : null;
    if (fech && dia > fech) return U.ymAdd(ym, 2);
    return U.ymAdd(ym, 1);
  }

  function addCardTx(tx) { state.cardTx.push(tx); save(); }
  function removeCardTx(id) {
    state.cardTx = state.cardTx.filter(t => t.id !== id);
    // Excluir uma compra de PEDÁGIO tira também o registro "só pedágio" vinculado no Combustível
    // (só os toll-only: liters null; abastecimentos pagos no cartão têm litros e não são afetados).
    if (state.fuel && state.fuel.entries) {
      state.fuel.entries = state.fuel.entries.filter(e => !(e.linkCardTxId === id && e.liters == null));
    }
    save();
  }
  function removeCardTxIds(ids) { const set = new Set(ids); state.cardTx = (state.cardTx || []).filter(t => !set.has(t.id)); save(); }

  // ---------- Adiar/pular fatura (deslizar os lançamentos do cartão em meses) ----------
  // Manobra de "pulei a fatura este mês": empurra TODOS os lançamentos do cartão (parcelas + avulsas)
  // com ym >= fromYm por `meses` (+1 adia, -1 puxa de volta). As parcelas deslizam juntas (cada compra
  // termina `meses` depois) e as avulsas acumulam na fatura seguinte. Sem juros (só muda o mês). As
  // faturas pagas desse cartão (faturasPagas) acompanham o deslize para o pagamento continuar coerente.
  function cardTxDeslizar(accountId, fromYm, meses) {
    if (!accountId || !/^\d{4}-\d{2}$/.test(fromYm || "") || !meses) return 0;
    let n = 0;
    for (const t of (state.cardTx || [])) {
      if (t.accountId === accountId && /^\d{4}-\d{2}$/.test(t.ym || "") && t.ym >= fromYm) {
        t.ym = U.ymAdd(t.ym, meses); n++;
      }
    }
    if (state.faturasPagas && typeof state.faturasPagas === "object") {
      const novo = {};
      for (const k in state.faturasPagas) {
        const idx = k.lastIndexOf("|");
        const acc = k.slice(0, idx), ym = k.slice(idx + 1);
        if (acc === accountId && /^\d{4}-\d{2}$/.test(ym) && ym >= fromYm) novo[acc + "|" + U.ymAdd(ym, meses)] = state.faturasPagas[k];
        else novo[k] = state.faturasPagas[k];
      }
      state.faturasPagas = novo;
    }
    save();
    return n;
  }
  // Pular a fatura de fromYm: empurra fromYm e as seguintes 1 mês pra frente (fromYm fica sem fatura).
  function adiarFatura(accountId, fromYm) {
    const n = cardTxDeslizar(accountId, fromYm, 1);
    state.lastAdiar = { accountId, fromYm, at: new Date().toISOString(), n };
    save();
    return n;
  }
  // Desfazer o último adiamento: puxa de volta o que foi empurrado (ym >= fromYm+1 volta 1 mês).
  function desfazerAdiar() {
    const la = state.lastAdiar;
    if (!la) return 0;
    const n = cardTxDeslizar(la.accountId, U.ymAdd(la.fromYm, 1), -1);
    delete state.lastAdiar;
    save();
    return n;
  }
  function lastAdiar() { return state.lastAdiar || null; }

  // Descobre base/parcela a partir da descrição no formato "descrição NN/MM"
  function cardTxParcelaInfo(desc) {
    const m = /^(.*?)\s+(\d{2})\/(\d{2})$/.exec(desc || "");
    return m ? { base: m[1], i: m[2], n: m[3] } : null;
  }
  // Todas as parcelas irmãs de uma compra parcelada: por groupId (compras novas) ou,
  // no fallback, pela descrição base + mesmo cartão (compras antigas, sem groupId).
  function cardTxParcelas(tx) {
    const all = state.cardTx || [];
    if (tx.groupId) {
      const g = all.filter(t => t.groupId === tx.groupId);
      if (g.length) return g;
    }
    const info = cardTxParcelaInfo(tx.desc);
    if (!info) return [tx];
    return all.filter(t => {
      if (t.accountId !== tx.accountId) return false;
      const pi = cardTxParcelaInfo(t.desc);
      return pi && pi.base === info.base && pi.n === info.n;
    });
  }

  // ---------- Pagamento de fatura (por cartão + mês) ----------
  // Marcar a fatura como paga: o valor pago some do "a pagar" (fluxo/dashboard) e sai do saldo
  // em conta (o dinheiro saiu) — simétrico a marcar um item do fluxo como Pago.
  function faturaKey(accountId, ymStr) { return accountId + "|" + ymStr; }
  function faturaPaga(accountId, ymStr) {
    const m = state.faturasPagas || {};
    return m[faturaKey(accountId, ymStr)] || null;
  }
  function pagarFatura(accountId, ymStr) {
    if (!state.faturasPagas) state.faturasPagas = {};
    const value = Math.round(faturaTotal(ymStr, accountId) * 100) / 100;
    state.faturasPagas[faturaKey(accountId, ymStr)] = { at: new Date().toISOString(), value };
    save();
  }
  function desfazerFatura(accountId, ymStr) {
    if (state.faturasPagas) delete state.faturasPagas[faturaKey(accountId, ymStr)];
    save();
  }
  function faturasPagasTotal(ymStr) {
    const m = state.faturasPagas || {};
    let t = 0;
    for (const k in m) { if (k.endsWith("|" + ymStr)) t += (m[k].value || 0); }
    return Math.round(t * 100) / 100;
  }
  // O que ainda falta pagar da fatura (total − já pago). Novas compras numa fatura já paga
  // voltam a contar como "a pagar".
  function faturaRestante(ymStr, accountId) {
    const p = accountId ? faturaPaga(accountId, ymStr) : null;
    const pago = accountId ? (p ? p.value : 0) : faturasPagasTotal(ymStr);
    return Math.max(0, Math.round((faturaTotal(ymStr, accountId) - pago) * 100) / 100);
  }

  // Valor automático do item "Cartão (fatura)": só o que ainda FALTA pagar no mês, negativo.
  // ⚠️ REAL — usado no PAGAMENTO/SALDO (effectiveCellValue). A projeção usa autoCartaoProjetado.
  function autoCartaoValue(ymStr) {
    const rest = faturaRestante(ymStr, null);
    return rest !== 0 ? -rest : null;
  }

  // ---------- Fatura PREVISTA (só projeção): fixo + o MAIOR entre (dia a dia real, previsto) ----------
  // Usada só na PROJEÇÃO (fluxo/dashboard/"no fim de"), NUNCA no pagamento/saldo (que são reais — o
  // effectiveCellValue segue no autoCartaoValue). Meses passados/fechados (< fatura vigente) = valor REAL;
  // vigente e futuros = fixo + max(diaReal, diaPrevisto). Previsto = média ponderada dos últimos 3 meses
  // fechados (mesma lógica de cartaoPrevistoRealizado). Auto-ajuste: conforme o real cresce ele "substitui"
  // o previsto; se passar do previsto, a fatura acompanha o real; quando a fatura fecha, vira 100% real.
  // Previsto MANUAL do dia a dia do cartão (meta definida pelo usuário na planilha, ex.: 2300). Quando
  // setado, TEM PRIORIDADE sobre a média ponderada automática — o usuário quer planejar pela meta dele
  // (que costuma ser MENOR que a média, porque ele está cortando gastos), não pela tendência passada.
  function previstoCartao() { const v = state.settings && state.settings.previstoCartaoManual; return (typeof v === "number" && v > 0) ? v : null; }
  function setPrevistoCartao(v) { if (!state.settings) state.settings = {}; state.settings.previstoCartaoManual = (v != null && v > 0) ? Math.round(v * 100) / 100 : null; save(); }
  // Previsto POR MÊS (opcional): sobrepõe a meta padrão num mês específico. { "2027-01": 2300, ... }
  function previstoCartaoMesMap() { return (state.settings && state.settings.previstoCartaoMes) || {}; }
  function previstoCartaoDe(ymStr) { const v = previstoCartaoMesMap()[ymStr]; return (typeof v === "number" && v > 0) ? v : null; }
  function setPrevistoCartaoMes(ymStr, v) {
    if (!state.settings) state.settings = {};
    if (!state.settings.previstoCartaoMes) state.settings.previstoCartaoMes = {};
    if (v != null && v > 0) state.settings.previstoCartaoMes[ymStr] = Math.round(v * 100) / 100;
    else delete state.settings.previstoCartaoMes[ymStr];
    save();
  }

  // Resolve o previsto do dia a dia: POR MÊS (se setado) → META padrão (global) → média ponderada.
  function cartaoDiaPrevisto(ymStr, map) {
    const pm = previstoCartaoDe(ymStr);
    if (pm != null) return pm; // previsto específico deste mês tem prioridade
    const man = previstoCartao();
    if (man != null) return man; // meta padrão (todos os meses)
    map = map || cartaoFaturaPorMes();
    const mesVig = faturaVigenteYm();
    const ants = Object.keys(map).filter(x => x < ymStr && x < mesVig && map[x].dia > 0).sort().slice(-3);
    if (!ants.length) return null;
    let soma = 0, w = 0;
    ants.forEach((ym, i) => { const p = i + 1; soma += (map[ym].dia || 0) * p; w += p; });
    return w ? Math.round(soma / w * 100) / 100 : null;
  }
  function faturaPrevistaTotal(ymStr) {
    const real = faturaTotal(ymStr, null);
    if (ymStr < faturaVigenteYm()) return real; // fatura passada/fechada → real
    const map = cartaoFaturaPorMes();
    const f = map[ymStr] || { fixo: 0, dia: 0 };
    const diaPrev = cartaoDiaPrevisto(ymStr, map);
    if (diaPrev == null) return real; // sem base de previsão ainda → real
    const diaConsiderado = Math.max(f.dia || 0, diaPrev);
    return Math.round((f.fixo + diaConsiderado) * 100) / 100;
  }
  function faturaPrevistaRestante(ymStr) {
    const pago = faturasPagasTotal(ymStr);
    return Math.max(0, Math.round((faturaPrevistaTotal(ymStr) - pago) * 100) / 100);
  }
  // Valor do item "Cartão (fatura)" para PROJEÇÃO (usa a prevista). Pagamento/saldo usa autoCartaoValue.
  function autoCartaoProjetado(ymStr) {
    const rest = faturaPrevistaRestante(ymStr);
    return rest !== 0 ? -rest : null;
  }

  // Mês da FATURA VIGENTE (a que o usuário está pagando agora) = mês seguinte ao atual, avançando
  // na DATA DE FECHAMENTO: assim que o 1º cartão fecha (menor closingDay) o ciclo do mês vira, ou se
  // a fatura já está toda paga. É o "mês de trabalho" padrão do app (o usuário trabalha um mês à frente).
  function faturaVigenteYm() {
    const ymAtual = U.ymHoje();
    const cartoes = (state.accounts || []).filter(a => a.type === "cartao");
    const closingDays = cartoes.filter(a => a.closingDay).map(a => Number(a.closingDay));
    const minFech = closingDays.length ? Math.min(...closingDays) : 31;
    const diaHoje = new Date().getDate();
    const fechou = (ym) => {
      const sp = U.ymAdd(ym, -1); // mês de gasto dessa fatura
      if (sp < ymAtual) return true;
      if (sp > ymAtual) return false;
      return diaHoje >= minFech;
    };
    let ym = U.ymAdd(ymAtual, 1), g = 0;
    while (g++ < 12 && (fechou(ym) || (faturaTotal(ym, null) > 0 && faturaRestante(ym, null) === 0))) {
      ym = U.ymAdd(ym, 1);
    }
    return ym;
  }

  // ---------- Cartão: fatura por mês = fixo (parcelas) + dia a dia (variável) + previsão ----------
  // Base = FATURA (tx.ym): parcelas são por fatura, então tudo é somado por mês de fatura. Separa o
  // FIXO (parcelas, já comprometido) do DIA A DIA (avulsas + pedágio, variável). O "previsto" é a média
  // do dia a dia das faturas anteriores fechadas. Serve para ver se o variável estourou o previsto.
  function cartaoEhParcela(tx) {
    if (tx.groupId) return true; // parcelas novas compartilham groupId
    const m = /\s(\d{1,3})\/(\d{1,3})$/.exec(tx.desc || ""); // fallback: sufixo " NN/MM" com MM > 1
    return !!(m && Number(m[2]) > 1);
  }
  function cartaoFaturaPorMes() {
    const map = {}; // { ym: { fixo, dia } }
    for (const tx of (state.cardTx || [])) {
      const ym = tx.ym;
      if (!/^\d{4}-\d{2}$/.test(ym || "")) continue;
      if (!map[ym]) map[ym] = { fixo: 0, dia: 0 };
      if (cartaoEhParcela(tx)) map[ym].fixo += tx.value || 0;
      else map[ym].dia += tx.value || 0;
    }
    return map;
  }
  // Devolve { linhas, futuras }. linhas = últimas nPast faturas COM valor + a fatura vigente; futuras =
  // próximas nFut faturas (fixo já conhecido + dia a dia estimado). Cada item:
  //   { ym, fixo, diaReal, diaPrev, total, totalPrev, isAtual, futuro, status, diff, falta }
  //   status: over (variável passou) / under (dentro) / prog (fatura vigente parcial) / nobase / futuro.
  function cartaoPrevistoRealizado(nPast = 3, nFut = 3) {
    const map = cartaoFaturaPorMes();
    const mesAtual = faturaVigenteYm(); // fatura em andamento (o que você paga a seguir)
    if (!map[mesAtual]) map[mesAtual] = { fixo: 0, dia: 0 };
    const r2 = v => Math.round(v * 100) / 100;
    if (!Object.values(map).some(v => v.fixo > 0 || v.dia > 0)) return { linhas: [], futuras: [] };
    // Previsto do dia a dia = MÉDIA PONDERADA das últimas (até JANELA_PREV) faturas fechadas com dia a
    // dia, com os meses RECENTES pesando mais (peso linear: mais recente × N, ... , mais antigo da janela
    // × 1). Assim a previsão acompanha a tendência atual em vez de ser diluída pelos meses antigos (que
    // costumam ser mais baratos) — antes era média simples de TUDO e mostrava "passou" quase todo mês.
    const JANELA_PREV = 3;
    function mediaPonderadaDia(ymsAsc) {
      const janela = ymsAsc.slice(-JANELA_PREV); // só os últimos meses; recentes por último (peso maior)
      if (!janela.length) return null;
      let soma = 0, somaW = 0;
      janela.forEach((ym, i) => { const w = i + 1; soma += (map[ym].dia || 0) * w; somaW += w; });
      return somaW ? r2(soma / somaW) : null;
    }
    // Previsto do mês: POR MÊS (se setado) → META padrão (global) → média ponderada da janela.
    const manGlobal = previstoCartao();
    function previstoDe(ym, media) {
      const pm = previstoCartaoDe(ym);
      if (pm != null) return pm;
      if (manGlobal != null) return manGlobal;
      return media;
    }
    const fechadasComDia = Object.keys(map).filter(ym => ym < mesAtual && map[ym].dia > 0).sort();
    const mediaFech = mediaPonderadaDia(fechadasComDia);

    function linhaDe(ym, futuro) {
      const f = map[ym] || { fixo: 0, dia: 0 };
      const fixo = r2(f.fixo);
      if (futuro) {
        const diaEst = previstoDe(ym, mediaFech);
        return { ym, fixo, diaReal: diaEst, diaPrev: diaEst, total: r2(fixo + (diaEst || 0)), totalPrev: r2(fixo + (diaEst || 0)), isAtual: false, futuro: true, status: "futuro", diff: 0, falta: 0 };
      }
      const anteriores = Object.keys(map).filter(x => x < ym && x < mesAtual && map[x].dia > 0).sort();
      const diaPrev = previstoDe(ym, mediaPonderadaDia(anteriores));
      const diaReal = r2(f.dia);
      const isAtual = ym === mesAtual;
      let status = "nobase", diff = 0, falta = 0;
      if (diaPrev != null) {
        diff = r2(diaReal - diaPrev);
        if (isAtual) { status = diaReal > diaPrev ? "over" : "prog"; falta = Math.max(0, r2(diaPrev - diaReal)); }
        else { status = diaReal > diaPrev ? "over" : "under"; }
      }
      return { ym, fixo, diaReal, diaPrev, total: r2(fixo + diaReal), totalPrev: diaPrev != null ? r2(fixo + diaPrev) : null, isAtual, futuro: false, status, diff, falta };
    }

    const linhas = [];
    for (let i = nPast; i >= 1; i--) { const ym = U.ymAdd(mesAtual, -i); const f = map[ym]; if (f && (f.fixo > 0 || f.dia > 0)) linhas.push(linhaDe(ym, false)); }
    linhas.push(linhaDe(mesAtual, false));
    const futuras = [];
    for (let i = 1; i <= nFut; i++) {
      const ym = U.ymAdd(mesAtual, i);
      const f = map[ym];
      if (!((f && f.fixo > 0) || previstoDe(ym, mediaFech) != null)) continue; // nada a mostrar nesse mês
      futuras.push(linhaDe(ym, true));
    }
    return { linhas, futuras };
  }

  // Janela de pagamento (dia 28 de um mês → dia 10 do seguinte): despesas fixas + faturas de cartão que
  // vencem nessa faixa e ainda estão PENDENTES. Ancorada em hoje: se hoje <= 10, a janela é a que começou
  // no dia 28 do mês passado; senão, a que começa no dia 28 deste mês. Devolve { iniISO, fimISO, itens }.
  function janelaPagamento() {
    const diaHoje = new Date().getDate();
    const ymHoje = U.ymHoje();
    const ymA = diaHoje <= 10 ? U.ymAdd(ymHoje, -1) : ymHoje; // mês do "28"
    const ymB = U.ymAdd(ymA, 1);                              // mês do "10"
    const lastDay = (ym) => { const { y, m } = U.ymParse(ym); return new Date(y, m, 0).getDate(); };
    const iso = (ym, dia) => ym + "-" + String(Math.min(dia, lastDay(ym))).padStart(2, "0");
    const hojeISO = U.hojeISO();
    const itens = [];

    // Despesas fixas do fluxo com dia de vencimento na faixa (28..fim do mês A) ou (1..10 do mês B).
    const pA = U.ymParse(ymA), pB = U.ymParse(ymB);
    for (const it of state.flowItems) {
      if (it.kind !== "despesa" || it.autoCartao) continue;
      if (it.dueDay == null || it.dueDay === "") continue;
      const diaA = U.diaVencimento(it.dueDay, pA.y, pA.m);
      const diaB = U.diaVencimento(it.dueDay, pB.y, pB.m);
      let ym = null, dia = null;
      if (diaA != null && diaA >= 28) { ym = ymA; dia = diaA; }
      else if (diaB != null && diaB <= 10) { ym = ymB; dia = diaB; }
      else continue;
      const c = getCell(it.id, ym);
      if (c && c.status && c.status !== "PENDENTE") continue; // já pago
      const v = plannedValue(it, ym);
      if (v == null || v >= 0) continue; // só despesa (valor negativo)
      itens.push({ tipo: "flow", id: it.id, ym, nome: it.name, dia, dataISO: iso(ym, dia), valor: Math.abs(v) });
    }

    // Faturas de cartão que vencem na janela (pelo dia de vencimento do cartão) e ainda têm saldo.
    for (const a of state.accounts) {
      if (a.type !== "cartao" || a.dueDay == null) continue;
      const d = Number(a.dueDay);
      let ym = null;
      if (d >= 28) ym = ymA;
      else if (d >= 1 && d <= 10) ym = ymB;
      else continue;
      const rest = faturaRestante(ym, a.id);
      if (rest <= 0.005) continue;
      itens.push({ tipo: "fatura", id: a.id, ym, nome: "Fatura " + a.name, dia: d, dataISO: iso(ym, d), valor: rest });
    }

    itens.sort((x, y) => x.dataISO.localeCompare(y.dataISO));
    for (const i of itens) i.atrasado = i.dataISO < hojeISO;
    return { iniISO: iso(ymA, 28), fimISO: iso(ymB, 10), itens };
  }

  // Valor planejado do mês (ignora status) — usado no painel do mês
  function plannedValue(item, ymStr) {
    const c = getCell(item.id, ymStr);
    if (c && c.value != null) return c.value;
    if (item.autoCartao) {
      const v = autoCartaoProjetado(ymStr);
      if (v != null) return v;
    }
    if (!inRangeRaw(item, ymStr)) return null;
    return item.defaultValue;
  }

  // Valor para projeção de saldo: célula PAGO/RECEBIDO sem valor vale 0 (igual à planilha)
  function projectedValue(item, ymStr) {
    const c = getCell(item.id, ymStr);
    // Marcado como Pago/Recebido NÃO conta mais na projeção — mesmo que tenha valor digitado no mês
    // (o valor já foi para o saldo via settledValue). Por isso o status vem ANTES do valor.
    if (c && c.status && c.status !== "PENDENTE") return 0;
    if (c && c.value != null) return c.value;
    if (item.autoCartao) {
      // PROJEÇÃO usa a fatura PREVISTA (fixo + dia a dia previsto); o pagamento/saldo usa o real.
      const v = autoCartaoProjetado(ymStr);
      if (v != null) return v;
    }
    if (!inRangeRaw(item, ymStr)) return null;
    return item.defaultValue;
  }

  function monthTotal(ymStr, fn) {
    let t = 0;
    for (const it of state.flowItems) {
      const v = (fn || projectedValue)(it, ymStr);
      if (v != null) t += v;
    }
    return t;
  }

  // Receita e despesa TOTAIS (cheias, valores do fluxo) de um mês — para o gráfico receita x despesa.
  // Usa plannedValue (ignora status, mostra o total planejado). A fatura entra pela cheia do mês.
  function receitaDespesaMes(ymStr) {
    // Meses anteriores ao início dos dados reais (settings.fluxoDesde) ficam ZERADOS no gráfico
    // (antes disso o fluxo não estava na automação, então a projeção não vale).
    const desde = state.settings && state.settings.fluxoDesde;
    if (desde && ymStr < desde) return { receita: 0, despesa: 0 };
    let receita = 0, despesa = 0;
    for (const it of state.flowItems) {
      if (it.autoCartao) { despesa += faturaTotal(ymStr, null); continue; }
      const v = plannedValue(it, ymStr);
      if (v == null) continue;
      if (v > 0) receita += v; else despesa += -v;
    }
    return { receita: Math.round(receita * 100) / 100, despesa: Math.round(despesa * 100) / 100 };
  }
  function receitaDespesaSerie(ano) {
    const serie = [];
    for (let m = 1; m <= 12; m++) {
      const ym = U.ym(ano, m);
      const rd = receitaDespesaMes(ym);
      serie.push({ ym, receita: rd.receita, despesa: rd.despesa });
    }
    return serie;
  }

  // Parcelas de empréstimo AINDA A RECEBER (ABERTO) que vencem no mês — dinheiro que vai entrar na
  // conta. Não estão nos flowItems (o empréstimo é uma estrutura à parte), então precisam ser somadas
  // à parte na projeção do saldo (as PAGAS já entram no saldoContaAtual; contamos só as ABERTAS).
  function loansAReceberMes(ymStr) {
    let t = 0;
    for (const l of state.loans) {
      for (const p of (l.items || [])) {
        if (p.status === "ABERTO" && p.due && p.due.slice(0, 7) === ymStr) t += (p.value || 0);
      }
    }
    return Math.round(t * 100) / 100;
  }

  // Cascata do Fluxo Anual: para cada mês (do mês ATUAL até dez do ano pedido), devolve o saldo
  // INICIAL (= saldo na conta no começo do mês) e o FINAL (= inicial + resultado do mês). O saldo
  // inicial do mês atual é o `saldoContaAtual` (o mesmo do Dashboard); o inicial de cada mês seguinte
  // é o FINAL do mês anterior — o dinheiro "passa" de um mês pro outro (projeção). Meses passados e
  // sem saldo informado ficam de fora (undefined). Devolve um mapa { ym: {ini, end} }.
  function fluxoCascataSerie(ano) {
    const map = {};
    const base = saldoContaAtual();
    if (base == null) return map;
    const startYm = U.ymHoje();
    const fimYm = U.ym(ano, 12);
    if (U.ymCmp(fimYm, startYm) < 0) return map; // ano inteiro no passado
    let ini = base, cur = startYm, g = 0;
    while (U.ymCmp(cur, fimYm) <= 0 && g++ < 48) {
      const end = Math.round((ini + monthTotal(cur) + loansAReceberMes(cur)) * 100) / 100;
      map[cur] = { ini: Math.round(ini * 100) / 100, end };
      ini = end;
      cur = U.ymAdd(cur, 1);
    }
    return map;
  }

  // Saldo acumulado.
  // Se o usuário informou o saldo em conta (settings.conta = {ym, valor}), a projeção
  // parte desse valor real: saldo(mês âncora) = valor informado + pendências do próprio mês.
  // Sem âncora, acumula do zero desde o anoInicial (comportamento da planilha).
  function contaAncoraYm() {
    const c = state.settings.conta;
    if (!c) return null;
    return c.at ? c.at.slice(0, 7) : (c.ym || null);
  }

  function saldoSerie(ano) {
    const anchor = state.settings.conta;
    const anchorYm = contaAncoraYm();
    const serie = [];
    let s = 0;
    let cur = U.ym(state.settings.anoInicial, 1);
    const fim = U.ym(ano, 12);
    while (U.ymCmp(cur, fim) <= 0) {
      if (anchor && anchorYm === cur) s = anchor.valor;
      s += monthTotal(cur);
      if (U.ymParse(cur).y === ano) serie.push({ ym: cur, saldo: s });
      cur = U.ymAdd(cur, 1);
    }
    return serie;
  }

  // Projeção do saldo a partir de hoje: começa no saldo atual real da conta e soma, mês a mês,
  // só o que ainda está pendente (itens já Pagos/Recebidos contam 0). Usada no dashboard —
  // fica coerente com o "Saldo em conta" e não mostra meses passados acumulando do zero.
  function saldoProjecaoSerie() {
    const start = U.ymHoje();
    const fim = U.ym(U.ymParse(start).y, 12);
    const base = saldoContaAtual();
    const serie = [];
    let s = base != null ? base : 0;
    let cur = start;
    while (U.ymCmp(cur, fim) <= 0) {
      // projectedValue: Pago/Recebido = 0. Soma também os empréstimos ABERTOS a receber no mês.
      s += monthTotal(cur) + loansAReceberMes(cur);
      serie.push({ ym: cur, saldo: Math.round(s * 100) / 100 });
      cur = U.ymAdd(cur, 1);
    }
    return serie;
  }

  // Saldo atual da conta: parte do valor informado e aplica tudo que já foi realizado depois —
  // itens do fluxo marcados Pago/Recebido e lançamentos via pix/débito/transferência.
  // É recalculado a cada tela (determinístico), então funciona bem com a sincronização.
  function saldoContaAtual() {
    const c = state.settings.conta;
    if (!c) return null;
    const anchorAt = c.at || (c.ym ? c.ym + "-01T00:00:00.000Z" : null);
    let s = c.valor;
    for (const key in state.flowCells) {
      const cell = state.flowCells[key];
      if (!cell || !cell.status || cell.status === "PENDENTE") continue;
      if (cell.settledValue != null && cell.settledAt && (!anchorAt || cell.settledAt > anchorAt)) {
        s += cell.settledValue;
      }
    }
    for (const t of state.transactions) {
      const at = t.createdAt || (t.date ? t.date + "T12:00:00.000Z" : null);
      if (at && (!anchorAt || at > anchorAt)) s += t.value;
    }
    // Parcelas de empréstimo recebidas (PAGO) depois da âncora entram no saldo, igual às
    // receitas do fluxo marcadas Recebido — assim marcar PAGO some do "a receber" e cai no saldo.
    for (const l of state.loans) {
      for (const p of (l.items || [])) {
        if (p.status === "PAGO" && p.settledAt && (!anchorAt || p.settledAt > anchorAt)) s += (p.value || 0);
      }
    }
    // Faturas de cartão pagas depois da âncora saem do saldo (o dinheiro saiu da conta).
    for (const k in (state.faturasPagas || {})) {
      const p = state.faturasPagas[k];
      if (p && p.value != null && p.at && (!anchorAt || p.at > anchorAt)) s -= p.value;
    }
    return Math.round(s * 100) / 100;
  }

  function saldoAcumuladoAte(ymStr) {
    const { y } = U.ymParse(ymStr);
    const serie = saldoSerie(y);
    const p = serie.find(p => p.ym === ymStr);
    return p ? p.saldo : 0;
  }

  // Saldo acumulado projetado — parte do saldo real da conta HOJE e projeta mês a mês,
  // somando só o que ainda falta (projectedValue: itens já Pagos/Recebidos contam 0, pois
  // já estão embutidos no saldo em conta). Mesma projeção do dashboard (saldoProjecaoSerie),
  // então o mês atual fecha idêntico ao "Acumulado do mês". Com tudo quitado no mês, o
  // acumulado é igual ao próprio saldo em conta. Meses já realizados (antes do atual) ficam
  // vazios. Sem saldo em conta informado, cai no saldoSerie antigo (estilo planilha).
  function saldoAcumuladoSerie(ano) {
    const base = saldoContaAtual();
    if (base == null) return saldoSerie(ano);
    const start = U.ymHoje();
    const fimAno = U.ym(ano, 12);
    const map = {};
    let s = base;
    let cur = start;
    while (U.ymCmp(cur, fimAno) <= 0) {
      s = Math.round((s + monthTotal(cur) + loansAReceberMes(cur)) * 100) / 100;
      map[cur] = s;
      cur = U.ymAdd(cur, 1);
    }
    const serie = [];
    for (let m = 1; m <= 12; m++) {
      const ym = U.ym(ano, m);
      serie.push({ ym, saldo: map[ym] != null ? map[ym] : null });
    }
    return serie;
  }

  // ---------- Lançamentos ----------
  function addTransaction(tx) {
    if (!tx.createdAt) tx.createdAt = new Date().toISOString();
    state.transactions.push(tx);
    save();
  }
  function removeTransaction(id) {
    state.transactions = state.transactions.filter(t => t.id !== id);
    save();
  }
  function txDoMes(ymStr) {
    return state.transactions
      .filter(t => t.date && t.date.slice(0, 7) === ymStr)
      .sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  // ---------- Despesas por categoria (fluxo planejado + lançamentos) ----------
  function despesasPorCategoria(ymStr) {
    const mapa = {};
    for (const it of state.flowItems) {
      if (it.kind !== "despesa") continue;
      const v = plannedValue(it, ymStr);
      if (v != null && v < 0) mapa[it.categoryId] = (mapa[it.categoryId] || 0) + Math.abs(v);
    }
    for (const t of txDoMes(ymStr)) {
      if (t.value < 0) mapa[t.categoryId || "outros"] = (mapa[t.categoryId || "outros"] || 0) + Math.abs(t.value);
    }
    return mapa;
  }

  function catName(id) {
    const c = state.categories.find(c => c.id === id);
    return c ? c.name : "Sem categoria";
  }
  function accName(id) {
    const a = state.accounts.find(a => a.id === id);
    return a ? a.name : "—";
  }

  // ---------- Investimentos ----------
  function inv() { return state.investments; }
  function invAsset(id) { return inv().assets.find(a => a.id === id); }

  // ---------- Aportes (compras) de ações/FIIs — histórico + estorno ----------
  // Registra uma compra: recalcula o preço médio ponderado E guarda o registro em a.aportes,
  // pra ter o histórico e poder estornar depois. Devolve o registro criado.
  function registrarAporte(assetId, { date, qty, price, kind } = {}) {
    const a = invAsset(assetId);
    if (!a || !(qty > 0) || price == null) return null;
    if (!Array.isArray(a.aportes)) a.aportes = [];
    const qtyBefore = a.qty, avgBefore = a.avgPrice;
    const antigo = a.avgPrice != null ? a.avgPrice : price;
    const avgAfter = Math.round(((antigo * a.qty + price * qty) / (a.qty + qty)) * 100) / 100;
    a.avgPrice = avgAfter;
    a.qty = a.qty + qty;
    const rec = { id: U.id(), date: date || U.hojeISO(), qty, price, avgBefore, avgAfter, qtyBefore, qtyAfter: a.qty, kind: kind || "aporte" };
    a.aportes.push(rec);
    save();
    return rec;
  }

  // Estorna (remove) um aporte registrado: desfaz sua contribuição no preço médio ponderado.
  // Quando é o ÚLTIMO aporte e nada mudou desde então, volta EXATAMENTE ao estado anterior gravado
  // (sem arredondamento); senão faz a conta inversa da média. Se zerar as cotas, remove o ativo.
  function estornarAporte(assetId, aporteId) {
    const a = invAsset(assetId);
    if (!a || !Array.isArray(a.aportes) || !a.aportes.length) return false;
    const idx = a.aportes.findIndex(r => r.id === aporteId);
    if (idx < 0) return false;
    const rec = a.aportes[idx];
    const ehUltimo = idx === a.aportes.length - 1 && a.qty === rec.qtyAfter;
    if (ehUltimo) {
      if (!(rec.qtyBefore > 0)) { inv().assets = inv().assets.filter(x => x.id !== a.id); save(); return true; }
      a.qty = rec.qtyBefore; a.avgPrice = rec.avgBefore;
      a.aportes.splice(idx, 1); save(); return true;
    }
    const novaQty = a.qty - rec.qty;
    if (novaQty <= 0) { inv().assets = inv().assets.filter(x => x.id !== a.id); save(); return true; }
    a.avgPrice = Math.round(((a.avgPrice * a.qty - rec.price * rec.qty) / novaQty) * 100) / 100;
    a.qty = novaQty;
    a.aportes.splice(idx, 1); save(); return true;
  }

  // Estorno manual (aporte que não está no histórico): informa qtd + preço da compra a desfazer.
  function estornarAporteManual(assetId, { qty, price } = {}) {
    const a = invAsset(assetId);
    if (!a || !(qty > 0) || price == null) return false;
    const novaQty = a.qty - qty;
    if (novaQty < 0) return false;
    if (novaQty === 0) { inv().assets = inv().assets.filter(x => x.id !== a.id); save(); return true; }
    a.avgPrice = Math.round(((a.avgPrice * a.qty - price * qty) / novaQty) * 100) / 100;
    a.qty = novaQty;
    save(); return true;
  }

  // Redefine o histórico de aportes para um único registro-base (usado quando o usuário edita a
  // posição à mão ou importa — os aportes antigos deixam de bater com a nova posição).
  function resetAporteBaseline(assetId, kind) {
    const a = invAsset(assetId);
    if (!a) return;
    a.aportes = (a.qty > 0)
      ? [{ id: U.id(), date: null, qty: a.qty, price: a.avgPrice, avgBefore: null, avgAfter: a.avgPrice, qtyBefore: 0, qtyAfter: a.qty, kind: kind || "ajuste" }]
      : [];
  }

  // Cotação efetiva de um ticker: a MANUAL (informada pelo usuário) tem prioridade sobre a automática,
  // porque é para tickers que as fontes não trazem (ex.: Fiagro). Devolve o mesmo formato { price,
  // prevClose, name, source, updatedAt } com source "manual" quando é manual.
  function quoteFor(ticker) {
    const man = inv().quotesManual || {};
    const m = man[ticker];
    if (m && m.price != null) return { price: m.price, prevClose: m.price, name: m.name || ticker, source: "manual", updatedAt: m.at || null };
    return inv().quotes[ticker] || null;
  }
  function setQuoteManual(ticker, price, name) {
    if (!ticker || price == null || !(price > 0)) return;
    if (!inv().quotesManual) inv().quotesManual = {};
    inv().quotesManual[ticker] = { price: Math.round(price * 100) / 100, name: name || undefined, at: Date.now() };
    save();
  }
  function removeQuoteManual(ticker) {
    if (inv().quotesManual) delete inv().quotesManual[ticker];
    save();
  }
  function rvTotal() {
    let t = 0;
    for (const a of inv().assets) {
      const q = quoteFor(a.ticker);
      if (q) t += q.price * a.qty;
    }
    return t;
  }
  function rfTotal() {
    return inv().fixed.reduce((s, f) => s + (f.value || 0), 0);
  }

  // Rentabilidade da carteira de ações/FIIs: compara o valor atual (cotação) com o preço pago.
  // Considera só ativos que têm preço médio informado e cotação. Retorna null se não houver base.
  function carteiraRentabilidade() {
    let custo = 0, atual = 0, temBase = false;
    for (const a of inv().assets) {
      const q = quoteFor(a.ticker);
      if (a.avgPrice == null || a.avgPrice <= 0 || !q) continue;
      temBase = true;
      custo += a.avgPrice * a.qty;
      atual += q.price * a.qty;
    }
    if (!temBase || custo <= 0) return null;
    const ganho = atual - custo;
    return { custo, atual, ganho, pct: (ganho / custo) * 100 };
  }

  // Guarda cotações novas e registra o snapshot do dia no histórico (com custo/rentabilidade para o
  // gráfico de rentabilidade ao longo do tempo).
  function saveQuotes(mapa) {
    Object.assign(inv().quotes, mapa);
    const hoje = U.hojeISO();
    const rv = rvTotal(), rf = rfTotal();
    const rent = carteiraRentabilidade();
    const snap = {
      date: hoje, rv: Math.round(rv * 100) / 100, rf: Math.round(rf * 100) / 100, total: Math.round((rv + rf) * 100) / 100,
      custo: rent ? Math.round(rent.custo * 100) / 100 : null,
      pct: rent ? Math.round(rent.pct * 100) / 100 : null
    };
    const idx = inv().history.findIndex(h => h.date === hoje);
    if (idx >= 0) inv().history[idx] = snap; else inv().history.push(snap);
    if (inv().history.length > 730) inv().history = inv().history.slice(-730);
    save();
  }

  // Série da rentabilidade da carteira (%) ao longo do tempo, a partir do histórico de snapshots.
  // Snapshots novos já guardam `pct`; os antigos (sem custo) são estimados com o custo ATUAL (as
  // posições costumam ser estáveis) — vira exato conforme novos pontos vão sendo gravados.
  function rentabilidadeSerie() {
    const r = carteiraRentabilidade();
    const custoAtual = r ? r.custo : null;
    const out = [];
    for (const h of inv().history) {
      const custoRef = h.custo != null ? h.custo : custoAtual;
      let pct = h.pct, ganho = null;
      if (h.rv != null && custoRef && custoRef > 0) {
        ganho = Math.round((h.rv - custoRef) * 100) / 100;
        if (pct == null) pct = Math.round(((h.rv - custoRef) / custoRef) * 10000) / 100;
      }
      if (pct != null) out.push({ ym: h.date, saldo: pct, ganho });
    }
    return out;
  }

  // Dividendos: guarda o histórico por cota de cada ativo ({ ticker: {list:[{value,payDate}], updatedAt} }).
  function saveDividends(mapa) {
    if (!inv().dividends) inv().dividends = {};
    Object.assign(inv().dividends, mapa);
    save();
  }
  // Mês a partir do qual contamos os dividendos (o usuário comprou as cotas). Padrão: início do ano atual.
  function divSince() {
    return (inv().divSince) || (U.ymHoje().slice(0, 4) + "-01");
  }
  function setDivSince(ym) { inv().divSince = ym; save(); }

  // Dividendos lançados MANUALMENTE pelo usuário (ele registra assim que recebe). São a fonte de
  // verdade do ticker: têm prioridade sobre a busca automática e NÃO são sobrescritos ao atualizar
  // cotações. Estrutura: { ticker: [{ id, value (por cota), payDate }] }.
  function dividendosManuais() {
    const i = inv();
    if (!i.dividendsManual) i.dividendsManual = {};
    return i.dividendsManual;
  }
  function addDividendoManual(ticker, entry) {
    const m = dividendosManuais();
    if (!m[ticker]) m[ticker] = [];
    // Guarda o TOTAL recebido e a QTD de cotas do momento — assim aportar (mudar a qtd) não recalcula
    // o histórico. `value` = por cota (só pra exibir/derivar).
    m[ticker].push({
      id: U.id(), value: entry.value,
      total: entry.total != null ? entry.total : null,
      qty: entry.qty != null ? entry.qty : null,
      payDate: entry.payDate
    });
    m[ticker].sort((a, b) => (a.payDate < b.payDate ? -1 : 1));
    save();
  }
  function removeDividendoManual(ticker, id) {
    const m = dividendosManuais();
    if (m[ticker]) {
      m[ticker] = m[ticker].filter(x => x.id !== id);
      if (!m[ticker].length) delete m[ticker];
      save();
    }
  }
  // Zera TODOS os dividendos (manuais + os buscados automaticamente) — começar do zero.
  function clearDividendos() {
    inv().dividends = {};
    inv().dividendsManual = {};
    save();
  }

  // Token da API brapi.dev (cotações + dividendos). NÃO é travado por domínio — é uma credencial
  // pessoal da conta do usuário, então NÃO fica no código público: vive nos dados (settings), que
  // sincronizam de forma privada pelo Gist. O usuário cola uma vez em Configurações e vale em todos
  // os aparelhos.
  function brapiToken() { return (state.settings && state.settings.brapiToken) || ""; }
  function setBrapiToken(t) { state.settings.brapiToken = (t || "").trim() || null; save(); }

  // Resumo dos dividendos: SÓ os lançamentos MANUAIS do usuário (a fonte de verdade). Soma tudo que
  // ele lançou por ativo (por cota × cotas), sem filtro de mês — o total só muda quando ele lança ou
  // remove algo. Lista só os ativos que têm lançamento. Guarda a data do último pagamento por ativo.
  // Ignora datas futuras. Também o total geral e o yield sobre o patrimônio em ações/FIIs.
  function dividendosResumo() {
    const man = inv().dividendsManual || {};
    const hoje = U.hojeISO();
    const linhas = [];
    let total = 0, ultimoDisponivel = null;
    for (const a of inv().assets) {
      const list = man[a.ticker] || [];
      if (!list.length) continue; // só ativos com lançamento manual
      let ultimoPay = null, tAtivo = 0, n = 0;
      const lancs = [];
      for (const x of list) {
        if (!x.payDate || x.payDate > hoje) continue; // ignora provento com data futura
        // Total do lançamento = o que foi GRAVADO (fixo); lançamentos antigos (sem total) caem no
        // por-cota × qtd ATUAL como aproximação (o usuário pode relançar pra ficar exato).
        const qty = x.qty != null ? x.qty : a.qty;
        const tl = x.total != null ? x.total : (x.value != null ? Math.round(x.value * a.qty * 100) / 100 : 0);
        tAtivo += tl; n++;
        lancs.push({ id: x.id, payDate: x.payDate, value: x.value, qty, total: tl });
        if (!ultimoPay || x.payDate > ultimoPay) ultimoPay = x.payDate;
        if (!ultimoDisponivel || x.payDate > ultimoDisponivel) ultimoDisponivel = x.payDate;
      }
      if (n === 0) continue;
      tAtivo = Math.round(tAtivo * 100) / 100;
      total += tAtivo;
      linhas.push({ ticker: a.ticker, type: a.type, qty: a.qty, total: tAtivo, n, ultimoPay, lancs });
    }
    total = Math.round(total * 100) / 100;
    const patr = rvTotal();
    const yieldPct = patr > 0 ? (total / patr) * 100 : null;
    linhas.sort((a, b) => b.total - a.total || (a.ticker < b.ticker ? -1 : 1));
    return { linhas, total, yieldPct, ultimoDisponivel };
  }

  // Aportes do ano: soma do item de fluxo cujo nome contém "invest" (valores negativos = dinheiro aplicado)
  function aportesDoAno(ano) {
    let t = 0;
    for (const it of state.flowItems) {
      if (it.kind !== "despesa" || !/invest/i.test(it.name)) continue;
      for (let m = 1; m <= 12; m++) {
        const v = plannedValue(it, U.ym(ano, m));
        if (v != null && v < 0) t += Math.abs(v);
      }
    }
    return t;
  }

  // ---------- Combustível (controle de consumo) ----------
  // Cada abastecimento: { id, date, odometer, liters, pricePerLiter, total, fuelType, local, toll, obs, full }.
  // Registros só de pedágio (sem abastecer) têm liters null/0 e guardam apenas o toll.
  // Ordenados do mais antigo ao mais novo (por data; hodômetro como desempate).
  function fuelEntries() {
    return (state.fuel && state.fuel.entries ? state.fuel.entries : []).slice().sort((a, b) => {
      const d = (a.date || "").localeCompare(b.date || "");
      if (d !== 0) return d;
      return (a.odometer || 0) - (b.odometer || 0);
    });
  }

  function addFuel(e) {
    if (!state.fuel) state.fuel = { entries: [] };
    state.fuel.entries.push({ id: U.id(), ...e });
    save();
  }
  // Insere vários de uma vez (importação): um único save no fim.
  function addFuelMany(list) {
    if (!state.fuel) state.fuel = { entries: [] };
    for (const e of list) state.fuel.entries.push({ id: U.id(), ...e });
    save();
  }
  function updateFuel(id, patch) {
    const e = (state.fuel.entries || []).find(x => x.id === id);
    if (e) { Object.assign(e, patch); save(); }
  }
  function removeFuel(id) {
    state.fuel.entries = (state.fuel.entries || []).filter(x => x.id !== id);
    save();
  }
  function clearFuel() {
    if (!state.fuel) state.fuel = { entries: [] };
    state.fuel.entries = [];
    save();
  }

  // Consumo pelo método correto "tanque cheio → tanque cheio": a distância desde o último
  // tanque cheio dividida pelos litros abastecidos no intervalo (somando abastecimentos parciais).
  // Só calcula quando o intervalo não mistura combustíveis diferentes. Abastecimentos parciais
  // não geram um número próprio (contam para o próximo tanque cheio). `dist` é a distância bruta
  // desde o registro com hodômetro anterior (para exibição).
  function fuelEntriesComputed() {
    const list = fuelEntries();
    let prevKm = null;              // último hodômetro conhecido (para dist bruta)
    let lastFullKm = null;         // hodômetro do último tanque cheio
    let segLiters = 0, segPaid = 0, segFuel = null, segMixed = false;
    return list.map((e) => {
      const temAbast = e.liters != null && e.liters > 0 && e.odometer != null;
      let dist = null, kmL = null, segDist = null, segLitersOut = null, custoKm = null;
      if (e.odometer != null && prevKm != null && e.odometer > prevKm) dist = e.odometer - prevKm;

      if (temAbast) {
        if (lastFullKm != null) {
          segLiters += e.liters;
          segPaid += (e.total || 0);
          if (segFuel != null && e.fuelType && e.fuelType !== segFuel) segMixed = true;
        }
        const cheio = e.full !== false;
        if (cheio) {
          if (lastFullKm != null && e.odometer > lastFullKm && segLiters > 0 && !segMixed) {
            segDist = e.odometer - lastFullKm;
            segLitersOut = segLiters;
            kmL = segDist / segLiters;
            if (segDist > 0) custoKm = segPaid / segDist;
          }
          lastFullKm = e.odometer; segLiters = 0; segPaid = 0; segFuel = e.fuelType || null; segMixed = false;
        }
      }
      if (e.odometer != null) prevKm = e.odometer;
      return { ...e, dist, kmL, segDist, segLiters: segLitersOut, custoKm };
    });
  }

  function fuelStats(ym) {
    const alvo = ym || U.ymHoje();
    const comp = fuelEntriesComputed();
    const validos = comp.filter(e => e.kmL != null);
    const distValida = validos.reduce((s, e) => s + e.segDist, 0);
    const litrosValidos = validos.reduce((s, e) => s + e.segLiters, 0);
    const pagoValido = validos.reduce((s, e) => s + (e.custoKm != null ? e.custoKm * e.segDist : 0), 0);
    const consumoMedio = litrosValidos > 0 ? distValida / litrosValidos : null;
    const ultimoConsumo = validos.length ? validos[validos.length - 1].kmL : null;
    const custoKmMedio = distValida > 0 ? pagoValido / distValida : null;

    const doMes = comp.filter(e => (e.date || "").slice(0, 7) === alvo);
    const abastMes = doMes.filter(e => e.liters != null && e.liters > 0);
    const gastoMes = abastMes.reduce((s, e) => s + (e.total || 0), 0);
    const litrosMes = abastMes.reduce((s, e) => s + (e.liters || 0), 0);
    const precoMedioMes = litrosMes > 0 ? gastoMes / litrosMes : null;
    const kmMes = doMes.reduce((s, e) => s + (e.dist || 0), 0);
    const tollMes = doMes.reduce((s, e) => s + (e.toll || 0), 0);

    const gastoTotal = comp.reduce((s, e) => s + (e.total || 0), 0);
    const tollTotal = comp.reduce((s, e) => s + (e.toll || 0), 0);
    const nAbast = comp.filter(e => e.liters != null && e.liters > 0).length;
    return {
      consumoMedio, ultimoConsumo, custoKmMedio,
      gastoMes, litrosMes, precoMedioMes, kmMes, tollMes,
      gastoTotal, tollTotal, nAbast, nMes: abastMes.length
    };
  }

  // Gasto por mês (combustível e pedágio separados), do mais antigo ao mais novo
  function fuelGastoPorMes() {
    const comp = fuelEntriesComputed();
    const map = {};
    for (const e of comp) {
      const ym = (e.date || "").slice(0, 7);
      if (!ym) continue;
      if (!map[ym]) map[ym] = { ym, comb: 0, toll: 0, litros: 0, km: 0 };
      map[ym].comb += e.total || 0;
      map[ym].toll += e.toll || 0;
      map[ym].litros += e.liters || 0;
      map[ym].km += e.dist || 0;
    }
    return Object.values(map).sort((a, b) => a.ym.localeCompare(b.ym));
  }

  // Previsão de gasto para o PRÓXIMO mês (para o usuário se programar).
  // Combustível estimado pelo ritmo real (km/dia) ÷ consumo médio × preço recente do litro;
  // pedágio pela média mensal dos meses já fechados. Pedágio fica separado (informativo).
  function fuelPrevisaoProxMes() {
    const pace = fuelPaceKmDia();
    const stats = fuelStats();
    const consumo = stats.consumoMedio;
    const meses = fuelGastoPorMes();
    const ymAtual = U.ymHoje();
    const ymProx = U.ymAdd(ymAtual, 1);
    const { y, m } = U.ymParse(ymProx);
    const diasProx = new Date(y, m, 0).getDate();

    // preço médio recente do litro: último mês com litros
    let precoLitro = null;
    for (let i = meses.length - 1; i >= 0; i--) { if (meses[i].litros > 0) { precoLitro = meses[i].comb / meses[i].litros; break; } }

    const kmPrev = pace != null ? pace * diasProx : null;
    const litrosPrev = (kmPrev != null && consumo) ? kmPrev / consumo : null;
    const combPrev = (litrosPrev != null && precoLitro != null) ? litrosPrev * precoLitro : null;

    // pedágio médio mensal — usa meses fechados (anteriores ao atual). Descarta o 1º mês quando
    // for claramente parcial (pedágio < metade da mediana dos demais), para não puxar a média pra baixo.
    let fechados = meses.filter(x => x.ym < ymAtual && x.toll > 0);
    if (fechados.length >= 3) {
      const resto = fechados.slice(1).map(x => x.toll).sort((a, b) => a - b);
      const mediana = resto[Math.floor(resto.length / 2)];
      if (fechados[0].toll < mediana * 0.5) fechados = fechados.slice(1);
    }
    const baseToll = fechados.length ? fechados : meses.filter(x => x.toll > 0);
    const tollPrev = baseToll.length ? baseToll.reduce((s, x) => s + x.toll, 0) / baseToll.length : null;

    const totalPrev = (combPrev != null || tollPrev != null) ? (combPrev || 0) + (tollPrev || 0) : null;
    return { ymProx, diasProx, pace, consumo, precoLitro, kmPrev, litrosPrev, combPrev, tollPrev, totalPrev };
  }

  // Perfil do veículo
  function fuelVehicle() {
    if (!state.fuel) state.fuel = { entries: [] };
    if (!state.fuel.vehicle) state.fuel.vehicle = defaultVehicle();
    return state.fuel.vehicle;
  }
  function setFuelVehicle(patch) { Object.assign(fuelVehicle(), patch); save(); }

  // Manutenção programada (itens { id, desc, value, done })
  function fuelMaintenance() {
    if (!state.fuel) state.fuel = { entries: [] };
    if (!Array.isArray(state.fuel.maintenance)) state.fuel.maintenance = [];
    return state.fuel.maintenance;
  }
  function addMaintenance(item) { fuelMaintenance().push({ id: U.id(), done: false, ...item }); save(); }
  function updateMaintenance(id, patch) { const it = fuelMaintenance().find(x => x.id === id); if (it) { Object.assign(it, patch); save(); } }
  function removeMaintenance(id) { state.fuel.maintenance = fuelMaintenance().filter(x => x.id !== id); save(); }
  function clearMaintenance() { fuelMaintenance(); state.fuel.maintenance = []; save(); }

  // Km atual = maior hodômetro registrado
  function fuelKmAtual() {
    const ods = (state.fuel && state.fuel.entries ? state.fuel.entries : []).map(e => e.odometer).filter(v => v != null);
    return ods.length ? Math.max(...ods) : null;
  }
  // Ritmo médio (km/dia) entre o primeiro e o último registro com hodômetro
  function fuelPaceKmDia() {
    const list = fuelEntries().filter(e => e.odometer != null);
    if (list.length < 2) return null;
    const a = list[0], b = list[list.length - 1];
    const dias = (new Date(b.date) - new Date(a.date)) / 86400000;
    return dias > 0 ? (b.odometer - a.odometer) / dias : null;
  }
  // Consumo médio real por combustível (km/l), a partir dos intervalos tanque cheio → tanque cheio
  function fuelConsumoPorFuel() {
    const comp = fuelEntriesComputed().filter(e => e.kmL != null && e.segLiters != null);
    const acc = {};
    for (const e of comp) {
      const f = e.fuelType || "?";
      if (!acc[f]) acc[f] = { dist: 0, liters: 0 };
      acc[f].dist += e.segDist; acc[f].liters += e.segLiters;
    }
    const out = {};
    for (const f in acc) out[f] = acc[f].liters > 0 ? acc[f].dist / acc[f].liters : null;
    return out;
  }
  // Último preço informado de um combustível (para pré-preencher o comparador)
  function fuelUltimoPreco(fuelType) {
    const list = fuelEntries().filter(e => e.fuelType === fuelType && e.pricePerLiter != null);
    return list.length ? list[list.length - 1].pricePerLiter : null;
  }

  // ---------- Exportar / importar ----------
  function exportJSON() { return JSON.stringify(state, null, 2); }
  function importJSON(txt) {
    const obj = JSON.parse(txt);
    if (!obj || !Array.isArray(obj.flowItems)) throw new Error("Arquivo não parece um backup válido.");
    state = migrate(obj);
    save();
  }
  function resetAll() { state = seed(); save(); }

  return {
    get state() { return state; },
    load, save, seed,
    inRangeRaw, getCell, setCell, plannedValue, projectedValue, effectiveCellValue,
    monthTotal, saldoAcumuladoAte, saldoSerie, saldoProjecaoSerie, saldoContaAtual, contaAncoraYm,
    saldoAcumuladoSerie,
    addTransaction, removeTransaction, txDoMes,
    cardTxDoMes, faturaTotal, addCardTx, removeCardTx, removeCardTxIds, cardTxParcelas, faturaDaCompra,
    adiarFatura, desfazerAdiar, lastAdiar,
    faturaPaga, pagarFatura, desfazerFatura, faturasPagasTotal, faturaRestante, faturaVigenteYm, cartaoPrevistoRealizado, faturaPrevistaTotal, faturaPrevistaRestante, cartaoDiaPrevisto, previstoCartao, setPrevistoCartao, previstoCartaoMesMap, previstoCartaoDe, setPrevistoCartaoMes, loansAReceberMes, janelaPagamento,
    inv, rvTotal, rfTotal, quoteFor, setQuoteManual, removeQuoteManual, carteiraRentabilidade, rentabilidadeSerie, saveQuotes, saveDividends, dividendosResumo, divSince, setDivSince, dividendosManuais, addDividendoManual, removeDividendoManual, clearDividendos, brapiToken, setBrapiToken, aportesDoAno, receitaDespesaSerie, fluxoCascataSerie,
    registrarAporte, estornarAporte, estornarAporteManual, resetAporteBaseline,
    despesasPorCategoria, catName, accName,
    fuelEntries, fuelEntriesComputed, fuelStats, addFuel, addFuelMany, updateFuel, removeFuel, clearFuel,
    fuelVehicle, setFuelVehicle, fuelMaintenance, addMaintenance, updateMaintenance, removeMaintenance, clearMaintenance,
    fuelKmAtual, fuelPaceKmDia, fuelConsumoPorFuel, fuelUltimoPreco,
    fuelGastoPorMes, fuelPrevisaoProxMes,
    exportJSON, importJSON, resetAll
  };
})();

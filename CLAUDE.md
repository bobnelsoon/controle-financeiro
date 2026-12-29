# Gestão Pessoal

App web de controles pessoais (HTML + CSS + JavaScript puro, sem framework nem build).
Interface em português (pt-BR). Roda 100% no navegador.

**Guarda-chuva de controles**: o app se chama **Gestão Pessoal** e agrupa vários controles selecionáveis
por um botão **"Controles"** ao lado do nome (na `.brand`). Hoje há três: **💰 Financeiro** (o original,
completo), **⛽ Combustível** (consumo do carro)
e **⚖️ Vendas** (lote fracionado, estoque, vendas e despesas). Cada controle tem seu próprio conjunto de abas; trocar
de controle troca o menu inteiro e renderiza a primeira aba dele. A escolha fica salva em `localStorage`
(`gestao-controle-ativo`) e reabre no último controle usado. **Configurações** aparece em todos os
controles (cuida da sincronização/backup do app inteiro).

## Como executar

Site estático — basta servir a pasta e abrir `index.html`:

```
python3 -m http.server 8000   # depois abra http://localhost:8000
```

Não há passo de build, bundler, testes automatizados no repositório nem dependências npm.
Ao editar um `.js`/`.css`, incremente a querystring `?v=AAAAMMDDHHMM` em **todas** as tags
de `index.html` (cache-busting da versão publicada).

## Arquitetura

Scripts globais em IIFE, carregados em ordem no `index.html` (sem módulos ES):

- `js/utils.js` — `U`: formatação (BRL, datas), helpers de mês (`ym`, `ymAdd`, `ymParse`), DOM (`el`, `esc`).
- `js/store.js` — `Store`: estado + persistência (localStorage) + toda a lógica de cálculo e migração.
- `js/charts.js` — `Charts`: gráficos SVG à mão (linha de saldo, barras).
- `js/quotes.js` — `Quotes`: cotações de ações/FIIs **e dividendos**. **Fonte principal: brapi.dev**
  (`viaBrapiFull(tickers, token)` — **um ticker por chamada, em paralelo** (`viaBrapiOne`), porque o
  multi-ticker por vírgula é do plano PAGO e faz a chamada inteira falhar no grátis; `dividends=true` traz
  cotação em `results[0].regularMarketPrice`/`regularMarketPreviousClose`/`longName` e dividendos em
  `results[0].dividendsData.cashDividends[]` → `{value: rate, payDate: paymentDate}`). Cada cotação/dividendo
  carrega um `source` (`brapi`/`hg`/`mfinance`/`yahoo`) exibido na tela Investimentos (`fontesLabel` → "via
  brapi", e a fonte por ativo no card de dividendos). ⚠️ **Não há fonte grátis de dividendo de FII no
  navegador**: o plano GRÁTIS do brapi não traz proventos (é dos planos pagos) e Yahoo/StatusInvest são
  bloqueados por CORS client-side. Por isso os dividendos são **lançados à mão** pelo usuário
  (`state.investments.dividendsManual = { ticker: [{id, value(por cota), payDate}] }`,
  `Store.addDividendoManual`/`removeDividendoManual`/`dividendosManuais`) — **têm prioridade** sobre a busca
  automática em `dividendosResumo` (source `manual`, rótulo "você") e **não são sobrescritos** ao atualizar
  cotações. As fontes automáticas (`viaYahooDividends`/mfinance como tentativa, brapi p/ ações) ficam só como
  preenchimento aproximado. `dividendosResumo` só conta como recebido o que tem `payDate <= hoje` (ignora
  provento anunciado com data futura). Botão **＋ Lançar** no card abre `ViewInvestimentos.abrirLancarDividendo`
  (escolhe ativo, data, valor por cota ↔ total pela qtd, e lista/remove os lançamentos do ativo). O **token do brapi**
  NÃO é travado por domínio (credencial pessoal), então **NÃO fica no código**: vive em
  `state.settings.brapiToken` (setado em Configurações, sincroniza privado pelo Gist) e é lido por
  `Store.brapiToken()`. `fetchAll(tickers, token)` devolve `{ ok, falhas, dividends }`: tenta brapi (cota +
  dividendos), depois **HG Brasil** em lote (`viaHGMany`, chave exposta `HG_KEY` browser+domain-locked em
  `bobnelsoon.github.io` — essa pode ficar no código) para o que faltar de cotação, e por fim reservas
  individuais (mfinance → Yahoo). ⚠️ **Fiagro (ex.: AAZQ11, AZ Quest) NÃO está no plano grátis do brapi**
  (que cobre ações/FIIs/ETFs/BDRs/índices), e o **Yahoo é bloqueado por CORS** no navegador — então a
  fonte automática que funciona pra Fiagro é o **HG Brasil** (a doc do HG diz cobrir FII e **FIAGRO** via
  `stock_price`, e a chave é domain-locked no domínio do usuário). Por isso: (1) o **HG é consultado UM
  ticker por chamada** (`viaHG1` via `mapLimit`, 3 em paralelo) para o que o brapi não trouxe — o
  multi-símbolo por vírgula (`viaHGMany`) costuma ser recurso pago e derrubava a chamada; (2) o
  **`viaBrapiOne` tenta SÓ a cotação** (sem `dividends=true`) se a chamada com dividendos falhar (o módulo
  de dividendos pode derrubar a resposta de Fiagro no grátis). A **mfinance** (reserva) tenta os endpoints
  na ordem `["fiis","fiagros","stocks"]` p/ ticker em 11 (senão `["stocks","fiis","fiagros"]`).
  **Reserva de dividendos: mfinance** (`fetchDividend`/`fetchDividendsAll` via
  `/{fiis|fiagros|stocks}/dividends/{ticker}` — histórico `list:[{value,payDate}]`, últimos ~48), usada só
  para os ativos que o brapi não trouxe (ex.: sem token). `ViewInvestimentos.atualizarCotacoes` salva
  `saveQuotes` + `saveDividends` da mesma chamada do brapi.
  - **Cotação manual (preço por ativo)**: quando NENHUMA fonte traz o ticker (Fiagro é o caso comum), o
    usuário informa o preço à mão. `state.investments.quotesManual = { TICKER: { price, name?, at } }` (init
    idempotente no `migrate`). **`Store.quoteFor(ticker)` é o acessor ÚNICO** de cotação — a manual TEM
    PRIORIDADE (source `"manual"`, rótulo "você") sobre `quotes[ticker]` (automática) e **não é sobrescrita**
    por `saveQuotes`. `Store.setQuoteManual(ticker,price,name)`/`removeQuoteManual(ticker)`. **Todos** os
    cálculos de RV usam `quoteFor` (`rvTotal`, `carteiraRentabilidade`, `valAtivo` da view e a composição do
    Dashboard) — nunca ler `quotes[ticker]` direto pra exibir. UI: botão **💲** por ativo
    (`ViewInvestimentos.abrirPrecoManual`) com prévia ao vivo (cotas × preço) e **"Voltar ao automático"**
    (via `opts.extraBtn` do modal); a linha do ativo com preço manual mostra uma marca **✎** e esconde o "var
    dia" (não há fechamento anterior pra comparar).
- `js/sync.js` — `Sync`: sincronização entre aparelhos via Gist privado do GitHub. **Abrir o app NÃO conta
  como alteração**: `Store.load`/migração salvam com `loadingState=true`, então `Store.save` **não** chama
  `Sync.onLocalSave` (não bumpa `cfg.lastChange`). Sem isso, o aparelho recém-aberto se marcava como "o mais
  novo" e sobrescrevia o cofre com dados velhos; agora ele puxa a versão mais recente (`savedAt > lastChange`).
- `js/ui.js` — `UI`: modal genérico, confirmação, selects.
- `js/views/*.js` — uma view por aba (`ViewDashboard`, `ViewFluxo`, `ViewLancamentos`, `ViewCartoes`,
  `ViewEmprestimos`, `ViewInvestimentos`, `ViewOrcamento`, `ViewCombustivel`, `ViewAbastecimentos`,
  `ViewVeiculo`, `ViewConfig`), cada uma com `render(root)`. `combustivel.js` exporta **três** views
  (`ViewCombustivel` = Resumo, `ViewAbastecimentos` = lista, `ViewVeiculo` = perfil/revisão/manutenção) +
  o form compartilhado `ViewCombustivel.abrirForm(entry)` e `ViewCombustivel.abrirImportar()`.
- `js/views/vendas.js` — controle **Vendas**: `ViewVendasCalcular`, `ViewVendasEstoque`, `ViewVendasResultado`.
  Dados em `state.vendas = { lotes, saidas, despesas }` (criado no primeiro uso; entra no backup e no Gist).
  Custo do item = peso × preço por grama + embalagem. Não alimenta o Fluxo Anual nem o Dashboard.
- `js/views/inicio.js` — a **tela inicial (lançador)** `ViewInicio` (botões Financeiro / Combustível /
  Adicionar / Atualizar) e o menu **`Adicionar.abrirMenu()`** (🛒 Compra no cartão / 🧾 Compra parcelada /
  🛣️ Pedágio (`abrirNovaCompra(null,{pedagio:true})`) / 💸 Lançamento (pix/débito/cartão, →
  `ViewLancamentos.abrirNovo`) / ⛽ Abastecimento). **Recebido/Pago saíram do menu** (o usuário marca isso
  direto no Fluxo Anual); o helper `Marcar` foi removido.
- `js/app.js` — `App`: roteador por hash com **múltiplos controles**. `App.controles` mapeia cada controle
  (`inicio`, `financeiro`, `combustivel`) → `{ nome, icone, inicio, rotas }`. O controle `inicio` é a tela
  lançadora (sem abas — a nav fica vazia). `boot()` monta o seletor de controles + o botão **➕ Adicionar**
  na `.brand`, e **abre sempre na tela inicial** (`#inicio`). `App.trocarControle(id)` troca o controle
  inteiro. Rotas por hash (`#inicio`, `#dashboard`, `#combustivel`, ...) resolvidas no controle ativo.

Padrão: cada mutação chama `Store.save()`; a UI re-renderiza com `App.render()`.

## Dados e privacidade

- **O repositório NÃO contém dados pessoais.** A versão publicada define `window.SEED_VAZIO = true`
  e começa vazia. Os dados do usuário vivem apenas em: (1) `localStorage` do navegador e
  (2) um **Gist privado** do GitHub (sincronização, protegido por token pessoal — nunca acessível pelo agente).
- Backup: `Configurações → Exportar/Importar` (JSON). Para validar cálculos com dados reais,
  peça ao usuário o backup exportado e carregue via `Store.importJSON` — não há outro acesso aos dados.
- **Migração**: `Store.migrate` versiona o estado (`state.version`, atual = 6) e só **acrescenta**
  campos, preservando os dados existentes.

## Convenções de cálculo (decisões importantes — não quebrar)

- **Fatura do cartão = identificada pelo mês em que é PAGA.** Gasto do mês atual entra na fatura do
  **mês seguinte** (`ymAdd(ymHoje, 1)`). **Com dia de fechamento** (`account.closingDay`, opcional):
  `Store.faturaDaCompra(accountId, dataISO)` decide a fatura — compra **até** o fechamento → mês+1;
  **depois** do fechamento → mês+2 (já entrou na fatura seguinte). Os forms de compra (Cartões,
  Lançamentos, abastecimento no cartão) pré-preenchem "Fatura de" com isso e recalculam ao trocar
  cartão/data (respeitando edição manual). Por isso:
  - nova compra (Lançamentos/Cartões) já vem com a fatura do próximo mês;
  - a aba Cartões abre na **fatura vigente** (mês seguinte);
  - o dashboard mostra "fatura de <mês seguinte> (gastos de <mês atual>)". O **quadro de cartões do dashboard**
    (`ViewDashboard`) **avança na DATA DE FECHAMENTO**: `ymCartoes` pula os meses cujo ciclo já fechou
    (`cicloFechou(ym)` = gasto em mês passado, ou gasto no mês atual com `hoje >= minFech`, onde `minFech` é o
    **menor** `closingDay` dos cartões — assim que o 1º cartão fecha, o quadro já vira; o usuário trabalha um
    mês à frente) — ou se a fatura do mês já está toda paga. Faturas que **fecharam mas ainda têm saldo** aparecem como linhas
    "fatura de <mês> a pagar" (`vencidas`) e continuam somando no rodapé **"Em aberto (a pagar)"**; cartão com
    fatura quitada mostra "✓ pago <valor>". Quando não há nada a pagar, o rodapé diz "Tudo pago ✓".
  - **Cheque especial**: quando `saldoContaAtual < 0`, o card "Saldo em conta" mostra em vermelho
    "⚠️ Cheque especial em uso: <valor>" (só aviso — o negativo já está embutido no saldo/projeção; não vira
    lançamento pra não contar em dobro).
  - `cardTx[].ym` guarda o mês de pagamento da fatura.
  - **Mês de trabalho global** (`App.mesRef()`): o **fluxo** do Dashboard (A receber / A pagar / No fim /
    seletor / Lançamentos / coluna do Fluxo) olha o **MÊS ATUAL** — `App.mesRef()` padrão = `U.ymHoje()`
    (⚠️ **não** é mais `faturaVigenteYm`: o usuário quer ver o mês corrente, que ainda tem itens a receber/pagar;
    era o bug de "aparecia setembro"). O **quadro de cartões é o ÚNICO à parte**: usa `Store.faturaVigenteYm()`
    (fatura vigente = mês seguinte, avançando na data de fechamento) → "fatura de <mês+1> (gastos de <mês>)".
    Seletor **‹ Mês ›** navega os meses e agora é **PERSISTIDO** (`navYm` salvo em `localStorage`
    `gestao-mesref` via `App.mesRefSet`): o mês escolhido **continua ao reabrir o app** (ex.: o usuário já
    quer trabalhar em 2027 mesmo em dez/2026 — avança 1 mês no Dashboard e fica fixo). **↺** limpa e volta ao
    automático (= `U.ymHoje()`); não trava pra sempre. O **Fluxo Anual** abre no **ano do mês de trabalho**
    (`ViewFluxo.ano` começa null e segue `U.ymParse(App.mesRef()).y` na 1ª render; o seletor de ano muda na
    sessão e sempre inclui o ano de trabalho). **Próximos vencimentos** seguem a **data REAL** de hoje.
  - **Pagamento da fatura por cartão** (`state.faturasPagas["<accountId>|<ym>"] = { at, value }`, init    idempotente): `Store.pagarFatura(accountId, ym)` grava o total pago; `desfazerFatura` remove.
    `faturaRestante(ym, accountId)` = `faturaTotal − pago` (compras novas numa fatura já paga voltam a
    contar). O `autoCartaoValue` usa o **restante** (só o que falta pagar entra no "a pagar" do fluxo/dash),
    e `saldoContaAtual` **subtrai** as faturas pagas depois da âncora (o dinheiro saiu). Botão "✓ Pagar
    fatura"/"Desfazer" por cartão na aba Cartões. Simétrico a marcar um item do fluxo como Pago.
  - **Cartão — "fixo + variável + previsão"** (`Store.cartaoPrevistoRealizado(nPast=3, nFut=3)`, card via
    `ViewCartoes.previsaoCard(opts)` — **completo** no topo da aba Cartões e **compacto** no Dashboard, logo
    abaixo do quadro de faturas): visão geral do cartão **por FATURA** (`tx.ym`, porque parcelas são por
    fatura). `cartaoFaturaPorMes` separa, por `ym`, o **FIXO** (parcelas: `cartaoEhParcela` = tem `groupId`
    ou sufixo " NN/MM" com MM>1) do **DIA A DIA** (avulsas + **pedágio** — variável). Cada linha:
    `{ ym, fixo, diaReal, diaPrev, total, totalPrev, isAtual, futuro, status, diff, falta }`, onde **diaPrev
    (previsto do dia a dia) = MÉDIA PONDERADA do dia a dia das últimas (até `JANELA_PREV`=3) faturas
    ANTERIORES fechadas** (`mediaPonderadaDia`: janela dos últimos 3 meses com dia a dia, peso LINEAR com os
    RECENTES pesando mais — mais recente ×3, depois ×2, ×1; ex.: 3000,3500,4000 → (3000·1+3500·2+4000·3)/6 =
    3.666,67). **Decisão do usuário (não voltar pra média simples):** era média simples de TODOS os meses
    fechados e, como os meses antigos costumam ser mais baratos, o previsto ficava puxado pra baixo e
    marcava "passou" quase todo mês; a ponderada acompanha a tendência recente. `total = fixo + diaReal`,
    `totalPrev = fixo + diaPrev`. A **fatura vigente** = `faturaVigenteYm()` (`isAtual`, parcial). Devolve
    `{ linhas, futuras }`: linhas = últimas `nPast` faturas com valor + a vigente; **futuras** = próximas
    `nFut` faturas (fixo já conhecido + dia a dia estimado = `mediaFech`, a MESMA ponderada dos últimos 3,
    **chapada/igual pra todos os meses futuros** — decisão do usuário, não escalar; `status:"futuro"`). `status` do variável: `over` (passou, vermelho) / `under` (dentro, verde) / `prog`
    (vigente parcial, azul — "falta ~X") / `nobase` (1ª fatura) / `futuro` (listrado). **UI** (`.cpv-*`): barra
    **empilhada** FIXO (`--fixo` roxo) + DIA A DIA (cor pelo status) com o **total previsto** numa **linha
    tracejada** (`.cpv-mark`); `.cpv-seg` (seg-fix/seg-o/seg-u/seg-p/seg-fut). **Compacto (Dashboard)**: só a
    vigente à mostra + toggle "Ver histórico e previsão" (`#cpv-toggle`, ligado por `ViewCartoes.ligarPrevisao`)
    que abre "Meses anteriores" + "Próximos meses (previsão)". Decisões do usuário: fixo = **só parcelas**
    (assinaturas recorrentes ficam pra depois); pedágio conta no variável; só quer ver se **estourou o
    previsto**, não categorias.
  - **Previsto MANUAL do dia a dia — meta padrão + POR MÊS** (`Store.previstoCartao()`/`setPrevistoCartao(v)`
    = meta padrão global `state.settings.previstoCartaoManual`; `previstoCartaoMesMap()`/`previstoCartaoDe(ym)`/
    `setPrevistoCartaoMes(ym,v)` = ajuste por mês `state.settings.previstoCartaoMes = { "2027-03": 1500 }`):
    o usuário define uma **META** de gasto do dia a dia (ex.: R$ 2.300, da planilha) e pode **sobrescrever
    meses específicos**. **Resolução do previsto de um mês (`cartaoDiaPrevisto(ym)` e o `previstoDe(ym)` de
    `cartaoPrevistoRealizado`): POR MÊS (se setado) → META padrão → média ponderada automática.** Vira o
    previsto no card cpv E na fatura prevista do fluxo (`faturaPrevistaTotal` = fixo + max(diaReal, previsto)).
    UI: botão **🎯 previsto** no topo do card (aba Cartões, `ViewCartoes.abrirPrevistoCartao`) = campo "meta
    padrão" + lista "ajuste por mês" (vigente + 11 meses; vazio = usa a padrão) + "Limpar tudo (automático)".
    Decisão do usuário: previsto = a meta da planilha, por mês, não a média do passado.
  - ⚠️ **`U.parseMoney` entende milhar pt-BR**: sem vírgula, `"2.300"`/`"1.234.567"` (grupos de 3 dígitos) =
    separador de MILHAR → 2300/1234567; com vírgula, ponto é milhar e vírgula é decimal (`"2.300,00"`=2300);
    `"2.3"` (≠3 dígitos) continua decimal. Antes `"2.300"` virava 2,3 (bug app-wide).
  - **Fatura PREVISTA no fluxo/projeção** (`Store.faturaPrevistaTotal(ym)`, `faturaPrevistaRestante(ym)`,
    `autoCartaoProjetado(ym)`, `cartaoDiaPrevisto(ym,map)`): a projeção do cartão deixa de contar só as
    parcelas nos meses futuros e passa a considerar o **dia a dia previsto**, pra o "no fim do mês/ano" não
    ficar otimista falso. Regra: **fatura prevista = fixo + o MAIOR entre (dia a dia real, previsto)**
    (previsto = `cartaoDiaPrevisto` = média ponderada dos últimos 3 meses fechados). **Só vigente + futuros**
    (`ym >= faturaVigenteYm`); passadas/fechadas = **real** (`faturaTotal`). **Auto-ajuste:** conforme o real
    cresce ele substitui o previsto; se passar, acompanha o real; quando a fatura fecha (paga → `faturaVigenteYm`
    avança) vira 100% real. ⚠️ **Separação crítica:** só a PROJEÇÃO usa o previsto — `projectedValue` e
    `plannedValue` chamam `autoCartaoProjetado`; o **pagamento/saldo** (`effectiveCellValue`) continua no
    `autoCartaoValue` REAL (não dá pra debitar previsto do saldo). Reflete na cascata, "Próximos meses"
    (nota "fatura prevista"), "No fim de <mês>/<ano>", "A pagar". `receitaDespesaMes` (gráfico) segue no real
    (`faturaTotal`). **UI Modelo 2** na fatura vigente do card cpv: barra `fixo + dia a dia real (sólido) +
    previsto restante (listrado seg-fut)` — `prevGap = diaPrev − diaReal` quando `isAtual && diaPrev>diaReal`.

- **Saldo em conta é automático e determinístico** (`Store.saldoContaAtual`): parte do valor informado
  (`settings.conta = { at, valor }`) e soma o que foi realizado **depois** da âncora `at`:
  células do fluxo marcadas Pago/Recebido (com `settledAt`/`settledValue`), lançamentos pix/débito
  (com `createdAt`) **e parcelas de empréstimo marcadas PAGO** (com `settledAt`, valor `p.value`). É
  recalculado a cada render (seguro para a sincronização). Reinformar o saldo recalibra a âncora
  (`at = agora`). Compras no cartão NÃO mexem no saldo até a **fatura ser marcada como paga**
  (`Store.pagarFatura` → `faturasPagas`, subtraído no saldo). **Empréstimo simétrico ao
  fluxo:** marcar uma parcela como PAGO grava `settledAt` e joga `p.value` no saldo — assim o valor sai
  do "a receber" e entra no saldo automaticamente, sem lançamento manual.

- **Resultado do mês — FONTE ÚNICA `Store.monthTotal(ym)`** (usada pelo Dashboard **e** pelo Fluxo
  Anual, para as duas telas baterem): Σ `projectedValue` dos itens do fluxo (itens Pago/Recebido contam
  **0**, então mês todo quitado → Resultado 0). ⚠️ **`projectedValue` checa o STATUS ANTES do valor**:
  célula marcada Pago/Recebido conta **0 mesmo que tenha valor digitado no mês** (o valor já foi para o
  saldo via `settledValue`). Era um bug (checava o valor primeiro): item com valor próprio marcado continuava
  somando no Resultado e "inflava" o Dashboard. **Dashboard** (topo): **DOIS quadros** lado a lado, iguais
  (`.cards-grid.cards-2` = grid `1fr 1fr`, empilha só < 360px): (1) **Saldo em conta** + **No fim de <mês>
  (previsto)** = `saldoContaAtual + a receber − a pagar` (2ª linha `.stat-linha2`, ancorada na base via
  `margin-top:auto`); (2) **A receber / A pagar** do mês de trabalho (Σ `projectedValue` pendente: >0 a
  receber + `loansAReceberMes`; <0 a pagar, inclui a fatura via item `autoCartao`). Marcar Pago/Recebido tira
  do "a receber/a pagar" e mexe no saldo → o "No fim" fica estável. O botão **"Compra no cartão"** saiu do
  card de saldo (o "No fim" tomou o lugar) — continua acessível pelo **FAB ➕** e pelo menu **Adicionar**. Os antigos cards Receitas/Despesas/Resultado/Acumulado/Saldo-projetado do topo foram **removidos**
  (`plannedValue` segue no store, sem uso no dashboard). ⚠️ A função antiga `Store.resultadoMes` foi
  **removida**; não recriar.

- **Acumulado (Dashboard) = saldo previsto na conta no FIM do PRÓXIMO mês**, não `saldo + resultado`.
  É `saldoProjecaoSerie().find(p => p.ym === ymFatura).saldo`: parte do `saldoContaAtual` e soma **só o
  que ainda falta** (itens já Pagos/Recebidos contam 0, pois já estão embutidos no saldo) **+ os
  empréstimos ABERTOS a receber no mês** (`loansAReceberMes` — não estão nos flowItems; as parcelas já
  PAGAS já entram no saldo). Assim o Acumulado = `saldo (± cheque especial) + a receber (fixos + empréstimos)
  − a pagar`, exatamente o "quanto vou ter no fim do mês". **Decisão importante:** `saldo + resultado`
  contava em dobro os itens já quitados. "Resultado" (a receber − a pagar do mês, **sem** o saldo e **sem**
  empréstimos) e "Acumulado" medem coisas diferentes e **não** se somam. No Dashboard o card do fim do mês
  chama-se **"No fim de <mês> (previsto)"** com subtítulo "saldo + a receber − a pagar".

- **Compras parceladas no cartão**: cada parcela é um `cardTx` separado (um por mês, `desc` com sufixo
  ` NN/MM`). Parcelas novas compartilham um `groupId`. Excluir uma parcela oferece **"Excluir todas as
  N parcelas"** (remove de todos os meses) ou "Só esta"; `Store.cardTxParcelas(tx)` acha as irmãs por
  `groupId` ou, no fallback (compras antigas sem groupId), pela descrição base + mesmo cartão.

- **Adiar/pular fatura** (`Store.adiarFatura(accountId, fromYm)` / `desfazerAdiar()` / `lastAdiar()`, helper
  `cardTxDeslizar(accountId, fromYm, meses)`): representa a manobra do banco de "pulei a fatura este mês"
  (mudar o vencimento empurra a fatura pra frente). **Empurra TODOS os `cardTx` daquele cartão com
  `ym >= fromYm` por +1 mês** (as `faturasPagas` desse cartão com `ym >= fromYm` acompanham). Efeito: as
  **parcelas deslizam juntas** (cada compra termina 1 mês depois), as **avulsas acumulam** na fatura seguinte
  e o **mês pulado fica sem fatura**. **Sem juros** (só muda o `ym`); saldo, preço médio e pagamentos não são
  afetados. `desfazerAdiar()` puxa de volta o último adiamento (`ym >= fromYm+1` volta −1) e limpa
  `state.lastAdiar`. UI: botão **"Adiar fatura"** por cartão na aba Cartões (`ViewCartoes.abrirAdiarFatura`
  — escolhe a fatura num select, prévia de quantos lançamentos deslizam) + **"↩ Desfazer adiamento"** que
  aparece no cartão enquanto houver `lastAdiar` daquele cartão. Decisão do usuário: só o cartão escolhido,
  ele escolhe a fatura, sem juros.

- **Projeção do saldo** (`Store.saldoProjecaoSerie`): começa no `saldoContaAtual` e projeta do mês atual
  até dezembro somando `monthTotal` (usa `projectedValue`: itens Pago/Recebido contam 0) **+
  `loansAReceberMes`** (empréstimos ABERTOS a receber no mês). ⚠️ O gráfico do Dashboard **NÃO** é mais a
  projeção de saldo: virou **"Receita × Despesa — <ano>"** (2 linhas mês a mês, `Charts.receitaDespesaChart`
  + `Store.receitaDespesaSerie(ano)` com valores CHEIOS via `plannedValue` + fatura cheia; rodapé em **3
  colunas** — Receita · Despesa · **Resultado do ano** (`rdDif` = receita − despesa; era "Diferença") —
  valores sem centavos, sem quebra de linha). Abaixo do rodapé, uma linha **"📆 No fim de <ano> você terá
  R$ X"** onde X = `fluxoCascataSerie(ano)[dez].end` = o **mesmo** "Saldo fim" de dezembro da tabela "Próximos
  meses" (amarra o gráfico ao fluxo). ⚠️ **Resultado do ano ≠ saldo no fim do ano**: a ponte é
  `saldo fim = saldo de hoje + resultado do ano + empréstimos` (o resultado começa do zero; o saldo tem
  também o que você já tinha + os empréstimos, que não são receita/despesa). Meses **antes de
  `settings.fluxoDesde`** (init idempotente no `migrate` = `U.ymHoje()` na 1ª vez; p/ o usuário = `2026-08`)
  ficam **ZERADOS** no gráfico — antes disso o fluxo não estava na automação.
  `saldoProjecaoSerie` segue no store (sem uso no dashboard agora).
  O **Fluxo Anual vira uma CASCATA** (`Store.fluxoCascataSerie(ano)` → `{ ym: {ini, end} }`): linha
  **"Saldo na conta"** no TOPO (saldo no COMEÇO do mês — no mês atual = `saldoContaAtual`, o mesmo do dash;
  nos próximos = fim do mês anterior, só valor sem Pago/Recebido) e **"Resultado do mês"** embaixo =
  `ini + monthTotal(mês) + loansAReceberMes(mês)` = **saldo no FIM do mês** (= "No fim de <mês>" do dash), que
  vira o "Saldo na conta" do mês seguinte — o dinheiro passa de um mês pro outro (projeção). Meses passados ou
  sem saldo informado ficam em branco. `Store.saldoAcumuladoSerie`/`saldoSerie` seguem no store (sem uso).
  Nas **RECEITAS** do fluxo há também uma linha **somente-leitura "💠 Empréstimo · a receber"** (abaixo das
  receitas fixas) com o total de parcelas ABERTAS do mês (`Store.loansAReceberMes`) — clica pra ir à aba
  Empréstimos. É **display-only**: a cascata já conta o empréstimo via `loansAReceberMes`, então **não conta
  em dobro** (não é um flowItem). Bate com o **"A receber" do Dashboard** (Σ `projectedValue`>0 pendente +
  `loansAReceberMes`), que puxa tudo do fluxo.
  **A aba Fluxo Anual abre já ROLADA no mês de trabalho** (auto-scroll no fim do `render`: posiciona a
  coluna `.mes-atual` logo após a 1ª coluna; só rola pra frente). A **1ª coluna (Item) é FIXA** (`position:
  sticky`) — pra ela não vazar o conteúdo dos meses ao rolar: `z-index` acima dos headers (canto 4, coluna 3,
  meses 2), `table.fluxo { border-collapse: separate }` (o `collapse` desalinha sticky no Chromium) e
  `.fluxo-wrap` sem padding lateral (o conteúdo passava por baixo do padding do card).
  O quadro **"Próximos meses"** (ex-"Próximos vencimentos") do dash é uma **mini-tabela de projeção em
  cascata** (`.tbl-proj`, cabe sem rolagem): do mês REAL de hoje até dezembro, colunas **Mês · Entra · Sai ·
  Saldo fim** (R$ sem centavos). **Entra** = receitas pendentes + empréstimo (`loansAReceberMes`); **Sai** =
  despesas pendentes + **FATURA do cartão** (item `autoCartao`, via `projectedValue` — a fatura passou a
  contar aqui, antes era pulada); **Saldo fim** = `fluxoCascataSerie` end = saldo início + Entra − Sai (=
  "No fim de <mês>", encadeia). Toca no mês → abre os lançamentos (linha "Fatura do cartão" + itens **sem
  `dueDay`**: receita → Receber, despesa → Pagar, "s/ dia"; empréstimo "João — parcela"). O mês de trabalho
  abre expandido.
  **Janela de pagamento** (card no Dashboard, `Store.janelaPagamento()`): junta "pagar várias de uma vez" +
  "janela 28→10". Lista as **despesas fixas + faturas de cartão** que vencem entre o **dia 28 de um mês e o
  dia 10 do seguinte** e ainda estão PENDENTES (ancorada em hoje: se hoje ≤ 10, é a janela que começou dia 28
  do mês passado; senão a que começa dia 28 deste mês). Faturas entram pelo **dia de vencimento do cartão**;
  só **despesas/faturas** (não receitas); atrasadas marcadas. O card abre **MINIMIZADO** (`.jp-head` mostra
  nº de contas + total; toca pra abrir a lista `.jp-body`). Cada linha tem checkbox (`.jp-row`), há
  "selecionar todas", total selecionado ao vivo e **"✓ Pagar selecionadas"** → marca tudo de uma vez
  (despesa via `setCell` PAGO; fatura via `pagarFatura`), debitando do saldo. Some da lista ao pagar.

- **Investimentos**: cada ativo tem `avgPrice` (preço médio pago); recompra recalcula média ponderada.
  Ganho/perda por ativo e a rentabilidade da carteira (`Store.carteiraRentabilidade`, em R$ e %,
  verde/vermelho) usam `avgPrice` vs cotação atual; ficam "—" enquanto o preço pago não é informado.
  A aba tem um **gráfico de linha "📈 Rentabilidade da carteira"** em **% e R$** (`Store.rentabilidadeSerie`
  devolve `{ym, saldo:pct, ganho}`; `Charts.saldoChart` com `opts.fmt(v,p)`/`fmtTick` — eixo em %, tooltip
  "%· R$"): cada snapshot grava `custo`/`pct` (via `saveQuotes`); snapshots antigos sem custo são estimados
  com o custo ATUAL (posições estáveis). Uma linha só da carteira (o usuário dispensou linha por ativo).
  A aba tem **📥 Importar** (`ViewInvestimentos.abrirImportar`): cola JSON — lista de ativos
  `[{ticker, type, qty, avgPrice}]` ou objeto `{assets, fixed}` (renda fixa junto). Atualiza pelo ticker
  (sobrescreve qtd/preço médio) ou adiciona; `type` explícito ou heurística (`/11$/` → fii). Coluna
  **"Preço médio"** (era "Preço pago"). Botão **"＋ aporte"** por ativo (`ViewInvestimentos.abrirAporte`):
  registra uma nova compra (qtd + preço desta compra) e recalcula a **média ponderada**, com prévia ao vivo
  do novo preço médio.
  - **Histórico de aportes + estorno** (`state.investments.assets[].aportes = [{id, date, qty, price,
    avgBefore, avgAfter, qtyBefore, qtyAfter, kind}]`, init idempotente no `migrate` — ativos existentes
    ganham 1 registro `kind:"inicial"` com a posição atual): **cada compra fica registrada**. Toda mutação
    de posição passa pelo Store — `Store.registrarAporte(id,{date,qty,price})` (recalcula a média E grava o
    registro), `Store.estornarAporte(id,aporteId)` (desfaz uma compra: se for a ÚLTIMA e nada mudou, volta
    **exato** ao `avgBefore`/`qtyBefore` gravado; senão faz a conta inversa da média ponderada; se zerar as
    cotas, remove o ativo), `Store.estornarAporteManual(id,{qty,price})` (estorno de compra fora do
    histórico, pela conta inversa) e `Store.resetAporteBaseline(id,kind)` (edição manual/importação
    redefinem a base — os aportes antigos deixam de bater). O botão **↩** por ativo abre
    `ViewInvestimentos.abrirEstorno`: lista as compras registradas (mais recente 1º, cada uma com **Estornar**)
    + um estorno **manual** (qtd + preço, com prévia ao vivo do novo preço médio). Estornar **não afeta** os
    snapshots de rentabilidade. Os fluxos `abrirNovoAtivo`/`abrirAporte`/`abrirEditarAtivo`/`abrirImportar`
    chamam essas funções (não mexem em `avgPrice`/`qty` na mão).
  O KPI **"Ações e FIIs"** (redundante com Patrimônio) virou **"📈 Rentabilidade"**
  (R$ + %, `Store.carteiraRentabilidade`). Card **"💰 Dividendos recebidos"** — **SÓ manual** (o usuário
  lança o que recebe; a busca automática `state.investments.dividends` é **ignorada** no card, só fica como
  reserva). `Store.dividendosResumo()` (sem args) soma **só os lançamentos manuais** por ativo, **sem filtro
  de mês** (o total só muda ao lançar/remover; ignora `payDate` futura) + yield sobre o patrimônio em RV.
  Lista **só os ativos com lançamento** e devolve por ativo os `lancs` (lançamentos) pro detalhe. **Cada
  lançamento guarda `total` (recebido) + `qty` (cotas do momento)** além do `value` (por cota) — assim
  **aportar (mudar a qtd) NÃO recalcula o histórico** (o total é fixo por lançamento; lançamentos antigos sem
  `total` caem no `value × qty ATUAL` como aproximação). **UI**: card **minimizado** por padrão (`.dv-head`
  com total + yield; `.dv-body` abre no toque); cada ativo **abre mês a mês** numa mini-tabela **Mês · R$/cota
  · Cotas · Total** (`.dvi-tbl`, cotas = as do lançamento). Botões **＋ Lançar** e **🧹 Limpar todos**
  (`Store.clearDividendos` zera manual + auto). O antigo seletor "desde <mês>" **saiu** (era o que fazia o
  total "crescer" ao navegar). `divSince`/`setDivSince` seguem no store (sem uso). O brapi é consultado
  **escalonado (3 por vez) com 1 nova tentativa** (`mapLimit` em `quotes.js`) — hoje só alimenta a reserva.
No Dashboard, a seção de investimentos é **UM card só** (`📈 Carteira de investimentos`, os antigos dois
  quadros `grid-2` foram fundidos): patrimônio + rentabilidade (R$ · %) no topo, **Composição** como **uma
  barra horizontal segmentada** (`.comp-bar` — fatia de cada classe, cores fixas por classe: FIIs
  `var(--accent)`, Ações `#22c55e`, Renda fixa `#f59e0b`) com legenda (`.comp-leg`/`.comp-dot`) em R$ e %, e
  os KPIs (Rentabilidade · Aportes · Ativos) em 3 colunas na base (`.inv-kpis`). As barras horizontais
  separadas (`.hbars` no dash) e o resumo em linhas (`.inv-resumo`/`.inv-linha`, removidos do CSS) saíram. O
  antigo gráfico "Despesas por categoria" e o KPI "Patrimônio investido" do topo foram removidos
  (`Store.despesasPorCategoria`/`catName` seguem no store, sem uso no dashboard).

- **Combustível (controle ⛽)**: dados em `state.fuel.entries` (entram na sincronização/backup, migração v6).
  Cada registro: `{ id, date, odometer (km), liters, pricePerLiter, total, fuelType (gasolina|alcool|diesel|gnv),
  local, toll (pedágio), obs, full (tanque cheio) }`. Registros **só de pedágio** (viagem sem abastecer) têm
  `liters` null e guardam só o `toll`. Se o form recebe só um de `pricePerLiter`/`total`, o outro é derivado.
  **Consumo (km/l) = tanque cheio → tanque cheio** (`Store.fuelEntriesComputed`): acumula os litros desde o
  último tanque cheio (somando parciais) e no próximo cheio faz `kmL = (odo − odoÚltimoCheio) / litrosDoIntervalo`;
  não calcula em intervalos que **misturam combustíveis** (ex.: transição gasolina→álcool) nem em parciais.
  `custoKm = pagoNoIntervalo / dist`. **Pedágio fica separado nos KPIs de CONSUMO** (consumo médio, custo/km,
  preço médio do litro, "Gasto do mês" — todos só combustível, pra não distorcer os R$/litro e R$/km);
  `fuelStats` devolve `tollMes`/`tollTotal` à parte. **Mas nos totais de GASTO o pedágio soma**: o card
  **Previsão** e o gráfico **Gasto por mês** mostram **combustível + pedágio** (o gráfico empilha as duas
  cores — ver Dashboard). `Store.fuelStats(ym)` dá consumo médio/último (blended entre combustíveis),
  custo/km, gasto do mês (só combustível), preço médio do litro, km do mês, pedágio.
  Aba **Resumo** (`ViewCombustivel`) = KPIs + últimos abastecimentos; aba **Abastecimentos** (`ViewAbastecimentos`)
  = lista completa (com local/obs/pedágio) + **📥 Importar** (`ViewCombustivel.abrirImportar`): aceita uma
  **lista** de abastecimentos (`date, km, fuel, local, liters, price, paid, toll, obs`) **ou** um **objeto
  completo** `{ vehicle, maintenance, entries }` (carrega perfil do veículo + manutenção + abastecimentos de
  uma vez; nomes de campo flexíveis). `Store.addFuelMany`/`clearFuel`/`setFuelVehicle`/`addMaintenance`/`clearMaintenance`. Import marca como
  **parcial** o que a obs indica (parcial/mínimo/reforço) **ou** dois abastecimentos no mesmo hodômetro (não
  fecham tanque). **Nunca versionar dados reais do usuário** — a importação roda só no navegador dele
  (nem placeholders de exemplo no código podem conter dados reais do usuário).
  - **Aba Veículo** (`ViewVeiculo`): `state.fuel.vehicle` = `{ modelo, tanque, pneu, revisaoKm, consumoAlcool,
    consumoGasolina }` (init idempotente no `migrate`, sem bump de versão) e `state.fuel.maintenance` =
    `[{ id, desc, value, done }]`. **Km atual** = `Store.fuelKmAtual()` (maior hodômetro). **Contador de
    revisão**: `revisaoKm − kmAtual` + previsão de data por `Store.fuelPaceKmDia()` (km/dia entre 1º e último
    registro). **Manutenção**: total previsto e "ainda a pagar" (itens não `done`).
  - **Comparador álcool/gasolina** (card no Resumo): usa `Store.fuelConsumoPorFuel()` (consumo real por
    combustível, dos intervalos válidos) — ou o consumo do perfil, senão fallback 11 / 17,4. Custo/km =
    preço ÷ consumo; **ponto de virada** = `precoGasolina × (consumoAlcool / consumoGasolina)`. Pré-preenche
    com `Store.fuelUltimoPreco(fuel)`.
  - **Dashboard (1ª aba)**: além dos KPIs, tem o card **Previsão para <próximo mês>** (`Store.fuelPrevisaoProxMes`:
    combustível = ritmo km/dia ÷ consumo médio × preço recente do litro; pedágio = média dos meses fechados,
    descartando o 1º se for parcial) e o gráfico **Gasto por mês** (`Store.fuelGastoPorMes` via `Charts.barsH`,
    com a barra da previsão). **Cada barra é EMPILHADA = combustível + pedágio** (bate com o total da
    Previsão): `barsH` aceita `r.segments = [{value, cls}]` (`seg-comb` azul `var(--accent)` · `seg-toll`
    laranja `var(--warning)`) e `r.title` (tooltip com o detalhe ⛽/🛣️); o card tem uma legenda `.hbar-leg`.
    Mês sem pedágio mostra só a barra de combustível. Os KPIs de consumo seguem só-combustível (acima).
  - **Pagamento no cartão** (integração com o Financeiro): o form de abastecimento tem **Forma de pagamento**
    (— não lançar — / 💳 Cartão). No cartão, cria um `cardTx` (fatura = mês do abastecimento **+ 1**) e vincula
    por `entry.linkCardTxId` (+ `payment: "cartao"`, `cardId`). **Editar** o abastecimento remove o `cardTx`
    antigo e recria; **excluir** remove o `cardTx`. A **importação NÃO cria** lançamentos (é histórico) e o
    **pedágio fica de fora** da integração. Só cartão por enquanto (pix/dinheiro não foram pedidos).
    - **Conveniência no mesmo pagamento**: quando paga no cartão, o form tem um campo opcional
      **＋ Conveniência** (valor + "o que comprou?"). Cria uma **compra à parte na MESMA fatura** (desc do
      usuário ou "Conveniência"), vinculada por `entry.linkConvTxId`. **NÃO entra no total do abastecimento**
      → consumo (km/l), preço do litro e custo/km continuam certos. Editar recria (sem duplicar) e excluir
      remove os dois `cardTx` (combustível + conveniência). Só aparece na caixa do cartão (é "mesmo pagamento").
  - **Herança do último abastecimento**: um lançamento NOVO já vem com o **combustível** e a **forma de
    pagamento** (incl. o cartão) do último abastecimento por data (ignora registros só-pedágio). Ao editar,
    mantém os do próprio registro. O campo **Local** tem **autocomplete** (`<datalist>`) com as cidades/postos
    do histórico (mais recentes 1º, sem repetir).
  - **Pedágio pago no cartão → conta no Combustível**: a recarga de pedágio no cartão vira um registro
    **"só pedágio"** no Combustível (`liters` null, `toll` = valor, vinculado por `entry.linkCardTxId` +
    `payment:"cartao"`, `cardId`), então entra no `tollMes`/`tollTotal`/previsão e aparece na aba
    Abastecimentos (💳). **Como criar**: **só** pelo menu **Adicionar → 🛣️ Pedágio**
    (`abrirNovaCompra(null, {pedagio:true})`) — abre no **cartão de pedágio** (`ultimoCartaoPedagio` = cartão
    do último registro só-pedágio; hoje só Itaú) com desc "Pedágio", valor **350,00** (recarga mensal — o
    usuário gasta ~R$ 300/mês e a recarga de 350 cobre o mês; é editável p/ 100/220) e parcelas escondidas
    (à vista). ⚠️ **Não há mais checkbox "É recarga de pedágio" no form de Compra normal** (era redundante com
    o atalho e confundia): o pedágio é 100% guiado por `opts.pedagio` (o submit usa `pedagioIni`, não um campo
    do form). **Excluir** a compra remove o registro de pedágio (`removeCardTx` limpa o toll-only vinculado;
    abastecimentos com litros não são afetados). Na lista de Cartões, compras assim mostram um **indicador
    🛣️** (o botão de marcar/desmarcar na fatura também foi removido — usa-se o atalho).

## Convenções de UI

- **Abre sempre na tela inicial (lançador)**: `App.boot` força `controleAtivo = "inicio"` e `#inicio`
  (decisão do usuário). De lá o usuário entra num controle (`trocarControle` → 1ª aba dele) ou usa Adicionar.
- **Seletor de controles + Adicionar** (`.brand`): botão "Controles ▾" abre `.ctrl-menu` (🏠 Início /
  💰 Financeiro / ⛽ Combustível; o ativo recebe `.ativo`) e o botão **➕ Adicionar** (`Adicionar.abrirMenu`)
  fica logo abaixo, disponível em qualquer tela. Fecha ao clicar fora. **No mobile**: a `.brand` vira linha,
  a marca vira **só o ícone 💼** (`.brand-txt` escondido) e o **Adicionar do topo some** (`.brand .add-btn`
  display:none) — sobra espaço para as abas rolarem. O Adicionar no mobile fica pelo **FAB flutuante** `➕`
  (`.fab-add`, criado uma vez no `boot`, canto inferior direito, só no mobile via media query, escondido na
  tela inicial) que abre o mesmo menu. No desktop, o botão Adicionar continua na sidebar (sem FAB).
- **Integração pelo Adicionar**: Compra → `ViewCartoes.abrirNovaCompra` (cartão + parcelas); Lançamento →
  `ViewLancamentos.abrirNovo` (pix/débito/cartão + parcelas); Abastecimento → `ViewCombustivel.abrirForm`
  (pode cair no cartão). **`ViewCartoes.abrirNovaCompra(null)` abre no ÚLTIMO cartão utilizado** (cartão do
  `cardTx` mais recente por data; helper `ultimoCartaoUsado`) — abrir pelo "+ Compra" de um cartão respeita
  aquele cartão.
- Tabelas largas rolam dentro do `.card` no mobile (media query ≤700px); tabela de investimentos usa `.tbl-wide`.
- Quadros/linhas com `data-goto` navegam para a aba (`.clickable[data-goto]` no dashboard).
- Estilo por tokens CSS em `:root` (tema claro/escuro via `prefers-color-scheme`).
- **Safe areas (iPhone com notch/Dynamic Island)**: `index.html` usa `viewport-fit=cover` + metas de web
  app (add-to-home-screen) e `theme-color` claro/escuro. Menu do topo (`.sidebar`), conteúdo (`.main`) e
  o `.overlay` do modal aplicam `env(safe-area-inset-*)` (com `max()`/`calc()` preservando o padding
  base) para não ficarem sob a ilha nem a barra de gesto. Validado a 440×956 (iPhone 17 Pro Max): sem
  overflow horizontal, cards em 2 colunas.

## Validação (recomendado antes de commitar mudanças de cálculo)

Não há suite de testes no repo. Para validar de verdade, sirva a pasta e dirija o app num navegador
headless (Chromium/Playwright): carregue um backup real ou dados de exemplo via `Store.importJSON`,
navegue pelas abas e leia os valores computados (`Store.saldoContaAtual`, `Store.faturaTotal`, etc.),
conferindo que não há erro de JS e que os números batem.

## Branch de trabalho

Desenvolvimento nesta iteração: `claude/project-updates-2r7rf9`.
Fluxo de publicação: commitar na branch → abrir PR para `main` → **merge** (o app é publicado
automaticamente pelo GitHub Pages a partir da `main`, sem workflow de build). URL pública:
`https://bobnelsoon.github.io/controle-financeiro/` (o agente não consegue abrir esse link — a rede
do ambiente bloqueia `github.io`; a publicação em si é automática do lado do GitHub).

## Onde paramos (para continuar amanhã)

**PUBLICADO** (linha `v19`, cache atual `202607216000`): tudo no ar pela `main`/GitHub Pages. O app é o
**Gestão Pessoal** (guarda-chuva de controles: 💰 Financeiro + ⛽ Combustível) com tela inicial lançadora.
Publicação por PR → merge (PRs #14–#96 mesclados nesta iteração). Próximas melhorias na mesma branch
`claude/project-updates-2r7rf9` (reiniciada a partir da `main` após cada merge) → novo PR → merge.
O usuário já importou os dados reais dele no app (combustível + investimentos) e validou online.

**Última melhoria (PUBLICADA, cache `202607216000`, PR #96):** **previsto do cartão POR MÊS + fix do
parseMoney.** O 🎯 previsto agora tem **meta padrão** (todos os meses) **+ ajuste por mês** (sobrescreve
meses específicos): resolução = por mês → meta padrão → média automática (`previstoCartaoMes`,
`setPrevistoCartaoMes`, `previstoCartaoDe`; `cartaoDiaPrevisto` e o `previstoDe` do `cartaoPrevistoRealizado`
seguem essa ordem). Modal com campo padrão + lista de 12 meses. Também corrigido **`U.parseMoney`**: "2.300"
(milhar pt-BR) virava 2,3 — agora grupos de 3 dígitos sem vírgula são milhar (fix app-wide). Ver convenção
"Previsto MANUAL... por mês". Validado em headless (padrão 2.300 + março 1.500 → fatura mar usa 1.500).

**Última melhoria (PUBLICADA, cache `202607215000`, PR #94):** **previsto MANUAL do dia a dia do cartão.**
O usuário define uma **meta** (ex.: R$ 2.300, da planilha dele) que vira o previsto no card e na fatura
prevista do fluxo, no lugar da média automática (que puxava pra cima pelos gastos passados — ele está
cortando gastos). Botão **🎯 previsto** no topo do card (aba Cartões); "Voltar ao automático" desfaz.
`Store.previstoCartao`/`setPrevistoCartao`. Ver convenção "Previsto MANUAL do dia a dia".
✅ **Import de cartão: NÃO será feito.** O usuário mandou a planilha `Cartao_2027.xlsx` + o backup do app e
pediu pra comparar/importar. Validação (local, headless, nada versionado): **o app JÁ bate com a planilha** —
Itaú ao centavo; a diferença grande era só **janeiro** (a planilha trata jan como fatura única); o app tem
~R$ 553 a MAIS (compras pequenas recentes: C6 Adapta/seladora/máquina de cartão; MP Fone/capinha/"pneu" que
pode ser duplicata de "pneus"; Santander Netflix 1 mês a mais). Como o app está mais atualizado, importar só
duplicaria — **decisão do usuário: não importar**, só atualizar o app e usar o **previsto manual (R$ 2.300)**
no lugar da média. A planilha confirma: "Gasto variável por mês = 2.300 (informado por você)".

**Última melhoria (PUBLICADA, cache `202607214000`, PR #93):** **mês de trabalho persistido (abrir em 2027).**
O seletor de mês ‹ › do Dashboard agora é salvo no `localStorage` (`gestao-mesref`): o mês escolhido continua
ao reabrir, e o **Fluxo Anual abre no ano desse mês**. Assim o usuário, com 2026 todo pago, avança 1 mês e o
app inteiro passa a abrir em **2027** (Dashboard + Fluxo). **↺** volta ao automático (mês atual) — não trava
pra sempre. `App.mesRefSet`/`navYm` persistido; `ViewFluxo.ano` segue `App.mesRef()`. Ver "Mês de trabalho".

**Última melhoria (PUBLICADA, cache `202607213000`, PR #92):** **adiar/pular fatura.** Botão "Adiar fatura"
por cartão (aba Cartões) que representa a manobra de pular a fatura do mês: empurra todos os lançamentos
daquele cartão a partir da fatura escolhida +1 mês — parcelas deslizam juntas (cada compra termina 1 mês
depois), avulsas acumulam na fatura seguinte, o mês pulado fica sem fatura. Sem juros; saldo/preço médio/
pagamentos não mudam. Tem "↩ Desfazer adiamento". `Store.adiarFatura`/`desfazerAdiar`/`lastAdiar`. Ver a
convenção "Adiar/pular fatura". ⏳ Pendente (pedido junto): deixar o app abrir/fixar em **2027** (2026 já
está todo pago) — escopo a confirmar com o usuário (Fluxo Anual abrir em 2027 e/ou Dashboard no mês de 2027).

**Última melhoria (PUBLICADA, cache `202607212000`, PR #91):** **fatura prevista no fluxo.** A projeção do
cartão passou a considerar o **dia a dia previsto** nos meses vigente+futuros (fatura prevista = fixo + o
MAIOR entre dia a dia real e previsto), pra o "no fim do mês/ano" parar de mostrar um valor otimista falso
que ignorava o gasto do dia a dia. Auto-ajuste: o real substitui o previsto conforme gasta; passou → segue o
real; fatura fechada/paga → 100% real. ⚠️ Só a PROJEÇÃO usa previsto (`projectedValue`/`plannedValue` →
`autoCartaoProjetado`); pagamento/saldo seguem REAIS (`effectiveCellValue`→`autoCartaoValue`). UI: barra
Modelo 2 na fatura vigente (real sólido + previsto listrado). Ver convenção "Fatura PREVISTA no fluxo".

**Última melhoria (PUBLICADA, cache `202607211000`, PR #90):** **cotação automática de Fiagro (AAZQ11).**
Diagnóstico (usuário confirmou: token do brapi cadastrado, só o AAZQ11 falha): brapi grátis não cobre
Fiagro; Yahoo é CORS-blocked; **quem cobre Fiagro no navegador é o HG Brasil**. Ajustes: (1) HG consultado
**um ticker por chamada** (`viaHG1`/`mapLimit`) em vez do multi-símbolo por vírgula (que é pago); (2)
`viaBrapiOne` tenta **só a cotação** se a chamada com `dividends=true` falhar. Validado em headless com
`fetch` simulado (brapi só-cotação e HG por ticker recuperam o AAZQ11). ⚠️ Não testável ao vivo (rede
bloqueia as APIs) — se ainda ficar "—", nenhuma fonte grátis serve esse Fiagro e resta o preço manual (💲).

**Última melhoria (PUBLICADA, cache `202607210000`, PR #89):** **cotação de Fiagro / preço manual.** O
AAZQ11 (Fiagro AZ Quest) não vinha das fontes automáticas. Dois ajustes: (1) a **mfinance** agora tenta o
endpoint **`fiagros`** (cotação e dividendos), não só `fiis`/`stocks`; (2) **preço manual por ativo** —
botão **💲** em cada ativo abre `abrirPrecoManual`, o usuário digita a cotação e ela **tem prioridade** sobre
a automática (não é sobrescrita ao atualizar), com **"Voltar ao automático"**. Novo acessor **único**
`Store.quoteFor(ticker)` (manual → automática) usado em todo cálculo de RV. Ver a convenção "Cotação manual".

**Última melhoria (PUBLICADA, cache `202607209000`, PR #88):** a **previsão do dia a dia do cartão** virou
**média PONDERADA** dos últimos 3 meses (recentes pesam mais: ×3, ×2, ×1) em vez de média simples de TODOS
os meses (`mediaPonderadaDia`, `JANELA_PREV=3` em `cartaoPrevistoRealizado`). Contexto: como a média antiga
juntava meses antigos (mais baratos) com peso igual, o previsto ficava baixo e marcava "passou" quase todo
mês; agora acompanha a tendência recente. Meses futuros continuam **chapados** na mesma ponderada (decisão do
usuário: não escalar). Ver a convenção "Cartão — fixo + variável + previsão".

**Última melhoria (PUBLICADA, cache `202607208000`, PR #87):** o card do cartão virou **"fixo + variável +
previsão"** por fatura, **nos dois lugares** (aba Cartões completo + Dashboard compacto, abaixo do quadro de
faturas). Barra empilhada **FIXO (parcelas, roxo) + DIA A DIA (variável: avulsas + pedágio)** com o **total
previsto** tracejado; verde = dentro, vermelho = passou, azul = fatura vigente (parcial), listrado = previsão
(meses futuros = fixo conhecido + dia a dia estimado). No Dashboard é **minimizado** (só a vigente; abre em
"últimos 3 + próximos 3"). Ver convenção "Cartão — fixo + variável + previsão".

**Última melhoria (PUBLICADA, cache `202607206000`, PR #85):** **histórico de aportes + estorno** nos
investimentos. Cada compra de ação/FII agora fica **registrada** (`assets[].aportes`), e há o botão **↩**
por ativo que abre o histórico e permite **estornar** uma compra (volta o preço médio ponderado exato de
antes dela) — por item ou manual (qtd+preço). Contexto: o usuário lançou um aporte com valor não finalizado
e não lembrava o preço médio anterior; agora o app guarda tudo. Ver a convenção "Histórico de aportes +
estorno".

**Última melhoria (PUBLICADA, cache `202607205500`, PR #84):** o atalho **Adicionar → 🛣️ Pedágio** agora
pré-preenche **350,00** (era 100,00) — o usuário gasta ~R$ 300/mês de pedágio e passou a fazer **recarga
mensal**; 350 cobre o mês com folga. Continua editável (recargas dele são de 100/220/350).

**Últimas melhorias (PUBLICADAS, cache `202607205000`, PR #83):**
- **Gasto por mês (Combustível) agora inclui pedágio**: o gráfico virou barra **empilhada** combustível +
  pedágio (azul + laranja, com legenda), batendo com o total da **Previsão**. Os KPIs de consumo (consumo
  médio, custo/km, preço do litro, "Gasto do mês") seguem **só combustível** (pra não distorcer R$/litro e
  R$/km). `Charts.barsH` ganhou `r.segments`/`r.title` (empilhado + tooltip com o detalhe ⛽/🛣️).

**Últimas melhorias (PUBLICADAS, cache `202607204500`, PRs #81–#82):**
- **Pedágio travado no atalho**: o atalho **Adicionar → 🛣️ Pedágio** trava no cartão **Itaú** + valor
  **100,00** (recarga fixa, só há Itaú com pedágio). O **checkbox "É recarga de pedágio" saiu do form de
  Compra normal** (redundante com o atalho) — pedágio é 100% guiado por `opts.pedagio`. O botão 🛣️ de marcar
  na fatura também foi removido. Fila de melhorias futuras (não feitas): ponto mais baixo do saldo/cheque
  especial (3 mockups prontos — o usuário adiou, prefere não usar cheque especial), cache do `index.html`
  auto-atualizável, dedup de "Próximos vencimentos", combustível (alerta de revisão no dash, gráfico do
  preço do litro, custo por viagem).

**Últimas melhorias (PUBLICADAS, cache `202607203500`, PRs #75–#80):**
- **Dividendos**: campo **"Cotas nesta data"** (destacado) no lançamento — pra provento pago num mês
  referente a outro (agosto ref. julho) usar as cotas da data certa. Guarda total+qty por lançamento.
- **Investimentos — Ações & FIIs**: tabela **agrupada por tipo** (🏢 FIIs / 📈 Ações) com subtotal, **sem
  coluna Tipo**, **minimizável** (cabeçalho com subtotais + total).
- **Pedágio no cartão → Combustível**: checkbox "🛣️ É recarga de pedágio" na Compra no cartão + atalho
  **Adicionar → 🛣️ Pedágio** (cartão de pedágio + valor 100,00 + à vista). Cria registro só-pedágio no
  Combustível (`tollMes`/`tollTotal`/previsão). O usuário só tem o cartão **Itaú** e o pedágio é sempre
  R$ 100 (recarrega ao chegar em R$ 30). O botão 🛣️ de marcar na fatura foi removido (usa-se o atalho).

**Últimas melhorias (PUBLICADAS, cache `202607200500`, PRs #72–#73):**
- **Dividendos reformulados** (aba Investimentos): **só manual** (ignora a busca automática), **sem seletor de
  mês**, card **minimizado** (total + yield) que abre pra ver/lançar; **🧹 Limpar todos**.
- **Correção do aporte**: cada lançamento guarda o **total** + **cotas do momento** → aportar não recalcula o
  histórico. Cada ativo **abre mês a mês** (tabela Mês · R$/cota · Cotas · Total).
- ⚠️ Pro usuário: como a correção grava no lançamento, ele deve **Limpar todos** e **relançar** agosto.

**Últimas melhorias (PUBLICADAS, cache `202607199500`, PRs #64–#70):**
- **Fluxo Anual** abre já **rolado no mês atual**, com a 1ª coluna (Item) fixa e sem vazamento (border-collapse
  separate + z-index + sem padding lateral no `.fluxo-wrap`).
- **Menu Adicionar**: tirou Recebido/Pago, entrou **💸 Lançamento** (`ViewLancamentos.abrirNovo`). `Marcar` removido.
- **Combustível**: novo abastecimento **herda combustível + forma de pagamento** do último; campo **Local** com
  autocomplete das cidades do histórico.
- **Cartões**: "Nova compra" abre no **último cartão utilizado**.
- **Dashboard — Janela de pagamento** (28→10): card **minimizável** que lista despesas+faturas da janela com
  checkbox e **"Pagar selecionadas"** (paga várias de uma vez, debita do saldo). Junta as 2 ideias da fila.

**Últimas melhorias (PUBLICADAS, cache `202607196000`, PRs #58–#62):**
- **Fluxo**: no editor de item, botão **"Aplicar aos próximos meses"** (salva o novo padrão e limpa os
  valores à mão do item a partir do mês de trabalho; não mexe em meses passados nem nos Pago/Recebido).
- **Dashboard — Investimentos**: os 2 quadros viraram **UM card** com **barra segmentada** + KPIs na base.
- **Dashboard — "Próximos meses"** (ex-"Próximos vencimentos"): mini-tabela em **cascata** (Mês · Entra ·
  Sai · Saldo fim); passou a **contar a FATURA do cartão** e o saldo, batendo com o "No fim de <mês>".
- **Dashboard — gráfico**: "Diferença" → **"Resultado do ano"** + linha **"📆 No fim de <ano> você terá
  R$ X"** (= saldo de dez da cascata). Ponte explicada ao usuário: `saldo fim = saldo hoje + resultado +
  empréstimos` (por isso o saldo final é MAIOR que o resultado do ano).

**Últimas melhorias (PUBLICADAS, cache `202607195500`, PRs #53–#56):**
- **Fluxo**: linha somente-leitura **"💠 Empréstimo · a receber"** nas RECEITAS (`loansAReceberMes`,
  display-only, sem dupla contagem); vencimentos sem dia cobrem **receitas E despesas** ("s/ dia").
- **Dashboard**: topo enxuto em **2 quadros iguais** — Saldo em conta **+ No fim de <mês>** | A receber **+ A
  pagar** (`.cards-2`). O botão "Compra no cartão" saiu (FAB ➕ / Adicionar).
- **Combustível**: **conveniência no mesmo pagamento** do abastecimento (campo ＋ Conveniência na caixa do
  cartão → 2ª compra na mesma fatura, `entry.linkConvTxId`, fora do consumo). Validado pelo usuário.

**Gráficos do Dashboard e Investimentos** (PUBLICADO, cache `202607195000`, PRs #47–#49):
- Dashboard: gráfico **"Receita × Despesa — <ano>"** (2 linhas, `Charts.receitaDespesaChart` +
  `Store.receitaDespesaSerie`); rodapé em **3 colunas** (Receita · Despesa · **Diferença**), sem centavos,
  sem quebra (Opção 1 escolhida via mockup — mockups em imagem pro usuário escolher são um bom fluxo).
- Investimentos: gráfico de linha **"📈 Rentabilidade da carteira"** em **% e R$** (`Store.rentabilidadeSerie`,
  `saveQuotes` grava `custo`/`pct` no snapshot; `Charts.saldoChart` com `opts.fmt(v,p)`). Uma linha só da
  carteira (usuário dispensou linha por ativo — viraria bagunça com renda fixa/CDB).

**Mês de trabalho global** (PUBLICADO, cache `202607194200`, PR #39): o usuário trabalha **um mês à frente**.
O Dashboard inteiro olha um único mês = `App.mesRef()` (padrão `Store.faturaVigenteYm`), com seletor **‹ Mês ›**
(↺ volta ao automático). Lançamentos abre nesse mês; Fluxo destaca a coluna dele; vencimentos seguem a data
real. Ver a seção "Mês de trabalho global" nas convenções.

**Dashboard reformulado + correção de cálculo** (PUBLICADO, cache `202607194700`, PRs #42–#45):
- Topo do Dashboard **enxuto**: **Saldo em conta**, **A receber / A pagar** do mês (pendentes: receita fixa +
  empréstimo / despesa fixa + fatura) e **No fim de <mês> (previsto)** = `saldo + a receber − a pagar`.
  Marcar Pago/Recebido tira do quadro e mexe no saldo → o "No fim" fica estável (sem contar em dobro).
- **BUG corrigido** (PR #44): `projectedValue` checava o VALOR antes do STATUS — item com valor próprio no mês
  marcado Pago/Recebido continuava somando no Resultado (Fluxo) e inflava o Dashboard. Agora **status vem
  antes do valor** → marcado conta 0 mesmo com valor digitado. Ver a convenção "Resultado do mês".
- **Fluxo Anual**: a linha virou **"Saldo na conta (fim do mês)"** e **não acumula** — cada mês = `saldo hoje +
  resultado só daquele mês`. Ver convenção "Projeção do saldo".

**Ideias combinadas com o usuário para as próximas (ainda NÃO feitas):**
- **Pagar várias contas de uma vez** (variação da #3): ele NÃO paga tudo no mesmo dia, mas costuma pagar
  ~4 contas juntas — então o ideal é **marcar um conjunto selecionado** de faturas/fixos como pago de uma vez
  (não um "pagar tudo" cego).
- **#4 Janela de pagamento (28→10)**: seção juntando o que vence entre o dia 28 e o 10 do mês seguinte.
- **#5 Ponto mais baixo do saldo**: mostrar o saldo mínimo previsto ("chega a -R$ X no dia Y") por causa do
  cheque especial. O usuário curtiu a ideia; fica pra frente.
- Objetivo do usuário: deixar o app **100% até chegar agosto**, ajustando aos poucos.

**Dividendos manuais + dashboard de cartões** (PUBLICADO, cache `202607194000`, PRs #29–#36):
- **Dividendos**: não há fonte grátis de dividendo de FII no navegador (brapi grátis não traz; Yahoo/StatusInvest
  bloqueados por CORS; mfinance defasada). Solução: **lançamento manual** (`dividendsManual`, botão ＋ Lançar) —
  ver a seção `js/quotes.js`/Investimentos. O card de dividendos ficou **enxuto**: só **ativo · nº de cotas ·
  soma recebida** (a pedido do usuário; sem datas/fonte/por-cota nas linhas). Seletor "desde" com `max` = mês
  atual (não deixa escolher mês futuro) + aviso quando futuro.
- **Dashboard de cartões**: avança na **DATA DE FECHAMENTO** (`cicloFechou`), mostra "✓ pago" por cartão,
  faturas fechadas não pagas viram linhas "fatura de <mês> a pagar" somando no rodapé "Em aberto (a pagar)".
- **Cheque especial**: aviso em vermelho no card Saldo quando `saldoContaAtual < 0` (só informativo).

**Cotações + dividendos pela brapi.dev** (PUBLICADO, cache `202607193300`, PRs #27 e #28):
- `viaBrapiFull` busca **um ticker por chamada, em paralelo** (`viaBrapiOne`) — o multi-ticker por vírgula é
  do plano PAGO do brapi e faz a chamada inteira falhar no grátis (era o bug: caía na HG p/ cotação e mfinance
  p/ dividendos, que trava em fev/2026). `dividends=true` traz cotação + `dividendsData.cashDividends` numa só
  chamada por ativo. Cada cotação/dividendo carrega `source` (`brapi`/`hg`/`mfinance`/`yahoo`), exibido na tela
  Investimentos (`fontesLabel` → "cotações: … · via brapi" e "💰 Dividendos recebidos (via brapi)").
- O **token do brapi** fica em **Configurações → 📈 Cotações e dividendos (brapi)** (`state.settings.brapiToken`,
  via `Store.setBrapiToken`/`brapiToken`), sincroniza privado pelo Gist — **NÃO** vai hardcoded no repo (não é
  domain-locked como a chave HG). Fallbacks: HG/mfinance/Yahoo p/ cotação, mfinance p/ dividendos que faltarem.
  ⚠️ O usuário colou o token em Configurações (sincroniza para todos os aparelhos).
- ⚠️ **Não testável ao vivo pelo agente** (a rede do ambiente bloqueia brapi.dev/APIs de finanças — `HTTP 000`);
  validação só em headless com respostas simuladas. Se voltar a aparecer "via HG"/"via mfinance" ou algum ativo
  sem dividendo, investigar limite de requisições do plano grátis do brapi ou ticker específico.

Adicionado depois da v19 inicial (tudo publicado e validado em headless; **nada de dado real versionado**):
- **Combustível — Dashboard** (previsão do próximo mês + gráfico de gasto/mês + comparador), **pagamento no
  cartão** no abastecimento, **soma automática** do total (preço×litros) e **importar completo**
  `{vehicle, maintenance, entries}`.
- **Investimentos — 📥 Importar** (`ViewInvestimentos.abrirImportar`): cola JSON de ativos/renda fixa.
- **Cartões — pagar fatura por cartão** (`faturasPagas`, `Store.pagarFatura`): sai do "a pagar" e do saldo;
  **dia de fechamento** por cartão (`account.closingDay` + `Store.faturaDaCompra`) escolhe a fatura da compra.
- **UI mobile**: marca vira só o ícone 💼, Adicionar sai do topo (vira **FAB** flutuante), botões compactos —
  mais espaço para as abas.
- **Sync corrigido**: abrir o app **não** conta como alteração (`loadingState` no `Store.save`), então o
  aparelho recém-aberto **puxa** a versão mais nova do cofre em vez de sobrescrever com dados velhos.

No ar (v19), validado em headless com os dados reais do usuário (**nada de dado real foi versionado**):
- **Tela inicial (lançador)** `ViewInicio`: o app **abre sempre nela** com 4 botões — Financeiro, Combustível,
  ➕ Adicionar, 🔄 Atualizar. O botão **➕ Adicionar** também fica na `.brand` (sempre acessível) e abre o menu
  Compra / Compra parcelada / Abastecimento / Recebido / Pago, integrando os dois controles (ver convenções).
- **Gestão Pessoal** + **seletor de Controles** na `.brand` (botão "Controles ▾" → 🏠 Início / 💰 Financeiro /
  ⛽ Combustível). Troca o controle inteiro (nav + view), salva a escolha em `localStorage`. Configurações
  aparece nos dois controles.
- **Controle de Combustível** (`state.fuel`, migração v6): abas **Resumo** (KPIs de consumo/custo + comparador
  álcool×gasolina + últimos), **Abastecimentos** (lista completa + 📥 Importar JSON) e **Veículo** (perfil +
  contador de revisão + manutenção programada). Consumo **tanque cheio → tanque cheio**; **pedágio separado**
  (informativo). Ver a seção "Combustível (controle ⛽)" nas convenções de cálculo.
- O usuário tem um **histórico real de combustível** (veículo flex, rota fixa entre duas cidades, transição
  gasolina→álcool, dezenas de abastecimentos). Foi usado só para **validar localmente** (scratchpad da sessão,
  não versionado); consumo real bate com os cálculos (álcool compensa no uso dele). **Os dados reais NUNCA vão
  ao repositório** — vivem só no aparelho/Gist do usuário. Para revalidar, pedir o histórico de novo.

Ideias que ficaram na mesa para o Combustível (usuário vai escolher): custo por viagem (trecho + pedágio),
gráfico do preço do litro no tempo, KPI de consumo separado por combustível, alerta de revisão mais visível,
metas/orçamento de combustível por mês.

No ar (v18) e estável no controle Financeiro:
- **Empréstimo simétrico ao fluxo**: marcar parcela como PAGO grava `settledAt` e o valor cai no
  `saldoContaAtual` (sai do "a receber", entra no saldo — sem lançamento manual).
- **Cards Receitas/Despesas do mês** (topo, informativos do mês atual): separados **pelo sinal** do
  lançamento — positivo → Receitas, negativo → Despesas (não se misturam; positivo NÃO abate despesa).
  Ambos com subtítulo ("fixas + lançamentos" / "fixas + lançamentos + fatura do cartão").
- **Card Receitas tem 2 valores** (`.stat-duplo`): "Receitas do mês" (valor principal, informativo do
  mês atual) e **"Disponível em <mês seguinte>"** (valor secundário, fonte menor). **Disponível =
  Saldo em conta + tudo a receber no PRÓXIMO mês** (`ymFatura`): Σ `projectedValue > 0` dos flowItems +
  parcelas de empréstimo ABERTO que vencem no próximo mês. Olha o mês seguinte de propósito (usuário
  trabalha um mês à frente, igual à fatura/Resultado/Acumulado). Só conta o que ainda falta receber
  (recebidos e lançamentos já estão no saldo → não conta em dobro; estável ao receber). Só aparece se o
  saldo foi informado. Botão **"Compra no cartão"** no card **Saldo em conta** (largura total, ancorado
  na base via flex-column) abre `ViewCartoes.abrirNovaCompra` — lançar compra sem ir na aba Cartões.
- **Dashboard**: seção de investimentos no rodapé (**Carteira de investimentos** + **Composição da
  carteira**); saiu o gráfico "Despesas por categoria" e o KPI "Patrimônio investido" do topo.
- **iPhone / safe areas** (v12): `viewport-fit=cover`, metas de web app, `theme-color`,
  `env(safe-area-inset-*)` no menu/conteúdo/modal. Validado a 440×956 (iPhone 17 Pro Max).
- **Abre sempre no Dashboard** (`App.boot` força `#dashboard` via `history.replaceState`).
- **Excluir compra parcelada** com opção "Excluir todas as N parcelas" (`groupId` nas novas + fallback
  por descrição nas antigas: `Store.cardTxParcelas` / `removeCardTxIds`).
- Resultado/Acumulado do Dashboard olham o **próximo mês** (fonte única `Store.monthTotal` /
  `saldoProjecaoSerie`; Fluxo e Dashboard batem). Botão **Limpar** no editor de célula do Fluxo.
- Saldo em conta automático; fatura do cartão sempre um mês à frente; investimentos com preço pago,
  ganho/perda e rentabilidade.

Pontos de atenção conhecidos:
- **Próximos vencimentos** juntam `flowItems` (com `dueDay`) **e** parcelas de `loans` — sem vínculo
  entre eles; cadastrar a mesma coisa nos dois lugares duplica (é dado do usuário; o agente não acessa).
- **Cache do `index.html`**: o `index.html` não tem `?v=`, então o navegador/CDN pode servir um HTML em
  cache apontando pros assets antigos → parece que "não subiu". Solução do usuário: recarregar forte ou
  abrir com `?v=13` no fim da URL. Melhoria futura possível: fazer o HTML recarregar assets sozinho.

Testes headless ficam no **scratchpad da sessão** (não versionado): `build.mjs` gera `preview-demo.html`
com dados fake + `window.Store/App/U`; `test*.mjs` dirigem via Playwright servindo por
`python3 -m http.server 8199` (Chromium em `/opt/pw-browsers/...`). `build.mjs` já inclui `<meta charset>`
e `<meta viewport>` no preview. Nunca subir dados reais do usuário ao repo nem a artifacts públicos.

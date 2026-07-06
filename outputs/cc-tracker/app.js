const STORAGE_KEY = "cc-tracker-v1";

const defaultCards = [
  { id: "bpi-gold", bank: "BPI", name: "BPI Gold Mastercard", shortName: "BPI Gold", holder: "Primary", statementDay: null, dueDay: 12, limit: 237000, limitGroup: "BPI shared", defaultSplit: 0, style: "gold" },
  { id: "bpi-amore", bank: "BPI", name: "BPI Amore Visa Cashback", shortName: "BPI Amore", holder: "Primary", statementDay: null, dueDay: 12, limit: 237000, limitGroup: "BPI shared", defaultSplit: 50, style: "amore" },
  { id: "bpi-gold-supp", bank: "BPI", name: "BPI Gold Mastercard Supplementary", shortName: "BPI Gold Supp.", holder: "Supplementary", statementDay: null, dueDay: 12, limit: 237000, limitGroup: "BPI shared", defaultSplit: 100, style: "gold" },
  { id: "unionbank-rewards", bank: "UnionBank", name: "UnionBank Rewards Visa Platinum", shortName: "UnionBank Rewards", holder: "Primary", statementDay: null, dueDay: null, limit: null, limitGroup: "", defaultSplit: 0, style: "unionbank" }
];

const sampleTransactions = [
  { id: crypto.randomUUID(), date: "2026-06-09", description: "The Marketplace", category: "Groceries", amount: 2847, partnerSharePct: 50, cardId: "bpi-amore" },
  { id: crypto.randomUUID(), date: "2026-06-08", description: "Coffee shop", category: "Dining", amount: 380, partnerSharePct: 100, cardId: "bpi-gold-supp" },
  { id: crypto.randomUUID(), date: "2026-06-07", description: "Shell Service Station", category: "Transport", amount: 2400, partnerSharePct: 0, cardId: "bpi-gold" },
  { id: crypto.randomUUID(), date: "2026-06-05", description: "Spotify", category: "Subscriptions", amount: 239, partnerSharePct: 50, cardId: "bpi-gold" },
  { id: crypto.randomUUID(), date: "2026-06-04", description: "Home supplies", category: "Home", amount: 3150, partnerSharePct: 35, cardId: "bpi-amore" },
  { id: crypto.randomUUID(), date: "2026-06-02", description: "Uniqlo", category: "Shopping", amount: 1890, partnerSharePct: null, cardId: "bpi-gold-supp" },
  { id: crypto.randomUUID(), date: "2026-06-01", description: "Grab", category: "Transport", amount: 420, partnerSharePct: 100, cardId: "bpi-gold-supp" }
];

const defaultState = {
  settings: { yourName: "Kai", partnerName: "Mia", currency: "PHP" },
  selectedMonth: "2026-06",
  transactions: sampleTransactions,
  payments: [],
  cards: defaultCards,
  installments: [{ id: "macbook", name: "MacBook", cardId: "unionbank-rewards", monthlyAmount: 1260, totalAmount: 45360, months: 36, firstPaymentDate: "2026-01-02", partnerSharePct: 0 }],
  friends: [],
  bills: [],
  statementStatus: {},
  dismissedTip: false
};

let state = loadState();
state.transactions = state.transactions.map(tx => ({
  ...tx,
  statementEnd: tx.statementEnd === undefined ? inferStatementEnd(state.cards.find(card => card.id === tx.cardId), tx.date) : tx.statementEnd
}));
let activeFilter = "all";
let activeView = "dashboard";
let pendingCardImage = null;
let pendingBillLogo = null;
let groupSplitDraft = [];
let groupSplitMethod = "equal";
let selectedStatementCardId = null;
let selectedStatementEnd = null;
let activeStatementTab = "current";
let transactionStatementContext = null;
let importStatementContext = null;

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!saved) return structuredClone(defaultState);
    const savedCards = (saved.cards || defaultCards).map(card => ({ defaultSplit: 0, ...card }));
    const migratedTransactions = (saved.transactions || []).filter(tx => !tx.installmentId).map(tx => {
      const cardId = tx.cardId || "bpi-gold";
      const card = savedCards.find(item => item.id === cardId);
      return {
        ...tx,
        cardId,
        statementEnd: tx.statementEnd === undefined ? inferStatementEnd(card, tx.date) : tx.statementEnd,
        partnerSharePct: tx.partnerSharePct ?? ({ mine: 0, partner: 100, shared: 50 }[tx.owner] ?? null)
      };
    });
    const wasDemoCurrency = saved.settings?.currency === "USD";
    return {
      ...defaultState,
      ...saved,
      transactions: migratedTransactions,
      settings: { ...defaultState.settings, ...saved.settings, currency: wasDemoCurrency ? "PHP" : (saved.settings?.currency || "PHP") },
      cards: savedCards,
      installments: (saved.installments || defaultState.installments).map(plan => ({
        ...plan,
        monthlyAmount: plan.monthlyAmount ?? plan.amount,
        totalAmount: plan.totalAmount ?? (plan.amount * plan.months),
        partnerSharePct: plan.partnerSharePct ?? 0
      })),
      friends: saved.friends || [],
      bills: (saved.bills || []).map(bill => ({ paidMonths: [], ...bill }))
    };
  } catch {
    return structuredClone(defaultState);
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function monthTransactions() {
  const regular = state.transactions.filter(tx => tx.statementEnd?.startsWith(state.selectedMonth));
  const installments = allInstallmentOccurrences().filter(tx => tx.statementEnd?.startsWith(state.selectedMonth));
  return [...regular, ...installments];
}

function allLedgerTransactions() {
  const paymentRows = state.payments.map(payment => ({
    id: `payment-${payment.id}`,
    paymentId: payment.id,
    date: payment.date,
    description: `${state.settings.partnerName} payment received`,
    category: "Payment",
    amount: -Math.abs(Number(payment.amount) || 0),
    partnerSharePct: null,
    paymentRow: true
  }));
  return [...state.transactions, ...allInstallmentOccurrences(), ...paymentRows];
}

function installmentTransactionForMonth(plan) {
  const first = new Date(`${plan.firstPaymentDate}T12:00:00`);
  const [year, month] = state.selectedMonth.split("-").map(Number);
  const monthIndex = (year - first.getFullYear()) * 12 + (month - 1 - first.getMonth());
  if (monthIndex < 0 || monthIndex >= plan.months) return null;
  const day = Math.min(first.getDate(), new Date(year, month, 0).getDate());
  return {
    id: `installment-${plan.id}-${state.selectedMonth}`,
    date: `${state.selectedMonth}-${String(day).padStart(2, "0")}`,
    description: `${plan.name} installment`,
    category: "Installment",
    amount: plan.monthlyAmount,
    partnerSharePct: plan.partnerSharePct,
    cardId: plan.cardId,
    statementEnd: inferStatementEnd(cardById(plan.cardId), `${state.selectedMonth}-${String(day).padStart(2, "0")}`),
    installmentId: plan.id,
    virtual: true
  };
}

function allInstallmentOccurrences() {
  const today = new Date();
  return state.installments.flatMap(plan => {
    const first = new Date(`${plan.firstPaymentDate}T12:00:00`);
    const card = cardById(plan.cardId);
    const occurrences = [];
    for (let index = 0; index < plan.months; index++) {
      const targetYear = first.getFullYear() + Math.floor((first.getMonth() + index) / 12);
      const targetMonth = (first.getMonth() + index) % 12;
      const day = Math.min(first.getDate(), new Date(targetYear, targetMonth + 1, 0).getDate());
      const date = new Date(targetYear, targetMonth, day);
      if (date > today) break;
      const dateKey = isoDate(date);
      occurrences.push({
        id: `installment-${plan.id}-${dateKey}`,
        date: dateKey,
        description: `${plan.name} installment`,
        category: "Installment",
        amount: plan.monthlyAmount,
        partnerSharePct: plan.partnerSharePct,
        cardId: plan.cardId,
        statementEnd: inferStatementEnd(card, dateKey),
        installmentId: plan.id,
        virtual: true
      });
    }
    return occurrences;
  });
}

function monthPayments() {
  return state.payments.filter(payment => payment.date.startsWith(state.selectedMonth));
}

function money(value, compact = false) {
  return new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: state.settings.currency,
    maximumFractionDigits: compact ? 0 : 2
  }).format(value || 0);
}

function shortDate(date) {
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(new Date(`${date}T12:00:00`));
}

function monthName(key = state.selectedMonth) {
  const [year, month] = key.split("-").map(Number);
  return new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(new Date(year, month - 1, 1));
}

function inferStatementEnd(card, transactionDate) {
  if (!transactionDate) return null;
  const date = new Date(`${transactionDate}T12:00:00`);
  const statementDay = Number(card?.statementDay);
  if (!statementDay) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()).padStart(2, "0")}`;
  }
  let targetYear = date.getFullYear();
  let targetMonth = date.getMonth();
  let end = new Date(targetYear, targetMonth, Math.min(statementDay, new Date(targetYear, targetMonth + 1, 0).getDate()), 12);
  if (date > end) {
    targetMonth += 1;
    if (targetMonth > 11) { targetMonth = 0; targetYear += 1; }
    end = new Date(targetYear, targetMonth, Math.min(statementDay, new Date(targetYear, targetMonth + 1, 0).getDate()), 12);
  }
  return isoDate(end);
}

function isoDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function statementCycleRange(card, endDate) {
  const end = new Date(`${endDate}T12:00:00`);
  if (card?.id) {
    const endMonth = endDate.slice(0, 7);
    const olderEnd = statementEndsForCard(card.id)
      .filter(date => date < endDate && date.slice(0, 7) !== endMonth)
      .sort()
      .pop();
    if (olderEnd) {
      const start = new Date(`${olderEnd}T12:00:00`);
      start.setDate(start.getDate() + 1);
      return { start: isoDate(start), end: endDate };
    }
    const observedDates = state.transactions
      .filter(tx => tx.cardId === card.id && tx.statementEnd === endDate && tx.date)
      .map(tx => tx.date)
      .sort();
    if (observedDates.length) return { start: observedDates[0], end: endDate };
  }
  const statementDay = Number(card?.statementDay) || end.getDate();
  let previousYear = end.getFullYear();
  let previousMonth = end.getMonth() - 1;
  if (previousMonth < 0) { previousMonth = 11; previousYear -= 1; }
  const previousEnd = new Date(previousYear, previousMonth, Math.min(statementDay, new Date(previousYear, previousMonth + 1, 0).getDate()));
  const start = new Date(previousEnd);
  start.setDate(start.getDate() + 1);
  return { start: isoDate(start), end: endDate };
}

function statementTransactions(cardId, endDate) {
  const regular = state.transactions.filter(tx => tx.cardId === cardId && tx.statementEnd === endDate);
  const installments = allInstallmentOccurrences().filter(tx => tx.cardId === cardId && tx.statementEnd === endDate);
  return [...regular, ...installments];
}

function statementEndsForCard(cardId) {
  const regularEnds = state.transactions.filter(tx => tx.cardId === cardId && tx.statementEnd).map(tx => tx.statementEnd);
  const installmentEnds = allInstallmentOccurrences().filter(tx => tx.cardId === cardId && tx.statementEnd).map(tx => tx.statementEnd);
  return [...new Set([...regularEnds, ...installmentEnds])].sort().reverse();
}

function unbilledTransactions(cardId) {
  return state.transactions.filter(tx => tx.cardId === cardId && !tx.statementEnd);
}

function detectStatementEnd(cardId, transactionDate) {
  if (!cardId || !transactionDate) return null;
  const card = cardById(cardId);
  return statementEndsForCard(cardId).find(endDate => {
    const range = statementCycleRange(card, endDate);
    return transactionDate >= range.start && transactionDate <= range.end;
  }) || null;
}

function autoAssignUnbilledTransactions(cardId = null) {
  let assigned = 0;
  state.transactions.forEach(tx => {
    if (tx.statementEnd || (cardId && tx.cardId !== cardId)) return;
    const detectedEnd = detectStatementEnd(tx.cardId, tx.date);
    if (!detectedEnd) return;
    tx.statementEnd = detectedEnd;
    assigned++;
  });
  return assigned;
}

function repairStatementAssignments(cardId = null) {
  let repaired = 0;
  state.transactions.forEach(tx => {
    if (cardId && tx.cardId !== cardId) return;
    const card = cardById(tx.cardId);
    if (!card?.statementDay || !tx.date || !tx.statementEnd) return;
    const expectedEnd = inferStatementEnd(card, tx.date);
    if (tx.statementEnd === expectedEnd) return;
    tx.statementEnd = expectedEnd;
    repaired++;
  });
  return repaired;
}

normalizeSharedAccountDetails();
repairStatementAssignments();
autoAssignUnbilledTransactions();

function calculateSummary(transactions = monthTransactions()) {
  const total = transactions.reduce((sum, tx) => sum + tx.amount, 0);
  const payments = monthPayments().reduce((sum, payment) => sum + payment.amount, 0);
  const partnerShare = transactions.reduce((sum, tx) => sum + transactionPartnerAmount(tx), 0);
  const partnerOwes = Math.max(0, partnerShare - payments);
  const yourSpending = transactions.reduce((sum, tx) => sum + transactionMineAmount(tx), 0);
  return { total, partnerShare, partnerOwes, yourSpending, payments };
}

function transactionPartnerAmount(tx) {
  if (Number(tx.amount) < 0) return 0;
  if (tx.groupSplit) return tx.groupSplit.filter(person => person.type === "partner").reduce((sum, person) => sum + person.amount, 0);
  return tx.partnerSharePct == null ? 0 : tx.amount * tx.partnerSharePct / 100;
}

function transactionMineAmount(tx) {
  if (Number(tx.amount) < 0) return 0;
  if (tx.groupSplit) return tx.groupSplit.filter(person => person.type === "self").reduce((sum, person) => sum + person.amount, 0);
  return tx.partnerSharePct == null ? 0 : tx.amount * (1 - tx.partnerSharePct / 100);
}

function render() {
  renderHeader();
  renderSummary();
  renderReminders();
  renderRecent();
  renderLedger();
  renderHistory();
  renderCards();
  renderAccounts();
  renderCardManagement();
  renderInstallments();
  renderReceivables();
  renderBills();
  renderStatementWorkspace();
  renderNames();
  if (activeView === "breakdown") renderPartnerBreakdown();
  $(".tip-card").hidden = state.dismissedTip;
  saveState();
}

function renderHeader() {
  $("#monthLabel").textContent = monthName();
  $("#navCount").textContent = monthTransactions().length;
  $("#groupNavCount").textContent = friendReceivables().filter(item => item.balance > 0.009).length;
  $("#overviewSubtitle").textContent = `Review statements closing in ${monthName()} and settle up when you’re ready.`;
}

function renderSummary() {
  const txs = monthTransactions();
  const summary = calculateSummary(txs);
  const sharedCount = txs.filter(tx => transactionPartnerAmount(tx) > 0).length;
  const yourCount = txs.filter(tx => tx.partnerSharePct != null && tx.partnerSharePct < 100).length;
  const assignedTotal = summary.yourSpending + summary.partnerShare;

  $("#partnerOwes").textContent = money(summary.partnerOwes);
  $("#yourSpending").textContent = money(summary.yourSpending);
  $("#cardTotal").textContent = money(summary.total);
  $("#sharedCount").textContent = `${sharedCount} partner/shared ${pluralize(sharedCount, "purchase")}`;
  $("#yourCount").textContent = `${yourCount} ${pluralize(yourCount, "purchase")}`;
  $("#yourPercent").textContent = assignedTotal ? `${Math.round(summary.yourSpending / assignedTotal * 100)}% assigned share` : "0% of card";
  $("#totalCount").textContent = `${txs.length} ${pluralize(txs.length, "transaction")}`;
  $("#paymentTotal").textContent = `${money(summary.payments, true)} paid`;
  $("#settleChip").textContent = money(summary.partnerOwes, true);
  $("#settleStatus").textContent = summary.partnerOwes > 0 ? "Open" : "Settled";
  $("#settleStatus").classList.toggle("settled", summary.partnerOwes <= 0);
  $("#settleCopy").textContent = summary.partnerOwes > 0
    ? `${state.settings.partnerName} owes you ${money(summary.partnerOwes)} for ${monthName()}.`
    : `You’re all settled up for ${monthName()}.`;
  $("#paymentHint").textContent = `Current balance: ${money(summary.partnerOwes)} for ${monthName()}.`;
  $("#paymentAmount").value = summary.partnerOwes ? summary.partnerOwes.toFixed(2) : "";
}

function statementStatusKey(cardId, statementEnd) {
  return `${cardId}::${statementEnd}`;
}

function getStatementStatus(cardId, statementEnd) {
  state.statementStatus ||= {};
  return state.statementStatus[statementStatusKey(cardId, statementEnd)] || {};
}

function setStatementStatus(cardId, statementEnd, patch) {
  state.statementStatus ||= {};
  const key = statementStatusKey(cardId, statementEnd);
  state.statementStatus[key] = { ...(state.statementStatus[key] || {}), ...patch };
}

function statementDueDate(card, statementEnd) {
  if (!card?.dueDay || !statementEnd) return null;
  const end = new Date(`${statementEnd}T12:00:00`);
  let due = new Date(end.getFullYear(), end.getMonth(), Math.min(card.dueDay, new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate()));
  if (due <= end) {
    let dueYear = end.getFullYear();
    let dueMonth = end.getMonth() + 1;
    if (dueMonth > 11) { dueMonth = 0; dueYear += 1; }
    due = new Date(dueYear, dueMonth, Math.min(card.dueDay, new Date(dueYear, dueMonth + 1, 0).getDate()));
  }
  return due;
}

function daysUntil(date) {
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const target = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((target - start) / 86400000);
}

function dueLabel(days) {
  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return `Due in ${days}d`;
}

function reminderItems() {
  const reminderCards = overviewCardGroups().map(group => group.primary);
  return reminderCards.map(card => {
    const end = statementEndsForCard(card.id).find(statementEnd => !getStatementStatus(card.id, statementEnd).cardPaid);
    if (!end) return null;
    const due = statementDueDate(card, end);
    if (!due) return null;
    const status = getStatementStatus(card.id, end);
    const txs = statementTransactions(card.id, end);
    const summary = calculateStatementSummary(txs);
    const days = daysUntil(due);
    return {
      card,
      end,
      due,
      days,
      status,
      summary,
      txCount: txs.length,
      urgent: days <= 3 && !status.cardPaid,
      soon: days <= 7 && !status.cardPaid
    };
  }).filter(Boolean).sort((a, b) => a.days - b.days);
}

function renderReminders() {
  const items = reminderItems().filter(item => item.days <= 14 || item.days < 0).slice(0, 5);
  $("#reminderList").innerHTML = items.length ? items.map(item => `
    <button class="reminder-item ${item.urgent ? "urgent" : item.soon ? "soon" : ""}" data-open-reminder-card="${item.card.id}" data-open-reminder-end="${item.end}" type="button">
      <div><strong>${escapeHtml(item.card.shortName || item.card.name)}</strong><span>${new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(new Date(`${item.end}T12:00:00`))} statement · ${item.txCount} ${pluralize(item.txCount, "transaction")}</span></div>
      <div><strong>${money(item.summary.total)}</strong><span>${item.status.cardPaid ? "Card paid" : dueLabel(item.days)}</span></div>
    </button>
  `).join("") : `<div class="empty-reminder">No due-date tasks right now.</div>`;
  $$("[data-open-reminder-card]").forEach(button => button.addEventListener("click", () => openStatementWorkspace(button.dataset.openReminderCard, button.dataset.openReminderEnd)));
}

function renderRecent() {
  const transactions = allLedgerTransactions().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5);
  const body = $("#recentTransactions");
  body.innerHTML = transactions.map(tx => `
    <tr>
      <td>${transactionCell(tx)}</td>
      <td>${ownerSelect(tx)}</td>
      <td class="align-right amount-cell">${money(tx.amount)}</td>
    </tr>
  `).join("");
  $("#recentEmpty").hidden = transactions.length > 0;
  $(".transactions-panel .table-wrap").hidden = transactions.length === 0;
  bindOwnerSelects(body);
  $$("[data-edit-transaction]", body).forEach(button => button.addEventListener("click", () => openTransactionModal(button.dataset.editTransaction)));
}

function renderLedger() {
  const query = ($("#searchInput")?.value || "").trim().toLowerCase();
  const filtered = allLedgerTransactions()
    .filter(tx => {
      if (activeFilter === "all") return true;
      if (activeFilter === "statement-month") return tx.statementEnd?.startsWith(state.selectedMonth);
      if (activeFilter === "unbilled") return !tx.statementEnd && !tx.paymentRow;
      if (activeFilter === "unsorted") return !tx.paymentRow && tx.partnerSharePct == null;
      if (activeFilter === "group") return Boolean(tx.groupSplit);
      if (activeFilter === "shared") return tx.partnerSharePct > 0 && tx.partnerSharePct < 100;
      if (activeFilter === "partner") return transactionPartnerAmount(tx) > 0;
      if (activeFilter === "mine") return tx.partnerSharePct === 0;
      return true;
    })
    .filter(tx => !query || `${tx.description} ${tx.category} ${tx.note || ""}`.toLowerCase().includes(query))
    .sort((a, b) => b.date.localeCompare(a.date));
  const body = $("#allTransactions");
  body.innerHTML = filtered.length ? filtered.map(tx => `
    <tr>
      <td>${shortDate(tx.date)}</td>
      <td><strong>${escapeHtml(tx.description)}</strong>${tx.note ? `<span class="transaction-note">${escapeHtml(tx.note)}</span>` : ""}</td>
      <td>${tx.paymentRow ? `<span class="card-tag payment">Settlement</span>` : cardTag(tx.cardId)}</td>
      <td>${tx.paymentRow ? `<span class="credit-entry-badge">Payment</span>` : ownerSelect(tx)}</td>
      <td class="align-right amount-cell">${money(tx.amount)}</td>
      <td>${tx.paymentRow
        ? ""
        : tx.virtual
        ? `<button class="delete-button edit-transaction-button" data-edit-installment="${tx.installmentId}" aria-label="Edit ${escapeHtml(tx.description)}">${icon("edit")}</button>`
        : `<div class="row-actions"><button class="delete-button edit-transaction-button" data-edit-transaction="${tx.id}" aria-label="Edit ${escapeHtml(tx.description)}">${icon("edit")}</button><button class="delete-button" data-delete="${tx.id}" aria-label="Delete ${escapeHtml(tx.description)}">${icon("trash")}</button></div>`}</td>
    </tr>
  `).join("") : `<tr><td colspan="6"><div class="empty-state"><h3>Nothing here</h3><p>Try another filter or add a transaction.</p></div></td></tr>`;
  $("#ledgerResultCount").textContent = `${filtered.length} ${pluralize(filtered.length, "transaction")}`;
  $("#ledgerTotal").textContent = money(filtered.reduce((sum, tx) => sum + tx.amount, 0));
  bindOwnerSelects(body);
  $$("[data-delete]", body).forEach(button => button.addEventListener("click", () => {
    state.transactions = state.transactions.filter(tx => tx.id !== button.dataset.delete);
    showToast("Transaction removed");
    render();
  }));
  $$("[data-edit-transaction]", body).forEach(button => button.addEventListener("click", () => openTransactionModal(button.dataset.editTransaction)));
  $$("[data-edit-installment]", body).forEach(button => button.addEventListener("click", () => openInstallmentModal(button.dataset.editInstallment)));
}

function overviewCardGroups() {
  const seen = new Set();
  return state.cards.flatMap(card => {
    const key = card.limitGroup || card.id;
    if (seen.has(key)) return [];
    seen.add(key);
    const cards = card.limitGroup ? state.cards.filter(item => item.limitGroup === card.limitGroup) : [card];
    return [{ key, cards, primary: cards[0], isShared: cards.length > 1 || Boolean(card.limitGroup) }];
  });
}

function renderCards() {
  $("#cardStack").innerHTML = overviewCardGroups().map(group => {
    const card = group.primary;
    const relatedIds = group.cards.map(item => item.id);
    const usage = limitUsageForCardOrGroup(card);
    const latestEnd = [...new Set(group.cards.flatMap(item => statementEndsForCard(item.id)))].sort().reverse()[0];
    const latestStatementBalance = latestEnd
      ? relatedIds.reduce((sum, id) => sum + statementTransactions(id, latestEnd).reduce((txSum, tx) => txSum + tx.amount, 0), 0)
      : 0;
    const limit = card.limit || 0;
    const utilization = limit ? Math.min(100, usage.totalUsed / limit * 100) : 0;
    const available = limit ? Math.max(0, limit - usage.totalUsed) : 0;
    return `<button class="credit-card ${escapeHtml(card.style || bankStyle(card.bank))}" data-open-statement-card="${card.id}" type="button">
      <div class="card-topline"><span>${escapeHtml(group.isShared ? `${card.bank} account` : card.bank)}</span><span>${card.dueDay ? `Due ${ordinal(card.dueDay)}` : "Due date not set"}</span></div>
      <img class="overview-bank-logo" src="${cardImage(card)}" alt="${escapeHtml(card.bank)} logo">
      <div class="card-name">${escapeHtml(group.isShared ? (card.limitGroup || `${card.bank} shared account`) : card.name)}</div>
      <div class="card-metric"><div><span>${latestEnd ? "Latest statement" : "No statement yet"}</span><strong>${money(latestStatementBalance)}</strong></div><div><span>${limit ? `${money(available, true)} available` : `${card.defaultSplit}% default GF share`}</span>${limit ? `<div class="utilization"><i style="width:${utilization}%"></i></div>` : ""}</div></div>
      ${limit ? `<div class="limit-breakdown"><span>${money(usage.totalUsed, true)} used of ${money(limit, true)}</span>${usage.installmentReserved ? `<span>${money(usage.installmentReserved, true)} reserved by installments</span>` : ""}</div>` : ""}
      ${group.isShared ? `<div class="account-linked-cards overview-linked">${group.cards.map(item => `<span>${escapeHtml(item.shortName || item.name)}</span>`).join("")}</div>` : ""}
    </button>`;
  }).join("");
  $$("[data-open-statement-card]").forEach(button => button.addEventListener("click", () => openStatementWorkspace(button.dataset.openStatementCard)));
  $(".due-badge").textContent = nextDueSummary();
}

function openStatementWorkspace(cardId, endDate = null) {
  selectedStatementCardId = cardId;
  const ends = statementEndsForCard(cardId);
  selectedStatementEnd = endDate || ends[0] || inferStatementEnd(cardById(cardId), isoDate(new Date()));
  activeStatementTab = "current";
  showView("statement");
  renderStatementWorkspace();
}

function mergeStatementIntoCurrent(sourceEnd) {
  if (!selectedStatementCardId || !selectedStatementEnd || !sourceEnd || sourceEnd === selectedStatementEnd) return;
  const sourceRange = statementCycleRange(cardById(selectedStatementCardId), sourceEnd);
  const targetRange = statementCycleRange(cardById(selectedStatementCardId), selectedStatementEnd);
  const items = state.transactions.filter(tx => tx.cardId === selectedStatementCardId && tx.statementEnd === sourceEnd);
  if (!items.length) return showToast("No saved transactions to merge");
  const ok = confirm(`Move ${items.length} ${pluralize(items.length, "transaction")} from ${shortDate(sourceRange.start)}-${shortDate(sourceRange.end)} into ${shortDate(targetRange.start)}-${shortDate(targetRange.end)}?`);
  if (!ok) return;
  items.forEach(tx => {
    tx.statementEnd = selectedStatementEnd;
    tx.statementLocked = true;
  });
  render();
  showToast(`${items.length} ${pluralize(items.length, "transaction")} merged`);
}

function renderStatementWorkspace() {
  if (!selectedStatementCardId) return;
  const card = cardById(selectedStatementCardId);
  if (!card) return;
  const ends = statementEndsForCard(card.id);
  if (!selectedStatementEnd) selectedStatementEnd = ends[0] || inferStatementEnd(card, isoDate(new Date()));
  const txs = statementTransactions(card.id, selectedStatementEnd);
  const summary = calculateStatementSummary(txs);
  const range = statementCycleRange(card, selectedStatementEnd);
  const unbilled = unbilledTransactions(card.id);
  $("#statementCardLogo").src = cardImage(card);
  $("#statementCardLogo").alt = `${card.bank} logo`;
  $("#statementBankName").textContent = card.bank;
  $("#statementCardName").textContent = card.name;
  $("#statementCardMeta").textContent = `Statement ${card.statementDay ? `every ${ordinal(card.statementDay)}` : "date not set"} · Due ${card.dueDay ? `every ${ordinal(card.dueDay)}` : "date not set"}`;
  $("#unbilledCount").textContent = unbilled.length;
  $("#statementCycleLabel").textContent = `${new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(new Date(`${selectedStatementEnd}T12:00:00`))} statement`;
  $("#statementCycleRange").textContent = `${shortDate(range.start)} – ${shortDate(range.end)}`;
  $("#statementBalance").textContent = money(summary.total);
  $("#statementPartnerShare").textContent = money(summary.partnerShare);
  $("#statementMineShare").textContent = money(summary.mineShare);
  $("#statementTransactionCount").textContent = `${txs.length} ${pluralize(txs.length, "transaction")}`;
  $("#statementDueLabel").textContent = card.dueDay ? `Due ${formatDueDate(card, selectedStatementEnd)}` : "Due date not set";
  $("#statementPartnerLabel").textContent = `${state.settings.partnerName}’s share`;
  $("#statementFriendShare").textContent = `${money(summary.friendShare, true)} friends`;
  $("#statementStatus").textContent = txs.length ? "Closed statement" : "No imported statement";
  renderStatementTasks(card, selectedStatementEnd, txs, summary);
  renderStatementRows($("#statementTransactions"), txs);
  renderStatementRows($("#unbilledTransactions"), unbilled);
  $("#statementHistoryList").innerHTML = ends.length ? ends.map(end => {
    const items = statementTransactions(card.id, end);
    const itemSummary = calculateStatementSummary(items);
    const itemRange = statementCycleRange(card, end);
    return `<article class="statement-history-item ${end === selectedStatementEnd ? "active" : ""}">
      <button class="statement-history-open" data-open-statement="${end}" type="button"><h3>${new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" }).format(new Date(`${end}T12:00:00`))}</h3><p>${shortDate(itemRange.start)} – ${shortDate(itemRange.end)}</p></button>
      <div class="history-stat"><span>Balance</span><strong>${money(itemSummary.total)}</strong></div>
      <div class="history-stat"><span>${escapeHtml(state.settings.partnerName)}</span><strong>${money(itemSummary.partnerShare)}</strong></div>
      <div class="history-stat"><span>Transactions</span><strong>${items.length}</strong></div>
      <div class="statement-history-actions">${end === selectedStatementEnd ? `<span class="status-pill settled">Current</span>` : `<button class="tiny-button" data-merge-statement="${end}" type="button">Merge into current</button>`}</div>
    </article>`;
  }).join("") : `<div class="panel empty-state"><h3>No imported statements</h3><p>Import a closed statement for this card to start its history.</p></div>`;
  $$("[data-open-statement]").forEach(button => button.addEventListener("click", () => {
    selectedStatementEnd = button.dataset.openStatement;
    setStatementTab("current");
    renderStatementWorkspace();
  }));
  $$("[data-merge-statement]").forEach(button => button.addEventListener("click", () => mergeStatementIntoCurrent(button.dataset.mergeStatement)));
  const currentIndex = ends.indexOf(selectedStatementEnd);
  $("#prevStatement").disabled = currentIndex < 0 || currentIndex >= ends.length - 1;
  $("#nextStatement").disabled = currentIndex <= 0;
  setStatementTab(activeStatementTab);
}

function renderStatementTasks(card, statementEnd, txs, summary) {
  const status = getStatementStatus(card.id, statementEnd);
  const range = statementCycleRange(card, statementEnd);
  const due = statementDueDate(card, statementEnd);
  const dueText = due ? `${formatDueDate(card, statementEnd)} (${dueLabel(daysUntil(due))})` : "Due date not set";
  const tasks = [
    { key: "imported", label: "Statement imported", done: txs.length > 0, locked: true },
    { key: "reviewed", label: "Splits reviewed", done: status.reviewed || txs.every(tx => tx.partnerSharePct != null || tx.groupSplit || Number(tx.amount) < 0), locked: false },
    { key: "invoiceSent", label: `${state.settings.partnerName} invoice sent`, done: Boolean(status.invoiceSent), locked: false },
    { key: "partnerPaid", label: `${state.settings.partnerName} paid`, done: summary.partnerShare <= 0 || calculateSummary(txs).partnerOwes <= 0 || Boolean(status.partnerPaid), locked: false },
    { key: "cardPaid", label: "Card paid", done: Boolean(status.cardPaid), locked: false }
  ];
  $("#statementTaskHint").textContent = `${shortDate(range.start)} - ${shortDate(range.end)} · ${dueText}`;
  $("#statementTasks").innerHTML = tasks.map(task => `
    <button class="statement-task ${task.done ? "done" : ""}" data-statement-task="${task.key}" ${task.locked ? "disabled" : ""} type="button">
      <span>${task.done ? "OK" : ""}</span>
      <strong>${escapeHtml(task.label)}</strong>
    </button>
  `).join("");
  $$("[data-statement-task]").forEach(button => button.addEventListener("click", () => {
    const key = button.dataset.statementTask;
    const current = getStatementStatus(card.id, statementEnd);
    setStatementStatus(card.id, statementEnd, { [key]: !current[key] });
    render();
  }));
}

function calculateStatementSummary(txs) {
  return {
    total: txs.reduce((sum, tx) => sum + tx.amount, 0),
    partnerShare: txs.reduce((sum, tx) => sum + transactionPartnerAmount(tx), 0),
    mineShare: txs.reduce((sum, tx) => sum + transactionMineAmount(tx), 0),
    friendShare: txs.reduce((sum, tx) => sum + (tx.groupSplit || []).filter(person => person.type === "friend").reduce((personSum, person) => personSum + person.amount, 0), 0)
  };
}

function formatDueDate(card, statementEnd) {
  const end = new Date(`${statementEnd}T12:00:00`);
  let due = new Date(end.getFullYear(), end.getMonth(), Math.min(card.dueDay, new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate()));
  if (due <= end) {
    let dueYear = end.getFullYear();
    let dueMonth = end.getMonth() + 1;
    if (dueMonth > 11) { dueMonth = 0; dueYear += 1; }
    due = new Date(dueYear, dueMonth, Math.min(card.dueDay, new Date(dueYear, dueMonth + 1, 0).getDate()));
  }
  return new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" }).format(due);
}

function renderStatementRows(body, txs) {
  body.innerHTML = txs.length ? txs.sort((a, b) => b.date.localeCompare(a.date)).map(tx => `
    <tr><td>${shortDate(tx.date)}</td><td><strong>${escapeHtml(tx.description)}</strong>${tx.note ? `<span class="transaction-note">${escapeHtml(tx.note)}</span>` : ""}</td><td>${ownerSelect(tx)}</td><td class="align-right amount-cell">${money(tx.amount)}</td><td>${tx.virtual ? `<button class="delete-button edit-transaction-button" data-edit-installment="${tx.installmentId}" aria-label="Edit">${icon("edit")}</button>` : `<div class="row-actions"><button class="delete-button edit-transaction-button" data-edit-transaction="${tx.id}" aria-label="Edit">${icon("edit")}</button><button class="delete-button" data-delete-statement="${tx.id}" aria-label="Delete">${icon("trash")}</button></div>`}</td></tr>
  `).join("") : `<tr><td colspan="5"><div class="empty-state"><h3>Nothing here yet</h3><p>Import or add transactions for this card.</p></div></td></tr>`;
  bindOwnerSelects(body);
  $$("[data-edit-transaction]", body).forEach(button => button.addEventListener("click", () => openTransactionModal(button.dataset.editTransaction)));
  $$("[data-edit-installment]", body).forEach(button => button.addEventListener("click", () => openInstallmentModal(button.dataset.editInstallment)));
  $$("[data-delete-statement]", body).forEach(button => button.addEventListener("click", () => {
    state.transactions = state.transactions.filter(tx => tx.id !== button.dataset.deleteStatement);
    showToast("Transaction removed");
    render();
  }));
}

function setStatementTab(tab) {
  activeStatementTab = tab;
  $("#currentStatementPane").hidden = tab !== "current";
  $("#unbilledStatementPane").hidden = tab !== "unbilled";
  $("#statementHistoryPane").hidden = tab !== "history";
  $$(".statement-tab").forEach(button => button.classList.toggle("active", button.dataset.statementTab === tab));
}

function installmentProgress(installment) {
  const first = new Date(`${installment.firstPaymentDate}T12:00:00`);
  const selectedEnd = new Date(`${state.selectedMonth}-28T12:00:00`);
  const monthsElapsed = (selectedEnd.getFullYear() - first.getFullYear()) * 12 + selectedEnd.getMonth() - first.getMonth() + 1;
  const paid = Math.max(0, Math.min(installment.months, monthsElapsed));
  const end = new Date(first);
  end.setMonth(end.getMonth() + installment.months - 1);
  const endDate = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, "0")}-${String(end.getDate()).padStart(2, "0")}`;
  return { paid, remaining: (installment.months - paid) * installment.monthlyAmount, endDate };
}

function relatedCardIds(card) {
  return card.limitGroup
    ? state.cards.filter(item => item.limitGroup === card.limitGroup).map(item => item.id)
    : [card.id];
}

function limitUsageForCardOrGroup(card) {
  const relatedIds = relatedCardIds(card);
  const monthItems = monthTransactions().filter(tx => relatedIds.includes(tx.cardId));
  const monthActivity = monthItems.reduce((sum, tx) => sum + tx.amount, 0);
  const regularSpend = monthItems.filter(tx => !tx.virtual).reduce((sum, tx) => sum + tx.amount, 0);
  const installmentReserved = state.installments
    .filter(plan => relatedIds.includes(plan.cardId))
    .reduce((sum, plan) => {
      const progress = installmentProgress(plan);
      const currentCharge = installmentTransactionForMonth(plan)?.amount || 0;
      return sum + progress.remaining + currentCharge;
    }, 0);
  return { monthActivity, regularSpend, installmentReserved, totalUsed: regularSpend + installmentReserved };
}

function nextDueSummary() {
  const dueDays = state.cards.map(card => card.dueDay).filter(Boolean).sort((a, b) => a - b);
  return dueDays.length ? `Next card due day: ${ordinal(dueDays[0])}` : "Add your card due dates";
}

function ordinal(day) {
  const suffix = day % 10 === 1 && day !== 11 ? "st" : day % 10 === 2 && day !== 12 ? "nd" : day % 10 === 3 && day !== 13 ? "rd" : "th";
  return `${day}${suffix}`;
}

function renderCardManagement() {
  $("#managedCardGrid").innerHTML = state.cards.length ? state.cards.map(card => {
    const usage = limitUsageForCardOrGroup(card);
    const available = card.limit ? Math.max(0, card.limit - usage.totalUsed) : null;
    return `
    <article class="managed-card">
      <img class="bank-logo" src="${cardImage(card)}" alt="${escapeHtml(card.bank)} logo">
      <div>
        <h3>${escapeHtml(card.name)}</h3>
        <p>${escapeHtml(card.holder)} · Statement ${card.statementDay ? ordinal(card.statementDay) : "not set"} · Due ${card.dueDay ? ordinal(card.dueDay) : "not set"}${card.limit ? ` · ${money(card.limit, true)} limit` : ""}</p>
        ${available != null ? `<p class="limit-detail">${money(available)} available${usage.installmentReserved ? ` · ${money(usage.installmentReserved)} reserved by installments` : ""}</p>` : ""}
        <span class="split-badge">${card.defaultSplit}% default GF share</span>
      </div>
      <button class="edit-card-button" data-edit-card="${card.id}" aria-label="Edit ${escapeHtml(card.name)}">${icon("edit")}</button>
    </article>`;
  }).join("") : `<div class="panel empty-state"><h3>No cards yet</h3><p>Add your first credit card to start tracking.</p></div>`;
  $$("[data-edit-card]").forEach(button => button.addEventListener("click", () => openCardModal(button.dataset.editCard)));
}

function renderAccounts() {
  const groups = [...new Set(state.cards.map(card => card.limitGroup).filter(Boolean))];
  $("#accountGrid").innerHTML = groups.length ? groups.map(group => {
    const cards = state.cards.filter(card => card.limitGroup === group);
    const account = cards[0];
    const usage = limitUsageForCardOrGroup(account);
    const limit = account.limit || 0;
    const available = limit ? Math.max(0, limit - usage.totalUsed) : 0;
    const utilization = limit ? Math.min(100, usage.totalUsed / limit * 100) : 0;
    return `<article class="account-card">
      <div class="account-logo-wrap"><img class="bank-logo" src="${cardImage(account)}" alt="${escapeHtml(account.bank)} logo"></div>
      <div class="account-main">
        <div class="account-title-row">
          <div><span class="account-kicker">${escapeHtml(account.bank)} account</span><h3>${escapeHtml(group)}</h3></div>
          <button class="edit-card-button" data-edit-account="${escapeHtml(group)}" aria-label="Edit ${escapeHtml(group)} account">${icon("edit")}</button>
        </div>
        <p>${cards.length} linked ${pluralize(cards.length, "card")} · Statement ${account.statementDay ? ordinal(account.statementDay) : "not set"} · Due ${account.dueDay ? ordinal(account.dueDay) : "not set"}</p>
        <div class="account-metrics">
          <div><span>Available</span><strong>${limit ? money(available) : "Limit not set"}</strong></div>
          <div><span>Shared limit</span><strong>${limit ? money(limit) : "—"}</strong></div>
          <div><span>Used</span><strong>${money(usage.totalUsed)}</strong></div>
        </div>
        ${limit ? `<div class="account-utilization"><i style="width:${utilization}%"></i></div>` : ""}
        <div class="account-linked-cards">${cards.map(card => `<span>${escapeHtml(card.shortName || card.name)}</span>`).join("")}</div>
      </div>
    </article>`;
  }).join("") : `<div class="panel empty-state"><h3>No shared accounts yet</h3><p>Give related cards the same shared-limit group to create an account.</p></div>`;
  $$("[data-edit-account]").forEach(button => button.addEventListener("click", () => openAccountModal(button.dataset.editAccount)));
}

function renderInstallments() {
  $("#installmentList").innerHTML = state.installments.length ? state.installments.map(plan => {
    const progress = installmentProgress(plan);
    const card = cardById(plan.cardId);
    return `<article class="installment-row">
      <img class="installment-logo" src="${cardImage(card)}" alt="${escapeHtml(card?.bank || "Bank")} logo">
      <div><h3>${escapeHtml(plan.name)}</h3><p>${escapeHtml(card?.shortName || "Unknown card")}</p></div>
      <div class="installment-stat"><span>Monthly</span><strong>${money(plan.monthlyAmount)}</strong></div>
      <div class="installment-stat"><span>Progress</span><strong>${progress.paid} / ${plan.months}</strong></div>
      <div class="installment-stat"><span>Remaining</span><strong>${money(progress.remaining)}</strong></div>
      <button class="edit-card-button" data-edit-plan="${plan.id}" aria-label="Edit ${escapeHtml(plan.name)}">${icon("edit")}</button>
    </article>`;
  }).join("") : `<div class="panel empty-state"><h3>No installments</h3><p>Add a plan and monthly charges will appear automatically.</p></div>`;
  $$("[data-edit-plan]").forEach(button => button.addEventListener("click", () => openInstallmentModal(button.dataset.editPlan)));
}

function renderHistory() {
  const monthKeys = [...new Set(state.transactions.filter(tx => tx.statementEnd).map(tx => tx.statementEnd.slice(0, 7)))].sort().reverse();
  $("#historyList").innerHTML = monthKeys.length ? monthKeys.map(key => {
    const previousMonth = state.selectedMonth;
    state.selectedMonth = key;
    const txs = monthTransactions();
    const summary = calculateSummary(txs);
    state.selectedMonth = previousMonth;
    return `<article class="history-item">
      <h3>${monthName(key)}</h3>
      <div class="history-stat"><span>Card total</span><strong>${money(summary.total)}</strong></div>
      <div class="history-stat"><span>${escapeHtml(state.settings.partnerName)}’s share</span><strong>${money(summary.partnerShare)}</strong></div>
      <div class="history-stat"><span>Status</span><strong>${summary.partnerOwes > 0 ? `${money(summary.partnerOwes)} open` : "Settled"}</strong></div>
    </article>`;
  }).join("") : `<div class="panel empty-state"><h3>No past months yet</h3><p>Your monthly summaries will appear here.</p></div>`;
}

function renderNames() {
  const { yourName, partnerName, currency } = state.settings;
  $("#partnerOwesLabel").textContent = `${partnerName} owes you`;
  $("#yourAvatar").textContent = yourName.charAt(0).toUpperCase();
  $("#partnerAvatar").textContent = partnerName.charAt(0).toUpperCase();
  $("#yourNameSettle").textContent = "You";
  $("#partnerNameSettle").textContent = partnerName;
  $("#partnerFilter").textContent = `${partnerName}’s`;
  $("#yourNameInput").value = yourName;
  $("#partnerNameInput").value = partnerName;
  $("#currencyInput").value = currency;
  const symbol = new Intl.NumberFormat(undefined, { style: "currency", currency, currencyDisplay: "narrowSymbol" }).formatToParts(0).find(part => part.type === "currency")?.value || "$";
  $("#currencyPrefix").textContent = symbol;
  $("#paymentCurrencyPrefix").textContent = symbol;
  $$(".split-currency").forEach(element => element.textContent = symbol);
  syncCardOptions();
}

function syncCardOptions() {
  const options = state.cards.map(card => `<option value="${card.id}">${escapeHtml(card.name)}</option>`).join("");
  ["txCard", "importCard", "installmentCard"].forEach(id => {
    const select = $(`#${id}`);
    const previous = select.value;
    select.innerHTML = options;
    if (state.cards.some(card => card.id === previous)) select.value = previous;
  });
}

function transactionCell(tx) {
  if (tx.paymentRow) {
    return `<div class="transaction-name">
      <span class="category-icon subscriptions">${icon("wallet")}</span>
      <div class="transaction-meta"><strong>${escapeHtml(tx.description)}</strong><span>${shortDate(tx.date)} · Settlement · Payment</span></div>
    </div>`;
  }
  return `<div class="transaction-name">
    <span class="category-icon ${tx.category.toLowerCase()}">${icon(categoryIcon(tx.category))}</span>
    <div class="transaction-meta"><strong>${escapeHtml(tx.description)}</strong><span>${shortDate(tx.date)} · ${escapeHtml(cardById(tx.cardId)?.shortName || "Card")} · ${escapeHtml(tx.category)}</span>${tx.note ? `<span class="transaction-note">${escapeHtml(tx.note)}</span>` : ""}</div>
    ${tx.virtual ? "" : `<button class="inline-edit-button" data-edit-transaction="${tx.id}" type="button" aria-label="Edit ${escapeHtml(tx.description)}">${icon("edit")}</button>`}
  </div>`;
}

function ownerSelect(tx) {
  if (Number(tx.amount) < 0) return `<span class="credit-entry-badge">Credit / payment</span>`;
  const pct = tx.partnerSharePct;
  const custom = pct != null && pct !== 0 && pct !== 50 && pct !== 100;
  const isGroup = Boolean(tx.groupSplit);
  return `<div class="split-actions ${pct == null && !isGroup ? "unsorted" : ""}" data-split-id="${tx.id}" ${tx.installmentId ? `data-installment-id="${tx.installmentId}"` : ""}>
    <button class="split-action ${pct === 0 && !isGroup ? "active" : ""}" data-split-choice="mine" type="button">Mine</button>
    <button class="split-action ${pct === 100 && !isGroup ? "active" : ""}" data-split-choice="partner" type="button">${escapeHtml(state.settings.partnerName)}</button>
    <button class="split-action ${pct === 50 && !isGroup ? "active" : ""}" data-split-choice="half" type="button">50/50</button>
    <button class="split-action custom ${custom && !isGroup || pct == null ? "active" : ""}" data-split-choice="custom" type="button">Custom</button>
    <button class="split-action group ${isGroup ? "active" : ""}" data-split-choice="group" type="button">${isGroup ? `${tx.groupSplit.length} people` : "Group"}</button>
  </div>`;
}

function bindOwnerSelects(root) {
  $$(".split-action", root).forEach(button => button.addEventListener("click", () => {
    const container = button.closest(".split-actions");
    let tx = state.transactions.find(item => item.id === container.dataset.splitId);
    if (!tx && container.dataset.installmentId) tx = state.installments.find(item => item.id === container.dataset.installmentId);
    if (!tx) return;
    const choice = button.dataset.splitChoice;
    if (choice === "custom") return openSplitModal(tx, container.dataset.installmentId || "");
    if (choice === "group") {
      if (tx.virtual) return showToast("Group splits are available for regular transactions");
      return openGroupSplitModal(tx);
    }
    delete tx.groupSplit;
    tx.partnerSharePct = choice === "mine" ? 0 : choice === "half" ? 50 : 100;
    render();
    showToast("Split updated");
  }));
}

function openGroupSplitModal(tx) {
  groupSplitMethod = tx.groupSplit ? "exact" : "equal";
  $("#groupTransactionId").value = tx.id;
  $("#groupSplitDescription").textContent = `${tx.description} · ${shortDate(tx.date)}`;
  $("#groupSplitTotal").textContent = money(tx.amount);
  $("[data-group-method='equal']").classList.toggle("active", groupSplitMethod === "equal");
  $("[data-group-method='exact']").classList.toggle("active", groupSplitMethod === "exact");
  groupSplitDraft = tx.groupSplit?.map(person => ({ ...person })) || [
    { id: "self", type: "self", name: state.settings.yourName, amount: 0, paid: 0 },
    { id: "partner", type: "partner", name: state.settings.partnerName, amount: 0, paid: 0 }
  ];
  if (!groupSplitDraft.some(person => person.type === "friend")) addFriendToDraft(false);
  if (groupSplitMethod === "equal") applyEqualGroupSplit();
  renderParticipantRows();
  openModal("groupSplitModal");
}

function addFriendToDraft(renderAfter = true) {
  groupSplitDraft.push({ id: crypto.randomUUID(), type: "friend", name: "", amount: 0, paid: 0 });
  if (groupSplitMethod === "equal") applyEqualGroupSplit();
  if (renderAfter) renderParticipantRows();
}

function applyEqualGroupSplit() {
  const tx = state.transactions.find(item => item.id === $("#groupTransactionId").value);
  if (!tx || !groupSplitDraft.length) return;
  const base = Math.floor(tx.amount * 100 / groupSplitDraft.length) / 100;
  let allocated = 0;
  groupSplitDraft.forEach((person, index) => {
    person.amount = index === groupSplitDraft.length - 1 ? Number((tx.amount - allocated).toFixed(2)) : base;
    allocated += person.amount;
  });
}

function renderParticipantRows() {
  $("#friendSuggestions").innerHTML = state.friends.map(friend => `<option value="${escapeHtml(friend.name)}"></option>`).join("");
  $("#participantList").innerHTML = groupSplitDraft.map((person, index) => `
    <div class="participant-row" data-participant-index="${index}">
      <span class="person-avatar">${escapeHtml((person.name || "?").charAt(0).toUpperCase())}</span>
      ${person.type === "friend"
        ? `<input class="participant-name-input" data-participant-name="${index}" list="friendSuggestions" value="${escapeHtml(person.name)}" placeholder="Friend’s name">`
        : `<strong>${escapeHtml(person.name)}</strong>`}
      <div class="money-input"><b class="split-currency">₱</b><input class="participant-amount-input" data-participant-amount="${index}" type="number" min="0" step="0.01" value="${person.amount.toFixed(2)}" ${groupSplitMethod === "equal" ? "readonly" : ""}></div>
      ${person.type === "friend" ? `<button class="participant-remove" data-remove-participant="${index}" type="button" aria-label="Remove friend">×</button>` : "<span></span>"}
    </div>`).join("");
  const symbol = new Intl.NumberFormat(undefined, { style: "currency", currency: state.settings.currency, currencyDisplay: "narrowSymbol" }).formatToParts(0).find(part => part.type === "currency")?.value || "₱";
  $$(".split-currency", $("#participantList")).forEach(element => element.textContent = symbol);
  $$("[data-participant-name]").forEach(input => input.addEventListener("input", () => {
    groupSplitDraft[Number(input.dataset.participantName)].name = input.value;
  }));
  $$("[data-participant-amount]").forEach(input => input.addEventListener("input", () => {
    groupSplitDraft[Number(input.dataset.participantAmount)].amount = Number(input.value) || 0;
    updateGroupAllocated();
  }));
  $$("[data-remove-participant]").forEach(button => button.addEventListener("click", () => {
    groupSplitDraft.splice(Number(button.dataset.removeParticipant), 1);
    if (groupSplitMethod === "equal") applyEqualGroupSplit();
    renderParticipantRows();
  }));
  updateGroupAllocated();
}

function updateGroupAllocated() {
  const tx = state.transactions.find(item => item.id === $("#groupTransactionId").value);
  const allocated = groupSplitDraft.reduce((sum, person) => sum + Number(person.amount || 0), 0);
  $("#groupAllocatedTotal").textContent = `${money(allocated)} of ${money(tx?.amount || 0)}`;
  $("#groupAllocatedTotal").classList.toggle("invalid", Math.abs(allocated - (tx?.amount || 0)) > 0.01);
}

function friendReceivables() {
  return state.transactions.flatMap(tx => (tx.groupSplit || [])
    .filter(person => person.type === "friend")
    .map(person => ({
      transactionId: tx.id,
      participantId: person.id,
      name: person.name,
      share: Number(person.amount) || 0,
      paid: Number(person.paid) || 0,
      balance: Math.max(0, (Number(person.amount) || 0) - (Number(person.paid) || 0)),
      description: tx.description,
      date: tx.date,
      cardId: tx.cardId,
      statementEnd: tx.statementEnd,
      total: tx.amount,
      participants: tx.groupSplit
    })));
}

function renderReceivables() {
  const items = friendReceivables().sort((a, b) => b.date.localeCompare(a.date));
  const openTotal = items.reduce((sum, item) => sum + item.balance, 0);
  const paidTotal = items.reduce((sum, item) => sum + item.paid, 0);
  $("#friendsOweTotal").textContent = money(openTotal);
  $("#friendsPaidTotal").textContent = money(paidTotal);
  $("#openFriendCount").textContent = `${items.filter(item => item.balance > 0.009).length} open ${pluralize(items.filter(item => item.balance > 0.009).length, "balance")}`;
  $("#groupExpenseCount").textContent = `${new Set(items.map(item => item.transactionId)).size} group ${pluralize(new Set(items.map(item => item.transactionId)).size, "expense")}`;
  $("#friendShareTotal").textContent = `${money(items.reduce((sum, item) => sum + item.share, 0), true)} total shares`;
  $("#receivableList").innerHTML = items.length ? items.map(item => `
    <article class="receivable-card">
      <div class="receivable-person">
        <span class="person-avatar">${escapeHtml((item.name || "?").charAt(0).toUpperCase())}</span>
        <div><h3>${escapeHtml(item.name || "Unnamed friend")}</h3><p>${escapeHtml(item.description)} · ${shortDate(item.date)}</p></div>
      </div>
      <div class="receivable-stat"><span>Share</span><strong>${money(item.share)}</strong></div>
      <div class="receivable-stat"><span>Balance</span><strong>${item.balance > 0.009 ? money(item.balance) : '<span class="paid-pill">Paid</span>'}</strong></div>
      <div class="receivable-actions">
        <button class="tiny-button" data-invoice-tx="${item.transactionId}" data-invoice-person="${item.participantId}" type="button">Copy invoice image</button>
        <button class="tiny-button primary" data-friend-payment-tx="${item.transactionId}" data-friend-payment-person="${item.participantId}" type="button" ${item.balance <= 0.009 ? "disabled" : ""}>Record payment</button>
      </div>
    </article>`).join("") : `<div class="panel empty-state"><h3>No group tabs yet</h3><p>Choose Group on any transaction to split it with friends.</p></div>`;
  $$("[data-friend-payment-tx]").forEach(button => button.addEventListener("click", () => openFriendPayment(button.dataset.friendPaymentTx, button.dataset.friendPaymentPerson)));
  $$("[data-invoice-tx]").forEach(button => button.addEventListener("click", () => copyFriendInvoiceImage(button.dataset.invoiceTx, button.dataset.invoicePerson)));
}

function billDueDate(bill, monthKey = state.selectedMonth) {
  const [year, month] = monthKey.split("-").map(Number);
  const day = Math.min(Number(bill.dueDay) || 1, new Date(year, month, 0).getDate());
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function billIsScheduledForMonth(bill, monthKey = state.selectedMonth) {
  const start = bill.startMonth || monthKey;
  if (monthKey < start) return false;
  const [startYear, startMonth] = start.split("-").map(Number);
  const [year, month] = monthKey.split("-").map(Number);
  const diff = (year - startYear) * 12 + (month - startMonth);
  const cadence = { monthly: 1, quarterly: 3, yearly: 12 }[bill.frequency] || 1;
  return diff >= 0 && diff % cadence === 0;
}

function nextBillDueDate(bill, monthKey = state.selectedMonth) {
  const [year, month] = monthKey.split("-").map(Number);
  for (let offset = 0; offset < 120; offset++) {
    const date = new Date(year, month - 1 + offset, 1);
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
    if (billIsScheduledForMonth(bill, key)) return billDueDate(bill, key);
  }
  return billDueDate(bill, monthKey);
}
function billPaidForMonth(bill, monthKey = state.selectedMonth) {
  return (bill.paidMonths || []).includes(monthKey);
}

function billStatus(bill, monthKey = state.selectedMonth) {
  if (!billIsScheduledForMonth(bill, monthKey)) return "inactive";
  if (billPaidForMonth(bill, monthKey)) return "paid";
  const due = new Date(`${billDueDate(bill, monthKey)}T12:00:00`);
  const today = new Date();
  const current = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return due < current ? "overdue" : "open";
}

function billLogo(bill) {
  return bill?.logoData || "assets/generic-bank.svg";
}

function renderBills() {
  const bills = state.bills || [];
  const scheduled = bills.filter(bill => billIsScheduledForMonth(bill));
  const paid = scheduled.filter(bill => billPaidForMonth(bill));
  const open = scheduled.filter(bill => !billPaidForMonth(bill));
  const overdue = open.filter(bill => billStatus(bill) === "overdue");
  const paidTotal = paid.reduce((sum, bill) => sum + Number(bill.amount || 0), 0);
  const openTotal = open.reduce((sum, bill) => sum + Number(bill.amount || 0), 0);
  const scheduledTotal = scheduled.reduce((sum, bill) => sum + Number(bill.amount || 0), 0);

  $("#billNavCount").textContent = open.length;
  $("#billDueTotal").textContent = money(openTotal);
  $("#billPaidTotal").textContent = money(paidTotal);
  $("#billScheduledTotal").textContent = money(scheduledTotal);
  $("#billOpenCount").textContent = `${open.length} open ${pluralize(open.length, "bill")}`;
  $("#billOverdueCount").textContent = `${overdue.length} overdue`;
  $("#billPaidCount").textContent = `${paid.length} paid`;
  $("#billScheduledCount").textContent = `${scheduled.length} scheduled`;
  $("#billMonthLabel").textContent = monthName();

  const sorted = [...bills].sort((a, b) => {
    const statusScore = { overdue: 0, open: 1, paid: 2, inactive: 3 };
    return statusScore[billStatus(a)] - statusScore[billStatus(b)] || billDueDate(a).localeCompare(billDueDate(b));
  });

  $("#billList").innerHTML = sorted.length ? sorted.map(bill => {
    const status = billStatus(bill);
    const isScheduled = status !== "inactive";
    const paidThisMonth = status === "paid";
    const displayDueDate = status === "inactive" ? nextBillDueDate(bill) : billDueDate(bill);
    return `
      <article class="bill-card ${status}">
        <div class="bill-logo-wrap"><img src="${billLogo(bill)}" alt="${escapeHtml(bill.name)} logo"></div>
        <div class="bill-main">
          <div class="bill-title-row"><h3>${escapeHtml(bill.name)}</h3><span class="bill-status ${status}">${status === "inactive" ? "Not due" : status}</span></div>
          <p>${escapeHtml(bill.category || "Other")} · ${escapeHtml((bill.frequency || "monthly").replace(/^./, char => char.toUpperCase()))}${bill.note ? ` · ${escapeHtml(bill.note)}` : ""}</p>
          <div class="bill-meta"><span>${status === "inactive" ? "Next due" : "Due"} ${shortDate(displayDueDate)}</span><span>${money(bill.amount)}</span></div>
        </div>
        <div class="bill-actions">
          <button class="tiny-button primary" data-toggle-bill-paid="${bill.id}" type="button" ${!isScheduled ? "disabled" : ""}>${paidThisMonth ? "Mark unpaid" : "Mark paid"}</button>
          <button class="tiny-button" data-edit-bill="${bill.id}" type="button">Edit</button>
        </div>
      </article>`;
  }).join("") : `<div class="panel empty-state"><h3>No bills yet</h3><p>Add rent, utilities, subscriptions, or anything you want to keep visible.</p><button class="button button-primary" id="emptyAddBillButton" type="button">Add first bill</button></div>`;

  $$("[data-toggle-bill-paid]").forEach(button => button.addEventListener("click", () => toggleBillPaid(button.dataset.toggleBillPaid)));
  $$("[data-edit-bill]").forEach(button => button.addEventListener("click", () => openBillModal(button.dataset.editBill)));
  $("#emptyAddBillButton")?.addEventListener("click", () => openBillModal());
}

function toggleBillPaid(billId) {
  const bill = state.bills.find(item => item.id === billId);
  if (!bill) return;
  bill.paidMonths ||= [];
  if (bill.paidMonths.includes(state.selectedMonth)) bill.paidMonths = bill.paidMonths.filter(month => month !== state.selectedMonth);
  else bill.paidMonths.push(state.selectedMonth);
  render();
  showToast(bill.paidMonths.includes(state.selectedMonth) ? "Bill marked paid" : "Bill marked unpaid");
}

function openBillModal(billId = null) {
  $("#billForm").reset();
  pendingBillLogo = null;
  $("#billEditId").value = billId || "";
  $("#billModalTitle").textContent = billId ? "Edit bill" : "Add bill";
  $("#deleteBillButton").hidden = !billId;
  $("#billStartMonth").value = state.selectedMonth;
  if (billId) {
    const bill = state.bills.find(item => item.id === billId);
    if (!bill) return;
    $("#billName").value = bill.name;
    $("#billCategory").value = bill.category || "Other";
    $("#billFrequency").value = bill.frequency || "monthly";
    $("#billDueDay").value = bill.dueDay || "";
    $("#billStartMonth").value = bill.startMonth || state.selectedMonth;
    $("#billAmount").value = Number(bill.amount || 0).toFixed(2);
    $("#billNote").value = bill.note || "";
    pendingBillLogo = bill.logoData || null;
  }
  refreshBillLogoPreview();
  openModal("billModal");
}

function refreshBillLogoPreview() {
  $("#billLogoPreview").src = pendingBillLogo || "assets/generic-bank.svg";
  $("#removeBillLogoButton").hidden = !pendingBillLogo;
}

function readBillLogo(file) {
  if (!file) return;
  if (file.size > 1500000) return showToast("Choose an image smaller than 1.5 MB");
  const reader = new FileReader();
  reader.onload = () => {
    pendingBillLogo = reader.result;
    refreshBillLogoPreview();
  };
  reader.readAsDataURL(file);
}
function openFriendPayment(transactionId, participantId) {
  const item = friendReceivables().find(entry => entry.transactionId === transactionId && entry.participantId === participantId);
  if (!item) return;
  $("#friendPaymentTransactionId").value = transactionId;
  $("#friendPaymentParticipantId").value = participantId;
  $("#friendPaymentTitle").textContent = `Payment from ${item.name}`;
  $("#friendPaymentDescription").textContent = `${item.description} · ${money(item.balance)} remaining`;
  $("#friendPaymentAmount").value = item.balance.toFixed(2);
  openModal("friendPaymentModal");
}

async function copyFriendInvoiceImage(transactionId, participantId) {
  const item = friendReceivables().find(entry => entry.transactionId === transactionId && entry.participantId === participantId);
  if (!item) return;
  const meta = invoiceMetaForTransactions([{ cardId: item.cardId, statementEnd: item.statementEnd }]);
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1350;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f5f1e8";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#263b3a";
  ctx.fillRect(0, 0, canvas.width, 250);
  ctx.fillStyle = "#df765f";
  ctx.fillRect(72, 74, 70, 70);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 34px Arial";
  ctx.fillText("CC", 84, 121);
  ctx.font = "700 54px Arial";
  ctx.fillText("Payment summary", 175, 120);
  ctx.font = "28px Arial";
  ctx.fillStyle = "#cdd6d1";
  ctx.fillText("A friendly group expense reminder", 175, 170);
  ctx.fillStyle = "#24312f";
  ctx.font = "700 60px Arial";
  ctx.fillText(item.name || "Friend", 72, 355);
  ctx.font = "30px Arial";
  ctx.fillStyle = "#7e8580";
  ctx.fillText(`${item.description} · ${shortDate(item.date)}`, 72, 410);
  ctx.font = "24px Arial";
  ctx.fillText(fitCanvasText(ctx, meta.cardLine, 600), 72, 450);
  ctx.fillText(meta.dueLine, 720, 450);
  ctx.fillStyle = "#fffdf8";
  roundRect(ctx, 72, 480, 936, 310, 28);
  ctx.fill();
  ctx.fillStyle = "#7e8580";
  ctx.font = "700 24px Arial";
  ctx.fillText("YOUR SHARE", 120, 555);
  ctx.fillStyle = "#24312f";
  ctx.font = "700 76px Arial";
  ctx.fillText(money(item.share), 120, 650);
  ctx.font = "28px Arial";
  ctx.fillStyle = "#7e8580";
  ctx.fillText(`Paid: ${money(item.paid)}`, 120, 720);
  ctx.fillStyle = "#df765f";
  ctx.font = "700 32px Arial";
  ctx.fillText(`Remaining: ${money(item.balance)}`, 550, 720);
  ctx.fillStyle = "#24312f";
  ctx.font = "700 30px Arial";
  ctx.fillText("How the bill was split", 72, 875);
  ctx.font = "26px Arial";
  let y = 935;
  item.participants.forEach(person => {
    ctx.fillStyle = "#56615d";
    ctx.fillText(person.name, 90, y);
    ctx.fillStyle = "#24312f";
    ctx.textAlign = "right";
    ctx.fillText(money(person.amount), 990, y);
    ctx.textAlign = "left";
    y += 52;
  });
  ctx.fillStyle = "#7e8580";
  ctx.font = "24px Arial";
  ctx.fillText(`Total card charge: ${money(item.total)}`, 72, 1260);
  ctx.fillText("Generated privately in CC Tracker", 72, 1305);
  await copyOrDownloadCanvas(canvas, `${safeFilename(item.name)}-${safeFilename(item.description)}.png`);
}

function canvasBlob(canvas) {
  return new Promise(resolve => canvas.toBlob(resolve, "image/png"));
}

async function copyOrDownloadCanvas(canvas, filename) {
  const blob = await canvasBlob(canvas);
  if (blob && navigator.clipboard?.write && window.ClipboardItem) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      showToast("Invoice image copied");
      return;
    } catch {}
  }
  const link = document.createElement("a");
  link.download = filename;
  link.href = canvas.toDataURL("image/png");
  link.click();
  showToast("Clipboard unavailable · invoice downloaded");
}

function fitCanvasText(ctx, value, maxWidth) {
  const text = String(value || "");
  if (ctx.measureText(text).width <= maxWidth) return text;
  let shortened = text;
  while (shortened.length > 1 && ctx.measureText(`${shortened}...`).width > maxWidth) shortened = shortened.slice(0, -1);
  return `${shortened}...`;
}

function invoiceMetaForTransactions(txs) {
  const cards = [...new Map(txs.map(tx => [tx.cardId, cardById(tx.cardId)]).filter(([, card]) => card)).values()];
  const cardLine = cards.length === 1
    ? `${cards[0].bank} - ${cards[0].shortName || cards[0].name}`
    : cards.length
      ? `${cards.length} cards: ${cards.map(card => card.shortName || card.bank).join(", ")}`
      : "Card not set";
  const dueDates = [...new Set(txs.map(tx => {
    const card = cardById(tx.cardId);
    return card?.dueDay && tx.statementEnd ? formatDueDate(card, tx.statementEnd) : "";
  }).filter(Boolean))];
  const dueLine = dueDates.length === 1 ? `Due ${dueDates[0]}` : dueDates.length > 1 ? `Due dates: ${dueDates.join(", ")}` : "Due date not set";
  return { cardLine, dueLine };
}

function partnerInvoiceCardLines(txs) {
  const buckets = new Map();
  txs.forEach(tx => {
    const partnerAmount = transactionPartnerAmount(tx);
    if (partnerAmount <= 0) return;
    const key = `${tx.cardId || "unknown"}-${tx.statementEnd || "unbilled"}`;
    const current = buckets.get(key) || {
      card: cardById(tx.cardId),
      statementEnd: tx.statementEnd,
      amount: 0,
      count: 0
    };
    current.amount += partnerAmount;
    current.count += 1;
    buckets.set(key, current);
  });

  let paymentCredit = monthPayments().reduce((sum, payment) => sum + payment.amount, 0);
  return [...buckets.values()]
    .map(item => {
      let dueSort = Number.MAX_SAFE_INTEGER;
      if (item.card?.dueDay && item.statementEnd) {
        const end = new Date(`${item.statementEnd}T12:00:00`);
        let due = new Date(end.getFullYear(), end.getMonth(), Math.min(item.card.dueDay, new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate()));
        if (due <= end) {
          let dueYear = end.getFullYear();
          let dueMonth = end.getMonth() + 1;
          if (dueMonth > 11) { dueMonth = 0; dueYear += 1; }
          due = new Date(dueYear, dueMonth, Math.min(item.card.dueDay, new Date(dueYear, dueMonth + 1, 0).getDate()));
        }
        dueSort = due.getTime();
      }
      return {
        ...item,
        label: item.card ? `${item.card.bank} - ${item.card.shortName || item.card.name}` : "Card not set",
        dueDate: item.card?.dueDay && item.statementEnd ? formatDueDate(item.card, item.statementEnd) : "Due date not set",
        dueSort
      };
    })
    .sort((a, b) => a.dueSort - b.dueSort || a.label.localeCompare(b.label))
    .map(item => {
      const applied = Math.min(paymentCredit, item.amount);
      paymentCredit -= applied;
      return { ...item, amountDue: Math.max(0, item.amount - applied) };
    })
    .filter(item => item.amountDue > 0.009);
}
function partnerBreakdownGroups() {
  const buckets = new Map();
  monthTransactions()
    .filter(tx => transactionPartnerAmount(tx) > 0)
    .forEach(tx => {
      const key = `${tx.cardId || "unknown"}-${tx.statementEnd || "unbilled"}`;
      const current = buckets.get(key) || {
        card: cardById(tx.cardId),
        statementEnd: tx.statementEnd,
        amount: 0,
        amountDue: 0,
        paymentApplied: 0,
        txs: []
      };
      const partnerAmount = transactionPartnerAmount(tx);
      current.amount += partnerAmount;
      current.amountDue += partnerAmount;
      current.txs.push({ ...tx, partnerAmount });
      buckets.set(key, current);
    });

  const groups = [...buckets.values()].map(group => {
    const card = group.card;
    let dueSort = Number.MAX_SAFE_INTEGER;
    if (card?.dueDay && group.statementEnd) {
      const due = statementDueDate(card, group.statementEnd);
      if (due) dueSort = due.getTime();
    }
    const range = card?.id && group.statementEnd ? statementCycleRange(card, group.statementEnd) : null;
    return {
      ...group,
      label: card ? `${card.bank} - ${card.shortName || card.name}` : "Card not set",
      dueDate: card?.dueDay && group.statementEnd ? formatDueDate(card, group.statementEnd) : "Due date not set",
      period: range ? `${shortDate(range.start)} - ${shortDate(range.end)}` : "Statement not set",
      dueSort,
      txs: group.txs.sort((a, b) => a.date.localeCompare(b.date))
    };
  }).sort((a, b) => a.dueSort - b.dueSort || a.label.localeCompare(b.label));

  let paymentCredit = monthPayments().reduce((sum, payment) => sum + payment.amount, 0);
  groups.forEach(group => {
    const applied = Math.min(paymentCredit, group.amountDue);
    group.paymentApplied = applied;
    group.amountDue = Math.max(0, group.amountDue - applied);
    paymentCredit -= applied;
  });
  return groups.filter(group => group.amountDue > 0.009 || group.amount > 0.009);
}

function splitLabel(tx) {
  if (tx.groupSplit) return "Group";
  if (tx.partnerSharePct == null) return "Unsorted";
  if (tx.partnerSharePct === 100) return state.settings.partnerName;
  if (tx.partnerSharePct === 50) return "50/50";
  if (tx.partnerSharePct === 0) return state.settings.yourName || "Mine";
  return `${Math.round(tx.partnerSharePct)}% ${state.settings.partnerName}`;
}

function renderPartnerBreakdown() {
  const summary = calculateSummary();
  const groups = partnerBreakdownGroups();
  const partner = state.settings.partnerName || "Elaine";
  $("#breakdownTitle").textContent = `${partner} breakdown`;
  $("#breakdownSheet").innerHTML = `
    <div class="breakdown-cover">
      <p class="eyebrow">CC Tracker</p>
      <h1>${escapeHtml(partner)} breakdown</h1>
      <p>${escapeHtml(monthName())} card share</p>
      <div class="breakdown-total"><span>Total due</span><strong>${money(summary.partnerOwes)}</strong></div>
      <div class="breakdown-meta"><span>Shared with ${escapeHtml(state.settings.yourName || "me")}</span><span>${groups.length} ${pluralize(groups.length, "card due line")}</span></div>
    </div>
    ${groups.length ? groups.map(group => `
      <article class="breakdown-card">
        <header>
          <div><h2>${escapeHtml(group.label)}</h2><p>${escapeHtml(group.period)} · Due ${escapeHtml(group.dueDate)}</p></div>
          <strong>${money(group.amountDue)}</strong>
        </header>
        ${group.paymentApplied > 0 ? `<p class="breakdown-payment-note">${money(group.paymentApplied)} payment applied to this card.</p>` : ""}
        <table class="breakdown-table">
          <thead><tr><th>Date</th><th>Description</th><th>Split</th><th class="align-right">Amount</th><th class="align-right">${escapeHtml(partner)} share</th></tr></thead>
          <tbody>${group.txs.map(tx => `
            <tr>
              <td>${shortDate(tx.date)}</td>
              <td><strong>${escapeHtml(tx.description)}</strong>${tx.note ? `<span>${escapeHtml(tx.note)}</span>` : ""}</td>
              <td>${escapeHtml(splitLabel(tx))}</td>
              <td class="align-right">${money(tx.amount)}</td>
              <td class="align-right">${money(tx.partnerAmount)}</td>
            </tr>
          `).join("")}</tbody>
        </table>
      </article>
    `).join("") : `<div class="empty-state"><h3>No open shared transactions</h3><p>${escapeHtml(partner)} has nothing due for ${escapeHtml(monthName())}.</p></div>`}
    <footer class="breakdown-footer">Generated privately in CC Tracker</footer>
  `;
}

function showPartnerBreakdown() {
  renderPartnerBreakdown();
  showView("breakdown");
}

function printPartnerBreakdown() {
  renderPartnerBreakdown();
  showView("breakdown");
  setTimeout(() => window.print(), 100);
}

async function copyPartnerInvoiceImage() {
  const txs = monthTransactions().filter(tx => transactionPartnerAmount(tx) > 0).sort((a, b) => a.date.localeCompare(b.date));
  const summary = calculateSummary();
  const cardLines = partnerInvoiceCardLines(txs);
  const person = state.settings.partnerName || "Elaine";
  const statusLine = summary.partnerOwes > 0
    ? `${person} owes ${money(summary.partnerOwes)}`
    : "All settled";
  const canvas = document.createElement("canvas");
  canvas.width = 1080;
  canvas.height = 1220;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#f5f1e8";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#263b3a";
  ctx.fillRect(0, 0, canvas.width, 250);
  ctx.fillStyle = "#df765f";
  ctx.fillRect(72, 74, 70, 70);
  ctx.fillStyle = "#ffffff";
  ctx.font = "700 34px Arial";
  ctx.fillText("CC", 84, 121);
  ctx.font = "700 54px Arial";
  ctx.fillText("Payment guide", 175, 120);
  ctx.font = "28px Arial";
  ctx.fillStyle = "#cdd6d1";
  ctx.fillText(`${monthName()} card share`, 175, 170);
  ctx.fillStyle = "#24312f";
  ctx.font = "700 40px Arial";
  ctx.fillText(fitCanvasText(ctx, statusLine, 936), 72, 332);
  ctx.font = "28px Arial";
  ctx.fillStyle = "#7e8580";
  ctx.fillText(`Shared with ${state.settings.yourName}`, 72, 385);
  ctx.fillStyle = "#fffdf8";
  roundRect(ctx, 72, 438, 936, 345, 30);
  ctx.fill();
  ctx.fillStyle = "#7e8580";
  ctx.font = "700 24px Arial";
  ctx.fillText(summary.partnerOwes > 0 ? "TOTAL TO PAY" : "CURRENT STATUS", 120, 520);
  ctx.fillStyle = summary.partnerOwes > 0 ? "#df765f" : "#263b3a";
  ctx.font = "700 88px Arial";
  ctx.fillText(summary.partnerOwes > 0 ? money(summary.partnerOwes) : "Paid", 120, 625);
  ctx.fillStyle = "#7e8580";
  ctx.font = "25px Arial";
  ctx.fillText(cardLines.length > 1 ? "Card due dates are broken down below" : (cardLines[0] ? `Due ${cardLines[0].dueDate}` : "No open amount due"), 120, 710);

  ctx.fillStyle = "#24312f";
  ctx.font = "700 30px Arial";
  ctx.fillText("Due by card", 72, 850);
  let cardY = 905;
  cardLines.slice(0, 4).forEach(item => {
    ctx.fillStyle = "#fffdf8";
    roundRect(ctx, 72, cardY - 38, 936, 78, 20);
    ctx.fill();
    ctx.fillStyle = "#24312f";
    ctx.font = "700 23px Arial";
    ctx.fillText(fitCanvasText(ctx, item.label, 410), 110, cardY);
    ctx.fillStyle = "#7e8580";
    ctx.font = "22px Arial";
    ctx.fillText(`Due ${item.dueDate}`, 110, cardY + 30);
    ctx.fillStyle = "#df765f";
    ctx.font = "700 28px Arial";
    ctx.textAlign = "right";
    ctx.fillText(money(item.amountDue), 960, cardY + 12);
    ctx.textAlign = "left";
    cardY += 95;
  });
  if (cardLines.length > 4) {
    ctx.fillStyle = "#7e8580";
    ctx.font = "22px Arial";
    ctx.fillText(`+ ${cardLines.length - 4} more card due line${cardLines.length - 4 === 1 ? "" : "s"}`, 72, cardY);
  }
  if (summary.payments > 0) {
    ctx.fillStyle = "#7e8580";
    ctx.font = "21px Arial";
    ctx.fillText("Recorded payments reduce the earliest due card first.", 72, 1135);
  }
  ctx.fillStyle = "#7e8580";
  ctx.font = "24px Arial";
  ctx.fillText("Generated privately in CC Tracker", 72, 1180);
  await copyOrDownloadCanvas(canvas, `${safeFilename(person)}-${safeFilename(monthName())}-payment-guide.png`);
}

function roundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, radius);
}

function safeFilename(value) {
  return String(value || "invoice").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function openSplitModal(tx, installmentId = "") {
  const amount = tx.monthlyAmount ?? tx.amount;
  const partnerAmount = tx.partnerSharePct == null ? amount / 2 : amount * tx.partnerSharePct / 100;
  $("#splitTransactionId").value = tx.id || "";
  $("#splitInstallmentId").value = installmentId;
  $("#splitDescription").textContent = `${tx.description || tx.name} · Enter either amount and the other side will update.`;
  $("#splitTotalAmount").textContent = money(amount);
  $("#splitMineLabel").textContent = state.settings.yourName || "Mine";
  $("#splitPartnerLabel").textContent = state.settings.partnerName;
  $("#splitMineAmount").dataset.total = amount;
  $("#splitMineAmount").value = (amount - partnerAmount).toFixed(2);
  $("#splitPartnerAmount").value = partnerAmount.toFixed(2);
  updateSplitCombined();
  openModal("splitModal");
}

function updateSplitFrom(source) {
  const total = Number($("#splitMineAmount").dataset.total);
  const sourceInput = source === "mine" ? $("#splitMineAmount") : $("#splitPartnerAmount");
  const targetInput = source === "mine" ? $("#splitPartnerAmount") : $("#splitMineAmount");
  const sourceAmount = Math.max(0, Math.min(total, Number(sourceInput.value) || 0));
  targetInput.value = (total - sourceAmount).toFixed(2);
  updateSplitCombined();
}

function updateSplitCombined() {
  const combined = (Number($("#splitMineAmount").value) || 0) + (Number($("#splitPartnerAmount").value) || 0);
  const total = Number($("#splitMineAmount").dataset.total) || 0;
  $("#splitCombinedAmount").textContent = `${money(combined)} of ${money(total)}`;
  $("#splitCombinedAmount").classList.toggle("invalid", Math.abs(combined - total) > 0.01);
}

function cardById(id) {
  return state.cards.find(card => card.id === id);
}

function syncSharedAccountDetails(sourceCard) {
  if (!sourceCard?.limitGroup) return;
  state.cards.forEach(card => {
    if (card.id === sourceCard.id || card.limitGroup !== sourceCard.limitGroup) return;
    card.limit = sourceCard.limit;
    card.dueDay = sourceCard.dueDay;
    card.statementDay = sourceCard.statementDay;
  });
}

function normalizeSharedAccountDetails() {
  const groups = [...new Set(state.cards.map(card => card.limitGroup).filter(Boolean))];
  groups.forEach(group => {
    const cards = state.cards.filter(card => card.limitGroup === group);
    const score = card => Number(Boolean(card.limit)) + Number(Boolean(card.dueDay)) + Number(Boolean(card.statementDay));
    const source = [...cards].sort((a, b) => score(b) - score(a))[0];
    syncSharedAccountDetails(source);
  });
}

function cardTag(id) {
  const card = cardById(id);
  return `<span class="card-tag ${card?.style || ""}" title="${escapeHtml(card?.name || "Unknown card")}">${escapeHtml(card?.shortName || "Card")}</span>`;
}

function bankLogo(bank) {
  return ({ BPI: "assets/bpi.jpg", UnionBank: "assets/unionbank.png", Metrobank: "assets/metrobank.png", RCBC: "assets/rcbc.png" })[bank] || "assets/generic-bank.svg";
}

function cardImage(card) {
  return card?.imageData || bankLogo(card?.bank || "Other");
}

function bankStyle(bank) {
  return ({ BPI: "gold", UnionBank: "unionbank", Metrobank: "metrobank", RCBC: "rcbc" })[bank] || "gold";
}

function pluralize(count, word) {
  return count === 1 ? word : `${word}s`;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
}

function categoryIcon(category) {
  return ({ Dining: "cup", Groceries: "basket", Home: "home", Shopping: "bag", Transport: "car", Subscriptions: "music", Travel: "plane" })[category] || "receipt";
}

function icon(name) {
  const paths = {
    cup: '<path d="M5 8h12v5a6 6 0 0 1-6 6 6 6 0 0 1-6-6V8Z"/><path d="M17 10h1a3 3 0 0 1 0 6h-2M8 4v2m4-2v2"/>',
    basket: '<path d="m5 10 2 9h10l2-9H5Z"/><path d="m8 10 4-6 4 6M9 13v3m6-3v3"/>',
    home: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10M9 20v-6h6v6"/>',
    bag: '<path d="M5 8h14l-1 12H6L5 8Z"/><path d="M9 9V6a3 3 0 0 1 6 0v3"/>',
    car: '<path d="m5 11 2-5h10l2 5"/><rect x="3" y="11" width="18" height="7" rx="2"/><path d="M7 18v2m10-2v2M7 14h.01M17 14h.01"/>',
    music: '<path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/>',
    plane: '<path d="M22 2 9 15"/><path d="m22 2-7 20-4-9-9-4 20-7Z"/>',
    receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 8h6m-6 4h6"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3m3 0-1 13H7L6 7m4 4v5m4-5v5"/>'
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.receipt}</svg>`;
}

function openModal(id) {
  $(`#${id}`).hidden = false;
  document.body.style.overflow = "hidden";
}

function closeModals() {
  $$(".modal-backdrop").forEach(modal => modal.hidden = true);
  document.body.style.overflow = "";
  importStatementContext = null;
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2300);
}

function showView(view) {
  activeView = view;
  $("#dashboardView").hidden = view !== "dashboard";
  $("#transactionsView").hidden = view !== "transactions";
  $("#breakdownView").hidden = view !== "breakdown";
  $("#historyView").hidden = view !== "history";
  $("#cardsView").hidden = view !== "cards";
  $("#groupsView").hidden = view !== "groups";
  $("#billsView").hidden = view !== "bills";
  $("#statementView").hidden = view !== "statement";
  $$(".nav-item[data-view]").forEach(item => item.classList.toggle("active", item.dataset.view === view));
  $(".sidebar").classList.remove("open");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function changeMonth(offset) {
  const [year, month] = state.selectedMonth.split("-").map(Number);
  const date = new Date(year, month - 1 + offset, 1);
  state.selectedMonth = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
  render();
}

function parseCSV(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i], next = text[i + 1];
    if (char === '"' && quoted && next === '"') { cell += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(cell.trim()); cell = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && next === "\n") i++;
      row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = "";
    } else cell += char;
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

function statementImportYear() {
  const statementDate = $("#importStatementDate")?.value;
  if (statementDate) return Number(statementDate.slice(0, 4));
  const [year] = state.selectedMonth.split("-").map(Number);
  return year || new Date().getFullYear();
}

function normalizeStatementTextDate(rawDate) {
  const clean = String(rawDate || "").replace(/,/g, "").trim();
  const monthNames = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
    may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
    oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12
  };
  const named = clean.match(/^([A-Za-z]{3,9})\s+(\d{1,2})(?:\s+(\d{2,4}))?$/);
  if (named) {
    const month = monthNames[named[1].toLowerCase()];
    if (!month) return null;
    const year = named[3] ? (named[3].length === 2 ? Number(`20${named[3]}`) : Number(named[3])) : statementImportYear();
    return `${year}-${String(month).padStart(2, "0")}-${named[2].padStart(2, "0")}`;
  }
  const numeric = clean.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/);
  if (numeric) {
    const year = numeric[3] ? (numeric[3].length === 2 ? `20${numeric[3]}` : numeric[3]) : String(statementImportYear());
    return `${year}-${numeric[1].padStart(2, "0")}-${numeric[2].padStart(2, "0")}`;
  }
  return normalizeDate(clean);
}

function parseStatementText(text) {
  const moneyPattern = /(?:[-+]?\s?(?:[A-Z]{0,3}\$?|[^\d\s(.-]{1,3})?\s?\(?\d[\d,]*\.\d{2}\)?)/g;
  return text.split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const dateMatch = line.match(/^((?:\d{4}[-/]\d{1,2}[-/]\d{1,2})|(?:\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?)|(?:[A-Za-z]{3,9}\s+\d{1,2}(?:,?\s+\d{2,4})?))\s+/);
      const amounts = [...line.matchAll(moneyPattern)];
      if (!dateMatch || !amounts.length) return null;
      const amountMatch = amounts[amounts.length - 1];
      const date = normalizeStatementTextDate(dateMatch[1]);
      const amount = amountMatch[0];
      const description = line.slice(dateMatch[0].length, amountMatch.index).trim().replace(/\s{2,}/g, " ");
      if (!date || !description) return null;
      return [date, description, amount];
    })
    .filter(Boolean);
}

function statementEndForImportedTransaction(card, transactionDate, selectedStatementEnd, importType) {
  if (importType !== "statement") return null;
  const inferredEnd = inferStatementEnd(card, transactionDate);
  if (!selectedStatementEnd) return inferredEnd;
  if (!card?.statementDay) return selectedStatementEnd;
  return inferredEnd || selectedStatementEnd;
}
function importRows(rows) {
  if (!rows.length) return 0;
  const importType = $("#importStatementType").value;
  const statementEnd = importStatementContext?.statementEnd || (importType === "statement" ? $("#importStatementDate").value : null);
  const importCardId = importStatementContext?.cardId || $("#importCard").value;
  if (importType === "statement" && !statementEnd) {
    showToast("Choose the statement date first");
    return 0;
  }
  const normalized = rows.map(row => row.map(cell => String(cell).trim()));
  const first = normalized[0].map(cell => cell.toLowerCase());
  const hasHeader = first.some(cell => /date|description|merchant|amount|debit|transaction/.test(cell));
  const data = hasHeader ? normalized.slice(1) : normalized;
  const dateIndex = hasHeader ? first.findIndex(cell => /date|posted/.test(cell)) : 0;
  const descriptionIndex = hasHeader ? first.findIndex(cell => /description|merchant|details|payee|name/.test(cell)) : 1;
  let amountIndex = hasHeader ? first.findIndex(cell => /amount|debit|charge/.test(cell)) : Math.max(2, normalized[0].length - 1);
  const categoryIndex = hasHeader ? first.findIndex(cell => /category/.test(cell)) : -1;
  if (amountIndex < 0) amountIndex = normalized[0].length - 1;

  const card = cardById(importCardId);
  const imported = data.map(row => {
    const rawAmount = row[amountIndex] || "";
    const normalizedAmount = rawAmount.replace(/[,â‚±$\s]/g, "");
    const isParenthesized = /^\(.*\)$/.test(normalizedAmount);
    let amount = Number(normalizedAmount.replace(/[()]/g, "").replace(/[^\d.-]/g, ""));
    if (isParenthesized) amount = -Math.abs(amount);
    const date = normalizeDate(row[dateIndex]);
    const description = row[descriptionIndex] || "Imported transaction";
    if (!date || !Number.isFinite(amount) || amount === 0) return null;
    const cardId = importCardId;
    const resolvedStatementEnd = statementEndForImportedTransaction(card, date, statementEnd, importType);
    return {
      id: crypto.randomUUID(),
      date,
      description,
      category: categoryIndex >= 0 && row[categoryIndex] ? titleCase(row[categoryIndex]) : guessCategory(description),
      amount,
      partnerSharePct: null,
      cardId,
      statementEnd: resolvedStatementEnd,
      statementLocked: importType === "statement"
    };
  }).filter(Boolean);

  state.transactions.push(...imported);
  const importedStatementEnds = [...new Set(imported.map(tx => tx.statementEnd).filter(Boolean))].sort().reverse();
  const autoAssigned = importType === "statement" ? imported.filter(tx => tx.statementEnd && tx.statementEnd !== statementEnd).length : 0;
  const detectedImportStatement = importType === "statement" ? importedStatementEnds[0] : null;
  if (imported[0] && detectedImportStatement) {
    selectedStatementCardId = importCardId;
    selectedStatementEnd = detectedImportStatement;
    state.selectedMonth = detectedImportStatement.slice(0, 7);
  }
  closeModals();
  if (imported[0]) {
    if (detectedImportStatement) openStatementWorkspace(importCardId, detectedImportStatement);
    else {
      selectedStatementCardId = importCardId;
      openStatementWorkspace(selectedStatementCardId);
      setStatementTab("unbilled");
    }
  } else render();
  showToast(`${imported.length} imported${autoAssigned ? ` · ${autoAssigned} assigned by transaction date` : ""}`);
  return imported.length;
}

function openImportModal({ cardId = null, unbilled = false } = {}) {
  importStatementContext = null;
  syncCardOptions();
  if (cardId && state.cards.some(card => card.id === cardId)) $("#importCard").value = cardId;
  $("#importStatementType").value = unbilled ? "unbilled" : "statement";
  const card = cardById($("#importCard").value);
  $("#importStatementDate").value = selectedStatementCardId === card?.id && selectedStatementEnd
    ? selectedStatementEnd
    : inferStatementEnd(card, isoDate(new Date()));
  updateImportStatementFields();
  openModal("importModal");
}

function openStatementImportModal() {
  if (!selectedStatementCardId || !selectedStatementEnd) return;
  importStatementContext = { cardId: selectedStatementCardId, statementEnd: selectedStatementEnd };
  syncCardOptions();
  $("#importCard").value = selectedStatementCardId;
  $("#importStatementType").value = "statement";
  $("#importStatementDate").value = selectedStatementEnd;
  updateImportStatementFields();
  openModal("importModal");
}

function updateImportStatementFields() {
  const lockedToStatement = Boolean(importStatementContext);
  $(".import-target-fields").hidden = lockedToStatement;
  if (lockedToStatement) {
    const card = cardById(importStatementContext.cardId);
    const range = statementCycleRange(card, importStatementContext.statementEnd);
    $("#importCyclePreview").textContent = `Imports will be locked to this statement: ${shortDate(range.start)} - ${shortDate(range.end)}.`;
    return;
  }
  const isStatement = $("#importStatementType").value === "statement";
  $("#importStatementDateField").hidden = !isStatement;
  const card = cardById($("#importCard").value);
  if (!isStatement) {
    $("#importCyclePreview").textContent = `These transactions will appear under ${card?.name || "this card"} as Unbilled.`;
    return;
  }
  const end = $("#importStatementDate").value;
  if (!end) {
    $("#importCyclePreview").textContent = "Choose the closing date printed on the statement.";
    return;
  }
  const range = statementCycleRange(card, end);
  $("#importCyclePreview").textContent = `Statement cycle: ${shortDate(range.start)} – ${shortDate(range.end)}. Purchase dates can cross calendar months.`;
}

function normalizeDate(value) {
  if (!value) return null;
  const clean = value.trim();
  const iso = clean.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  const parts = clean.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/);
  if (parts) {
    const year = parts[3].length === 2 ? `20${parts[3]}` : parts[3];
    return `${year}-${parts[1].padStart(2, "0")}-${parts[2].padStart(2, "0")}`;
  }
  const parsed = new Date(clean);
  return Number.isNaN(parsed.getTime()) ? null : `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(parsed.getDate()).padStart(2, "0")}`;
}

function guessCategory(description) {
  const value = description.toLowerCase();
  if (/restaurant|cafe|coffee|grill|pizza|food|starbucks/.test(value)) return "Dining";
  if (/market|grocery|foods|supermarket/.test(value)) return "Groceries";
  if (/uber|grab|shell|gas|fuel|transit/.test(value)) return "Transport";
  if (/spotify|netflix|apple.com|subscription/.test(value)) return "Subscriptions";
  if (/ikea|hardware|home/.test(value)) return "Home";
  if (/airline|hotel|airbnb|booking/.test(value)) return "Travel";
  if (/store|shop|uniqlo|amazon/.test(value)) return "Shopping";
  return "Other";
}

function titleCase(value) {
  return value.toLowerCase().replace(/\b\w/g, char => char.toUpperCase());
}

function exportCSV() {
  const rows = [["Date", "Description", "Category", "Card", "Amount", "GF Share %", "GF Share Amount"]];
  monthTransactions().sort((a, b) => a.date.localeCompare(b.date)).forEach(tx => {
    const partnerShare = tx.amount * ((tx.partnerSharePct ?? 0) / 100);
    rows.push([tx.date, tx.description, tx.category, cardById(tx.cardId)?.name || "", tx.amount.toFixed(2), tx.partnerSharePct ?? "", partnerShare.toFixed(2)]);
  });
  const csv = rows.map(row => row.map(value => `"${String(value).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `cc-tracker-${state.selectedMonth}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
  showToast("CSV exported");
}

$$(".nav-item[data-view]").forEach(item => item.addEventListener("click", () => showView(item.dataset.view)));
$$("[data-view-link]").forEach(item => item.addEventListener("click", () => showView(item.dataset.viewLink)));
$("#prevMonth").addEventListener("click", () => changeMonth(-1));
$("#nextMonth").addEventListener("click", () => changeMonth(1));
$("#mobileMenu").addEventListener("click", () => $(".sidebar").classList.toggle("open"));
$("#importButton").addEventListener("click", () => openImportModal());
$("#exportButton").addEventListener("click", exportCSV);
$("#settingsButton").addEventListener("click", () => openModal("settingsModal"));
$("#addTransactionButton").addEventListener("click", () => openTransactionModal());
$("#addTransactionButton2").addEventListener("click", () => openTransactionModal());
$("#addCardButton").addEventListener("click", () => openCardModal());
$("#addInstallmentButton").addEventListener("click", () => openInstallmentModal());
$("#addBillButton").addEventListener("click", () => openBillModal());
$("#chooseCardImageButton").addEventListener("click", () => $("#cardImageInput").click());
$("#cardImageInput").addEventListener("change", event => readCardImage(event.target.files[0]));
$("#removeCardImageButton").addEventListener("click", () => {
  pendingCardImage = null;
  $("#cardImageInput").value = "";
  refreshCardImagePreview();
});
$("#cardBank").addEventListener("change", refreshCardImagePreview);
$("#chooseBillLogoButton").addEventListener("click", () => $("#billLogoInput").click());
$("#billLogoInput").addEventListener("change", event => readBillLogo(event.target.files[0]));
$("#removeBillLogoButton").addEventListener("click", () => {
  pendingBillLogo = null;
  $("#billLogoInput").value = "";
  refreshBillLogoPreview();
});
$("#recordPaymentButton").addEventListener("click", event => {
  event.stopPropagation();
  openModal("paymentModal");
});
$("#settleButton").addEventListener("click", () => openModal("paymentModal"));
function showPartnerTransactions() {
  activeFilter = "partner";
  $$(".filter-chip").forEach(item => item.classList.toggle("active", item.dataset.filter === "partner"));
  showView("transactions");
  renderLedger();
}
$("#partnerOwesCard").addEventListener("click", showPartnerTransactions);
$("#partnerOwesCard").addEventListener("keydown", event => {
  if (event.target === event.currentTarget && (event.key === "Enter" || event.key === " ")) {
    event.preventDefault();
    showPartnerTransactions();
  }
});
$("#statementBackButton").addEventListener("click", () => showView("dashboard"));
$("#addStatementTransactionButton").addEventListener("click", () => {
  if (!selectedStatementCardId || !selectedStatementEnd) return;
  openTransactionModal(null, { cardId: selectedStatementCardId, statementEnd: selectedStatementEnd });
});
$("#importStatementTransactionsButton").addEventListener("click", openStatementImportModal);
$$(".statement-tab").forEach(button => button.addEventListener("click", () => setStatementTab(button.dataset.statementTab)));
$("#importUnbilledButton").addEventListener("click", () => openImportModal({ cardId: selectedStatementCardId, unbilled: true }));
$("#assignUnbilledButton").addEventListener("click", () => {
  const items = unbilledTransactions(selectedStatementCardId);
  if (!items.length) return showToast("There are no unbilled transactions to assign");
  items.forEach(tx => {
    tx.statementEnd = selectedStatementEnd;
    tx.statementLocked = true;
  });
  setStatementTab("current");
  render();
  showToast(`${items.length} ${pluralize(items.length, "transaction")} added to the statement`);
});
$("#prevStatement").addEventListener("click", () => {
  const ends = statementEndsForCard(selectedStatementCardId);
  const index = ends.indexOf(selectedStatementEnd);
  if (index >= 0 && index < ends.length - 1) {
    selectedStatementEnd = ends[index + 1];
    renderStatementWorkspace();
  }
});
$("#nextStatement").addEventListener("click", () => {
  const ends = statementEndsForCard(selectedStatementCardId);
  const index = ends.indexOf(selectedStatementEnd);
  if (index > 0) {
    selectedStatementEnd = ends[index - 1];
    renderStatementWorkspace();
  }
});
$$("[data-close-modal]").forEach(button => button.addEventListener("click", closeModals));
$$(".modal-backdrop").forEach(backdrop => backdrop.addEventListener("click", event => { if (event.target === backdrop) closeModals(); }));
document.addEventListener("keydown", event => { if (event.key === "Escape") closeModals(); });

$$(".import-tab").forEach(tab => tab.addEventListener("click", () => {
  $$(".import-tab").forEach(item => item.classList.toggle("active", item === tab));
  $("#fileImportPane").hidden = tab.dataset.importTab !== "file";
  $("#pasteImportPane").hidden = tab.dataset.importTab !== "paste";
  $("#textImportPane").hidden = tab.dataset.importTab !== "text";
}));
$("#importCard").addEventListener("change", () => {
  const card = cardById($("#importCard").value);
  $("#importStatementDate").value = inferStatementEnd(card, isoDate(new Date()));
  updateImportStatementFields();
});
$("#importStatementType").addEventListener("change", updateImportStatementFields);
$("#importStatementDate").addEventListener("change", updateImportStatementFields);

$("#fileInput").addEventListener("change", event => readCSVFile(event.target.files[0]));
$("#dropzone").addEventListener("dragover", event => { event.preventDefault(); $("#dropzone").classList.add("dragging"); });
$("#dropzone").addEventListener("dragleave", () => $("#dropzone").classList.remove("dragging"));
$("#dropzone").addEventListener("drop", event => {
  event.preventDefault();
  $("#dropzone").classList.remove("dragging");
  readCSVFile(event.dataTransfer.files[0]);
});

function readCSVFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const count = importRows(parseCSV(reader.result));
    if (!count) showToast("No valid transactions found");
  };
  reader.readAsText(file);
}

$("#parsePasteButton").addEventListener("click", () => {
  const text = $("#pasteInput").value.trim();
  if (!text) return showToast("Paste at least one transaction");
  const lines = text.split(/\r?\n/).filter(Boolean);
  const rows = lines.map(line => line.includes("\t") ? line.split("\t") : line.includes(",") ? parseCSV(line)[0] : line.trim().split(/\s{2,}/));
  const count = importRows(rows);
  if (!count) showToast("No valid rows found");
});

$("#parseStatementTextButton").addEventListener("click", () => {
  const text = $("#statementTextInput").value.trim();
  if (!text) return showToast("Paste statement text first");
  const count = importRows(parseStatementText(text));
  if (!count) showToast("No transaction lines found");
});

function openTransactionModal(transactionId = null, context = null) {
  $("#transactionForm").reset();
  transactionStatementContext = null;
  $("#txEditId").value = transactionId || "";
  $("#customShareField").hidden = true;
  $("#transactionTitle").textContent = transactionId ? "Edit transaction" : "Add a transaction";
  $("#transactionSubmitButton").textContent = transactionId ? "Save changes" : "Add transaction";
  if (transactionId) {
    const tx = state.transactions.find(item => item.id === transactionId);
    if (!tx) return;
    $("#txDate").value = tx.date;
    $("#txAmount").value = tx.amount;
    $("#txDescription").value = tx.description;
    $("#txNote").value = tx.note || "";
    $("#txCategory").value = tx.category;
    $("#txCard").value = tx.cardId;
    const pct = tx.partnerSharePct;
    if ([0, 25, 50, 75, 100].includes(pct)) $("#txShare").value = String(pct);
    else if (pct == null) $("#txShare").value = "";
    else {
      $("#txShare").value = "custom";
      $("#customShareField").hidden = false;
      $("#txCustomShare").value = pct;
    }
  } else {
    if (context?.cardId && context?.statementEnd) {
      const card = cardById(context.cardId);
      const range = statementCycleRange(card, context.statementEnd);
      const today = isoDate(new Date());
      transactionStatementContext = { cardId: context.cardId, statementEnd: context.statementEnd };
      $("#txCard").value = context.cardId;
      $("#txDate").value = today >= range.start && today <= range.end ? today : range.end;
      $("#transactionTitle").textContent = "Add transaction to statement";
      $("#transactionSubmitButton").textContent = "Add to statement";
    } else {
      $("#txDate").value = `${state.selectedMonth}-${String(Math.min(new Date().getDate(), 28)).padStart(2, "0")}`;
    }
    const selectedCard = cardById($("#txCard").value);
    if (selectedCard) $("#txShare").value = String(selectedCard.defaultSplit);
  }
  openModal("transactionModal");
}

function openAccountModal(group) {
  const cards = state.cards.filter(card => card.limitGroup === group);
  const account = cards[0];
  if (!account) return;
  $("#accountGroup").value = group;
  $("#accountName").value = group;
  $("#accountStatementDay").value = account.statementDay || "";
  $("#accountDueDay").value = account.dueDay || "";
  $("#accountLimit").value = account.limit || "";
  $("#accountModalTitle").textContent = `${account.bank} account`;
  $("#accountModalDescription").textContent = `Updates ${cards.length} linked ${pluralize(cards.length, "card")}.`;
  openModal("accountModal");
}

function openCardModal(cardId = null) {
  $("#cardForm").reset();
  pendingCardImage = null;
  $("#cardEditId").value = cardId || "";
  $("#cardModalTitle").textContent = cardId ? "Edit card" : "Add a card";
  $("#deleteCardButton").hidden = !cardId;
  if (cardId) {
    const card = cardById(cardId);
    if (!card) return;
    $("#cardBank").value = card.bank;
    $("#cardHolder").value = card.holder;
    $("#cardName").value = card.name;
    $("#cardStatementDay").value = card.statementDay || "";
    $("#cardDueDay").value = card.dueDay || "";
    $("#cardLimit").value = card.limit || "";
    $("#cardDefaultSplit").value = card.defaultSplit;
    $("#cardLimitGroup").value = card.limitGroup || "";
    pendingCardImage = card.imageData || null;
  }
  refreshCardImagePreview();
  openModal("cardModal");
}

function refreshCardImagePreview() {
  const bank = $("#cardBank").value;
  $("#cardImagePreview").src = pendingCardImage || bankLogo(bank);
  $("#removeCardImageButton").hidden = !pendingCardImage;
}

function readCardImage(file) {
  if (!file) return;
  if (file.size > 1500000) return showToast("Choose an image smaller than 1.5 MB");
  const reader = new FileReader();
  reader.onload = () => {
    pendingCardImage = reader.result;
    refreshCardImagePreview();
  };
  reader.readAsDataURL(file);
}

let installmentCalcSource = "total";

function openInstallmentModal(planId = null) {
  $("#installmentForm").reset();
  $("#installmentEditId").value = planId || "";
  $("#installmentModalTitle").textContent = planId ? "Edit installment" : "Add installment";
  $("#deleteInstallmentButton").hidden = !planId;
  syncCardOptions();
  installmentCalcSource = "total";
  if (planId) {
    const plan = state.installments.find(item => item.id === planId);
    if (!plan) return;
    $("#installmentName").value = plan.name;
    $("#installmentCard").value = plan.cardId;
    $("#installmentStart").value = plan.firstPaymentDate;
    $("#installmentTerm").value = plan.months;
    $("#installmentTotal").value = plan.totalAmount.toFixed(2);
    $("#installmentMonthly").value = plan.monthlyAmount.toFixed(2);
    $("#installmentSplit").value = plan.partnerSharePct;
  } else {
    $("#installmentStart").value = `${state.selectedMonth}-02`;
    $("#installmentTerm").value = 12;
    $("#installmentSplit").value = cardById($("#installmentCard").value)?.defaultSplit || 0;
  }
  openModal("installmentModal");
}

function recalculateInstallment(source) {
  installmentCalcSource = source || installmentCalcSource;
  const term = Number($("#installmentTerm").value);
  if (!term) return;
  if (installmentCalcSource === "monthly") {
    const monthly = Number($("#installmentMonthly").value);
    $("#installmentTotal").value = monthly ? (monthly * term).toFixed(2) : "";
  } else {
    const total = Number($("#installmentTotal").value);
    $("#installmentMonthly").value = total ? (total / term).toFixed(2) : "";
  }
}

$("#billForm").addEventListener("submit", event => {
  event.preventDefault();
  const editId = $("#billEditId").value;
  const existing = editId ? state.bills.find(item => item.id === editId) : null;
  const bill = {
    ...(existing || {}),
    id: editId || crypto.randomUUID(),
    name: $("#billName").value.trim(),
    category: $("#billCategory").value,
    frequency: $("#billFrequency").value,
    dueDay: Number($("#billDueDay").value),
    startMonth: $("#billStartMonth").value,
    amount: Number($("#billAmount").value),
    note: $("#billNote").value.trim(),
    logoData: pendingBillLogo,
    paidMonths: existing?.paidMonths || []
  };
  if (editId) state.bills = state.bills.map(item => item.id === editId ? bill : item);
  else state.bills.push(bill);
  pendingBillLogo = null;
  closeModals();
  render();
  showToast(editId ? "Bill updated" : "Bill added");
});

$("#deleteBillButton").addEventListener("click", () => {
  const billId = $("#billEditId").value;
  state.bills = state.bills.filter(item => item.id !== billId);
  pendingBillLogo = null;
  closeModals();
  render();
  showToast("Bill deleted");
});
$("#transactionForm").addEventListener("submit", event => {
  event.preventDefault();
  const shareValue = $("#txShare").value === "custom" ? Number($("#txCustomShare").value) : ($("#txShare").value === "" ? null : Number($("#txShare").value));
  const editId = $("#txEditId").value;
  const existing = editId ? state.transactions.find(tx => tx.id === editId) : null;
  const amount = Number($("#txAmount").value);
  const amountChanged = existing && Math.abs(existing.amount - amount) > 0.009;
  const cardChanged = existing && existing.cardId !== $("#txCard").value;
  const dateChanged = existing && existing.date !== $("#txDate").value;
  const selectedCardId = $("#txCard").value;
  const selectedDate = $("#txDate").value;
  const detectedStatementEnd = detectStatementEnd(selectedCardId, selectedDate);
  const keepLockedStatement = existing?.statementLocked && !cardChanged;
  const addToOpenStatement = !existing && transactionStatementContext?.cardId === selectedCardId;
  const finalStatementEnd = addToOpenStatement
    ? transactionStatementContext.statementEnd
    : existing
      ? (keepLockedStatement ? existing.statementEnd : (cardChanged || dateChanged ? detectedStatementEnd : existing.statementEnd))
      : detectedStatementEnd;
  const finalStatementLocked = addToOpenStatement || (existing ? (keepLockedStatement ? true : Boolean(existing.statementLocked) && !cardChanged && !dateChanged) : false);
  const updated = {
    ...(existing || {}),
    id: editId || crypto.randomUUID(),
    date: selectedDate,
    description: $("#txDescription").value.trim(),
    note: $("#txNote").value.trim(),
    category: $("#txCategory").value,
    amount,
    cardId: selectedCardId,
    partnerSharePct: shareValue,
    statementLocked: finalStatementLocked,
    statementEnd: finalStatementEnd
  };
  if (amountChanged && existing.groupSplit) {
    delete updated.groupSplit;
    updated.partnerSharePct = null;
  }
  if (amount < 0) {
    delete updated.groupSplit;
    updated.partnerSharePct = null;
  }
  if (editId) state.transactions = state.transactions.map(tx => tx.id === editId ? updated : tx);
  else state.transactions.push(updated);
  transactionStatementContext = null;
  closeModals();
  render();
  showToast(
    amountChanged && existing?.groupSplit
      ? "Transaction updated; group split needs review"
      : finalStatementEnd
        ? `${editId ? "Transaction updated" : "Transaction added"} · statement saved`
        : editId ? "Transaction updated" : "Transaction added as unbilled"
  );
});

$("#cardForm").addEventListener("submit", event => {
  event.preventDefault();
  const editId = $("#cardEditId").value;
  const bank = $("#cardBank").value;
  const card = {
    id: editId || crypto.randomUUID(),
    bank,
    name: $("#cardName").value.trim(),
    shortName: $("#cardName").value.trim().replace(/\b(Mastercard|Credit Card|Visa|Platinum)\b/gi, "").trim().slice(0, 24),
    holder: $("#cardHolder").value,
    statementDay: Number($("#cardStatementDay").value) || null,
    dueDay: Number($("#cardDueDay").value) || null,
    limit: Number($("#cardLimit").value) || null,
    defaultSplit: Number($("#cardDefaultSplit").value) || 0,
    limitGroup: $("#cardLimitGroup").value.trim(),
    style: bankStyle(bank),
    imageData: pendingCardImage
  };
  if (editId) state.cards = state.cards.map(item => item.id === editId ? card : item);
  else state.cards.push(card);
  syncSharedAccountDetails(card);
  const linkedCards = card.limitGroup
    ? state.cards.filter(item => item.limitGroup === card.limitGroup)
    : [card];
  const autoAssigned = linkedCards.reduce((total, item) => total + repairStatementAssignments(item.id), 0);
  closeModals();
  render();
  showToast(`${editId ? "Card updated" : "Card added"}${autoAssigned ? ` · ${autoAssigned} transactions matched` : ""}`);
});

$("#accountForm").addEventListener("submit", event => {
  event.preventDefault();
  const oldGroup = $("#accountGroup").value;
  const newGroup = $("#accountName").value.trim();
  const statementDay = Number($("#accountStatementDay").value);
  const dueDay = Number($("#accountDueDay").value);
  const limit = Number($("#accountLimit").value);
  const linkedCards = state.cards.filter(card => card.limitGroup === oldGroup);
  linkedCards.forEach(card => {
    card.limitGroup = newGroup;
    card.statementDay = statementDay;
    card.dueDay = dueDay;
    card.limit = limit;
  });
  const autoAssigned = linkedCards.reduce((total, card) => total + repairStatementAssignments(card.id), 0);
  closeModals();
  render();
  showToast(`Account updated${autoAssigned ? ` · ${autoAssigned} transactions matched` : ""}`);
});

$("#deleteCardButton").addEventListener("click", () => {
  const cardId = $("#cardEditId").value;
  const isUsed = state.transactions.some(tx => tx.cardId === cardId) || state.installments.some(plan => plan.cardId === cardId);
  if (isUsed) return showToast("Move linked transactions and plans before deleting this card");
  state.cards = state.cards.filter(card => card.id !== cardId);
  closeModals();
  render();
  showToast("Card deleted");
});

$("#installmentForm").addEventListener("submit", event => {
  event.preventDefault();
  recalculateInstallment(installmentCalcSource);
  const editId = $("#installmentEditId").value;
  const plan = {
    id: editId || crypto.randomUUID(),
    name: $("#installmentName").value.trim(),
    cardId: $("#installmentCard").value,
    firstPaymentDate: $("#installmentStart").value,
    months: Number($("#installmentTerm").value),
    totalAmount: Number($("#installmentTotal").value),
    monthlyAmount: Number($("#installmentMonthly").value),
    partnerSharePct: Number($("#installmentSplit").value) || 0
  };
  if (!plan.totalAmount || !plan.monthlyAmount) return showToast("Enter a total or monthly installment amount");
  if (editId) state.installments = state.installments.map(item => item.id === editId ? plan : item);
  else state.installments.push(plan);
  closeModals();
  render();
  showToast(editId ? "Installment updated" : "Installment added");
});

$("#deleteInstallmentButton").addEventListener("click", () => {
  state.installments = state.installments.filter(plan => plan.id !== $("#installmentEditId").value);
  closeModals();
  render();
  showToast("Installment deleted");
});

$("#paymentForm").addEventListener("submit", event => {
  event.preventDefault();
  state.payments.push({ id: crypto.randomUUID(), date: $("#paymentDate").value, amount: Number($("#paymentAmount").value) });
  closeModals();
  render();
  showToast("Payment recorded");
});

$("#splitMineAmount").addEventListener("input", () => updateSplitFrom("mine"));
$("#splitPartnerAmount").addEventListener("input", () => updateSplitFrom("partner"));
$("#splitForm").addEventListener("submit", event => {
  event.preventDefault();
  const total = Number($("#splitMineAmount").dataset.total);
  const mineAmount = Number($("#splitMineAmount").value);
  const partnerAmount = Number($("#splitPartnerAmount").value);
  if (Math.abs(mineAmount + partnerAmount - total) > 0.01) return showToast("Mine and GF amounts must equal the transaction total");
  const installmentId = $("#splitInstallmentId").value;
  const target = installmentId
    ? state.installments.find(plan => plan.id === installmentId)
    : state.transactions.find(tx => tx.id === $("#splitTransactionId").value);
  if (!target) return showToast("Transaction could not be found");
  delete target.groupSplit;
  target.partnerSharePct = total ? partnerAmount / total * 100 : 0;
  closeModals();
  render();
  showToast("Custom split saved");
});

$$("[data-group-method]").forEach(button => button.addEventListener("click", () => {
  groupSplitMethod = button.dataset.groupMethod;
  $$("[data-group-method]").forEach(item => item.classList.toggle("active", item === button));
  if (groupSplitMethod === "equal") applyEqualGroupSplit();
  renderParticipantRows();
}));

$("#addFriendRowButton").addEventListener("click", () => addFriendToDraft());

$("#groupSplitForm").addEventListener("submit", event => {
  event.preventDefault();
  const tx = state.transactions.find(item => item.id === $("#groupTransactionId").value);
  if (!tx) return showToast("Transaction could not be found");
  const allocated = groupSplitDraft.reduce((sum, person) => sum + Number(person.amount || 0), 0);
  if (Math.abs(allocated - tx.amount) > 0.01) return showToast("Participant amounts must equal the transaction total");
  if (groupSplitDraft.some(person => !person.name.trim())) return showToast("Add a name for every friend");
  tx.groupSplit = groupSplitDraft.map(person => ({ ...person, name: person.name.trim(), amount: Number(person.amount), paid: Math.min(Number(person.paid) || 0, Number(person.amount)) }));
  tx.partnerSharePct = tx.amount ? transactionPartnerAmount(tx) / tx.amount * 100 : 0;
  tx.groupSplit.filter(person => person.type === "friend").forEach(person => {
    if (!state.friends.some(friend => friend.name.toLowerCase() === person.name.toLowerCase())) state.friends.push({ id: person.id, name: person.name });
  });
  closeModals();
  render();
  showToast("Group split saved");
});

$("#friendPaymentForm").addEventListener("submit", event => {
  event.preventDefault();
  const tx = state.transactions.find(item => item.id === $("#friendPaymentTransactionId").value);
  const person = tx?.groupSplit?.find(item => item.id === $("#friendPaymentParticipantId").value);
  if (!person) return showToast("Friend balance could not be found");
  person.paid = Math.min(person.amount, (Number(person.paid) || 0) + Number($("#friendPaymentAmount").value));
  closeModals();
  render();
  showToast("Friend payment recorded");
});

$("#settingsForm").addEventListener("submit", event => {
  event.preventDefault();
  state.settings = { yourName: $("#yourNameInput").value.trim(), partnerName: $("#partnerNameInput").value.trim(), currency: $("#currencyInput").value };
  closeModals();
  render();
  showToast("Settings saved");
});

$("#resetDataButton").addEventListener("click", () => {
  if (!confirm("Reset all transactions, payments, and settings stored in this browser?")) return;
  state = structuredClone(defaultState);
  render();
  closeModals();
  showToast("Local data reset");
});

$("#copySummaryButton").addEventListener("click", copyPartnerInvoiceImage);
$("#openBreakdownButton").addEventListener("click", showPartnerBreakdown);
$("#saveBreakdownPdfButton").addEventListener("click", printPartnerBreakdown);
$("#printBreakdownButton").addEventListener("click", printPartnerBreakdown);
$("#breakdownBackButton").addEventListener("click", () => showView("dashboard"));

$("#searchInput").addEventListener("input", renderLedger);
$$(".filter-chip").forEach(chip => chip.addEventListener("click", () => {
  activeFilter = chip.dataset.filter;
  $$(".filter-chip").forEach(item => item.classList.toggle("active", item === chip));
  renderLedger();
}));
$(".tip-close").addEventListener("click", () => { state.dismissedTip = true; render(); });

$("#txShare").addEventListener("change", () => {
  $("#customShareField").hidden = $("#txShare").value !== "custom";
  if (!$("#customShareField").hidden) $("#txCustomShare").focus();
});
$("#txCard").addEventListener("change", () => {
  const card = cardById($("#txCard").value);
  if (card) $("#txShare").value = String(card.defaultSplit);
});
$("#installmentCard").addEventListener("change", () => {
  const card = cardById($("#installmentCard").value);
  if (card) $("#installmentSplit").value = card.defaultSplit;
});
$("#installmentTotal").addEventListener("input", () => recalculateInstallment("total"));
$("#installmentMonthly").addEventListener("input", () => recalculateInstallment("monthly"));
$("#installmentTerm").addEventListener("input", () => recalculateInstallment());

const today = new Date();
$("#paymentDate").value = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
render();

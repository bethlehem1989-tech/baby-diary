
export function expenseCents(entry) {
  return entry.type === 'expense' && Number.isSafeInteger(entry.amountCents) && entry.amountCents < 0
    ? -entry.amountCents : 0;
}

export function walletAnalytics(entries, currentMonth, categories) {
  const monthIndex = month => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
  const monthKey = index => `${String(Math.floor(index / 12)).padStart(4, '0')}-${String(index % 12 + 1).padStart(2, '0')}`;
  const end = monthIndex(currentMonth);
  let start = end - 11;
  const totals = new Map();
  for (const entry of entries) {
    const cents = expenseCents(entry);
    const month = String(entry.dateKey || '').slice(0, 7);
    if (!cents || !/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month > currentMonth) continue;
    start = Math.min(start, monthIndex(month));
    const category = categories.includes(entry.category) ? entry.category : '其他';
    if (!totals.has(month)) totals.set(month, { totalCents: 0, categories: {} });
    const row = totals.get(month);
    row.totalCents += cents;
    row.categories[category] = (row.categories[category] || 0) + cents;
  }
  const months = [];
  for (let i = start; i <= end; i++) {
    const month = monthKey(i);
    months.push({ month, ...(totals.get(month) || { totalCents: 0, categories: {} }) });
  }
  return { currentMonth, basis: 'gross-expense', categories, months };
}

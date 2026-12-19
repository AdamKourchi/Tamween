const numFmt = new Intl.NumberFormat('en-US', {
  maximumFractionDigits: 2,
});

const pad = (n) => String(n).padStart(2, '0');

export function fmtQty(value) {
  const n = Number(value) || 0;
  return numFmt.format(n);
}

export function fmtPlainNum(value) {
  const n = Number(value) || 0;
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

export function fmtDate(input) {
  if (!input) return '—';
  const str = String(input).trim();
  const dateOnlyMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (dateOnlyMatch) {
    return `${dateOnlyMatch[3]}/${dateOnlyMatch[2]}/${dateOnlyMatch[1]}`;
  }
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '—';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
}

export function fmtDateTime(input) {
  if (!input) return '—';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '—';
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function monthKey(dateInput) {
  const d = new Date(dateInput);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function toLocalDatetimeInput(date = new Date()) {
  const d = new Date(date);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function toDateInput(date = new Date()) {
  const d = new Date(date);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function roleLabel(role) {
  return role === 'admin' ? 'مدير' : 'مساعد';
}

export function txTypeLabel(tx) {
  if (tx.type === 'in') return 'وارد';
  if (tx.type === 'out') return 'صادر';
  return tx.direction === 1 ? 'تسوية (+)' : 'تسوية (-)';
}

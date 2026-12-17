const numFmt = new Intl.NumberFormat('ar-EG', {
  maximumFractionDigits: 2,
});

const dateFmt = new Intl.DateTimeFormat('ar-EG', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const dateTimeFmt = new Intl.DateTimeFormat('ar-EG', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

export function fmtQty(value) {
  const n = Number(value) || 0;
  return numFmt.format(n);
}

export function fmtPlainNum(value) {
  const n = Number(value) || 0;
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

export function fmtDate(iso) {
  if (!iso) return '—';
  return dateFmt.format(new Date(iso));
}

export function fmtDateTime(iso) {
  if (!iso) return '—';
  return dateTimeFmt.format(new Date(iso));
}

export function monthKey(dateInput) {
  const d = new Date(dateInput);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function toLocalDatetimeInput(date = new Date()) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function toDateInput(date = new Date()) {
  const d = new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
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

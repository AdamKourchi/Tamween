import './styles/main.css';

import { api, isSupabaseConfigured } from './lib/api.js';
import { supabase } from './lib/supabase.js';
import { el, clear, installDialogClosedByFallback, confirmAction } from './lib/dom.js';
import {
  fmtQty,
  fmtDate,
  fmtDateTime,
  monthKey,
  toLocalDatetimeInput,
  toDateInput,
  roleLabel,
  txTypeLabel,
} from './lib/format.js';
import { showToast } from './lib/toast.js';
import { initPWA } from './lib/pwa.js';
import { initFormEnhancements, validateForm, resetFormValidation } from './lib/validation.js';
import {
  exportReportPDF,
  exportReportCSV,
  exportReportWord,
  exportReportPNG,
  downloadJson,
} from './lib/export.js';

const PAGE_TITLES = {
  home: 'لوحة التحكم',
  items: 'إدارة المواد',
  in: 'تسجيل الوارد',
  out: 'تسجيل الصادر',
  reports: 'التقارير',
  admin: 'الإعدادات والإدارة',
};

const state = {
  profile: null,
  currentPage: 'home',
  items: [],
  transactions: [],
  users: [],
  itemsStatusFilter: 'all',
  currentReport: null,
  isBusy: false,
};

const isAdmin = () => state.profile?.role === 'admin';
const findItem = (id) => state.items.find((i) => i.id === id);

/* ==========================================================================
   Boot & Authentication Flow
   ========================================================================== */

async function bootstrap() {
  initPWA();
  initFormEnhancements();
  installDialogClosedByFallback();
  bindEvents();

  if (!isSupabaseConfigured) {
    document.getElementById('setup-notice').classList.remove('hidden');
    document.getElementById('demo-login-box').classList.remove('hidden');
  }

  // Listen for Supabase password recovery / auth changes
  if (supabase) {
    supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        showToast('أدخل كلمة المرور الجديدة في صفحة الإعدادات.', 'info', 6000);
        if (state.profile) navigate('admin');
      }
      if (event === 'SIGNED_OUT' && state.profile) {
        enterAuthScreen();
      }
    });
  }

  try {
    const profile = await api.getSessionAndProfile();
    if (profile) {
      await enterApp(profile);
    } else {
      enterAuthScreen();
    }
  } catch (err) {
    enterAuthScreen(err.message);
  } finally {
    document.getElementById('boot-loader').classList.add('hidden');
  }
}

function enterAuthScreen(errorMessage = '') {
  state.profile = null;
  state.items = [];
  state.transactions = [];
  state.currentReport = null;

  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('auth-view').classList.remove('hidden');
  document.title = 'تسجيل الدخول | إدارة التموين الغذائي';

  const errBox = document.getElementById('auth-error');
  if (errorMessage) {
    errBox.textContent = errorMessage;
    errBox.classList.remove('hidden');
  } else {
    errBox.classList.add('hidden');
  }
}

async function enterApp(profile) {
  state.profile = profile;
  document.getElementById('auth-view').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');

  applyRoleVisibility();
  updateUserChrome();
  initReportDates('this-month');
  await refreshAllData({ silent: true });
  navigate('home');
}

function applyRoleVisibility() {
  const admin = isAdmin();
  document.querySelectorAll('.admin-only').forEach((node) => {
    node.classList.toggle('hidden', !admin);
  });
  document.getElementById('demo-pill').classList.toggle('hidden', !api.isDemo);
  document.getElementById('sidebar-mode-badge').textContent = api.isDemo
    ? 'معاينة محلية'
    : 'إدارة المخزون';
}

function updateUserChrome() {
  if (!state.profile) return;
  const name = state.profile.full_name || 'مستخدم';
  const role = roleLabel(state.profile.role);

  document.getElementById('topbar-user-pill').textContent = `${isAdmin() ? '👤' : '👷'} ${name} (${role})`;
  document.getElementById('sidebar-user-name').textContent = name;
  document.getElementById('sidebar-user-role').textContent = role;
  document.getElementById('sidebar-avatar').textContent = name.trim().charAt(0) || 'م';
  document.getElementById('profile-fullname').value = name;
}

/* ==========================================================================
   Navigation
   ========================================================================== */

function navigate(page, preselect = null) {
  if (page === 'in' && !isAdmin()) {
    showToast('تسجيل الوارد متاح للمدير فقط.', 'error');
    page = 'home';
  }
  state.currentPage = page;

  document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'));
  const targetView = document.getElementById(`view-${page}`);
  if (targetView) targetView.classList.remove('hidden');

  document.querySelectorAll('[data-nav]').forEach((btn) => {
    const active = btn.dataset.nav === page;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  const title = PAGE_TITLES[page] || 'إدارة التموين الغذائي';
  const heading = document.getElementById('page-heading');
  heading.textContent = title;
  document.title = `${title} | إدارة التموين الغذائي`;

  if (page === 'home') renderHome();
  if (page === 'items') renderItems();
  if (page === 'in') {
    renderTxHistory('in-history-list', 'in', document.getElementById('in-history-search').value);
    if (preselect?.itemId || preselect?.openModal) {
      openInDialog(preselect.itemId || null);
    }
  }
  if (page === 'out') {
    renderTxHistory('out-history-list', 'out', document.getElementById('out-history-search').value);
    if (preselect?.itemId || preselect?.openModal) {
      openOutDialog(preselect.itemId || null);
    }
  }
  if (page === 'reports') {
    populateCategorySelects();
  }
  if (page === 'admin' && isAdmin()) {
    loadUsers();
  }
}

/* ==========================================================================
   Data Sync
   ========================================================================== */

async function refreshAllData({ silent = false } = {}) {
  const refreshBtn = document.getElementById('refresh-btn');
  refreshBtn.disabled = true;
  try {
    const { items, transactions } = await api.fetchDashboardData();
    state.items = items;
    state.transactions = transactions;

    populateCategorySelects();
    populatePartyDatalists();
    renderCurrentView();
    if (!silent) showToast('تم تحديث البيانات بنجاح.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    refreshBtn.disabled = false;
  }
}

function renderCurrentView() {
  renderHome();
  if (state.currentPage === 'items') renderItems();
  if (state.currentPage === 'in') {
    populateItemSelect('in-item');
    updateInPreview();
    renderTxHistory('in-history-list', 'in', document.getElementById('in-history-search').value);
  }
  if (state.currentPage === 'out') {
    populateItemSelect('out-item');
    updateOutPreview();
    renderTxHistory('out-history-list', 'out', document.getElementById('out-history-search').value);
  }
}

/* ==========================================================================
   Dashboard View
   ========================================================================== */

function renderHome() {
  const totalItems = state.items.length;
  const lowItems = state.items.filter((i) => i.current_stock <= i.min_stock);
  const outOfStock = state.items.filter((i) => i.current_stock <= 0);
  const availableCount = totalItems - outOfStock.length;

  const thisMonth = monthKey(new Date());
  const monthTxs = state.transactions.filter((t) => monthKey(t.occurred_at) === thisMonth);
  const inTxs = monthTxs.filter((t) => t.type === 'in');
  const outTxs = monthTxs.filter((t) => t.type === 'out');
  const inSum = inTxs.reduce((s, t) => s + t.qty, 0);
  const outSum = outTxs.reduce((s, t) => s + t.qty, 0);

  document.getElementById('kpi-items').textContent = fmtQty(totalItems);
  document.getElementById('kpi-items-sub').textContent = `${fmtQty(availableCount)} مادة متوفرة حالياً`;

  document.getElementById('kpi-low').textContent = fmtQty(lowItems.length);
  document.getElementById('kpi-low-card').classList.toggle('is-warn', lowItems.length > 0);
  document.getElementById('kpi-low-sub').textContent = lowItems.length > 0
    ? `${fmtQty(outOfStock.length)} نافد • ${fmtQty(lowItems.length - outOfStock.length)} منخفض`
    : 'كل المواد بمستوى آمن';

  document.getElementById('kpi-in').textContent = fmtQty(inSum);
  document.getElementById('kpi-in-count').textContent = `${fmtQty(inTxs.length)} حركة وارد`;

  document.getElementById('kpi-out').textContent = fmtQty(outSum);
  document.getElementById('kpi-out-count').textContent = `${fmtQty(outTxs.length)} حركة صادر`;

  // Low stock list
  const lowHost = document.getElementById('home-low-list');
  clear(lowHost);
  if (!lowItems.length) {
    lowHost.appendChild(
      el('div', { class: 'empty-state' },
        el('div', { class: 'empty-ico', 'aria-hidden': 'true' }, '✅'),
        el('p', {}, 'ممتاز! لا توجد مواد منخفضة أو نافدة حالياً.')
      )
    );
  } else {
    const sortedLow = [...lowItems].sort((a, b) => a.current_stock - b.current_stock);
    for (const item of sortedLow.slice(0, 8)) {
      const isOut = item.current_stock <= 0;
      const actions = [];
      if (isAdmin()) {
        actions.push(
          el('button', {
            type: 'button',
            class: 'btn btn-soft btn-sm',
            'aria-label': `تزويد سريع لمادة ${item.name}`,
            onClick: () => navigate('in', { itemId: item.id }),
          }, 'تزويد +')
        );
      }
      lowHost.appendChild(
        el('div', { class: 'row-card' },
          el('div', { class: 'row-main' },
            el('div', { class: 'row-title' },
              item.name,
              el('span', { class: `pill ${isOut ? 'pill-out' : 'pill-warn'}` }, isOut ? 'نافد' : 'منخفض')
            ),
            el('div', { class: 'row-meta' }, `${item.category} • الحد الأدنى: ${fmtQty(item.min_stock)} ${item.unit}`)
          ),
          el('div', { class: 'row-end' },
            el('span', { class: 'qty-badge low' }, `${fmtQty(item.current_stock)} ${item.unit}`),
            ...actions
          )
        )
      );
    }
  }

  // Recent activity
  const recentHost = document.getElementById('home-recent-list');
  clear(recentHost);
  const recent = state.transactions.slice(0, 7);
  if (!recent.length) {
    recentHost.appendChild(
      el('div', { class: 'empty-state' },
        el('div', { class: 'empty-ico', 'aria-hidden': 'true' }, '📋'),
        el('p', {}, 'لا توجد حركات مسجلة بعد.')
      )
    );
  } else {
    for (const tx of recent) {
      recentHost.appendChild(buildTxRow(tx, { showReverse: false }));
    }
  }
}

/* ==========================================================================
   Items Catalog View
   ========================================================================== */

function populateCategorySelects() {
  const categories = [...new Set(state.items.map((i) => i.category).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'ar')
  );

  for (const id of ['items-category-filter', 'rep-category']) {
    const sel = document.getElementById(id);
    if (!sel) continue;
    const prev = sel.value;
    clear(sel);
    sel.appendChild(el('option', { value: '' }, 'كل الفئات'));
    for (const c of categories) {
      sel.appendChild(el('option', { value: c }, c));
    }
    if (categories.includes(prev)) sel.value = prev;
  }
}

function renderItems() {
  const host = document.getElementById('items-list');
  const seedBox = document.getElementById('items-empty-seed');
  clear(host);

  if (state.items.length === 0) {
    seedBox.classList.remove('hidden');
    return;
  }
  seedBox.classList.add('hidden');

  const q = (document.getElementById('items-search').value || '').trim().toLowerCase();
  const cat = document.getElementById('items-category-filter').value;
  const status = state.itemsStatusFilter;

  const filtered = state.items.filter((i) => {
    if (cat && i.category !== cat) return false;
    if (status === 'out' && i.current_stock > 0) return false;
    if (status === 'low' && !(i.current_stock > 0 && i.current_stock <= i.min_stock)) return false;
    if (status === 'ok' && i.current_stock <= i.min_stock) return false;
    if (q) {
      const hay = `${i.name} ${i.category} ${i.notes || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (!filtered.length) {
    host.appendChild(
      el('div', { class: 'card span-2' },
        el('div', { class: 'empty-state' },
          el('div', { class: 'empty-ico', 'aria-hidden': 'true' }, '🔎'),
          el('p', {}, 'لا توجد مواد مطابقة لمعايير البحث أو التصفية.')
        )
      )
    );
    return;
  }

  for (const item of filtered) {
    const isOut = item.current_stock <= 0;
    const isLow = !isOut && item.current_stock <= item.min_stock;
    const ratio = item.min_stock > 0
      ? Math.min(100, Math.round((item.current_stock / (item.min_stock * 2)) * 100))
      : (item.current_stock > 0 ? 100 : 0);

    const statusBadge = isOut
      ? el('span', { class: 'pill pill-out' }, 'نافد')
      : isLow
        ? el('span', { class: 'pill pill-warn' }, 'منخفض')
        : el('span', { class: 'pill pill-in' }, 'متوفر');

    const actionButtons = [
      el('button', {
        type: 'button',
        class: 'btn btn-outline btn-sm',
        'aria-label': `سجل حركة ${item.name}`,
        onClick: () => openLedgerDialog(item),
      }, '📜 السجل'),
      el('button', {
        type: 'button',
        class: 'btn btn-soft btn-sm',
        'aria-label': `صرف من ${item.name}`,
        onClick: () => navigate('out', { itemId: item.id }),
      }, '📤 صرف'),
    ];

    if (isAdmin()) {
      actionButtons.unshift(
        el('button', {
          type: 'button',
          class: 'btn btn-soft btn-sm',
          'aria-label': `تزويد ${item.name}`,
          onClick: () => navigate('in', { itemId: item.id }),
        }, '📥 وارد')
      );
      actionButtons.push(
        el('button', {
          type: 'button',
          class: 'btn btn-outline btn-sm',
          'aria-label': `تعديل ${item.name}`,
          onClick: () => openItemDialog(item),
        }, '✏️ تعديل')
      );
    }

    host.appendChild(
      el('article', { class: 'catalog-card' },
        el('div', { class: 'catalog-top' },
          el('div', { class: 'row-main' },
            el('div', { class: 'row-title' }, item.name, statusBadge),
            el('div', { class: 'row-meta' }, `${item.category} • الحد الأدنى: ${fmtQty(item.min_stock)} ${item.unit}`),
            item.notes ? el('div', { class: 'row-meta' }, `📝 ${item.notes}`) : null
          ),
          el('div', { class: `catalog-qty ${isOut || isLow ? 'low' : ''}` }, `${fmtQty(item.current_stock)} ${item.unit}`)
        ),
        el('progress', {
          class: `stock-meter ${isOut ? 'low' : isLow ? 'warn' : ''}`,
          max: '100',
          value: String(Math.max(isOut ? 0 : 6, ratio)),
          'aria-hidden': 'true',
        }),
        el('div', { class: 'catalog-actions' }, ...actionButtons)
      )
    );
  }
}

function openItemDialog(item = null) {
  if (!isAdmin()) return;
  const dialog = document.getElementById('item-dialog');
  const form = document.getElementById('item-form');
  resetFormValidation(form);

  document.getElementById('item-dialog-title').textContent = item ? '✏️ تعديل بيانات المادة' : '➕ إضافة مادة جديدة';
  document.getElementById('item-id').value = item?.id || '';
  document.getElementById('item-name').value = item?.name || '';
  document.getElementById('item-category').value = item?.category || 'حبوب وبقوليات';
  document.getElementById('item-unit').value = item?.unit || 'كغ';
  document.getElementById('item-min').value = item?.min_stock ?? 10;
  document.getElementById('item-notes').value = item?.notes || '';
  document.getElementById('item-delete-btn').classList.toggle('hidden', !item);

  dialog.showModal();
}

async function openLedgerDialog(item) {
  const dialog = document.getElementById('ledger-dialog');
  document.getElementById('ledger-dialog-title').textContent = `📜 سجل حركة: ${item.name}`;

  const summary = document.getElementById('ledger-summary');
  clear(summary);
  summary.append(
    el('span', {}, `الفئة: ${item.category} • الحد الأدنى: ${fmtQty(item.min_stock)} ${item.unit}`),
    el('strong', {}, `الرصيد الحالي: ${fmtQty(item.current_stock)} ${item.unit}`)
  );

  const listHost = document.getElementById('ledger-list');
  clear(listHost);
  listHost.appendChild(el('p', { class: 'muted-sm' }, 'جارٍ تحميل السجل...'));
  dialog.showModal();

  try {
    const txs = await api.fetchItemLedger(item.id);
    clear(listHost);
    if (!txs.length) {
      listHost.appendChild(el('div', { class: 'empty-state' }, el('p', {}, 'لا توجد حركات مسجلة لهذه المادة.')));
      return;
    }
    for (const tx of txs) {
      listHost.appendChild(buildTxRow(tx, { showReverse: isAdmin(), onReversed: () => openLedgerDialog(findItem(item.id) || item) }));
    }
  } catch (err) {
    clear(listHost);
    listHost.appendChild(el('div', { class: 'banner banner-danger' }, err.message));
  }
}

/* ==========================================================================
   Incoming / Outgoing Views
   ========================================================================== */

function populateItemSelect(selectId, preselectId = null) {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  const keep = preselectId || sel.value;
  clear(sel);
  sel.appendChild(el('option', { value: '' }, '-- اختر المادة --'));
  for (const item of state.items) {
    sel.appendChild(
      el('option', { value: item.id }, `${item.name} — المتوفر: ${fmtQty(item.current_stock)} ${item.unit}`)
    );
  }
  if (keep && state.items.some((i) => i.id === keep)) {
    sel.value = keep;
  }
}

function populatePartyDatalists() {
  const suppliers = [...new Set(state.transactions.filter((t) => t.type === 'in' && t.party).map((t) => t.party))];
  const dests = [...new Set(state.transactions.filter((t) => t.type === 'out' && t.party).map((t) => t.party))];

  const fill = (id, list) => {
    const dl = document.getElementById(id);
    if (!dl) return;
    clear(dl);
    for (const val of list.slice(0, 30)) dl.appendChild(el('option', { value: val }));
  };
  fill('suppliers-datalist', suppliers);
  fill('destinations-datalist', dests);
}

function openInDialog(preselectItemId = null) {
  if (!isAdmin()) return;
  const dialog = document.getElementById('in-dialog');
  const form = document.getElementById('in-form');
  form.reset();
  resetFormValidation(form);
  populateItemSelect('in-item', preselectItemId);
  document.getElementById('in-date').value = toLocalDatetimeInput();
  updateInPreview();
  dialog.showModal();
}

function openOutDialog(preselectItemId = null) {
  const dialog = document.getElementById('out-dialog');
  const form = document.getElementById('out-form');
  form.reset();
  resetFormValidation(form);
  populateItemSelect('out-item', preselectItemId);
  document.getElementById('out-date').value = toLocalDatetimeInput();
  updateOutPreview();
  dialog.showModal();
}

function updateInPreview() {
  const item = findItem(document.getElementById('in-item').value);
  document.getElementById('in-unit-preview').value = item
    ? `${fmtQty(item.current_stock)} ${item.unit}`
    : '—';
}

function updateOutPreview() {
  const item = findItem(document.getElementById('out-item').value);
  const availEl = document.getElementById('out-avail-preview');
  const qtyInput = document.getElementById('out-qty');
  const hint = document.getElementById('out-after-hint');

  if (!item) {
    availEl.value = '—';
    qtyInput.removeAttribute('max');
    hint.classList.add('hidden');
    return;
  }

  availEl.value = `${fmtQty(item.current_stock)} ${item.unit}`;
  qtyInput.max = String(item.current_stock);

  const qty = Number(qtyInput.value);
  if (!qty || qty <= 0) {
    hint.classList.add('hidden');
    return;
  }

  const remaining = item.current_stock - qty;
  hint.classList.remove('hidden', 'is-danger', 'is-warn');
  if (remaining < 0) {
    hint.classList.add('is-danger');
    hint.textContent = `⚠️ الكمية المطلوبة تتجاوز الرصيد المتوفر بمقدار ${fmtQty(Math.abs(remaining))} ${item.unit}.`;
  } else if (remaining <= item.min_stock) {
    hint.classList.add('is-warn');
    hint.textContent = `تنبيه: سيتبقى بعد الصرف ${fmtQty(remaining)} ${item.unit} (عند أو أقل من الحد الأدنى).`;
  } else {
    hint.textContent = `الرصيد المتوقع بعد الصرف: ${fmtQty(remaining)} ${item.unit}.`;
  }
}

function buildTxRow(tx, { showReverse = false, onReversed = null } = {}) {
  const item = findItem(tx.item_id);
  const unit = item?.unit || '';
  const sign = tx.direction === 1 ? '+' : '-';
  const pillClass = tx.type === 'in' ? 'pill-in' : tx.type === 'out' ? 'pill-out' : 'pill-neutral';
  const alreadyReversed = state.transactions.some((other) => other.reversed_tx_id === tx.id);

  const metaParts = [fmtDateTime(tx.occurred_at)];
  if (tx.created_by_name) metaParts.push(tx.created_by_name);
  if (tx.party) metaParts.push(`${tx.type === 'in' ? 'من' : 'إلى'}: ${tx.party}`);
  if (tx.reference_no) metaParts.push(`سند: ${tx.reference_no}`);
  if (tx.note) metaParts.push(tx.note);

  const endChildren = [
    el('span', { class: `qty-badge ${tx.direction === 1 ? 'in' : 'out'}` }, `${sign}${fmtQty(tx.qty)} ${unit}`),
  ];

  if (showReverse && isAdmin() && tx.type !== 'adjust' && !alreadyReversed) {
    endChildren.push(
      el('button', {
        type: 'button',
        class: 'btn btn-outline btn-sm',
        'aria-label': `عكس حركة ${item?.name || ''}`,
        onClick: async () => {
          const ok = await confirmAction({
            title: 'عكس الحركة المسجلة',
            message: `سيتم تسجيل حركة تسوية عكسية بمقدار ${fmtQty(tx.qty)} ${unit} للحفاظ على سجل تدقيق سليم. هل تريد المتابعة؟`,
            confirmLabel: 'عكس الحركة',
            danger: true,
          });
          if (!ok) return;
          try {
            await api.reverseTransaction(tx.id, 'تصحيح إدخال من المدير');
            showToast('تم عكس الحركة وتسوية الرصيد بنجاح.', 'success');
            await refreshAllData({ silent: true });
            if (onReversed) onReversed();
          } catch (err) {
            showToast(err.message, 'error');
          }
        },
      }, '↩️ عكس')
    );
  }

  return el('div', { class: 'row-card' },
    el('div', { class: 'row-main' },
      el('div', { class: 'row-title' },
        item ? item.name : '(مادة محذوفة)',
        el('span', { class: `pill ${pillClass}` }, txTypeLabel(tx)),
        alreadyReversed ? el('span', { class: 'pill pill-neutral' }, 'تم عكسها') : null
      ),
      el('div', { class: 'row-meta' }, metaParts.join(' • '))
    ),
    el('div', { class: 'row-end' }, ...endChildren)
  );
}

function renderTxHistory(hostId, type, searchQuery = '') {
  const host = document.getElementById(hostId);
  clear(host);
  const q = (searchQuery || '').trim().toLowerCase();

  const list = state.transactions.filter((t) => {
    if (t.type !== type) return false;
    if (!q) return true;
    const itemName = findItem(t.item_id)?.name || '';
    const hay = `${itemName} ${t.party} ${t.reference_no} ${t.note} ${t.created_by_name}`.toLowerCase();
    return hay.includes(q);
  });

  if (!list.length) {
    host.appendChild(
      el('div', { class: 'empty-state' },
        el('div', { class: 'empty-ico', 'aria-hidden': 'true' }, '📜'),
        el('p', {}, q ? 'لا توجد حركات مطابقة للبحث.' : 'لا توجد حركات مسجلة بعد.')
      )
    );
    return;
  }

  for (const tx of list.slice(0, 60)) {
    host.appendChild(buildTxRow(tx, { showReverse: isAdmin() }));
  }
}

/* ==========================================================================
   Reports View
   ========================================================================== */

function initReportDates(preset) {
  const now = new Date();
  let from;
  let to = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (preset === 'this-month') {
    from = new Date(now.getFullYear(), now.getMonth(), 1);
  } else if (preset === 'last-month') {
    from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    to = new Date(now.getFullYear(), now.getMonth(), 0);
  } else if (preset === 'last-3-months') {
    from = new Date(now.getFullYear(), now.getMonth() - 2, 1);
  } else {
    from = new Date(now.getFullYear(), 0, 1);
  }

  document.getElementById('rep-from').value = toDateInput(from);
  document.getElementById('rep-to').value = toDateInput(to);

  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.preset === preset);
  });
}

async function generateReport() {
  const fromDate = document.getElementById('rep-from').value;
  const toDate = document.getElementById('rep-to').value;
  const category = document.getElementById('rep-category').value;

  if (!fromDate || !toDate || fromDate > toDate) {
    showToast('تأكد من أن تاريخ البداية قبل أو يساوي تاريخ النهاية.', 'error');
    return;
  }

  const fromIso = new Date(`${fromDate}T00:00:00`).toISOString();
  const toIso = new Date(`${toDate}T23:59:59.999`).toISOString();

  const btn = document.getElementById('rep-generate-btn');
  btn.disabled = true;
  try {
    const rows = await api.fetchPeriodReport(fromIso, toIso, category);
    const totalIn = rows.reduce((s, r) => s + r.total_in, 0);
    const totalOut = rows.reduce((s, r) => s + r.total_out, 0);

    state.currentReport = {
      fromDate,
      toDate,
      category,
      rows,
      totalIn,
      totalOut,
      generatedAt: new Date().toISOString(),
    };
    renderReportOutput(state.currentReport);
    showToast('تم توليد التقرير بنجاح.', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

function renderReportOutput(report) {
  const host = document.getElementById('report-output');
  clear(host);

  const captionText = `تقرير حركة التموين من ${fmtDate(report.fromDate)} إلى ${fmtDate(report.toDate)}${
    report.category ? ` — الفئة: ${report.category}` : ''
  }`;

  const tbody = el('tbody');
  if (!report.rows.length) {
    tbody.appendChild(
      el('tr', {},
        el('td', { colspan: '6' }, 'لا توجد حركات أو أرصدة مسجلة في هذه الفترة.')
      )
    );
  } else {
    for (const r of report.rows) {
      tbody.appendChild(
        el('tr', {},
          el('th', { scope: 'row' }, `${r.item_name} (${r.unit})`),
          el('td', {}, r.category),
          el('td', {}, fmtQty(r.open_stock)),
          el('td', { class: 'num-in' }, fmtQty(r.total_in)),
          el('td', { class: 'num-out' }, fmtQty(r.total_out)),
          el('td', {}, el('strong', {}, fmtQty(r.close_stock)))
        )
      );
    }
  }

  const table = el('table', { class: 'report-table' },
    el('caption', { id: 'report-table-caption' }, captionText),
    el('thead', {},
      el('tr', {},
        el('th', { scope: 'col' }, 'المادة'),
        el('th', { scope: 'col' }, 'الفئة'),
        el('th', { scope: 'col' }, 'رصيد أول المدة'),
        el('th', { scope: 'col' }, 'الوارد'),
        el('th', { scope: 'col' }, 'الصادر'),
        el('th', { scope: 'col' }, 'رصيد آخر المدة')
      )
    ),
    tbody,
    el('tfoot', {},
      el('tr', {},
        el('th', { scope: 'row', colspan: '3' }, 'الإجمالي'),
        el('td', { class: 'num-in' }, fmtQty(report.totalIn)),
        el('td', { class: 'num-out' }, fmtQty(report.totalOut)),
        el('td', {}, '—')
      )
    )
  );

  const card = el('section', { class: 'card' },
    el('div', { class: 'report-summary-bar' },
      el('div', { class: 'report-summary-box' },
        el('div', { class: 'muted-sm' }, 'عدد المواد بالتقرير'),
        el('strong', {}, fmtQty(report.rows.length))
      ),
      el('div', { class: 'report-summary-box' },
        el('div', { class: 'muted-sm' }, 'إجمالي الوارد'),
        el('strong', { class: 'num-in' }, fmtQty(report.totalIn))
      ),
      el('div', { class: 'report-summary-box' },
        el('div', { class: 'muted-sm' }, 'إجمالي الصادر'),
        el('strong', { class: 'num-out' }, fmtQty(report.totalOut))
      )
    ),
    el('div', {
      class: 'table-wrapper',
      tabindex: '0',
      role: 'region',
      'aria-labelledby': 'report-table-caption',
    }, table),
    el('p', { class: 'muted-sm' }, `تم التوليد بتاريخ: ${fmtDateTime(report.generatedAt)}`)
  );

  host.appendChild(card);
  card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/* ==========================================================================
   Admin Users View
   ========================================================================== */

async function loadUsers() {
  const host = document.getElementById('users-list');
  clear(host);
  host.appendChild(el('p', { class: 'muted-sm' }, 'جارٍ تحميل المستخدمين...'));

  try {
    state.users = await api.fetchUsers();
    renderUsers();
  } catch (err) {
    clear(host);
    host.appendChild(el('div', { class: 'banner banner-danger' }, err.message));
  }
}

function openUserDialog() {
  if (!isAdmin()) return;
  const dialog = document.getElementById('user-dialog');
  const form = document.getElementById('user-form');
  const errBox = document.getElementById('user-dialog-error');
  form.reset();
  resetFormValidation(form);
  errBox.classList.add('hidden');
  errBox.textContent = '';
  dialog.showModal();
}

function renderUsers() {
  const host = document.getElementById('users-list');
  clear(host);

  if (!state.users.length) {
    host.appendChild(el('p', { class: 'muted-sm' }, 'لا يوجد مستخدمون.'));
    return;
  }

  for (const u of state.users) {
    const isSelf = u.id === state.profile?.id;
    const roleBtn = el('button', {
      type: 'button',
      class: 'btn btn-soft btn-sm',
      disabled: isSelf,
      onClick: async () => {
        const nextRole = u.role === 'admin' ? 'assistant' : 'admin';
        try {
          await api.updateUserProfile(u.id, { role: nextRole });
          showToast(`تم تغيير دور ${u.full_name} إلى ${roleLabel(nextRole)}.`, 'success');
          await loadUsers();
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
    }, u.role === 'admin' ? 'تخفيض لمساعد' : 'ترقية لمدير');

    const activeBtn = el('button', {
      type: 'button',
      class: 'btn btn-outline btn-sm',
      disabled: isSelf,
      onClick: async () => {
        try {
          await api.updateUserProfile(u.id, { is_active: !u.is_active });
          showToast(u.is_active ? 'تم إيقاف الحساب.' : 'تم إعادة تفعيل الحساب.', 'success');
          await loadUsers();
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
    }, u.is_active ? 'إيقاف' : 'تفعيل');

    const deleteBtn = el('button', {
      type: 'button',
      class: 'btn btn-danger btn-sm',
      disabled: isSelf,
      'aria-label': `حذف المستخدم ${u.full_name}`,
      onClick: async () => {
        const ok = await confirmAction({
          title: 'حذف المستخدم نهائياً',
          message: `هل أنت متأكد من حذف حساب "${u.full_name}" (@${u.username || '—'})؟ ستبقى الحركات التاريخية المسجلة باسمه محفوظة.`,
          confirmLabel: 'نعم، حذف المستخدم',
          danger: true,
        });
        if (!ok) return;
        try {
          await api.deleteUser(u.id);
          showToast('تم حذف المستخدم بنجاح.', 'success');
          await loadUsers();
        } catch (err) {
          showToast(err.message, 'error');
        }
      },
    }, 'حذف');

    host.appendChild(
      el('div', { class: 'row-card' },
        el('div', { class: 'row-main' },
          el('div', { class: 'row-title' },
            u.full_name,
            el('span', { class: `pill ${u.role === 'admin' ? 'pill-in' : 'pill-neutral'}` }, roleLabel(u.role)),
            !u.is_active ? el('span', { class: 'pill pill-out' }, 'موقوف') : null,
            isSelf ? el('span', { class: 'pill pill-warn' }, 'أنت') : null
          ),
          el('div', { class: 'row-meta' }, u.username ? `@${u.username}` : '—')
        ),
        el('div', { class: 'row-end' }, roleBtn, activeBtn, deleteBtn)
      )
    );
  }
}

/* ==========================================================================
   Event Wiring
   ========================================================================== */

function bindEvents() {
  // Sign-in form
  document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!validateForm(form)) return;

    const btn = document.getElementById('login-submit');
    const errBox = document.getElementById('auth-error');
    errBox.classList.add('hidden');
    btn.disabled = true;
    btn.textContent = 'جارٍ تسجيل الدخول...';

    try {
      const username = document.getElementById('login-username').value.trim();
      const password = document.getElementById('login-password').value;
      const profile = await api.signIn(username, password);
      form.reset();
      resetFormValidation(form);
      await enterApp(profile);
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.textContent = 'تسجيل الدخول';
    }
  });

  // Local preview demo buttons
  document.getElementById('demo-admin-btn')?.addEventListener('click', async () => {
    if (!api.isDemo) return;
    const profile = await api.signInDemo('admin');
    await enterApp(profile);
  });
  document.getElementById('demo-assistant-btn')?.addEventListener('click', async () => {
    if (!api.isDemo) return;
    const profile = await api.signInDemo('assistant');
    await enterApp(profile);
  });

  // Close buttons on dialogs
  document.querySelectorAll('[data-close-dialog]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.closeDialog)?.close();
    });
  });

  // Navigation buttons
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => navigate(btn.dataset.nav));
  });
  document.querySelectorAll('[data-quick-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.quickNav;
      if (target === 'in' || target === 'out') {
        navigate(target, { openModal: true });
      } else {
        navigate(target);
      }
    });
  });

  // Refresh & Sign out
  document.getElementById('refresh-btn').addEventListener('click', () => refreshAllData());
  document.querySelectorAll('.signout-trigger').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await api.signOut();
        enterAuthScreen();
        showToast('تم تسجيل الخروج بنجاح.', 'info');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });
  });

  // Items search & filters
  document.getElementById('items-search').addEventListener('input', renderItems);
  document.getElementById('items-category-filter').addEventListener('change', renderItems);
  document.querySelectorAll('#items-status-chips .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      state.itemsStatusFilter = chip.dataset.status;
      document.querySelectorAll('#items-status-chips .chip').forEach((c) => {
        const active = c === chip;
        c.classList.toggle('active', active);
        c.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      renderItems();
    });
  });

  // Add / Seed items
  document.getElementById('add-item-btn').addEventListener('click', () => openItemDialog());
  document.getElementById('quick-add-item-btn').addEventListener('click', () => openItemDialog());
  document.getElementById('empty-add-item-btn').addEventListener('click', () => openItemDialog());
  document.getElementById('seed-items-btn').addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    try {
      const n = await api.seedDefaultItems();
      showToast(n > 0 ? `تمت إضافة ${n} مواد غذائية أساسية.` : 'المواد موجودة مسبقاً.', 'success');
      await refreshAllData({ silent: true });
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      e.currentTarget.disabled = false;
    }
  });

  // Item modal form submit & delete
  document.getElementById('item-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!validateForm(form)) return;
    const btn = document.getElementById('item-save-btn');
    btn.disabled = true;

    try {
      await api.saveItem({
        id: document.getElementById('item-id').value || null,
        name: document.getElementById('item-name').value,
        category: document.getElementById('item-category').value,
        unit: document.getElementById('item-unit').value,
        min_stock: document.getElementById('item-min').value,
        notes: document.getElementById('item-notes').value,
      });
      document.getElementById('item-dialog').close();
      showToast('تم حفظ المادة بنجاح.', 'success');
      await refreshAllData({ silent: true });
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('item-delete-btn').addEventListener('click', async () => {
    const id = document.getElementById('item-id').value;
    const item = findItem(id);
    if (!item) return;

    document.getElementById('item-dialog').close();
    const ok = await confirmAction({
      title: 'حذف المادة نهائياً',
      message: `سيتم حذف "${item.name}" وجميع حركاتها المسجلة نهائياً. لا يمكن التراجع عن هذا الإجراء.`,
      confirmLabel: 'نعم، حذف المادة',
      danger: true,
    });
    if (!ok) return;

    try {
      await api.deleteItem(id);
      showToast('تم حذف المادة.', 'success');
      await refreshAllData({ silent: true });
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  // Incoming modal & form
  document.getElementById('open-in-dialog-btn').addEventListener('click', () => openInDialog());
  document.getElementById('in-item').addEventListener('change', updateInPreview);
  document.getElementById('in-history-search').addEventListener('input', (e) => {
    renderTxHistory('in-history-list', 'in', e.target.value);
  });

  document.getElementById('in-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!validateForm(form)) return;

    const btn = document.getElementById('in-submit');
    btn.disabled = true;
    try {
      const dateVal = document.getElementById('in-date').value;
      await api.recordTransaction({
        item_id: document.getElementById('in-item').value,
        type: 'in',
        qty: document.getElementById('in-qty').value,
        party: document.getElementById('in-party').value,
        reference_no: document.getElementById('in-ref').value,
        note: document.getElementById('in-note').value,
        occurred_at: dateVal ? new Date(dateVal).toISOString() : new Date().toISOString(),
      });
      form.reset();
      resetFormValidation(form);
      document.getElementById('in-dialog').close();
      showToast('تم تسجيل الوارد وتحديث الرصيد.', 'success');
      await refreshAllData({ silent: true });
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  // Outgoing modal & form
  document.getElementById('open-out-dialog-btn').addEventListener('click', () => openOutDialog());
  document.getElementById('out-item').addEventListener('change', updateOutPreview);
  document.getElementById('out-qty').addEventListener('input', updateOutPreview);
  document.getElementById('out-history-search').addEventListener('input', (e) => {
    renderTxHistory('out-history-list', 'out', e.target.value);
  });

  document.getElementById('out-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!validateForm(form)) return;

    const btn = document.getElementById('out-submit');
    btn.disabled = true;
    try {
      const dateVal = document.getElementById('out-date').value;
      await api.recordTransaction({
        item_id: document.getElementById('out-item').value,
        type: 'out',
        qty: document.getElementById('out-qty').value,
        party: document.getElementById('out-party').value,
        reference_no: document.getElementById('out-ref').value,
        note: document.getElementById('out-note').value,
        occurred_at: dateVal ? new Date(dateVal).toISOString() : new Date().toISOString(),
      });
      form.reset();
      resetFormValidation(form);
      document.getElementById('out-dialog').close();
      showToast('تم تسجيل الصادر وتحديث الرصيد.', 'success');
      await refreshAllData({ silent: true });
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  // Reports & Exports
  document.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      initReportDates(btn.dataset.preset);
      generateReport();
    });
  });

  document.getElementById('report-form').addEventListener('submit', (e) => {
    e.preventDefault();
    generateReport();
  });

  const requireReport = () => {
    if (!state.currentReport) {
      showToast('يرجى توليد التقرير أولاً قبل التصدير.', 'error');
      return false;
    }
    return true;
  };

  document.getElementById('export-pdf-btn').addEventListener('click', () => {
    if (!requireReport()) return;
    exportReportPDF();
  });
  document.getElementById('export-csv-btn').addEventListener('click', () => {
    if (!requireReport()) return;
    exportReportCSV(state.currentReport);
    showToast('تم تنزيل ملف Excel (CSV).', 'success');
  });
  document.getElementById('export-word-btn').addEventListener('click', () => {
    if (!requireReport()) return;
    exportReportWord(state.currentReport);
    showToast('تم تنزيل ملف Word.', 'success');
  });
  document.getElementById('export-img-btn').addEventListener('click', () => {
    if (!requireReport()) return;
    exportReportPNG(state.currentReport);
    showToast('تم تنزيل التقرير كصورة PNG.', 'success');
  });

  // Profile & Security Settings
  document.getElementById('profile-name-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = document.getElementById('profile-fullname').value.trim();
    if (!val) return;
    try {
      state.profile = await api.updateDisplayName(val);
      updateUserChrome();
      showToast('تم تحديث الاسم بنجاح.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('change-password-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!validateForm(form)) return;
    const btn = document.getElementById('change-pw-btn');
    btn.disabled = true;
    try {
      await api.updatePassword(document.getElementById('new-password').value);
      form.reset();
      resetFormValidation(form);
      showToast('تم تحديث كلمة المرور بنجاح.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById('add-user-btn').addEventListener('click', openUserDialog);
  document.getElementById('reload-users-btn').addEventListener('click', loadUsers);

  document.getElementById('user-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!validateForm(form)) return;

    const btn = document.getElementById('user-save-btn');
    const errBox = document.getElementById('user-dialog-error');
    errBox.classList.add('hidden');
    btn.disabled = true;

    try {
      await api.createUser({
        full_name: document.getElementById('user-fullname').value,
        username: document.getElementById('user-username').value,
        password: document.getElementById('user-password').value,
        role: document.getElementById('user-role').value,
      });
      document.getElementById('user-dialog').close();
      showToast('تم إنشاء حساب المستخدم بنجاح.', 'success');
      await loadUsers();
    } catch (err) {
      errBox.textContent = err.message;
      errBox.classList.remove('hidden');
    } finally {
      btn.disabled = false;
    }
  });

  // Backup Export & Import
  document.getElementById('backup-export-btn').addEventListener('click', async () => {
    try {
      const data = await api.exportBackup();
      downloadJson(data, `نسخة_احتياطية_تموين_${toDateInput()}.json`);
      showToast('تم تصدير النسخة الاحتياطية بنجاح.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  });

  document.getElementById('backup-import-btn').addEventListener('click', () => {
    document.getElementById('backup-file-input').click();
  });

  document.getElementById('backup-file-input').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed.items) ? parsed.items : [];
      if (!list.length) {
        showToast('الملف لا يحتوي على قائمة مواد صالحة.', 'error');
        return;
      }
      const added = await api.importItemsFromBackup(list);
      showToast(added > 0 ? `تم استيراد ${added} مادة جديدة بنجاح.` : 'كل المواد في الملف موجودة مسبقاً.', 'success');
      await refreshAllData({ silent: true });
    } catch (err) {
      showToast(`تعذر قراءة الملف: ${err.message}`, 'error');
    }
  });
}

bootstrap();

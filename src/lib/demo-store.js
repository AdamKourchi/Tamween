/**
 * Local preview adapter used ONLY when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY
 * are not configured yet. Mirrors the exact API of SupabaseService.
 */

const KEY = 'tamween_local_preview_v2';

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function defaultState() {
  const now = new Date();
  const daysAgo = (d) => new Date(now.getTime() - d * 86400000).toISOString();
  const i1 = uid();
  const i2 = uid();
  const i3 = uid();
  const i4 = uid();
  const i5 = uid();
  const i6 = uid();

  const items = [
    { id: i1, name: 'زيت نباتي', category: 'زيوت ودهون', unit: 'لتر', min_stock: 20, current_stock: 35, notes: 'عبوة 5 لتر', is_archived: false, created_at: daysAgo(15) },
    { id: i2, name: 'أرز بسمتي', category: 'حبوب وبقوليات', unit: 'كغ', min_stock: 50, current_stock: 120, notes: 'أكياس 25 كغ', is_archived: false, created_at: daysAgo(15) },
    { id: i3, name: 'دقيق أبيض', category: 'دقيق ومخبوزات', unit: 'كغ', min_stock: 50, current_stock: 32, notes: 'مخزن جاف - رف أ', is_archived: false, created_at: daysAgo(15) },
    { id: i4, name: 'سكر أبيض', category: 'سكريات ومشروبات', unit: 'كغ', min_stock: 30, current_stock: 15, notes: '', is_archived: false, created_at: daysAgo(15) },
    { id: i5, name: 'عدس أحمر', category: 'حبوب وبقوليات', unit: 'كغ', min_stock: 20, current_stock: 48, notes: '', is_archived: false, created_at: daysAgo(15) },
    { id: i6, name: 'فاصولياء بيضاء', category: 'حبوب وبقوليات', unit: 'كغ', min_stock: 20, current_stock: 0, notes: 'تحتاج إعادة طلب', is_archived: false, created_at: daysAgo(15) },
  ];

  const transactions = [
    { id: uid(), item_id: i1, type: 'in', qty: 50, direction: 1, balance_after: 50, occurred_at: daysAgo(10), party: 'مؤسسة التموين المركزية', reference_no: 'INV-101', note: 'دفعة بداية الشهر', reversed_tx_id: null, created_by_name: 'المدير (تجريبي)' },
    { id: uid(), item_id: i1, type: 'out', qty: 15, direction: -1, balance_after: 35, occurred_at: daysAgo(3), party: 'المطبخ المركزي', reference_no: 'OUT-201', note: 'استهلاك أسبوعي', reversed_tx_id: null, created_by_name: 'المساعد (تجريبي)' },
    { id: uid(), item_id: i2, type: 'in', qty: 150, direction: 1, balance_after: 150, occurred_at: daysAgo(9), party: 'مورد الحبوب', reference_no: 'INV-102', note: '', reversed_tx_id: null, created_by_name: 'المدير (تجريبي)' },
    { id: uid(), item_id: i2, type: 'out', qty: 30, direction: -1, balance_after: 120, occurred_at: daysAgo(2), party: 'المطبخ المركزي', reference_no: 'OUT-202', note: '', reversed_tx_id: null, created_by_name: 'المساعد (تجريبي)' },
    { id: uid(), item_id: i3, type: 'in', qty: 80, direction: 1, balance_after: 80, occurred_at: daysAgo(8), party: 'المطحنة الوطنية', reference_no: 'INV-103', note: '', reversed_tx_id: null, created_by_name: 'المدير (تجريبي)' },
    { id: uid(), item_id: i3, type: 'out', qty: 48, direction: -1, balance_after: 32, occurred_at: daysAgo(1), party: 'المخبز الداخلي', reference_no: 'OUT-203', note: 'مخبوزات الأسبوع', reversed_tx_id: null, created_by_name: 'المساعد (تجريبي)' },
    { id: uid(), item_id: i4, type: 'in', qty: 40, direction: 1, balance_after: 40, occurred_at: daysAgo(7), party: 'مؤسسة التموين المركزية', reference_no: 'INV-104', note: '', reversed_tx_id: null, created_by_name: 'المدير (تجريبي)' },
    { id: uid(), item_id: i4, type: 'out', qty: 25, direction: -1, balance_after: 15, occurred_at: daysAgo(1), party: 'قسم المشروبات', reference_no: 'OUT-204', note: '', reversed_tx_id: null, created_by_name: 'المساعد (تجريبي)' },
    { id: uid(), item_id: i5, type: 'in', qty: 48, direction: 1, balance_after: 48, occurred_at: daysAgo(6), party: 'مورد الحبوب', reference_no: 'INV-105', note: '', reversed_tx_id: null, created_by_name: 'المدير (تجريبي)' },
  ];

  const users = [
    { id: 'demo-admin', username: 'admin', password: 'password123', full_name: 'المدير (تجريبي)', role: 'admin', is_active: true },
    { id: 'demo-assistant', username: 'assistant', password: 'password123', full_name: 'المساعد (تجريبي)', role: 'assistant', is_active: true },
  ];

  return { items, transactions, users, sessionUserId: null };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch (_) { /* ignore */ }
  const initial = defaultState();
  save(initial);
  return initial;
}

function save(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch (_) { /* ignore */ }
}

export const DemoService = {
  isDemo: true,

  async getSessionAndProfile() {
    const db = load();
    if (!db.sessionUserId) return null;
    const profile = db.users.find((u) => u.id === db.sessionUserId);
    return profile || null;
  },

  async signInDemo(role) {
    const db = load();
    const user = db.users.find((u) => u.role === role) || db.users[0];
    db.sessionUserId = user.id;
    save(db);
    return user;
  },

  async signIn(username, password) {
    const db = load();
    const clean = String(username || '').trim().toLowerCase();
    const user = db.users.find((u) => (u.username || '').toLowerCase() === clean);
    if (!user || (user.password && user.password !== password)) {
      throw new Error('اسم المستخدم أو كلمة المرور غير صحيحة. يمكنك استخدام الدخول التجريبي أدناه.');
    }
    if (!user.is_active) {
      throw new Error('تم تعطيل هذا الحساب من قبل المدير.');
    }
    db.sessionUserId = user.id;
    save(db);
    return user;
  },

  async signOut() {
    const db = load();
    db.sessionUserId = null;
    save(db);
  },

  async updatePassword(newPassword) {
    const db = load();
    const user = db.users.find((u) => u.id === db.sessionUserId);
    if (!user) throw new Error('غير مسجل الدخول');
    user.password = newPassword;
    save(db);
  },

  async updateDisplayName(fullName) {
    const db = load();
    const user = db.users.find((u) => u.id === db.sessionUserId);
    if (!user) throw new Error('غير مسجل الدخول');
    user.full_name = fullName.trim();
    save(db);
    return user;
  },

  async fetchDashboardData() {
    const db = load();
    const items = db.items.filter((i) => !i.is_archived).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
    const transactions = [...db.transactions].sort((a, b) => new Date(b.occurred_at) - new Date(a.occurred_at));
    return { items, transactions };
  },

  async saveItem(payload) {
    const db = load();
    const name = payload.name.trim();
    if (!name) throw new Error('أدخل اسم المادة');
    const duplicate = db.items.find(
      (i) => !i.is_archived && i.id !== payload.id && i.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (duplicate) throw new Error('توجد مادة بنفس الاسم مسبقاً');

    if (payload.id) {
      const item = db.items.find((i) => i.id === payload.id);
      if (!item) throw new Error('المادة غير موجودة');
      item.name = name;
      item.category = payload.category;
      item.unit = payload.unit;
      item.min_stock = Number(payload.min_stock) || 0;
      item.notes = (payload.notes || '').trim();
      save(db);
      return item;
    }

    const created = {
      id: uid(),
      name,
      category: payload.category,
      unit: payload.unit,
      min_stock: Number(payload.min_stock) || 0,
      current_stock: 0,
      notes: (payload.notes || '').trim(),
      is_archived: false,
      created_at: new Date().toISOString(),
    };
    db.items.push(created);
    save(db);
    return created;
  },

  async deleteItem(id) {
    const db = load();
    db.items = db.items.filter((i) => i.id !== id);
    db.transactions = db.transactions.filter((t) => t.item_id !== id);
    save(db);
  },

  async seedDefaultItems() {
    const db = load();
    if (db.items.length > 0) return 0;
    const starters = [
      { name: 'زيت نباتي', category: 'زيوت ودهون', unit: 'لتر', min_stock: 20 },
      { name: 'أرز', category: 'حبوب وبقوليات', unit: 'كغ', min_stock: 50 },
      { name: 'دقيق', category: 'دقيق ومخبوزات', unit: 'كغ', min_stock: 50 },
      { name: 'سكر', category: 'سكريات ومشروبات', unit: 'كغ', min_stock: 30 },
      { name: 'عدس', category: 'حبوب وبقوليات', unit: 'كغ', min_stock: 20 },
      { name: 'فاصولياء', category: 'حبوب وبقوليات', unit: 'كغ', min_stock: 20 },
    ];
    for (const s of starters) {
      db.items.push({ id: uid(), ...s, current_stock: 0, notes: '', is_archived: false, created_at: new Date().toISOString() });
    }
    save(db);
    return starters.length;
  },

  async recordTransaction(payload) {
    const db = load();
    const user = db.users.find((u) => u.id === db.sessionUserId);
    if (!user) throw new Error('يجب تسجيل الدخول');
    if (payload.type === 'in' && user.role !== 'admin') throw new Error('هذه العملية متاحة للمدير فقط');

    const item = db.items.find((i) => i.id === payload.item_id);
    if (!item) throw new Error('المادة غير موجودة');

    const qty = Number(payload.qty);
    if (!qty || qty <= 0) throw new Error('أدخل كمية أكبر من صفر');

    const dir = payload.type === 'out' ? -1 : 1;
    const nextStock = Number((item.current_stock + qty * dir).toFixed(3));
    if (nextStock < 0) {
      throw new Error(`الكمية المطلوبة أكبر من المتوفر (${item.current_stock} ${item.unit})`);
    }

    item.current_stock = nextStock;
    const tx = {
      id: uid(),
      item_id: item.id,
      type: payload.type,
      qty,
      direction: dir,
      balance_after: nextStock,
      occurred_at: payload.occurred_at || new Date().toISOString(),
      party: (payload.party || '').trim(),
      reference_no: (payload.reference_no || '').trim(),
      note: (payload.note || '').trim(),
      reversed_tx_id: null,
      created_by_name: user.full_name,
    };
    db.transactions.push(tx);
    save(db);
    return tx;
  },

  async reverseTransaction(txId, reason = 'تصحيح إدخال') {
    const db = load();
    const user = db.users.find((u) => u.id === db.sessionUserId);
    if (!user || user.role !== 'admin') throw new Error('متاح للمدير فقط');

    const orig = db.transactions.find((t) => t.id === txId);
    if (!orig) throw new Error('الحركة غير موجودة');
    if (db.transactions.some((t) => t.reversed_tx_id === txId)) throw new Error('تم عكس هذه الحركة مسبقاً');

    const item = db.items.find((i) => i.id === orig.item_id);
    const revDir = -orig.direction;
    const nextStock = Number((item.current_stock + orig.qty * revDir).toFixed(3));
    if (nextStock < 0) throw new Error('لا يمكن عكس الحركة لأن الرصيد سيصبح سالباً');

    item.current_stock = nextStock;
    const rev = {
      id: uid(),
      item_id: orig.item_id,
      type: 'adjust',
      qty: orig.qty,
      direction: revDir,
      balance_after: nextStock,
      occurred_at: new Date().toISOString(),
      party: orig.party,
      reference_no: orig.reference_no,
      note: `عكس حركة: ${reason}`,
      reversed_tx_id: orig.id,
      created_by_name: user.full_name,
    };
    db.transactions.push(rev);
    save(db);
    return rev;
  },

  async fetchItemLedger(itemId) {
    const db = load();
    return db.transactions
      .filter((t) => t.item_id === itemId)
      .sort((a, b) => new Date(b.occurred_at) - new Date(a.occurred_at));
  },

  async fetchPeriodReport(fromIso, toIso, category = '') {
    const db = load();
    const fromMs = new Date(fromIso).getTime();
    const toMs = new Date(toIso).getTime();

    return db.items
      .filter((i) => !i.is_archived && (!category || i.category === category))
      .map((i) => {
        const list = db.transactions.filter((t) => t.item_id === i.id);
        let openStock = 0;
        let totalIn = 0;
        let totalOut = 0;
        for (const t of list) {
          const ms = new Date(t.occurred_at).getTime();
          if (ms < fromMs) {
            openStock += t.qty * t.direction;
          } else if (ms >= fromMs && ms <= toMs) {
            if (t.direction === 1) totalIn += t.qty;
            else totalOut += t.qty;
          }
        }
        return {
          item_id: i.id,
          item_name: i.name,
          category: i.category,
          unit: i.unit,
          min_stock: i.min_stock,
          open_stock: openStock,
          total_in: totalIn,
          total_out: totalOut,
          close_stock: openStock + totalIn - totalOut,
        };
      })
      .filter((r) => r.total_in > 0 || r.total_out > 0 || Math.abs(r.open_stock) > 0.0001)
      .sort((a, b) => a.category.localeCompare(b.category, 'ar') || a.item_name.localeCompare(b.item_name, 'ar'));
  },

  async fetchUsers() {
    const db = load();
    return db.users.map((u) => ({
      id: u.id,
      username: u.username || (u.email ? u.email.split('@')[0] : 'user'),
      full_name: u.full_name,
      role: u.role,
      is_active: u.is_active,
    }));
  },

  async createUser({ username, password, full_name, role }) {
    const db = load();
    const clean = String(username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(clean)) {
      throw new Error('اسم المستخدم يجب أن يكون بين 3 و32 حرفاً (أحرف إنجليزية، أرقام، أو . _ - فقط)');
    }
    if (!password || password.length < 6) {
      throw new Error('يجب أن تتكون كلمة المرور من 6 أحرف على الأقل');
    }
    if (db.users.some((u) => (u.username || '').toLowerCase() === clean)) {
      throw new Error('اسم المستخدم مستخدم مسبقاً');
    }
    const created = {
      id: uid(),
      username: clean,
      password,
      full_name: String(full_name || '').trim() || clean,
      role: role === 'admin' ? 'admin' : 'assistant',
      is_active: true,
    };
    db.users.push(created);
    save(db);
    return {
      id: created.id,
      username: created.username,
      full_name: created.full_name,
      role: created.role,
      is_active: created.is_active,
    };
  },

  async updateUserProfile(id, patch) {
    const db = load();
    const target = db.users.find((u) => u.id === id);
    if (!target) throw new Error('المستخدم غير موجود');
    if (target.role === 'admin' && target.is_active && (patch.role === 'assistant' || patch.is_active === false)) {
      const otherAdmins = db.users.filter((u) => u.role === 'admin' && u.is_active && u.id !== id).length;
      if (otherAdmins === 0) throw new Error('لا يمكن تعطيل أو تخفيض صلاحية آخر مدير نشط في النظام');
    }
    Object.assign(target, patch);
    save(db);
    return target;
  },

  async deleteUser(id) {
    const db = load();
    if (id === db.sessionUserId) throw new Error('لا يمكنك حذف حسابك الحالي');
    const target = db.users.find((u) => u.id === id);
    if (!target) throw new Error('المستخدم غير موجود');
    if (target.role === 'admin' && target.is_active) {
      const otherAdmins = db.users.filter((u) => u.role === 'admin' && u.is_active && u.id !== id).length;
      if (otherAdmins === 0) throw new Error('لا يمكن حذف آخر مدير نشط في النظام');
    }
    db.users = db.users.filter((u) => u.id !== id);
    save(db);
  },

  async exportBackup() {
    const db = load();
    return {
      version: 2,
      exportedAt: new Date().toISOString(),
      items: db.items,
      transactions: db.transactions,
    };
  },

  async importItemsFromBackup(items) {
    const db = load();
    let added = 0;
    for (const raw of items) {
      const name = String(raw?.name || '').trim();
      if (!name) continue;
      if (db.items.some((i) => i.name.toLowerCase() === name.toLowerCase())) continue;
      db.items.push({
        id: uid(),
        name,
        category: String(raw.category || 'أخرى').slice(0, 60),
        unit: String(raw.unit || 'كغ').slice(0, 30),
        min_stock: Math.max(0, Number(raw.min_stock ?? raw.minStock) || 0),
        current_stock: 0,
        notes: String(raw.notes || '').slice(0, 500),
        is_archived: false,
        created_at: new Date().toISOString(),
      });
      added++;
    }
    save(db);
    return added;
  },
};

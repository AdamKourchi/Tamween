import { supabase, isSupabaseConfigured } from './supabase.js';
import { DemoService } from './demo-store.js';

const AUTH_EMAIL_DOMAIN = 'tamween.local';

function usernameToAuthEmail(identifier) {
  const clean = String(identifier || '').trim().toLowerCase();
  if (!clean) return '';
  return clean.includes('@') ? clean : `${clean}@${AUTH_EMAIL_DOMAIN}`;
}

function translateAuthError(err) {
  const msg = err?.message || 'حدث خطأ غير متوقع';
  if (/Invalid login credentials/i.test(msg)) return 'اسم المستخدم أو كلمة المرور غير صحيحة.';
  if (/Email not confirmed/i.test(msg)) return 'الحساب غير مفعّل بعد. يرجى مراجعة مدير النظام.';
  if (/idx_items_unique_active_name/i.test(msg)) return 'توجد مادة بهذا الاسم مسبقاً.';
  if (/idx_profiles_username_lower/i.test(msg)) return 'اسم المستخدم مستخدم مسبقاً.';
  if (/row-level security/i.test(msg)) return 'ليس لديك صلاحية تنفيذ هذا الإجراء.';
  return msg;
}

const SupabaseService = {
  isDemo: false,

  async getSessionAndProfile() {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error) throw new Error(translateAuthError(error));
    if (!session?.user) return null;

    const { data: profile, error: pErr } = await supabase
      .from('profiles')
      .select('id, username, full_name, role, is_active')
      .eq('id', session.user.id)
      .maybeSingle();

    if (pErr) throw new Error(translateAuthError(pErr));
    if (!profile) {
      throw new Error('لم يتم العثور على ملف المستخدم. يرجى التواصل مع مدير النظام.');
    }
    if (!profile.is_active) {
      await supabase.auth.signOut();
      throw new Error('تم تعطيل هذا الحساب من قبل المدير.');
    }
    return profile;
  },

  async signIn(username, password) {
    const clean = String(username || '').trim().toLowerCase();
    let email = usernameToAuthEmail(clean);

    // Resolve the actual internal auth email for this username (supports existing accounts too)
    if (clean && !clean.includes('@')) {
      const { data: resolved, error: resolveErr } = await supabase.rpc('resolve_login_email', {
        p_username: clean,
      });
      if (!resolveErr && typeof resolved === 'string' && resolved.includes('@')) {
        email = resolved;
      }
    }

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(translateAuthError(error));
    return this.getSessionAndProfile();
  },

  async signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error(translateAuthError(error));
  },

  async updatePassword(newPassword) {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw new Error(translateAuthError(error));
  },

  async updateDisplayName(fullName) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('غير مسجل الدخول');
    const { data, error } = await supabase
      .from('profiles')
      .update({ full_name: fullName.trim() })
      .eq('id', user.id)
      .select('id, username, full_name, role, is_active')
      .single();
    if (error) throw new Error(translateAuthError(error));
    return data;
  },

  async fetchDashboardData() {
    // 2 lightweight parallel queries (minimizes Supabase free-tier requests & egress)
    const [itemsRes, txRes] = await Promise.all([
      supabase
        .from('items')
        .select('id, name, category, unit, min_stock, current_stock, notes, created_at')
        .eq('is_archived', false)
        .order('name', { ascending: true }),
      supabase
        .from('transactions')
        .select('id, item_id, type, qty, direction, balance_after, occurred_at, party, reference_no, note, reversed_tx_id, created_by_name')
        .order('occurred_at', { ascending: false })
        .limit(250),
    ]);

    if (itemsRes.error) throw new Error(translateAuthError(itemsRes.error));
    if (txRes.error) throw new Error(translateAuthError(txRes.error));

    return {
      items: (itemsRes.data || []).map((i) => ({
        ...i,
        min_stock: Number(i.min_stock),
        current_stock: Number(i.current_stock),
      })),
      transactions: (txRes.data || []).map((t) => ({
        ...t,
        qty: Number(t.qty),
        balance_after: Number(t.balance_after),
      })),
    };
  },

  async saveItem(payload) {
    const row = {
      name: payload.name.trim(),
      category: payload.category,
      unit: payload.unit,
      min_stock: Math.max(0, Number(payload.min_stock) || 0),
      notes: (payload.notes || '').trim(),
    };

    if (payload.id) {
      const { data, error } = await supabase
        .from('items')
        .update(row)
        .eq('id', payload.id)
        .select()
        .single();
      if (error) throw new Error(translateAuthError(error));
      return data;
    }

    const { data, error } = await supabase
      .from('items')
      .insert(row)
      .select()
      .single();
    if (error) throw new Error(translateAuthError(error));
    return data;
  },

  async deleteItem(id) {
    const { error } = await supabase.from('items').delete().eq('id', id);
    if (error) throw new Error(translateAuthError(error));
  },

  async seedDefaultItems() {
    const { data, error } = await supabase.rpc('seed_default_items');
    if (error) throw new Error(translateAuthError(error));
    return data || 0;
  },

  async recordTransaction(payload) {
    const { data, error } = await supabase.rpc('record_transaction', {
      p_item_id: payload.item_id,
      p_type: payload.type,
      p_qty: Number(payload.qty),
      p_party: (payload.party || '').trim(),
      p_reference_no: (payload.reference_no || '').trim(),
      p_note: (payload.note || '').trim(),
      p_occurred_at: payload.occurred_at || new Date().toISOString(),
    });
    if (error) throw new Error(translateAuthError(error));
    return data;
  },

  async reverseTransaction(txId, reason = 'تصحيح إدخال') {
    const { data, error } = await supabase.rpc('reverse_transaction', {
      p_tx_id: txId,
      p_reason: reason,
    });
    if (error) throw new Error(translateAuthError(error));
    return data;
  },

  async fetchItemLedger(itemId) {
    const { data, error } = await supabase
      .from('transactions')
      .select('id, item_id, type, qty, direction, balance_after, occurred_at, party, reference_no, note, reversed_tx_id, created_by_name')
      .eq('item_id', itemId)
      .order('occurred_at', { ascending: false })
      .limit(100);
    if (error) throw new Error(translateAuthError(error));
    return (data || []).map((t) => ({
      ...t,
      qty: Number(t.qty),
      balance_after: Number(t.balance_after),
    }));
  },

  async fetchPeriodReport(fromIso, toIso, category = '') {
    const { data, error } = await supabase.rpc('get_period_report', {
      p_from: fromIso,
      p_to: toIso,
      p_category: category || null,
    });
    if (error) throw new Error(translateAuthError(error));
    return (data || []).map((r) => ({
      ...r,
      min_stock: Number(r.min_stock),
      open_stock: Number(r.open_stock),
      total_in: Number(r.total_in),
      total_out: Number(r.total_out),
      close_stock: Number(r.close_stock),
    }));
  },

  async fetchUsers() {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, username, full_name, role, is_active, created_at')
      .order('created_at', { ascending: true });
    if (error) throw new Error(translateAuthError(error));
    return data || [];
  },

  async createUser({ username, password, full_name, role }) {
    const { data, error } = await supabase.rpc('admin_create_user', {
      p_username: String(username || '').trim().toLowerCase(),
      p_password: String(password || ''),
      p_full_name: String(full_name || '').trim(),
      p_role: role === 'admin' ? 'admin' : 'assistant',
    });
    if (error) throw new Error(translateAuthError(error));
    return data;
  },

  async updateUserProfile(id, patch) {
    const { data, error } = await supabase
      .from('profiles')
      .update(patch)
      .eq('id', id)
      .select('id, username, full_name, role, is_active')
      .single();
    if (error) throw new Error(translateAuthError(error));
    return data;
  },

  async deleteUser(id) {
    const { error } = await supabase.rpc('admin_delete_user', {
      p_user_id: id,
    });
    if (error) throw new Error(translateAuthError(error));
  },

  async exportBackup() {
    const [itemsRes, txRes] = await Promise.all([
      supabase.from('items').select('*').order('name'),
      supabase.from('transactions').select('*').order('occurred_at', { ascending: false }),
    ]);
    if (itemsRes.error) throw new Error(translateAuthError(itemsRes.error));
    if (txRes.error) throw new Error(translateAuthError(txRes.error));
    return {
      version: 2,
      exportedAt: new Date().toISOString(),
      items: itemsRes.data || [],
      transactions: txRes.data || [],
    };
  },

  async importItemsFromBackup(items) {
    const existingRes = await supabase.from('items').select('name').eq('is_archived', false);
    if (existingRes.error) throw new Error(translateAuthError(existingRes.error));
    const existingNames = new Set((existingRes.data || []).map((i) => i.name.trim().toLowerCase()));

    const toInsert = [];
    for (const raw of items) {
      const name = String(raw?.name || '').trim();
      if (!name || existingNames.has(name.toLowerCase())) continue;
      existingNames.add(name.toLowerCase());
      toInsert.push({
        name: name.slice(0, 120),
        category: String(raw.category || 'أخرى').slice(0, 60),
        unit: String(raw.unit || 'كغ').slice(0, 30),
        min_stock: Math.max(0, Number(raw.min_stock ?? raw.minStock) || 0),
        notes: String(raw.notes || '').slice(0, 500),
      });
    }
    if (!toInsert.length) return 0;

    const { error } = await supabase.from('items').insert(toInsert);
    if (error) throw new Error(translateAuthError(error));
    return toInsert.length;
  },
};

export const api = isSupabaseConfigured ? SupabaseService : DemoService;
export { isSupabaseConfigured };

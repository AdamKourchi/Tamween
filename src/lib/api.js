import { supabase, isSupabaseConfigured } from './supabase.js';
import { DemoService } from './demo-store.js';

function translateSupabaseError(err) {
  const msg = err?.message || 'حدث خطأ غير متوقع';
  if (/Invalid login credentials/i.test(msg)) return 'البريد الإلكتروني أو كلمة المرور غير صحيحة.';
  if (/Email not confirmed/i.test(msg)) return 'يرجى تأكيد البريد الإلكتروني أولاً من لوحة Supabase أو البريد الوارد.';
  if (/idx_items_unique_active_name/i.test(msg)) return 'توجد مادة بهذا الاسم مسبقاً.';
  if (/row-level security/i.test(msg)) return 'ليس لديك صلاحية تنفيذ هذا الإجراء.';
  return msg;
}

const SupabaseService = {
  isDemo: false,

  async getSessionAndProfile() {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error) throw new Error(translateSupabaseError(error));
    if (!session?.user) return null;

    const { data: profile, error: pErr } = await supabase
      .from('profiles')
      .select('id, email, full_name, role, is_active')
      .eq('id', session.user.id)
      .maybeSingle();

    if (pErr) throw new Error(translateSupabaseError(pErr));
    if (!profile) {
      throw new Error('لم يتم العثور على ملف المستخدم. تأكد من تشغيل ملف schema.sql في Supabase.');
    }
    if (!profile.is_active) {
      await supabase.auth.signOut();
      throw new Error('تم تعطيل هذا الحساب من قبل المدير.');
    }
    return profile;
  },

  async signIn(email, password) {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error(translateSupabaseError(error));
    return this.getSessionAndProfile();
  },

  async signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error(translateSupabaseError(error));
  },

  async resetPassword(email) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/`,
    });
    if (error) throw new Error(translateSupabaseError(error));
  },

  async updatePassword(newPassword) {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw new Error(translateSupabaseError(error));
  },

  async updateDisplayName(fullName) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error('غير مسجل الدخول');
    const { data, error } = await supabase
      .from('profiles')
      .update({ full_name: fullName.trim() })
      .eq('id', user.id)
      .select('id, email, full_name, role, is_active')
      .single();
    if (error) throw new Error(translateSupabaseError(error));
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

    if (itemsRes.error) throw new Error(translateSupabaseError(itemsRes.error));
    if (txRes.error) throw new Error(translateSupabaseError(txRes.error));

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
      if (error) throw new Error(translateSupabaseError(error));
      return data;
    }

    const { data, error } = await supabase
      .from('items')
      .insert(row)
      .select()
      .single();
    if (error) throw new Error(translateSupabaseError(error));
    return data;
  },

  async deleteItem(id) {
    const { error } = await supabase.from('items').delete().eq('id', id);
    if (error) throw new Error(translateSupabaseError(error));
  },

  async seedDefaultItems() {
    const { data, error } = await supabase.rpc('seed_default_items');
    if (error) throw new Error(translateSupabaseError(error));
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
    if (error) throw new Error(translateSupabaseError(error));
    return data;
  },

  async reverseTransaction(txId, reason = 'تصحيح إدخال') {
    const { data, error } = await supabase.rpc('reverse_transaction', {
      p_tx_id: txId,
      p_reason: reason,
    });
    if (error) throw new Error(translateSupabaseError(error));
    return data;
  },

  async fetchItemLedger(itemId) {
    const { data, error } = await supabase
      .from('transactions')
      .select('id, item_id, type, qty, direction, balance_after, occurred_at, party, reference_no, note, reversed_tx_id, created_by_name')
      .eq('item_id', itemId)
      .order('occurred_at', { ascending: false })
      .limit(100);
    if (error) throw new Error(translateSupabaseError(error));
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
    if (error) throw new Error(translateSupabaseError(error));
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
      .select('id, email, full_name, role, is_active, created_at')
      .order('created_at', { ascending: true });
    if (error) throw new Error(translateSupabaseError(error));
    return data || [];
  },

  async updateUserProfile(id, patch) {
    const { data, error } = await supabase
      .from('profiles')
      .update(patch)
      .eq('id', id)
      .select('id, email, full_name, role, is_active')
      .single();
    if (error) throw new Error(translateSupabaseError(error));
    return data;
  },

  async exportBackup() {
    const [itemsRes, txRes] = await Promise.all([
      supabase.from('items').select('*').order('name'),
      supabase.from('transactions').select('*').order('occurred_at', { ascending: false }),
    ]);
    if (itemsRes.error) throw new Error(translateSupabaseError(itemsRes.error));
    if (txRes.error) throw new Error(translateSupabaseError(txRes.error));
    return {
      version: 2,
      exportedAt: new Date().toISOString(),
      items: itemsRes.data || [],
      transactions: txRes.data || [],
    };
  },

  async importItemsFromBackup(items) {
    const existingRes = await supabase.from('items').select('name').eq('is_archived', false);
    if (existingRes.error) throw new Error(translateSupabaseError(existingRes.error));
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
    if (error) throw new Error(translateSupabaseError(error));
    return toInsert.length;
  },
};

export const api = isSupabaseConfigured ? SupabaseService : DemoService;
export { isSupabaseConfigured };

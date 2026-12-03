import { Router } from 'express';
import { db } from '../db.ts';
import { decryptToken, requireAuth, type AuthenticatedRequest } from '../security.ts';
import type { GlobalSearchResultItem } from '../../src/shared/types.ts';

const router = Router();
router.use(requireAuth);

router.get('/', async (req: AuthenticatedRequest, res) => {
  const rawQ = String(req.query.q || '').trim();
  if (rawQ.length < 2) {
    res.json({ results: [] });
    return;
  }

  const q = rawQ.toLowerCase();
  const user = req.user!;
  const isReseller = user.role === 'reseller';
  const isTenant = user.role === 'partner_admin' || user.role === 'distributor';

  const results: GlobalSearchResultItem[] = [];

  // 1. Orders
  const orderRows = isReseller
    ? await db.all<Record<string, unknown>>(
        'SELECT order_ref, plan_name, payer_phone, payer_name, customer_ref, status, customer_price_sent_to_geny FROM orders WHERE reseller_id = ? ORDER BY created_at DESC LIMIT 200',
        user.id
      )
    : isTenant
    ? await db.all<Record<string, unknown>>(
        'SELECT order_ref, plan_name, payer_phone, payer_name, customer_ref, status, customer_price_sent_to_geny FROM orders WHERE tenant_owner_id = ? ORDER BY created_at DESC LIMIT 200',
        user.id
      )
    : await db.all<Record<string, unknown>>(
        'SELECT order_ref, plan_name, payer_phone, payer_name, customer_ref, status, customer_price_sent_to_geny FROM orders ORDER BY created_at DESC LIMIT 200'
      );

  for (const o of orderRows) {
    const hay = `${o.order_ref} ${o.plan_name} ${o.payer_phone} ${o.payer_name || ''} ${o.customer_ref || ''}`.toLowerCase();
    if (hay.includes(q)) {
      results.push({
        kind: 'order',
        id: String(o.order_ref),
        title: String(o.order_ref),
        subtitle: `${String(o.plan_name)} · ${String(o.payer_phone)} · ${Number(o.customer_price_sent_to_geny).toLocaleString('fr-FR')} FCFA`,
        badge: String(o.status),
        target_tab: 'orders',
      });
      if (results.length >= 8) break;
    }
  }

  // 2. Decrypted VPN Tokens (recent 120 succeeded orders within scope)
  const tokenRows = isReseller
    ? await db.all<Record<string, unknown>>(
        `SELECT o.order_ref, o.plan_name, o.payer_phone, t.token_encrypted
         FROM orders o
         JOIN order_tokens t ON t.order_id = o.id
         WHERE o.reseller_id = ? AND o.status = 'succeeded'
         ORDER BY o.succeeded_at DESC, o.created_at DESC
         LIMIT 120`,
        user.id
      )
    : isTenant
    ? await db.all<Record<string, unknown>>(
        `SELECT o.order_ref, o.plan_name, o.payer_phone, t.token_encrypted
         FROM orders o
         JOIN order_tokens t ON t.order_id = o.id
         WHERE o.tenant_owner_id = ? AND o.status = 'succeeded'
         ORDER BY o.succeeded_at DESC, o.created_at DESC
         LIMIT 120`,
        user.id
      )
    : await db.all<Record<string, unknown>>(
        `SELECT o.order_ref, o.plan_name, o.payer_phone, t.token_encrypted
         FROM orders o
         JOIN order_tokens t ON t.order_id = o.id
         WHERE o.status = 'succeeded'
         ORDER BY o.succeeded_at DESC, o.created_at DESC
         LIMIT 120`
      );

  for (const tr of tokenRows) {
    const decrypted = decryptToken(String(tr.token_encrypted));
    if (decrypted && decrypted.toLowerCase().includes(q)) {
      results.push({
        kind: 'token',
        id: decrypted,
        title: decrypted,
        subtitle: `Code VPN · ${String(tr.plan_name)} · ${String(tr.payer_phone)} (${String(tr.order_ref)})`,
        badge: 'Code VPN',
        target_tab: isReseller ? 'tokens' : 'orders',
      });
      if (results.length >= 14) break;
    }
  }

  // 3. Reseller Customers
  if (isReseller) {
    const custRows = await db.all<Record<string, unknown>>(
      'SELECT id, full_name, phone, notes FROM reseller_customers WHERE reseller_id = ? ORDER BY created_at DESC LIMIT 150',
      user.id
    );
    for (const c of custRows) {
      const hay = `${c.full_name} ${c.phone} ${c.notes || ''}`.toLowerCase();
      if (hay.includes(q)) {
        results.push({
          kind: 'client',
          id: `client-${c.id}`,
          title: String(c.full_name),
          subtitle: `Client · ${String(c.phone)}`,
          badge: 'Client',
          target_tab: 'clients',
        });
      }
    }
  } else {
    // 4. Resellers (for admins/tenants with permission)
    if (user.role !== 'admin' || user.permissions.manage_resellers) {
      const resRows = isTenant
        ? await db.all<Record<string, unknown>>(
            `SELECT u.id, u.name, u.email, u.phone, u.status, rp.reseller_code
             FROM users u LEFT JOIN reseller_profiles rp ON rp.user_id = u.id
             WHERE u.role = 'reseller' AND u.parent_user_id = ?`,
            user.id
          )
        : await db.all<Record<string, unknown>>(
            `SELECT u.id, u.name, u.email, u.phone, u.status, rp.reseller_code
             FROM users u LEFT JOIN reseller_profiles rp ON rp.user_id = u.id
             WHERE u.role = 'reseller'`
          );

      for (const r of resRows) {
        const hay = `${r.name} ${r.email} ${r.phone || ''} ${r.reseller_code || ''}`.toLowerCase();
        if (hay.includes(q)) {
          results.push({
            kind: 'reseller',
            id: `reseller-${r.id}`,
            title: `${String(r.name)} (${String(r.reseller_code || '')})`,
            subtitle: `${String(r.email)} · ${String(r.phone || 'Sans tél')}`,
            badge: String(r.status),
            target_tab: 'resellers',
          });
        }
      }
    }

    // 5. Tenants (for super_admin / partner_admin)
    if (user.role === 'super_admin' || user.role === 'partner_admin') {
      const tenRows =
        user.role === 'super_admin'
          ? await db.all<Record<string, unknown>>(
              `SELECT u.id, u.name, u.email, u.role, tc.brand_name
               FROM users u LEFT JOIN tenant_configs tc ON tc.user_id = u.id
               WHERE u.role IN ('partner_admin', 'distributor')`
            )
          : await db.all<Record<string, unknown>>(
              `SELECT u.id, u.name, u.email, u.role, tc.brand_name
               FROM users u LEFT JOIN tenant_configs tc ON tc.user_id = u.id
               WHERE u.role = 'distributor' AND u.parent_user_id = ?`,
              user.id
            );

      for (const t of tenRows) {
        const hay = `${t.name} ${t.email} ${t.brand_name || ''}`.toLowerCase();
        if (hay.includes(q)) {
          results.push({
            kind: 'tenant',
            id: `tenant-${t.id}`,
            title: String(t.brand_name || t.name),
            subtitle: `${String(t.name)} · ${String(t.email)}`,
            badge: t.role === 'partner_admin' ? 'Partenaire' : 'Distributeur',
            target_tab: 'tenants',
          });
        }
      }
    }
  }

  res.json({ results: results.slice(0, 20) });
});

export default router;

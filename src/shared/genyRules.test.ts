import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeCameroonPhone,
  detectOperatorFromPhone,
  validateOperatorForPhone,
  computeEffectiveGenyPrice,
  computeFinancialBreakdown,
  isValidOrderRef,
  sanitizeCustomerRef,
  validateWebhookUrl,
  getPollingIntervalMs,
  filterPlansByCategory,
  buildClientTicketMessage,
  buildWhatsAppShareUrl,
} from './genyRules.ts';

test('normalizeCameroonPhone accepts 9-digit, 237, and 00237 formats', () => {
  assert.deepEqual(normalizeCameroonPhone('670000001'), {
    valid: true,
    local9: '670000001',
    e164: '237670000001',
  });
  assert.deepEqual(normalizeCameroonPhone('237690000001'), {
    valid: true,
    local9: '690000001',
    e164: '237690000001',
  });
  assert.deepEqual(normalizeCameroonPhone('00237655123456'), {
    valid: true,
    local9: '655123456',
    e164: '237655123456',
  });
  assert.equal(normalizeCameroonPhone('770000001').valid, false);
  assert.equal(normalizeCameroonPhone('67000').valid, false);
});

test('detectOperatorFromPhone and validateOperatorForPhone enforce Geny prefixes', () => {
  assert.equal(detectOperatorFromPhone('670000001'), 'mtn');
  assert.equal(detectOperatorFromPhone('684000001'), 'mtn');
  assert.equal(detectOperatorFromPhone('690000001'), 'orange');
  assert.equal(detectOperatorFromPhone('640000001'), 'orange');
  assert.equal(detectOperatorFromPhone('685000001'), 'orange');
  assert.equal(validateOperatorForPhone('670000001', 'mtn').valid, true);
  assert.equal(validateOperatorForPhone('684000001', 'mtn').valid, true);
  assert.equal(validateOperatorForPhone('670000001', 'orange').valid, false);
  assert.equal(validateOperatorForPhone('690000003', 'orange').valid, true);
  assert.equal(validateOperatorForPhone('640000003', 'orange').valid, true);
});

test('computeEffectiveGenyPrice respects wholesale floor, triple max, and policy', () => {
  const plan = {
    wholesale_price: 1200,
    customer_price_min: 1200,
    customer_price_max: 3600,
    customer_price_default: 1500,
    klyo_recommended_price: null,
  };

  // Default price when no policy
  const def = computeEffectiveGenyPrice(plan);
  assert.equal(def.valid, true);
  assert.equal(def.customerPrice, 1500);
  assert.equal(def.genyMargin, 300);

  // Fixed markup policy
  const fixed = computeEffectiveGenyPrice(plan, {
    mode: 'fixed_markup',
    markup_xaf: 500,
    allow_custom_price: false,
    allow_clients_module: true,
  });
  assert.equal(fixed.valid, true);
  assert.equal(fixed.customerPrice, 1700);
  assert.equal(fixed.genyMargin, 500);

  // Custom price out of range rejected
  const tooLow = computeEffectiveGenyPrice(
    plan,
    { mode: 'custom_within_bounds', markup_xaf: 0, allow_custom_price: true, allow_clients_module: true },
    1000
  );
  assert.equal(tooLow.valid, false);

  const tooHigh = computeEffectiveGenyPrice(
    plan,
    { mode: 'custom_within_bounds', markup_xaf: 0, allow_custom_price: true, allow_clients_module: true },
    4000
  );
  assert.equal(tooHigh.valid, false);
});

test('computeFinancialBreakdown keeps Geny earnings distinct from reseller declared margin', () => {
  const breakdown = computeFinancialBreakdown({
    wholesalePrice: 1200,
    customerPriceSentToGeny: 1500,
    resellerDeclaredSalePrice: 2000,
  });
  assert.equal(breakdown.genyEarningsMargin, 300);
  assert.equal(breakdown.resellerEstimatedMargin, 500);

  const undeclared = computeFinancialBreakdown({
    wholesalePrice: 1200,
    customerPriceSentToGeny: 1500,
    resellerDeclaredSalePrice: null,
  });
  assert.equal(undeclared.resellerEstimatedMargin, null);
});

test('order_ref, customer_ref, webhook URL, and polling rules match Geny spec', () => {
  assert.equal(isValidOrderRef('KLYO-CMD-1042'), true);
  assert.equal(isValidOrderRef('-invalid'), false);
  assert.equal(isValidOrderRef('bad space'), false);

  assert.equal(sanitizeCustomerRef('Client #42 @ Douala!'), 'Client 42  Douala');
  assert.equal(validateWebhookUrl('https://klyo.example.com/api/webhooks/geny').valid, true);
  assert.equal(validateWebhookUrl('http://klyo.example.com/webhook').valid, false);
  assert.equal(validateWebhookUrl('https://localhost:3000/webhook').valid, false);
  assert.equal(validateWebhookUrl('https://192.168.1.10/webhook').valid, false);

  assert.equal(getPollingIntervalMs(30_000), 5_000);
  assert.equal(getPollingIntervalMs(130_000), 30_000);
});

test('filterPlansByCategory classifies short, week, month, and unlimited plans', () => {
  const plans = [
    { id: 'test', duration_value: 2, duration_unit: 'hours' as const, quota_bytes: 2_000_000_000 },
    { id: 'week', duration_value: 7, duration_unit: 'days' as const, quota_bytes: null },
    { id: 'month', duration_value: 30, duration_unit: 'days' as const, quota_bytes: 60_000_000_000 },
  ];
  assert.equal(filterPlansByCategory(plans, 'all').length, 3);
  assert.deepEqual(filterPlansByCategory(plans, 'short').map((p) => p.id), ['test']);
  assert.deepEqual(filterPlansByCategory(plans, 'week').map((p) => p.id), ['week']);
  assert.deepEqual(filterPlansByCategory(plans, 'month').map((p) => p.id), ['month']);
  assert.deepEqual(filterPlansByCategory(plans, 'unlimited').map((p) => p.id), ['week']);
});

test('buildClientTicketMessage and buildWhatsAppShareUrl format safe WhatsApp links', () => {
  const msg = buildClientTicketMessage({
    planName: 'Pass Semaine Max',
    code: 'GENY-ABCD-1234',
    codeKind: 'new',
    customerName: 'Paul',
    orderRef: 'KLYO-1-99',
    quotaLabel: '10 Go',
    durationLabel: '7 jours',
  });
  assert.ok(msg.includes('Bonjour Paul,'));
  assert.ok(msg.includes('GENY-ABCD-1234'));
  assert.ok(msg.includes('KLYO-1-99'));

  const urlWithPhone = buildWhatsAppShareUrl(msg, '670000001');
  assert.ok(urlWithPhone.startsWith('https://wa.me/237670000001?text='));

  const urlWithoutPhone = buildWhatsAppShareUrl(msg, '');
  assert.ok(urlWithoutPhone.startsWith('https://wa.me/?text='));
});


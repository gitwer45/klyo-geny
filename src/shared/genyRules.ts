import type {
  GenyOperatorId,
  GenyOperatorInfo,
  KlyoPlan,
  PlanCategoryFilter,
  ResellerPricingPolicy,
} from './types.ts';

export const DEFAULT_GENY_OPERATORS: GenyOperatorInfo[] = [
  {
    id: 'mtn',
    name: 'MTN Mobile Money',
    short: 'MTN MoMo',
    prefixes: ['650', '651', '652', '653', '654', '67', '680', '681', '682', '683', '684'],
  },
  {
    id: 'orange',
    name: 'Orange Money',
    short: 'Orange Money',
    prefixes: ['64', '655', '656', '657', '658', '659', '685', '686', '687', '688', '689', '69'],
  },
];

const ORDER_REF_REGEX = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

export function isValidOrderRef(orderRef: string): boolean {
  return ORDER_REF_REGEX.test(orderRef);
}

export function sanitizeCustomerRef(input: string | undefined | null): string {
  if (!input) return '';
  return input
    .replace(/[^A-Za-z0-9 ._-]/g, '')
    .trim()
    .slice(0, 30);
}

export function normalizeCameroonPhone(raw: string | number): {
  valid: boolean;
  local9: string;
  e164: string;
  error?: string;
} {
  const digits = String(raw ?? '').replace(/\D+/g, '');
  let local9 = digits;

  if (digits.startsWith('00237') && digits.length === 14) {
    local9 = digits.slice(5);
  } else if (digits.startsWith('237') && digits.length === 12) {
    local9 = digits.slice(3);
  }

  if (!/^6\d{8}$/.test(local9)) {
    return {
      valid: false,
      local9: '',
      e164: '',
      error: 'Numéro camerounais invalide : 9 chiffres commençant par 6 attendus (ex. 670000001).',
    };
  }

  return {
    valid: true,
    local9,
    e164: `237${local9}`,
  };
}

export function detectOperatorFromPhone(
  local9: string,
  operators: GenyOperatorInfo[] = DEFAULT_GENY_OPERATORS
): GenyOperatorId | null {
  if (!/^6\d{8}$/.test(local9)) return null;
  for (const op of operators) {
    for (const prefix of op.prefixes) {
      if (local9.startsWith(prefix)) {
        return op.id;
      }
    }
  }
  return null;
}

export function validateOperatorForPhone(
  local9: string,
  operator: string,
  operators: GenyOperatorInfo[] = DEFAULT_GENY_OPERATORS
): { valid: boolean; error?: string } {
  const op = operators.find((item) => item.id === operator);
  if (!op) {
    return { valid: false, error: 'Opérateur invalide : choisissez mtn ou orange.' };
  }
  const matchesPrefix = op.prefixes.some((prefix) => local9.startsWith(prefix));
  if (!matchesPrefix) {
    return {
      valid: false,
      error: `Le numéro ${local9} ne correspond pas aux préfixes ${op.short}.`,
    };
  }
  return { valid: true };
}

export function computeEffectiveGenyPrice(
  plan: Pick<
    KlyoPlan,
    | 'wholesale_price'
    | 'customer_price_min'
    | 'customer_price_max'
    | 'customer_price_default'
    | 'klyo_recommended_price'
  >,
  policy?: ResellerPricingPolicy | null,
  requestedPrice?: number | null
): {
  valid: boolean;
  customerPrice: number;
  genyMargin: number;
  error?: string;
} {
  const min = Math.max(plan.wholesale_price, plan.customer_price_min);
  const max = Math.max(min, plan.customer_price_max);

  let price = plan.klyo_recommended_price ?? plan.customer_price_default;

  if (policy) {
    if (policy.mode === 'fixed_markup') {
      price = plan.wholesale_price + Math.max(0, Math.round(policy.markup_xaf));
    } else if (policy.mode === 'custom_within_bounds' && requestedPrice !== undefined && requestedPrice !== null) {
      price = requestedPrice;
    } else if (policy.allow_custom_price && requestedPrice !== undefined && requestedPrice !== null) {
      price = requestedPrice;
    }
  } else if (requestedPrice !== undefined && requestedPrice !== null) {
    price = requestedPrice;
  }

  // Clamp policy-derived defaults safely inside Geny bounds unless explicitly requested out-of-range
  if (requestedPrice !== undefined && requestedPrice !== null && (!policy || policy.allow_custom_price || policy.mode === 'custom_within_bounds')) {
    if (!Number.isInteger(requestedPrice)) {
      return {
        valid: false,
        customerPrice: 0,
        genyMargin: 0,
        error: 'Le montant transmis à Geny doit être un entier en FCFA.',
      };
    }
    if (requestedPrice < min || requestedPrice > max) {
      return {
        valid: false,
        customerPrice: requestedPrice,
        genyMargin: 0,
        error: `Le prix transmis (${requestedPrice} FCFA) doit être compris entre ${min} et ${max} FCFA.`,
      };
    }
    price = requestedPrice;
  } else {
    price = Math.min(max, Math.max(min, Math.round(price)));
  }

  return {
    valid: true,
    customerPrice: price,
    genyMargin: price - plan.wholesale_price,
  };
}

export function computeFinancialBreakdown(params: {
  wholesalePrice: number;
  customerPriceSentToGeny: number;
  resellerDeclaredSalePrice: number | null;
}): {
  wholesalePrice: number;
  customerPriceSentToGeny: number;
  genyEarningsMargin: number;
  resellerDeclaredSalePrice: number | null;
  resellerEstimatedMargin: number | null;
} {
  const genyEarningsMargin = params.customerPriceSentToGeny - params.wholesalePrice;
  const resellerEstimatedMargin =
    params.resellerDeclaredSalePrice !== null && params.resellerDeclaredSalePrice !== undefined
      ? params.resellerDeclaredSalePrice - params.customerPriceSentToGeny
      : null;

  return {
    wholesalePrice: params.wholesalePrice,
    customerPriceSentToGeny: params.customerPriceSentToGeny,
    genyEarningsMargin,
    resellerDeclaredSalePrice: params.resellerDeclaredSalePrice,
    resellerEstimatedMargin,
  };
}

export function validateWebhookUrl(rawUrl: string): { valid: boolean; error?: string } {
  if (!rawUrl || rawUrl.length > 300) {
    return { valid: false, error: 'URL webhook requise (300 caractères maximum).' };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, error: 'Format d’URL invalide.' };
  }
  if (parsed.protocol !== 'https:') {
    return { valid: false, error: 'Le protocole HTTPS est obligatoire pour les webhooks Geny.' };
  }
  if (parsed.username || parsed.password || parsed.hash) {
    return { valid: false, error: 'L’URL webhook ne doit contenir ni identifiants ni fragment (#).' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^169\.254\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  ) {
    return { valid: false, error: 'L’hôte webhook doit être une adresse publique.' };
  }
  return { valid: true };
}

export function getPollingIntervalMs(elapsedMs: number): number {
  // Geny documentation: every 5s for the first 2 minutes, then every 30s
  return elapsedMs < 120_000 ? 5_000 : 30_000;
}

export function formatXaf(amount: number): string {
  return `${new Intl.NumberFormat('fr-FR').format(Math.round(amount))} FCFA`;
}

export function formatQuotaBytes(bytes: number | null): string {
  if (bytes === null || bytes === undefined) return 'Illimité';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) {
    return `${Number.isInteger(gb) ? gb : gb.toFixed(1)} Go`;
  }
  const mb = bytes / (1024 * 1024);
  return `${Math.round(mb)} Mo`;
}

export function formatDurationLabel(value: number, unit: string): string {
  if (unit === 'hours') return value > 1 ? `${value} heures` : `${value} heure`;
  if (unit === 'days') return value > 1 ? `${value} jours` : `${value} jour`;
  if (unit === 'months') return `${value} mois`;
  return `${value} ${unit}`;
}

export function formatPlanPriceLabel(amount: number): string {
  if (amount === 0) return 'Gratuit (0 FCFA)';
  return formatXaf(amount);
}

export function filterPlansByCategory<
  T extends Pick<KlyoPlan, 'duration_value' | 'duration_unit' | 'quota_bytes'>,
>(plans: T[], category: PlanCategoryFilter): T[] {
  if (category === 'all') return plans;
  if (category === 'unlimited') {
    return plans.filter((p) => p.quota_bytes === null);
  }
  if (category === 'short') {
    return plans.filter(
      (p) => p.duration_unit === 'hours' || (p.duration_unit === 'days' && p.duration_value <= 3)
    );
  }
  if (category === 'week') {
    return plans.filter(
      (p) => p.duration_unit === 'days' && p.duration_value > 3 && p.duration_value <= 14
    );
  }
  // month
  return plans.filter(
    (p) => p.duration_unit === 'months' || (p.duration_unit === 'days' && p.duration_value > 14)
  );
}

export function buildClientTicketMessage(params: {
  planName: string;
  code: string;
  codeKind?: 'new' | 'topup' | null;
  customerName?: string | null;
  orderRef?: string | null;
  quotaLabel?: string | null;
  durationLabel?: string | null;
}): string {
  const greeting = params.customerName?.trim()
    ? `Bonjour ${params.customerName.trim()},`
    : 'Bonjour,';
  const actionLine =
    params.codeKind === 'topup'
      ? `Votre recharge VPN *${params.planName}* a bien été appliquée.`
      : `Voici votre code d'accès VPN *${params.planName}* :`;
  const lines = [greeting, '', actionLine, `*${params.code}*`];
  const details: string[] = [];
  if (params.quotaLabel) details.push(`Volume : ${params.quotaLabel}`);
  if (params.durationLabel) details.push(`Durée : ${params.durationLabel}`);
  if (details.length > 0) {
    lines.push(details.join(' · '));
  }
  if (params.orderRef) {
    lines.push(`Référence : ${params.orderRef}`);
  }
  lines.push('', 'Merci pour votre confiance.');
  return lines.join('\n');
}

export function buildWhatsAppShareUrl(message: string, rawPhone?: string | null): string {
  const encoded = encodeURIComponent(message);
  if (rawPhone && rawPhone.trim()) {
    const cameroon = normalizeCameroonPhone(rawPhone);
    if (cameroon.valid) {
      return `https://wa.me/${cameroon.e164}?text=${encoded}`;
    }
    const digitsOnly = rawPhone.replace(/\D+/g, '');
    if (digitsOnly.length >= 9 && digitsOnly.length <= 15) {
      return `https://wa.me/${digitsOnly}?text=${encoded}`;
    }
  }
  return `https://wa.me/?text=${encoded}`;
}


export type SupportedLocale = 'en-KE' | 'sw-KE';

export const STRINGS: Record<SupportedLocale, Record<string, string>> = {
  'en-KE': {
    brand: 'MTAANEX',
    tagline: 'The infrastructure layer for African commerce.',
    promise: 'Connect. Operate. Trade. Move. Grow.',
    'nav.overview': 'Overview',
    'nav.trade': 'Trade',
    'nav.ops': 'Ops',
    'nav.flow': 'Flow',
    'nav.pay': 'Pay',
    'nav.insight': 'Insight',
    'nav.settings': 'Settings',
    'nav.admin': 'Platform Admin',
    'common.offlineWarning': 'Offline mode: viewing cached shell only. Financial writes and mutations require connectivity.',
    'common.demoBanner': 'DEMO WORKSPACE — Seeded sample organisations and simulated transactions. Strictly isolated from live records and billing.',
    'common.sandboxPayBanner': 'NON-LIVE PAYMENT CONTEXT — M-Pesa operates in Sandbox mode and manual references are unverified until reconciled. MTAANEX never holds customer funds.',
    'common.noBillingBanner': 'Billing provider not configured — plan switches track entitlements without charging.',
    'verification.pending': 'Pending Verification',
    'verification.approved': 'Verified Business',
    'verification.rejected': 'Verification Rejected',
    'verification.suspended': 'Account Suspended',
    'verification.resubmission': 'Resubmission Required',
  },
  'sw-KE': {
    brand: 'MTAANEX',
    tagline: 'Msingi wa miundombinu ya biashara barani Afrika.',
    promise: 'Unganisha. Endesha. Fanya Biashara. Safirisha. Kua.',
    'nav.overview': 'Muhtasari',
    'nav.trade': 'Biashara',
    'nav.ops': 'Uendeshaji',
    'nav.flow': 'Usafirishaji',
    'nav.pay': 'Malipo',
    'nav.insight': 'Takwimu',
    'nav.settings': 'Mipangilio',
    'nav.admin': 'Usimamizi wa Jukwaa',
    'common.offlineWarning': 'Hali ya nje ya mtandao: huwezi kuandika rekodi za kifedha bila intaneti.',
    'common.demoBanner': 'MIFANO YA DEMO — Rekodi za majaribio hazichanganywi na biashara halisi.',
    'common.sandboxPayBanner': 'M-Pesa iko kwenye hali ya Sandbox. Hakuna malipo halisi yanayotozwa.',
    'common.noBillingBanner': 'Mfumo wa malipo ya usajili haujaunganishwa bado.',
    'verification.pending': 'Inasubiri Uthibitisho',
    'verification.approved': 'Biashara Imethibitishwa',
    'verification.rejected': 'Uthibitisho Umekataliwa',
    'verification.suspended': 'Akaunti Imesimamishwa',
    'verification.resubmission': 'Wasilisha Upya',
  },
};

export function t(key: string, locale: SupportedLocale = 'en-KE'): string {
  return STRINGS[locale]?.[key] ?? STRINGS['en-KE'][key] ?? key;
}

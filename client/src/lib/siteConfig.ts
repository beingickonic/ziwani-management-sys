/** Public site & manual M-Pesa payment details. Replace placeholders via env or config before production. */
export const siteConfig = {
  farmName: 'Ziwani Poultry Farm',
  location: 'Meru, Kenya',
  phone: (import.meta.env.VITE_CONTACT_PHONE as string | undefined) || '[FARM PHONE PLACEHOLDER]',
  email: (import.meta.env.VITE_CONTACT_EMAIL as string | undefined) || '[FARM EMAIL PLACEHOLDER]',
  mpesaPaybillOrTill:
    (import.meta.env.VITE_MPESA_NUMBER as string | undefined) || '[FARM MPESA TILL / PAYBILL PLACEHOLDER]',
  mpesaAccountName:
    (import.meta.env.VITE_MPESA_ACCOUNT_NAME as string | undefined) || '[ZIWANI POULTRY FARM ACCOUNT NAME PLACEHOLDER]',
} as const;

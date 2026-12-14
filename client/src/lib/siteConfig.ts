/** Public site & manual M-Pesa payment details. Replace remaining placeholders via env or config before production. */
export const siteConfig = {
  farmName: 'Ziwani Poultry Farm',
  location: 'Meru, Kenya',
  paymentType: 'SEND_MONEY' as 'SEND_MONEY' | 'TILL' | 'PAYBILL',
  mpesaNumberRaw: (import.meta.env.VITE_MPESA_NUMBER as string | undefined) || '254728097596',
  mpesaNumberDisplay: (import.meta.env.VITE_MPESA_NUMBER_DISPLAY as string | undefined) || '0728 097 596',
  mpesaAccountName:
    (import.meta.env.VITE_MPESA_ACCOUNT_NAME as string | undefined) || '[M-PESA REGISTERED NAME]',
  phone: (import.meta.env.VITE_CONTACT_PHONE as string | undefined) || '0728 097 596',
  email: (import.meta.env.VITE_CONTACT_EMAIL as string | undefined) || '[FARM EMAIL PLACEHOLDER]',
} as const;

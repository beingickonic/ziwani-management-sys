/** Public site & manual M-Pesa payment details. Replace remaining placeholders via env or config before production. */
export const siteConfig = {
  farmName: 'Ziwani Poultry Farm',
  location: 'Meru, Kenya',
  paymentType: 'POCHI' as 'POCHI' | 'SEND_MONEY' | 'TILL' | 'PAYBILL',
  paymentMethodLabel: 'M-Pesa, Pochi la Biashara',
  mpesaNumberRaw: (import.meta.env.VITE_MPESA_NUMBER as string | undefined) || '254728097596',
  mpesaNumberDisplay: (import.meta.env.VITE_MPESA_NUMBER_DISPLAY as string | undefined) || '0728 097 596',
  mpesaAccountName:
    (import.meta.env.VITE_MPESA_ACCOUNT_NAME as string | undefined) || 'Ziwani Poultry Farm',
  phone: (import.meta.env.VITE_CONTACT_PHONE as string | undefined) || '0728 097 596',
  phoneConfigured: Boolean((import.meta.env.VITE_CONTACT_PHONE as string | undefined)?.trim()),
  email: (import.meta.env.VITE_CONTACT_EMAIL as string | undefined) || '[FARM EMAIL PLACEHOLDER]',
} as const;

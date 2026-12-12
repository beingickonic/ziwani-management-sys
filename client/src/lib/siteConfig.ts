/** Public site facts. Contact details come from env so unverified placeholders are never shown as real. */
export const siteConfig = {
  farmName: 'Ziwani Poultry Farm',
  location: 'Meru, Kenya',
  phone: (import.meta.env.VITE_CONTACT_PHONE as string | undefined) || undefined,
  email: (import.meta.env.VITE_CONTACT_EMAIL as string | undefined) || undefined,
} as const;

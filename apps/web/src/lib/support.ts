/** Where a sent support message's reply goes, for the sent page (never in the address). */
export const supportSentCookie = "support_sent";
export const maxSupportMessage = 2000;
/** Contact support's check before sending: something@something.something. */
export const looksLikeEmail = (value: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

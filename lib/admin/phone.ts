/**
 * Phone number in international form for the shipping label: "+46735540621".
 * A Swedish local number (07…) gets +46 instead of the leading 0; 0046… becomes +46….
 * Numbers that already have a country code keep it. Returns the input trimmed if it has too few digits.
 */
export function formatPhoneInternational(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  let digits = trimmed.replace(/[^\d+]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  else if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0")) digits = `46${digits.slice(1)}`;
  else if (!digits.startsWith("46") && digits.length === 9) digits = `46${digits}`; // 735540621 without the 0
  digits = digits.replace(/\D/g, "");
  // Swedish numbers written as +46 0735…: drop the extra 0.
  if (digits.startsWith("460")) digits = `46${digits.slice(3)}`;
  return digits.length >= 8 ? `+${digits}` : trimmed;
}

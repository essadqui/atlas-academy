/** Digits-only number for wa.me links ("06 12 34 56 78" -> "212612345678"), or null */
export function toWhatsAppNumber(phone) {
  let d = String(phone || '').replace(/[^\d+]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = '212' + d.slice(1);
  else if (/^[5-7]\d{8}$/.test(d)) d = '212' + d;
  return /^\d{9,15}$/.test(d) ? d : null;
}

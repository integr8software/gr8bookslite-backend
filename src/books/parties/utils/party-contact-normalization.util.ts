function normalizeOptionalContactValue(value: unknown): unknown {
  if (typeof value !== 'string' && typeof value !== 'number') return value;

  const text = String(value).trim();
  return !text || /^null$/i.test(text) ? null : text;
}

export function normalizePartyMobile(value: unknown): unknown {
  const text = normalizeOptionalContactValue(value);
  if (typeof text !== 'string') return text;
  if (text === '+63') return null;
  if (!/^\+?[\d\s().-]+$/.test(text)) return text;

  let digits = text.replace(/\D/g, '');
  if (text.startsWith('+') && !(digits.length === 12 && digits.startsWith('63'))) return text;
  if (digits.length === 12 && digits.startsWith('63')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('09')) {
    digits = digits.slice(1);
  } else if (digits.length !== 10 || !digits.startsWith('9')) {
    return text;
  }

  return `+63 ${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
}

export function normalizePartyTin(value: unknown): unknown {
  const text = normalizeOptionalContactValue(value);
  if (typeof text !== 'string') return text;
  let digits = text.replace(/\D/g, '');
  if (digits.length < 7 || /^0+$/.test(digits)) return null;
  if (!/^[\d\s-]+$/.test(text)) return text;
  const branch = /^\d{3}[\s-]+\d{3}[\s-]+\d{3}[\s-]+(\d{1,4})$/.exec(text)?.[1];
  if (branch && Number(branch) <= 999) {
    digits = digits.slice(0, 9) + String(Number(branch)).padStart(3, '0');
  }
  if (![9, 12, 14].includes(digits.length)) return text;

  return [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 9), digits.slice(9)].filter(Boolean).join('-');
}

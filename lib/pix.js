/* UltraVision - Pix (BR Code estatico, padrao EMV) */

function tlv(id, value) {
  const text = String(value);
  return `${id}${String(text.length).padStart(2, '0')}${text}`;
}

/** CRC16/CCITT-FALSE, o mesmo usado pelo BR Code. */
export function crc16(payload) {
  let crc = 0xffff;
  for (let index = 0; index < payload.length; index += 1) {
    crc ^= payload.charCodeAt(index) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizePixKey(raw) {
  const input = String(raw || '').trim();
  if (!input) return '';
  if (UUID_RE.test(input)) return input.toLowerCase();
  if (EMAIL_RE.test(input)) return input.toLowerCase();
  if (input.startsWith('+')) {
    const digits = input.replace(/\D/g, '');
    return digits ? `+${digits}` : '';
  }
  if (/^[\d\s().-]+$/.test(input)) {
    const digits = input.replace(/\D/g, '');
    if (digits.length === 11 || digits.length === 14) return digits;
    if (digits.length >= 10 && digits.length <= 13) {
      return `+${digits.startsWith('55') ? digits : `55${digits}`}`;
    }
    return digits;
  }
  return input.replace(/\s+/g, '');
}

export function normalizePixText(raw, max) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9 .-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function pixPayload({ key, name, city, amountCents, txid }) {
  const pixKey = normalizePixKey(key);
  if (!pixKey) throw new Error('Chave Pix nao configurada');
  const amount = (Math.max(0, Math.round(Number(amountCents) || 0)) / 100).toFixed(2);
  const reference = String(txid || '***').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***';
  const merchant = tlv('00', 'br.gov.bcb.pix') + tlv('01', pixKey);
  const base =
    tlv('00', '01') +
    tlv('26', merchant) +
    tlv('52', '0000') +
    tlv('53', '986') +
    tlv('54', amount) +
    tlv('58', 'BR') +
    tlv('59', normalizePixText(name, 25) || 'ULTRAVISION') +
    tlv('60', normalizePixText(city, 15) || 'SAO PAULO') +
    tlv('62', tlv('05', reference)) +
    '6304';
  return base + crc16(base);
}

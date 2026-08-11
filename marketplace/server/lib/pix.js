// Gera o "copia e cola" do Pix estatico (BR Code / EMV MPM), com CRC16.
// Referencia: Manual do BR Code do Banco Central.

// Campo EMV no formato TLV: id(2) + tamanho(2) + valor.
function tlv(id, value) {
  const v = String(value);
  const len = String(v.length).padStart(2, '0');
  return `${id}${len}${v}`;
}

// CRC16/CCITT-FALSE (polinomio 0x1021, inicial 0xFFFF).
function crc16(payload) {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

// Remove acentos e caracteres nao imprimiveis (o BR Code aceita ASCII).
// NFD separa a letra do acento; o filtro ASCII abaixo descarta os acentos.
function ascii(s, max) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[^\x20-\x7E]/g, '')
    .trim()
    .slice(0, max);
}

/**
 * Monta o payload Pix (copia e cola).
 * @param {object} p
 * @param {string} p.key    chave Pix do recebedor
 * @param {string} p.name   nome do recebedor (<=25)
 * @param {string} p.city   cidade do recebedor (<=15)
 * @param {number|null} [p.amount]  valor; omitido se null/0
 * @param {string} [p.txid] identificador (alfanumerico, <=25)
 * @param {string} [p.description] descricao opcional (<=40)
 * @returns {string}
 */
export function buildPixPayload({ key, name, city, amount, txid = '***', description } = {}) {
  if (!key) throw new Error('PIX_KEY nao configurada');

  const gui = tlv('00', 'br.gov.bcb.pix');
  const chave = tlv('01', ascii(key, 77));
  const desc = description ? tlv('02', ascii(description, 40)) : '';
  const merchantAccount = tlv('26', gui + chave + desc);

  const txidClean = (ascii(txid, 25).replace(/[^A-Za-z0-9]/g, '') || '***').slice(0, 25);
  const additionalData = tlv('62', tlv('05', txidClean));

  const amountField = amount != null && Number(amount) > 0 ? tlv('54', Number(amount).toFixed(2)) : '';

  const partial =
    tlv('00', '01') + // Payload Format Indicator
    merchantAccount + // 26 Merchant Account Information (Pix)
    tlv('52', '0000') + // Merchant Category Code
    tlv('53', '986') + // Moeda: BRL
    amountField + // 54 Valor (opcional)
    tlv('58', 'BR') + // Pais
    tlv('59', ascii(name, 25) || 'RECEBEDOR') + // Nome do recebedor
    tlv('60', ascii(city, 15) || 'CIDADE') + // Cidade
    additionalData + // 62 txid
    '6304'; // id + tamanho do CRC (calculado sobre isto tudo)

  return partial + crc16(partial);
}

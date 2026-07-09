// Validacao de CPF (apenas digitos verificadores) e mascaramento para exibicao.
// O CPF completo NUNCA e persistido, logado nem retornado — so a versao mascarada.

export function onlyDigits(s) {
  return String(s || '').replace(/\D/g, '');
}

export function isValidCpf(cpf) {
  const c = onlyDigits(cpf);
  if (c.length !== 11) return false;
  if (/^(\d)\1{10}$/.test(c)) return false; // rejeita todos os digitos iguais

  const digit = (len) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(c[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return digit(9) === Number(c[9]) && digit(10) === Number(c[10]);
}

// Mostra apenas os 3 primeiros e os 2 ultimos digitos: 123.***.***-09
export function maskCpf(cpf) {
  const c = onlyDigits(cpf);
  if (c.length !== 11) return null;
  return `${c.slice(0, 3)}.***.***-${c.slice(9)}`;
}

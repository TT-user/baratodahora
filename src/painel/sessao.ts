// Login do /painel: uma senha só (PAINEL_SENHA, nas variáveis da Vercel) e um
// cookie assinado que vale 30 dias. Trocar a senha na Vercel derruba todas as
// sessões abertas, porque a assinatura depende dela.
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

export const COOKIE = 'bdh_painel';
export const CAMINHO_COOKIE = '/api/painel';
const VALIDADE_S = 60 * 60 * 24 * 30;

const senha = () => process.env.PAINEL_SENHA?.trim() ?? '';

export const painelConfigurado = () => senha().length > 0;

function chave(): Buffer {
  return createHash('sha256')
    .update(`bdh-painel\n${senha()}\n${process.env.PAINEL_SEGREDO ?? ''}`)
    .digest();
}

const assinar = (exp: number) => createHmac('sha256', chave()).update(String(exp)).digest('base64url');

export function senhaConfere(tentativa: string): boolean {
  if (!painelConfigurado()) return false;
  const a = createHash('sha256').update(String(tentativa).trim()).digest();
  const b = createHash('sha256').update(senha()).digest();
  return timingSafeEqual(a, b);
}

export function novaSessao() {
  const exp = Math.floor(Date.now() / 1000) + VALIDADE_S;
  return { valor: `${exp}.${assinar(exp)}`, maxAge: VALIDADE_S };
}

export function sessaoValida(valor: string | undefined): boolean {
  if (!valor || !painelConfigurado()) return false;
  const [expTexto, assinatura = ''] = valor.split('.');
  const exp = Number(expTexto);
  if (!Number.isInteger(exp) || exp < Date.now() / 1000) return false;
  const certa = Buffer.from(assinar(exp));
  const veio = Buffer.from(assinatura);
  return certa.length === veio.length && timingSafeEqual(certa, veio);
}

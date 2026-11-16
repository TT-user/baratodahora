// Nome e foto do produto a partir do link da loja (o mesmo que o
// buscar_produto.py da skill faz no computador). NÃO lê preço: no Barato da
// Hora o preço só entra quando o Matheus escreve.
//
// O Mercado Livre entrega nome e foto nas meta tags. Shopee e Amazon costumam
// esconder atrás de JavaScript ou captcha: aí volta ok=false e o painel pede
// nome e foto na mão.
import { lojaPorUrl } from '../lib/catalogo.mjs';
import { ErroPainel } from './github';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const FOTO_MAX = 15 * 1024 * 1024;

function conferirLink(texto: string): URL {
  let url: URL;
  try {
    url = new URL(String(texto).trim());
  } catch {
    throw new ErroPainel('Esse link não parece um endereço completo (começando com https://).', 400);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new ErroPainel('O link precisa começar com https://', 400);
  return url;
}

async function baixarPagina(url: URL) {
  const r = await fetch(url, {
    headers: { 'User-Agent': UA, 'Accept-Language': 'pt-BR,pt;q=0.9', Accept: 'text/html,application/xhtml+xml' },
    redirect: 'follow',
    signal: AbortSignal.timeout(15_000),
  });
  if (!r.ok) throw new Error(`a loja respondeu ${r.status}`);
  const bytes = new Uint8Array(await r.arrayBuffer());
  // o Mercado Livre manda "text/html" sem charset e às vezes o texto em Latin-1
  const charset = /charset=([\w-]+)/i.exec(r.headers.get('content-type') ?? '')?.[1];
  for (const cod of [charset, 'utf-8'].filter((c): c is string => !!c)) {
    try {
      return { texto: new TextDecoder(cod, { fatal: true }).decode(bytes), final: r.url };
    } catch {
      // tenta o próximo
    }
  }
  return { texto: new TextDecoder('windows-1252').decode(bytes), final: r.url };
}

const ENTIDADES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' };
function desescapar(t: string) {
  return t.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (inteiro, e: string) => {
    if (e[0] === '#') {
      const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : inteiro;
    }
    return ENTIDADES[e.toLowerCase()] ?? inteiro;
  });
}

function meta(pagina: string, nome: string) {
  const n = nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const padrao of [
    new RegExp(`<meta[^>]+(?:property|name)="${n}"[^>]+content="([^"]*)"`, 'i'),
    new RegExp(`<meta[^>]+content="([^"]*)"[^>]+(?:property|name)="${n}"`, 'i'),
  ]) {
    const m = padrao.exec(pagina);
    if (m) return desescapar(m[1]).trim();
  }
  return '';
}

function limparTitulo(t: string) {
  return t
    .replace(/\s*[-|]\s*R\$\s*[\d.,]+.*$/, '') // " - R$ 97,81" do Mercado Livre
    .replace(/\s*\|\s*(Mercado Livre.*|Shopee.*|Amazon.*)$/i, '')
    .replace(/^Amazon\.com\.br\s*:\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Mercado Livre: a foto pequena (-O, -P) tem a versão de ~1200 px (2X_ ... -F). */
export function fotosCandidatas(url: string): string[] {
  if (!url.includes('mlstatic.com')) return [url];
  const grande = url.replace(/\/D_NQ_NP_(?!2X_)/, '/D_NQ_NP_2X_').replace(/-[A-Z]\.(webp|jpg|jpeg|png)$/, '-F.$1');
  return grande === url ? [url] : [grande, url];
}

export async function buscarProduto(link: string) {
  const url = conferirLink(link);
  const loja = lojaPorUrl(url.href);
  let pagina: string;
  let final: string;
  try {
    ({ texto: pagina, final } = await baixarPagina(url));
  } catch (e) {
    return { ok: false, loja, erro: `Não abri o link: ${e instanceof Error ? e.message : e}` };
  }
  let titulo = meta(pagina, 'og:title') || meta(pagina, 'twitter:title') || meta(pagina, 'title');
  if (!titulo) titulo = desescapar(/id="productTitle"[^>]*>\s*([^<]+)/.exec(pagina)?.[1] ?? ''); // Amazon
  let imagem = meta(pagina, 'og:image') || meta(pagina, 'twitter:image');
  if (!imagem) imagem = /data-old-hires="([^"]+)"/.exec(pagina)?.[1] ?? ''; // Amazon
  titulo = limparTitulo(titulo);
  // página de login, captcha ou "acesso negado" não é nome de produto
  if (/^(mercado livre|shopee|amazon|robot|captcha|acesso negado|access denied)\b/i.test(titulo)) titulo = '';
  return {
    ok: !!(titulo && imagem),
    loja: lojaPorUrl(final) === 'outra' ? loja : lojaPorUrl(final),
    titulo,
    fotos: imagem ? fotosCandidatas(imagem) : [],
    erro: titulo && imagem ? undefined : 'A loja não entregou nome e foto. Preencha na mão.',
  };
}

/** Baixa a foto de uma loja (tenta as candidatas em ordem). */
export async function baixarFoto(endereco: string): Promise<Buffer> {
  const url = conferirLink(endereco);
  for (const tentativa of fotosCandidatas(url.href)) {
    try {
      const r = await fetch(tentativa, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) });
      if (!r.ok) continue;
      const tamanho = Number(r.headers.get('content-length') ?? 0);
      if (tamanho > FOTO_MAX) throw new ErroPainel('A foto da loja é grande demais. Mande a foto pelo painel.', 400);
      const dados = Buffer.from(await r.arrayBuffer());
      if (dados.length > 2000 && dados.length <= FOTO_MAX) return dados;
    } catch (e) {
      if (e instanceof ErroPainel) throw e;
    }
  }
  throw new ErroPainel('Não consegui baixar a foto da loja. Escolha a foto no painel.', 400);
}

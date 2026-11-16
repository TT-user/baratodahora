// Montar e escrever o JSON de uma oferta nova. Usado pelo `npm run
// nova-oferta` (terminal) e pelo /painel (Vercel), para os dois gravarem o
// mesmo arquivo, com as mesmas regras. Sem fs nem sharp: roda em qualquer lugar.
import { LOJA, lojaPorUrl, slugify } from './catalogo.mjs';
import { ofertaSchema } from './oferta-schema.mjs';

export const PASTA_OFERTAS = 'src/content/ofertas';
export const ROTULO_PADRAO = 'Link do produto do vídeo';

/** Ordem das chaves no JSON, igual à do modelo do README. */
const ORDEM = [
  'numero',
  'slug',
  'titulo',
  'imagem',
  'categoria',
  'precoDe',
  'precoPor',
  'precoVistoEm',
  'cupom',
  'links',
  'videos',
  'publicadoEm',
  'ativo',
  'destaque',
  'nota',
];

/** Texto do JSON: chaves na ordem do modelo, cada link e os vídeos numa linha só. */
export function ofertaParaJson(dados) {
  const ordenado = {};
  for (const k of ORDEM) if (dados[k] !== undefined) ordenado[k] = dados[k];
  for (const k of Object.keys(dados)) if (!(k in ordenado)) ordenado[k] = dados[k];
  let json = JSON.stringify(ordenado, null, 2);
  json = json.replace(/\{\n\s+"loja": [\s\S]*?\n\s+\}/g, (bloco) => bloco.replace(/\n\s+/g, ' '));
  json = json.replace(/"videos": \{\n[\s\S]*?\n\s+\}/, (bloco) => bloco.replace(/\n\s+/g, ' '));
  return `${json}\n`;
}

/** "src/content/ofertas/8-body-splash.json" */
export function caminhoDaOferta(numero, slug) {
  return `${PASTA_OFERTAS}/${numero}-${slug}.json`;
}

/** Valida com o mesmo schema do site. Devolve a lista de problemas legíveis. */
export function problemasDaOferta(dados) {
  const r = ofertaSchema.safeParse(dados);
  if (r.success) return [];
  return r.error.issues.map((i) => `${i.path.join('.') || 'oferta'}: ${i.message}`);
}

/** Data de hoje e hora agora, no fuso de Brasília. */
export function agoraBrasilia(quando = new Date()) {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
    .formatToParts(quando)
    .reduce((o, p) => ({ ...o, [p.type]: p.value }), /** @type {Record<string, string>} */ ({}));
  const dia = `${partes.year}-${partes.month}-${partes.day}`;
  const hora = `${partes.hour === '24' ? '00' : partes.hour}:${partes.minute}:${partes.second}`;
  return { dia, dataHora: `${dia}T${hora}-03:00` };
}

/** "199,90", "R$ 1.299,90", "89.9" → número; vazio → undefined. */
export function lerPreco(texto) {
  if (texto == null || String(texto).trim() === '') return undefined;
  let t = String(texto).replace(/[^\d.,]/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`preço inválido: "${texto}"`);
  return Math.round(n * 100) / 100;
}

/** Número da próxima oferta, a partir dos números que já existem. */
export function proximoNumeroDe(numeros) {
  const validos = numeros.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  return validos.length ? Math.max(...validos) + 1 : 1;
}

/**
 * @typedef {{ loja?: string, url: string, rotulo?: string }} LinkEntrada
 * @typedef {{
 *   numero: number, titulo: string, categoria: string,
 *   principal: LinkEntrada, alternativas?: LinkEntrada[],
 *   precoDe?: number, precoPor?: number, cupom?: string,
 *   videos?: { tiktok?: string, youtube?: string, instagram?: string },
 *   nota?: string, destaque?: boolean, slug?: string,
 *   slugsUsados?: Set<string>, agora?: { dia: string, dataHora: string },
 * }} EntradaOferta
 */

/**
 * Monta os dados de uma oferta nova (ainda sem validar).
 * Links: { loja?, url, rotulo? }; sem loja, ela sai do endereço.
 * @param {EntradaOferta} entrada
 */
export function montarOferta({
  numero,
  titulo,
  categoria,
  principal,
  alternativas = [],
  precoDe,
  precoPor,
  cupom,
  videos = {},
  nota,
  destaque = false,
  slug,
  slugsUsados = new Set(),
  agora = agoraBrasilia(),
}) {
  let s = slug || slugify(titulo);
  if (slugsUsados.has(s)) s = `${s}-${numero}`;
  const lojaDe = (l) => l.loja ?? lojaPorUrl(l.url);
  return {
    numero,
    slug: s,
    titulo: String(titulo).trim(),
    imagem: `/ofertas/${numero}.webp`,
    categoria,
    precoDe,
    precoPor,
    precoVistoEm: precoPor ? agora.dia : undefined,
    cupom: cupom?.trim() || undefined,
    links: [
      { loja: lojaDe(principal), url: principal.url.trim(), tipo: 'principal', rotulo: principal.rotulo?.trim() || ROTULO_PADRAO },
      ...alternativas.map((l) => {
        const loja = lojaDe(l);
        return {
          loja,
          url: l.url.trim(),
          tipo: 'alternativa',
          rotulo: l.rotulo?.trim() || `Opção ${LOJA[loja].prep} ${LOJA[loja].nome}`,
        };
      }),
    ],
    videos: {
      tiktok: videos.tiktok?.trim() || '',
      youtube: videos.youtube?.trim() || '',
      instagram: videos.instagram?.trim() || '',
    },
    publicadoEm: agora.dataHora,
    ativo: true,
    destaque: !!destaque,
    nota: nota?.trim() || undefined,
  };
}

/** Mensagem de commit: "oferta #8: body splash feminino blow morango fine 180ml". */
export function mensagemDeCommit(numero, titulo) {
  let t = String(titulo).trim().toLowerCase().replace(/\s+/g, ' ');
  if (t.length > 60) {
    const corte = t.slice(0, 60);
    t = corte.slice(0, corte.lastIndexOf(' ') > 30 ? corte.lastIndexOf(' ') : 60);
  }
  return `oferta #${numero}: ${t}`;
}

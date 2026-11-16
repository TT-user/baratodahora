// O que o /painel faz: mostrar as ofertas, publicar uma nova e encerrar,
// reabrir ou destacar uma existente. As regras são as mesmas do terminal
// (src/lib/oferta-arquivo.mjs e oferta-schema.mjs).
import sharp from 'sharp';
import { CATEGORIAS, LOJAS, slugify } from '../lib/catalogo.mjs';
import { prepararFoto } from '../lib/foto-oferta.mjs';
import {
  caminhoDaOferta,
  lerPreco,
  mensagemDeCommit,
  montarOferta,
  ofertaParaJson,
  problemasDaOferta,
  proximoNumeroDe,
} from '../lib/oferta-arquivo.mjs';
import { type Arquivo, comRetentativa, commitar, ErroPainel, lerRepositorio, type OfertaNoRepo, testarEscrita } from './github';
import { baixarFoto } from './loja';

const FOTO_MAX = 12 * 1024 * 1024;

function resumo({ dados: o }: OfertaNoRepo) {
  const principal = (o.links ?? []).find((l: { tipo: string }) => l.tipo === 'principal');
  return {
    numero: Number(o.numero),
    slug: o.slug || slugify(o.titulo ?? ''),
    titulo: o.titulo,
    imagem: o.imagem,
    categoria: o.categoria,
    ativo: o.ativo !== false,
    destaque: !!o.destaque,
    publicadoEm: o.publicadoEm,
    loja: principal?.loja,
    url: principal?.url,
  };
}

const motivo = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Lista das ofertas e, com `checar`, se o token escreve e se a foto processa. */
export async function estado(checar: boolean) {
  const checagens: Record<string, true | string> = {};
  let ofertas: ReturnType<typeof resumo>[] = [];
  try {
    const repo = await lerRepositorio();
    ofertas = repo.ofertas.map(resumo).sort((a, b) => b.numero - a.numero);
    checagens.github = true;
  } catch (e) {
    checagens.github = motivo(e);
  }
  if (checar) {
    if (checagens.github === true) {
      try {
        await testarEscrita();
        checagens.escrita = true;
      } catch (e) {
        checagens.escrita = motivo(e);
      }
    }
    try {
      const teste = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#d62828' } }).png().toBuffer();
      await prepararFoto(teste);
      checagens.foto = true;
    } catch (e) {
      checagens.foto = `O servidor não conseguiu processar fotos: ${motivo(e)}`;
    }
  }
  return {
    checagens,
    ofertas,
    // sem ler o GitHub não dá para saber o número: melhor não mostrar nenhum
    proximo: checagens.github === true ? proximoNumeroDe(ofertas.map((o) => o.numero)) : null,
  };
}

const texto = (f: FormData, nome: string) => {
  const v = f.get(nome);
  return typeof v === 'string' ? v.trim() : '';
};

async function lerFoto(f: FormData): Promise<Buffer> {
  const arquivo = f.get('foto');
  let bruto: Buffer;
  if (arquivo && typeof arquivo !== 'string' && arquivo.size > 0) {
    if (arquivo.size > FOTO_MAX) throw new ErroPainel('Foto grande demais (máximo 12 MB).', 400);
    bruto = Buffer.from(await arquivo.arrayBuffer());
  } else if (texto(f, 'fotoUrl')) {
    bruto = await baixarFoto(texto(f, 'fotoUrl'));
  } else {
    throw new ErroPainel('Falta a foto do produto.', 400);
  }
  try {
    return await prepararFoto(bruto);
  } catch {
    throw new ErroPainel('Não consegui abrir essa foto. Tente outra (JPG, PNG ou WebP).', 400);
  }
}

type LinkEntrada = { loja?: string; url: string; rotulo?: string };

function lerAlternativas(f: FormData): LinkEntrada[] {
  const bruto = texto(f, 'alternativas');
  if (!bruto) return [];
  let lista: unknown;
  try {
    lista = JSON.parse(bruto);
  } catch {
    throw new ErroPainel('Lista de outros links inválida.', 400);
  }
  if (!Array.isArray(lista)) return [];
  return lista
    .filter((l): l is LinkEntrada => !!l && typeof l.url === 'string' && l.url.trim() !== '')
    .map((l) => ({
      url: l.url.trim(),
      rotulo: typeof l.rotulo === 'string' ? l.rotulo : undefined,
      loja: typeof l.loja === 'string' && (LOJAS as readonly string[]).includes(l.loja) ? l.loja : undefined,
    }));
}

function preco(valor: string, campo: string) {
  try {
    return lerPreco(valor);
  } catch {
    throw new ErroPainel(`Preço "${campo}" inválido: "${valor}".`, 400);
  }
}

/** Publica uma oferta nova: um commit com o JSON e a foto. */
export async function publicar(f: FormData) {
  const titulo = texto(f, 'titulo');
  const categoria = texto(f, 'categoria');
  const link = texto(f, 'link');
  if (!link) throw new ErroPainel('Falta o link da loja.', 400);
  if (!titulo) throw new ErroPainel('Falta o nome do produto.', 400);
  if (!(CATEGORIAS as readonly string[]).includes(categoria)) throw new ErroPainel('Escolha a categoria.', 400);

  const alternativas = lerAlternativas(f);
  const precoDe = preco(texto(f, 'de'), 'de');
  const precoPor = preco(texto(f, 'por'), 'por');
  const destaque = texto(f, 'destaque') === '1';
  const forcar = texto(f, 'forcar') === '1';
  const foto = await lerFoto(f);

  return comRetentativa(async () => {
    const { cabeca, ofertas } = await lerRepositorio();

    // toque duplo ou link repetido: avisa antes de publicar de novo
    if (!forcar) {
      const igual = ofertas.find((o) => (o.dados.links ?? []).some((l: { url: string }) => l.url === link));
      if (igual) {
        throw new ErroPainel(
          `Esse link já está na oferta #${igual.dados.numero} (${igual.dados.titulo}). Publicar de novo mesmo assim?`,
          409,
          { duplicada: Number(igual.dados.numero) },
        );
      }
    }

    const numero = proximoNumeroDe(ofertas.map((o) => o.dados.numero));
    const dados = montarOferta({
      numero,
      titulo,
      categoria,
      principal: { url: link, rotulo: texto(f, 'rotulo') || undefined },
      alternativas,
      precoDe,
      precoPor,
      cupom: texto(f, 'cupom').toUpperCase() || undefined,
      videos: { tiktok: texto(f, 'tiktok'), youtube: texto(f, 'youtube'), instagram: texto(f, 'instagram') },
      nota: texto(f, 'nota') || undefined,
      destaque,
      slugsUsados: new Set(ofertas.map((o) => o.dados.slug || slugify(o.dados.titulo ?? ''))),
    });
    const problemas = problemasDaOferta(dados);
    if (problemas.length) throw new ErroPainel(`A oferta não passou na conferência:\n• ${problemas.join('\n• ')}`, 400);

    const arquivos: Arquivo[] = [
      { caminho: caminhoDaOferta(numero, dados.slug), conteudo: ofertaParaJson(dados) },
      { caminho: `public${dados.imagem}`, conteudo: foto },
    ];
    if (destaque) {
      for (const o of ofertas) {
        if (o.dados.destaque) arquivos.push({ caminho: o.caminho, conteudo: ofertaParaJson({ ...o.dados, destaque: false }) });
      }
    }
    const commit = await commitar(cabeca, mensagemDeCommit(numero, dados.titulo), arquivos);
    return { numero, slug: dados.slug, titulo: dados.titulo, commit: commit.oid };
  });
}

type Acao = 'encerrar' | 'reabrir' | 'destaque' | 'tirar-destaque';

/** Encerrar, reabrir, pôr ou tirar o destaque: um commit com os JSON que mudaram. */
export async function alterar(corpo: { numero?: unknown; acao?: unknown }) {
  const numero = Number(corpo.numero);
  const acao = corpo.acao as Acao;
  if (!Number.isInteger(numero) || !['encerrar', 'reabrir', 'destaque', 'tirar-destaque'].includes(acao)) {
    throw new ErroPainel('Pedido inválido.', 400);
  }
  return comRetentativa(async () => {
    const { cabeca, ofertas } = await lerRepositorio();
    const alvo = ofertas.find((o) => Number(o.dados.numero) === numero);
    if (!alvo) throw new ErroPainel(`Não existe oferta #${numero}.`, 404);

    const mudancas = new Map<OfertaNoRepo, Record<string, any>>();
    const mudar = (o: OfertaNoRepo, campos: Record<string, any>) =>
      mudancas.set(o, { ...(mudancas.get(o) ?? o.dados), ...campos });

    let mensagem: string;
    if (acao === 'encerrar') {
      mudar(alvo, { ativo: false, destaque: false });
      mensagem = `oferta #${numero}: encerrada`;
    } else if (acao === 'reabrir') {
      mudar(alvo, { ativo: true });
      mensagem = `oferta #${numero}: reaberta`;
    } else if (acao === 'destaque') {
      if (alvo.dados.ativo === false) throw new ErroPainel(`A oferta #${numero} está encerrada. Reabra antes.`, 400);
      for (const o of ofertas) if (o.dados.destaque && o !== alvo) mudar(o, { destaque: false });
      mudar(alvo, { destaque: true });
      mensagem = `destaque: oferta #${numero}`;
    } else {
      mudar(alvo, { destaque: false });
      mensagem = `destaque: nenhum (saiu a #${numero})`;
    }

    const arquivos: Arquivo[] = [];
    for (const [o, dados] of mudancas) {
      const novo = ofertaParaJson(dados);
      if (novo !== ofertaParaJson(o.dados)) arquivos.push({ caminho: o.caminho, conteudo: novo });
    }
    if (!arquivos.length) return { numero, acao, mudou: false };
    await commitar(cabeca, mensagem, arquivos);
    return { numero, acao, mudou: true };
  });
}

// /api/painel/<ação>: a parte do painel que roda no servidor (função da
// Vercel). A rota só existe na Vercel e no `npm run dev`: ver
// integrations/painel.mjs. Sem PAINEL_SENHA configurada, tudo responde 503.
import type { APIContext, APIRoute } from 'astro';
import { alterar, estado, publicar } from './acoes';
import { ErroPainel } from './github';
import { buscarProduto } from './loja';
import { CAMINHO_COOKIE, COOKIE, novaSessao, painelConfigurado, senhaConfere, sessaoValida } from './sessao';

export const prerender = false;

function json(dados: unknown, status = 200) {
  return new Response(JSON.stringify(dados), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex',
    },
  });
}

const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

async function entrar({ request, cookies, url }: APIContext) {
  let senha = '';
  try {
    senha = String((await request.json())?.senha ?? '');
  } catch {
    senha = '';
  }
  if (!senhaConfere(senha)) {
    await espera(1200); // freia quem tenta adivinhar
    return json({ erro: 'Senha errada.' }, 401);
  }
  const sessao = novaSessao();
  cookies.set(COOKIE, sessao.valor, {
    path: CAMINHO_COOKIE,
    httpOnly: true,
    sameSite: 'strict',
    secure: url.protocol === 'https:',
    maxAge: sessao.maxAge,
  });
  return json({ ok: true });
}

async function rotear(ctx: APIContext, metodo: 'GET' | 'POST') {
  const acao = ctx.params.acao;
  if (!painelConfigurado()) {
    return json({ erro: 'O painel ainda não tem senha: falta a variável PAINEL_SENHA na Vercel.', configurar: true }, 503);
  }
  // pedido de outro site não manda este cabeçalho (o navegador barra sem CORS)
  if (metodo === 'POST' && ctx.request.headers.get('x-painel') !== '1') return json({ erro: 'Pedido recusado.' }, 403);

  if (metodo === 'POST' && acao === 'entrar') return entrar(ctx);
  if (metodo === 'POST' && acao === 'sair') {
    ctx.cookies.delete(COOKIE, { path: CAMINHO_COOKIE });
    return json({ ok: true });
  }
  if (!sessaoValida(ctx.cookies.get(COOKIE)?.value)) return json({ erro: 'Entre com a senha.', entrar: true }, 401);

  switch (`${metodo} ${acao}`) {
    case 'GET estado':
      return json(await estado(ctx.url.searchParams.get('checar') === '1'));
    case 'GET buscar':
      return json(await buscarProduto(ctx.url.searchParams.get('url') ?? ''));
    case 'POST publicar':
      return json(await publicar(await ctx.request.formData()));
    case 'POST alterar':
      return json(await alterar(await ctx.request.json()));
  }
  return json({ erro: 'Ação desconhecida.' }, 404);
}

async function seguro(ctx: APIContext, metodo: 'GET' | 'POST') {
  try {
    return await rotear(ctx, metodo);
  } catch (e) {
    if (e instanceof ErroPainel) return json({ ...e.extra, erro: e.message }, e.status);
    console.error('[painel]', e);
    return json({ erro: `Erro inesperado: ${e instanceof Error ? e.message : String(e)}` }, 500);
  }
}

export const GET: APIRoute = (ctx) => seguro(ctx, 'GET');
export const POST: APIRoute = (ctx) => seguro(ctx, 'POST');

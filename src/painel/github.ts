// O /painel não tem banco de dados: as ofertas continuam sendo os JSON do
// repositório. Ele lê a pasta das ofertas e grava um commit no `main` pela
// API do GitHub; a Vercel vê o commit e publica, como num `git push`.
//
// Variáveis (na Vercel):
//   GITHUB_TOKEN  token "fine-grained" só deste repositório, com
//                 Contents: Read and write (ver README, seção Painel)
//   GITHUB_REPO   opcional, "dono/nome"; sem ela, usa o repositório que a
//                 Vercel informa, e por último o padrão abaixo
//   GITHUB_RAMO   opcional, padrão "main"
import { PASTA_OFERTAS } from '../lib/oferta-arquivo.mjs';

// GITHUB_API só serve para teste local (um GitHub de mentira); na Vercel, não defina.
const API = process.env.GITHUB_API?.replace(/\/+$/, '') || 'https://api.github.com';
const REPO_PADRAO = 'TT-user/baratodahora';

export class ErroPainel extends Error {
  status: number;
  extra: Record<string, unknown>;
  /** `extra` vai junto na resposta (ex.: { duplicada: 7 }). */
  constructor(mensagem: string, status = 500, extra: Record<string, unknown> = {}) {
    super(mensagem);
    this.status = status;
    this.extra = extra;
  }
}

/** O `main` andou entre a leitura e o commit (outra publicação ao mesmo tempo). */
export class Conflito extends Error {}

function config() {
  const token = process.env.GITHUB_TOKEN?.trim();
  const daVercel =
    process.env.VERCEL_GIT_REPO_OWNER && process.env.VERCEL_GIT_REPO_SLUG
      ? `${process.env.VERCEL_GIT_REPO_OWNER}/${process.env.VERCEL_GIT_REPO_SLUG}`
      : '';
  const repo = process.env.GITHUB_REPO?.trim() || daVercel || REPO_PADRAO;
  const ramo = process.env.GITHUB_RAMO?.trim() || 'main';
  if (!token) throw new ErroPainel('Falta o GITHUB_TOKEN nas variáveis da Vercel (veja o README, seção Painel).', 503);
  const [dono, nome] = repo.split('/');
  return { token, repo, dono, nome, ramo };
}

function cabecalhos(token: string) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'barato-da-hora-painel',
    'Content-Type': 'application/json',
  };
}

function erroDoGitHub(status: number, mensagem: string) {
  if (status === 401) {
    return new ErroPainel('O GitHub recusou o token (GITHUB_TOKEN errado ou vencido). Gere outro e troque na Vercel.', 502);
  }
  if (status === 403 || status === 404) {
    return new ErroPainel(
      `O token não tem acesso de escrita ao repositório; ele precisa de "Contents: Read and write". (GitHub: ${mensagem})`,
      502,
    );
  }
  return new ErroPainel(`O GitHub deu erro ${status}: ${mensagem}`, 502);
}

async function chamar(caminho: string, corpo?: unknown): Promise<any> {
  const c = config();
  const r = await fetch(`${API}${caminho}`, {
    method: corpo === undefined ? 'GET' : 'POST',
    headers: cabecalhos(c.token),
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
    signal: AbortSignal.timeout(20_000),
  });
  const texto = await r.text();
  let json: any = null;
  try {
    json = texto ? JSON.parse(texto) : null;
  } catch {
    json = null;
  }
  if (!r.ok) throw erroDoGitHub(r.status, json?.message ?? texto.slice(0, 200));
  return json;
}

async function graphql(query: string, variables: Record<string, unknown>): Promise<any> {
  const r = await chamar('/graphql', { query, variables });
  if (r?.errors?.length) {
    const msg = r.errors.map((e: { message: string }) => e.message).join('; ');
    if (/expected branch to point to/i.test(msg)) throw new Conflito(msg);
    if (r.errors.some((e: { type?: string }) => e.type === 'FORBIDDEN' || e.type === 'NOT_FOUND')) throw erroDoGitHub(403, msg);
    throw new ErroPainel(`O GitHub recusou: ${msg}`, 502);
  }
  return r.data;
}

export type OfertaNoRepo = { caminho: string; dados: Record<string, any> };

/** O commit atual do `main` e todos os JSON de oferta dele, numa chamada só. */
export async function lerRepositorio(): Promise<{ cabeca: string; ofertas: OfertaNoRepo[] }> {
  const c = config();
  const data = await graphql(
    `query Ofertas($dono: String!, $nome: String!, $ref: String!, $pasta: String!) {
      repository(owner: $dono, name: $nome) {
        ref(qualifiedName: $ref) {
          target {
            ... on Commit {
              oid
              file(path: $pasta) {
                object { ... on Tree { entries { name object { ... on Blob { text } } } } }
              }
            }
          }
        }
      }
    }`,
    { dono: c.dono, nome: c.nome, ref: `refs/heads/${c.ramo}`, pasta: PASTA_OFERTAS },
  );
  const alvo = data?.repository?.ref?.target;
  if (!alvo?.oid) throw new ErroPainel(`Não achei o ramo "${c.ramo}" em ${c.repo}.`, 502);
  const entradas: { name: string; object?: { text?: string | null } }[] = alvo.file?.object?.entries ?? [];
  const ofertas: OfertaNoRepo[] = [];
  for (const e of entradas) {
    if (!e.name.endsWith('.json') || typeof e.object?.text !== 'string') continue;
    try {
      ofertas.push({ caminho: `${PASTA_OFERTAS}/${e.name}`, dados: JSON.parse(e.object.text) });
    } catch {
      // JSON quebrado no repositório: o build já reclama dele; aqui só pula
    }
  }
  return { cabeca: alvo.oid, ofertas };
}

export type Arquivo = { caminho: string; conteudo: Buffer | string };

/**
 * Um commit no `main` com estes arquivos. Se o `main` andou desde `cabeca`,
 * lança Conflito (quem chamou relê e tenta de novo).
 */
export async function commitar(cabeca: string, mensagem: string, arquivos: Arquivo[]) {
  const c = config();
  const data = await graphql(
    `mutation Commit($input: CreateCommitOnBranchInput!) {
      createCommitOnBranch(input: $input) { commit { oid url } }
    }`,
    {
      input: {
        branch: { repositoryNameWithOwner: c.repo, branchName: c.ramo },
        message: { headline: mensagem, body: 'Publicado pelo painel (/painel).' },
        expectedHeadOid: cabeca,
        fileChanges: {
          additions: arquivos.map((a) => ({
            path: a.caminho,
            contents: (typeof a.conteudo === 'string' ? Buffer.from(a.conteudo, 'utf8') : a.conteudo).toString('base64'),
          })),
        },
      },
    },
  );
  const commit = data?.createCommitOnBranch?.commit;
  if (!commit?.oid) throw new ErroPainel('O GitHub não confirmou o commit.', 502);
  return { oid: commit.oid as string, url: commit.url as string };
}

/** Confere se o token escreve: cria um blob solto (não entra em commit nenhum). */
export async function testarEscrita() {
  const c = config();
  await chamar(`/repos/${c.repo}/git/blobs`, { content: 'teste de escrita do painel', encoding: 'utf-8' });
}

/** Relê e tenta de novo quando duas publicações batem ao mesmo tempo. */
export async function comRetentativa<T>(tarefa: () => Promise<T>, vezes = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await tarefa();
    } catch (e) {
      if (!(e instanceof Conflito) || i >= vezes) {
        if (e instanceof Conflito) throw new ErroPainel('O site mudou durante a publicação. Tente de novo.', 409);
        throw e;
      }
    }
  }
}

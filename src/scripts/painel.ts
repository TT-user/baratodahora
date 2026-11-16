// Painel de publicação (/painel). Fala com a API em /api/painel/<ação>
// (src/painel/api.ts), que grava a oferta no GitHub; a Vercel publica.
import { LOJA, lojaPorUrl, miniatura } from '../lib/catalogo.mjs';

type Oferta = {
  numero: number;
  slug: string;
  titulo: string;
  imagem: string;
  categoria: string;
  ativo: boolean;
  destaque: boolean;
  publicadoEm?: string;
  loja?: keyof typeof LOJA;
  url?: string;
};
type Estado = { checagens: Record<string, true | string>; ofertas: Oferta[]; proximo: number | null };
type Resposta = { erro?: string; [chave: string]: any };

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const espera = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
const ROTULO_ACHADO = 'Link do achado';
const ROTULO_VIDEO = 'Link do produto do vídeo';

/* ---------- conversa com a API ---------- */
async function api(
  acao: string,
  { metodo, corpo, form, busca }: { metodo?: 'GET' | 'POST'; corpo?: unknown; form?: FormData; busca?: Record<string, string> } = {},
): Promise<{ status: number; dados: Resposta }> {
  const url = new URL(`/api/painel/${acao}`, location.origin);
  for (const [k, v] of Object.entries(busca ?? {})) url.searchParams.set(k, v);
  const headers: Record<string, string> = { 'x-painel': '1' };
  let body: BodyInit | undefined;
  if (form) body = form;
  else if (corpo !== undefined) {
    body = JSON.stringify(corpo);
    headers['Content-Type'] = 'application/json';
  }
  let r: Response;
  try {
    r = await fetch(url, {
      method: metodo ?? (body ? 'POST' : 'GET'),
      headers,
      body,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch {
    return { status: 0, dados: { erro: 'Sem conexão. Confira a internet e tente de novo.' } };
  }
  try {
    return { status: r.status, dados: await r.json() };
  } catch {
    const erro =
      r.status === 404
        ? 'A API do painel não respondeu. Ela só funciona no site publicado na Vercel.'
        : `O servidor respondeu de um jeito estranho (${r.status}). Tente de novo.`;
    return { status: r.status, dados: { erro } };
  }
}

/* ---------- toast e copiar ---------- */
let tempoToast: number | undefined;
function toast(msg: string) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('on');
  clearTimeout(tempoToast);
  tempoToast = window.setTimeout(() => el.classList.remove('on'), 2800);
}
async function copiar(texto: string) {
  try {
    await navigator.clipboard.writeText(texto);
    toast('Copiado!');
  } catch {
    window.prompt('Copie o link:', texto);
  }
}

/* ---------- telas ---------- */
function mostrar(tela: 'config' | 'entrar' | 'painel', msg?: string) {
  $('carregando').hidden = true;
  $('tela-config').hidden = tela !== 'config';
  $('tela-entrar').hidden = tela !== 'entrar';
  $('tela-painel').hidden = tela !== 'painel';
  $('sair').hidden = tela !== 'painel';
  if (tela === 'config') $('config-msg').textContent = msg ?? '';
  if (tela === 'entrar') $<HTMLInputElement>('senha').focus();
}

let estado: Estado | null = null;

async function carregar(checar: boolean) {
  const { status, dados } = await api('estado', { busca: checar ? { checar: '1' } : {} });
  if (status === 401) return mostrar('entrar');
  if (dados.erro) {
    if (estado) return toast(dados.erro);
    return mostrar('config', dados.erro);
  }
  estado = dados as Estado;
  mostrar('painel');
  if (checar) mostrarAvisos(estado.checagens);
  mostrarNumero();
  desenharLista();
}

const NOMES_CHECAGEM: Record<string, string> = {
  github: 'Leitura do GitHub',
  escrita: 'Gravação no GitHub',
  foto: 'Processamento de fotos',
};
function mostrarAvisos(checagens: Record<string, true | string>) {
  const caixa = $('avisos');
  caixa.replaceChildren();
  for (const [chave, valor] of Object.entries(checagens)) {
    if (valor === true) continue;
    const aviso = document.createElement('div');
    aviso.className = 'pn-aviso';
    const b = document.createElement('b');
    b.textContent = `⚠ ${NOMES_CHECAGEM[chave] ?? chave}: com problema`;
    aviso.append(b, valor);
    caixa.append(aviso);
  }
}

function mostrarNumero() {
  const proximo = estado?.proximo;
  const n = $('num');
  n.textContent = proximo ? `#${proximo}` : '';
  n.hidden = !proximo;
  if (!publicando) $('publicar').textContent = proximo ? `Publicar oferta #${proximo}` : 'Publicar oferta';
}

/* ---------- login ---------- */
$('tela-entrar').addEventListener('submit', async (e) => {
  e.preventDefault();
  const botao = $<HTMLButtonElement>('entrar');
  const erro = $('entrar-erro');
  botao.disabled = true;
  erro.hidden = true;
  const { dados } = await api('entrar', { corpo: { senha: $<HTMLInputElement>('senha').value } });
  botao.disabled = false;
  if (dados.erro) {
    erro.textContent = dados.erro;
    erro.hidden = false;
    return;
  }
  $<HTMLInputElement>('senha').value = '';
  await carregar(true);
});

$('sair').addEventListener('click', async () => {
  await api('sair', { metodo: 'POST' });
  estado = null;
  mostrar('entrar');
});

/* ---------- campos ---------- */
const campo = (id: string) => $<HTMLInputElement>(id);
const link = campo('link');
const titulo = campo('titulo');
const rotulo = campo('rotulo');
const linkInfo = $('link-info');
const fotoInfo = $('foto-info');
const fotoImg = $<HTMLImageElement>('foto-img');

function dica(el: HTMLElement, texto: string, tipo: '' | 'ok' | 'ruim' = '') {
  el.textContent = texto;
  el.classList.toggle('ok', tipo === 'ok');
  el.classList.toggle('ruim', tipo === 'ruim');
}

const pareceLink = (v: string) => /^https?:\/\/[^\s/]+\.[^\s]+$/i.test(v.trim());
const nomeDaLoja = (url: string) => {
  const l = lojaPorUrl(url);
  return l === 'outra' ? 'Loja não reconhecida (vai como “loja”)' : LOJA[l].nome;
};

/* título: contador e categoria sugerida */
const PISTAS: [RegExp, string][] = [
  [/\b(pet|cachorr|c[aã]es|gat[oa]s?\b|ra[cç][aã]o|coleira|aqu[aá]rio|arranhador)/i, 'pet'],
  [/\b(beb[eê]|infantil|crian[cç]a|brinquedo|fralda|mamadeira|chupeta)/i, 'infantil'],
  [/\b(carro|automotiv|veicular|pneu|moto\b|volante|retrovisor|para-?brisa|partida|vidros?\b|farol)/i, 'carro'],
  [/\b(furadeira|parafusadeira|serra\b|alicate|ferrament|trena|esmerilhadeira|chave (de|inglesa)|n[ií]vel a laser)/i, 'ferramentas'],
  [/\b(body splash|perfume|shampoo|condicionador|s[ée]rum|hidratante|maquiagem|batom|cabelo|unhas?\b|depila|skin ?care|secador|chapinha|protetor solar|creme)/i, 'beleza'],
  [/\b(panela|frigideira|air ?fryer|cozinha|liquidificador|facas?\b|talher|potes?\b|garrafa|cafeteira|churrasqueira|utens[ií]lio|mixer|t[aá]bua|marmita)/i, 'cozinha'],
  [/\b(fone|bluetooth|usb|carregador|celular|smart|cabo\b|c[aâ]mera|caixa de som|teclado|mouse|notebook|tablet|power ?bank|hub\b|wi-?fi)/i, 'tech'],
  [/\b(organizador|cortina|tapete|len[cç]ol|travesseiro|limpeza|vassoura|mop\b|banheiro|decora|lumin[aá]ria|toalha|cabide|edredom|l[aâ]mpada)/i, 'casa'],
];
let categoriaEscolhida = false;
const radiosCategoria = () => [...document.querySelectorAll<HTMLInputElement>('input[name="categoria"]')];

function sugerirCategoria() {
  if (categoriaEscolhida) return;
  const achada = PISTAS.find(([re]) => re.test(titulo.value))?.[1];
  for (const r of radiosCategoria()) r.checked = r.value === achada;
  $('cat-dica').textContent = achada ? '(sugerida, confira)' : '';
}
function atualizarTitulo() {
  $('titulo-conta').textContent = String(titulo.value.length);
  titulo.removeAttribute('aria-invalid');
  sugerirCategoria();
}
titulo.addEventListener('input', atualizarTitulo);
for (const r of radiosCategoria()) {
  r.addEventListener('change', () => {
    categoriaEscolhida = true;
    $('cat-dica').textContent = '';
  });
}

/* texto do botão acompanha o vídeo, até a pessoa mexer nele */
let rotuloMexido = false;
rotulo.addEventListener('input', () => (rotuloMexido = true));
const videos = ['tiktok', 'youtube', 'instagram'].map(campo);
for (const v of videos) {
  v.addEventListener('input', () => {
    if (rotuloMexido) return;
    rotulo.value = videos.some((x) => x.value.trim()) ? ROTULO_VIDEO : ROTULO_ACHADO;
  });
}

/* ---------- link: puxa nome e foto da loja ---------- */
let ultimoBuscado = '';
let tempoLink: number | undefined;

async function aoMudarLink() {
  const v = link.value.trim();
  link.removeAttribute('aria-invalid');
  if (!v) return dica(linkInfo, 'Cole o link: o nome e a foto vêm sozinhos quando a loja deixa (Mercado Livre deixa).');
  if (!pareceLink(v)) return dica(linkInfo, 'O link precisa começar com https://', 'ruim');
  if (v === ultimoBuscado) return;
  ultimoBuscado = v;
  const loja = nomeDaLoja(v);
  if (titulo.value.trim() && foto) return dica(linkInfo, loja);
  dica(linkInfo, `${loja} · puxando nome e foto da loja…`);
  const { dados } = await api('buscar', { busca: { url: v } });
  if (link.value.trim() !== v) return; // trocaram o link no meio
  const pegou: string[] = [];
  if (dados.titulo && !titulo.value.trim()) {
    titulo.value = dados.titulo;
    atualizarTitulo();
    pegou.push('nome');
  }
  if (Array.isArray(dados.fotos) && dados.fotos.length && !foto) {
    if (await usarFotoDaLoja(dados.fotos)) pegou.push('foto');
  }
  if (pegou.length) {
    dica(linkInfo, `${loja} · ${pegou.join(' e ')} puxados da loja. Confira e encurte o nome se precisar.`, 'ok');
  } else if (dados.erro) {
    dica(linkInfo, `${loja} · ${dados.erro}`, 'ruim');
  } else {
    dica(linkInfo, loja);
  }
}
link.addEventListener('input', () => {
  clearTimeout(tempoLink);
  tempoLink = window.setTimeout(aoMudarLink, 600);
});
link.addEventListener('paste', () => {
  clearTimeout(tempoLink);
  tempoLink = window.setTimeout(aoMudarLink, 50);
});

$('colar-link').addEventListener('click', async () => {
  try {
    const t = (await navigator.clipboard.readText()).trim();
    if (!t) return toast('A área de transferência está vazia.');
    link.value = t;
    await aoMudarLink();
  } catch {
    link.focus();
    toast('Toque e segure no campo para colar.');
  }
});

/* ---------- foto ---------- */
type Foto = { tipo: 'arquivo'; blob: Blob; url: string } | { tipo: 'loja'; url: string };
let foto: Foto | null = null;

function definirFoto(nova: Foto | null) {
  if (foto?.tipo === 'arquivo') URL.revokeObjectURL(foto.url);
  foto = nova;
  fotoImg.hidden = !nova;
  $('foto-vazia').hidden = !!nova;
  $('tirar-foto').hidden = !nova;
  if (nova) {
    fotoImg.src = nova.url;
    $('foto-area').removeAttribute('aria-invalid');
    dica(fotoInfo, nova.tipo === 'loja' ? 'Foto da loja. Se não for a certa, escolha outra.' : 'Foto escolhida. No site ela sai quadrada, com fundo branco.', 'ok');
  } else {
    fotoImg.removeAttribute('src');
    dica(fotoInfo, 'Pode arrastar a imagem aqui ou colar com Ctrl+V.');
  }
}

function carregaImagem(url: string) {
  return new Promise<boolean>((ok) => {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.onload = () => ok(img.naturalWidth > 0);
    img.onerror = () => ok(false);
    img.src = url;
  });
}

async function usarFotoDaLoja(candidatas: string[]) {
  for (const url of candidatas) {
    if (await carregaImagem(url)) {
      if (!foto) definirFoto({ tipo: 'loja', url });
      return true;
    }
  }
  return false;
}

/** Fotos de celular passam de 5 MB: reduz para no máximo 1600 px antes de enviar. */
async function encolher(arquivo: Blob): Promise<Blob> {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const escala = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * escala));
    const h = Math.max(1, Math.round(img.naturalHeight * escala));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('sem canvas');
    ctx.fillStyle = '#ffffff'; // PNG transparente fica com fundo branco, como no site
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    return await new Promise<Blob>((ok, falha) =>
      canvas.toBlob((b) => (b ? ok(b) : falha(new Error('não gerou a imagem'))), 'image/jpeg', 0.9),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function usarArquivo(arquivo: Blob | null | undefined) {
  if (!arquivo) return;
  if (arquivo.type && !arquivo.type.startsWith('image/')) return toast('Isso não é uma imagem.');
  dica(fotoInfo, 'Preparando a foto…');
  try {
    const blob = await encolher(arquivo);
    definirFoto({ tipo: 'arquivo', blob, url: URL.createObjectURL(blob) });
  } catch {
    dica(fotoInfo, 'Não consegui abrir essa foto. Tente JPG, PNG ou WebP (ou um print dela).', 'ruim');
  }
}

$<HTMLInputElement>('foto-arquivo').addEventListener('change', (e) => {
  const input = e.currentTarget as HTMLInputElement;
  usarArquivo(input.files?.[0]);
  input.value = '';
});
$('tirar-foto').addEventListener('click', () => definirFoto(null));

$('colar-foto').addEventListener('click', async () => {
  try {
    for (const item of await navigator.clipboard.read()) {
      const tipo = item.types.find((t) => t.startsWith('image/'));
      if (tipo) return usarArquivo(await item.getType(tipo));
    }
    toast('Não tem imagem copiada. Copie a foto e tente de novo.');
  } catch {
    toast('O navegador não deixou ler a imagem. Use “Escolher foto” ou Ctrl+V.');
  }
});

// Ctrl+V de imagem em qualquer lugar do painel
document.addEventListener('paste', (e) => {
  if ($('tela-painel').hidden) return;
  const item = [...(e.clipboardData?.items ?? [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'));
  if (!item) return;
  e.preventDefault();
  usarArquivo(item.getAsFile());
});

const areaFoto = $('foto-area');
areaFoto.addEventListener('dragover', (e) => {
  e.preventDefault();
  areaFoto.classList.add('arrastando');
});
areaFoto.addEventListener('dragleave', () => areaFoto.classList.remove('arrastando'));
areaFoto.addEventListener('drop', async (e) => {
  e.preventDefault();
  areaFoto.classList.remove('arrastando');
  const arquivo = e.dataTransfer?.files?.[0];
  if (arquivo) return usarArquivo(arquivo);
  // imagem arrastada de outra aba: vem como endereço
  const url = e.dataTransfer?.getData('text/uri-list') || e.dataTransfer?.getData('text/plain');
  if (url && pareceLink(url) && (await carregaImagem(url))) definirFoto({ tipo: 'loja', url });
});

/* ---------- outros links ---------- */
const alts = $('alts');
function novaAlternativa() {
  const tpl = $<HTMLTemplateElement>('tpl-alt');
  const linha = tpl.content.firstElementChild!.cloneNode(true) as HTMLElement;
  linha.querySelector('[data-remover]')!.addEventListener('click', () => linha.remove());
  alts.append(linha);
  linha.querySelector<HTMLInputElement>('[data-campo="url"]')!.focus();
}
$('add-alt').addEventListener('click', novaAlternativa);
const lerAlternativas = () =>
  [...alts.querySelectorAll<HTMLElement>('.pn-alt')]
    .map((linha) => ({
      url: linha.querySelector<HTMLInputElement>('[data-campo="url"]')!.value.trim(),
      rotulo: linha.querySelector<HTMLInputElement>('[data-campo="rotulo"]')!.value.trim() || undefined,
    }))
    .filter((l) => l.url);

/* ---------- publicar ---------- */
let publicando = false;
const form = $<HTMLFormElement>('form');
const erroForm = $('form-erro');
const botaoPublicar = $<HTMLButtonElement>('publicar');

function falhar(msg: string, alvo?: HTMLElement) {
  erroForm.textContent = msg;
  erroForm.hidden = false;
  if (alvo) {
    alvo.setAttribute('aria-invalid', 'true');
    alvo.scrollIntoView({ block: 'center', behavior: 'smooth' });
    if (alvo instanceof HTMLInputElement) alvo.focus({ preventScroll: true });
  }
}

/** O que falta antes de publicar (a mensagem e onde está), ou null se está tudo certo. */
function oQueFalta(): [string, HTMLElement?] | null {
  if (!pareceLink(link.value)) return ['Cole o link da loja (começando com https://).', link];
  if (!foto) return ['Falta a foto do produto.', areaFoto];
  if (titulo.value.trim().length < 3) return ['Escreva o nome do produto.', titulo];
  if (!radiosCategoria().some((r) => r.checked)) return ['Escolha a categoria.', form.querySelector<HTMLElement>('.pn-chips')!];
  const video = videos.find((v) => v.value.trim() && !pareceLink(v.value));
  if (video) return ['O link do vídeo precisa começar com https://', video];
  const alt = lerAlternativas().find((a) => !pareceLink(a.url));
  if (alt) return [`O link “${alt.url}” precisa começar com https://`];
  return null;
}

function conferir(): boolean {
  erroForm.hidden = true;
  const falta = oQueFalta();
  if (!falta) return true;
  const [msg, alvo] = falta;
  if (!alvo || $('mais').contains(alvo)) $<HTMLDetailsElement>('mais').open = true;
  falhar(msg, alvo);
  return false;
}

async function publicar(forcar = false) {
  if (publicando || !conferir() || !foto) return;
  const fd = new FormData();
  fd.set('link', link.value.trim());
  fd.set('titulo', titulo.value.trim());
  fd.set('categoria', radiosCategoria().find((r) => r.checked)!.value);
  fd.set('rotulo', rotulo.value.trim());
  for (const id of ['de', 'por', 'cupom', 'nota', 'tiktok', 'youtube', 'instagram']) fd.set(id, campo(id).value.trim());
  fd.set('alternativas', JSON.stringify(lerAlternativas()));
  if (campo('destaque').checked) fd.set('destaque', '1');
  if (forcar) fd.set('forcar', '1');
  if (foto.tipo === 'arquivo') fd.set('foto', foto.blob, 'foto.jpg');
  else fd.set('fotoUrl', foto.url);

  publicando = true;
  botaoPublicar.disabled = true;
  botaoPublicar.textContent = 'Publicando…';
  const { status, dados } = await api('publicar', { form: fd });
  publicando = false;
  botaoPublicar.disabled = false;
  mostrarNumero();

  if (status === 409 && dados.duplicada) {
    if (window.confirm(dados.erro)) return publicar(true);
    return;
  }
  if (status === 401) return mostrar('entrar');
  if (dados.erro) return falhar(dados.erro);

  mostrarResultado(dados as { numero: number; slug: string; titulo: string });
  limparFormulario();
  await carregar(false);
}
form.addEventListener('submit', (e) => {
  e.preventDefault();
  publicar();
});

function limparFormulario() {
  form.reset();
  rotulo.value = ROTULO_ACHADO;
  rotuloMexido = false;
  categoriaEscolhida = false;
  ultimoBuscado = '';
  alts.replaceChildren();
  definirFoto(null);
  $('cat-dica').textContent = '';
  $('titulo-conta').textContent = '0';
  $<HTMLDetailsElement>('mais').open = false;
  dica(linkInfo, 'Cole o link: o nome e a foto vêm sozinhos quando a loja deixa (Mercado Livre deixa).');
  for (const el of form.querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
}

/* ---------- resultado: espera a Vercel publicar ---------- */
let esperaAtual = 0;
function mostrarResultado({ numero, slug, titulo: nome }: { numero: number; slug: string; titulo: string }) {
  const curto = `${location.host}/${numero}`;
  $('res-num').textContent = `#${numero}`;
  $('res-nome').textContent = nome;
  $('res-link').textContent = curto;
  $<HTMLAnchorElement>('res-abrir').href = `/o/${slug}/`;
  $('res-copiar').onclick = () => copiar(curto);
  const caixa = $('resultado');
  caixa.hidden = false;
  caixa.scrollIntoView({ behavior: 'smooth', block: 'start' });
  caixa.focus({ preventScroll: true });
  esperarNoAr(slug, ++esperaAtual);
}
$('res-fechar').addEventListener('click', () => {
  esperaAtual++;
  $('resultado').hidden = true;
});

async function esperarNoAr(slug: string, minha: number) {
  const status = $('res-status');
  status.textContent = '⏳ Entrando no ar… (cerca de 1 minuto)';
  const inicio = Date.now();
  while (Date.now() - inicio < 5 * 60_000) {
    await espera(7000);
    if (minha !== esperaAtual) return;
    try {
      const r = await fetch(`/o/${slug}/`, { method: 'HEAD', cache: 'no-store' });
      if (r.ok) {
        status.textContent = '✅ No ar! O link já funciona.';
        return;
      }
    } catch {
      // sem rede por um instante: tenta de novo
    }
  }
  if (minha === esperaAtual) status.textContent = 'Ainda não apareceu. A Vercel pode estar demorando; confira daqui a pouco.';
}

/* ---------- lista de ofertas ---------- */
let verTodas = false;
const LIMITE = 15;

function botaoMini(texto: string, acao: string, numero: number) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'pn-mini';
  b.textContent = texto;
  b.dataset.acao = acao;
  b.dataset.numero = String(numero);
  return b;
}

function selinho(texto: string, classe: string) {
  const s = document.createElement('span');
  s.className = `pn-selinho ${classe}`;
  s.textContent = texto;
  return s;
}

function desenharLista() {
  if (!estado) return;
  const lista = $('lista');
  const ofertas = verTodas ? estado.ofertas : estado.ofertas.slice(0, LIMITE);
  lista.replaceChildren(
    ...ofertas.map((o) => {
      const li = document.createElement('li');
      li.className = `pn-item${o.ativo ? '' : ' encerrada'}`;

      const img = document.createElement('img');
      img.alt = '';
      img.loading = 'lazy';
      img.src = miniatura(o.imagem, 200);
      img.addEventListener('error', () => {
        // oferta nova ainda sem miniatura: tenta a foto grande, depois desiste
        if (img.dataset.tentou) img.replaceWith(Object.assign(document.createElement('span'), { className: 'pn-item__sem' }));
        else {
          img.dataset.tentou = '1';
          img.src = o.imagem;
        }
      });

      const txt = document.createElement('div');
      txt.className = 'pn-item__txt';
      const t = document.createElement('p');
      t.className = 'pn-item__titulo';
      const n = document.createElement('b');
      n.textContent = `#${o.numero}`;
      t.append(n, o.titulo);
      if (o.destaque) t.append(selinho('⚡ destaque', 'pn-selinho--destaque'));
      if (!o.ativo) t.append(selinho('encerrada', 'pn-selinho--fim'));
      const meta = document.createElement('p');
      meta.className = 'pn-item__meta';
      const dia = o.publicadoEm ? new Date(o.publicadoEm).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) : '';
      meta.textContent = [o.categoria, o.loja ? LOJA[o.loja]?.nome : '', dia].filter(Boolean).join(' · ');
      txt.append(t, meta);

      const acoes = document.createElement('div');
      acoes.className = 'pn-item__acoes';
      const abrir = document.createElement('a');
      abrir.className = 'pn-mini';
      abrir.href = `/o/${o.slug}/`;
      abrir.target = '_blank';
      abrir.rel = 'noopener';
      abrir.textContent = 'Abrir';
      acoes.append(botaoMini('Copiar', 'copiar', o.numero), abrir);
      if (o.ativo) {
        acoes.append(
          o.destaque ? botaoMini('Tirar ⚡', 'tirar-destaque', o.numero) : botaoMini('⚡ Destaque', 'destaque', o.numero),
          botaoMini('Encerrar', 'encerrar', o.numero),
        );
      } else {
        acoes.append(botaoMini('Reabrir', 'reabrir', o.numero));
      }

      li.append(img, txt, acoes);
      return li;
    }),
  );
  const mais = $('ver-todas');
  mais.hidden = verTodas || estado.ofertas.length <= LIMITE;
  mais.textContent = `Ver todas (${estado.ofertas.length})`;
}

$('ver-todas').addEventListener('click', () => {
  verTodas = true;
  desenharLista();
});
$('recarregar').addEventListener('click', () => carregar(false));

const FEITO: Record<string, string> = {
  encerrar: 'encerrada',
  reabrir: 'reaberta',
  destaque: 'é o destaque do dia',
  'tirar-destaque': 'saiu do destaque',
};

$('lista').addEventListener('click', async (e) => {
  const botao = (e.target as Element).closest<HTMLButtonElement>('button[data-acao]');
  if (!botao) return;
  const numero = Number(botao.dataset.numero);
  const acao = botao.dataset.acao!;
  if (acao === 'copiar') return copiar(`${location.host}/${numero}`);
  if (acao === 'encerrar' && !window.confirm(`Encerrar a oferta #${numero}? A página continua no ar, mas sem o link da loja.`)) return;
  botao.disabled = true;
  const { status, dados } = await api('alterar', { corpo: { numero, acao } });
  if (status === 401) return mostrar('entrar');
  if (dados.erro) {
    botao.disabled = false;
    return toast(dados.erro);
  }
  toast(`#${numero} ${FEITO[acao]}. No site em ~1 min.`);
  await carregar(false);
});

carregar(true);

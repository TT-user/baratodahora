# Barato da Hora · site do link da bio

Astro 7 estático + TypeScript, sem React, sem Tailwind. Deploy na Vercel a cada push em `main`.
O README explica tudo para humanos; aqui ficam as regras para quem mexe no código.

## Regras

- **Oferta nova, encerrar, destaque:** use os scripts (`npm run nova-oferta`, `encerrar-oferta`,
  `destaque`) ou os comandos `/nova-oferta`, `/encerrar-oferta`, `/destaque`. Nunca escreva o JSON
  de oferta na mão sem rodar `npm run build` depois.
- **Commit de oferta:** `git add` só dos arquivos da oferta (o JSON e `public/ofertas/<n>.webp`),
  confira `git diff --cached --name-only`, mensagem `oferta #<n>: <título curto>`.
- **Nunca invente** preço, cupom, link ou número de oferta. Faltou, pergunte.
- **Preço só quando o Matheus escrever** (pedido de 11/11/2026). Sem preço no pedido, a oferta vai
  sem `precoDe`/`precoPor`; não busque o preço na página da loja nem pergunte.
- **Grupos de WhatsApp** (página `/grupo`, bloco da home, rodapé): lista em `src/data/grupos.json`,
  mudada só por `npm run grupo` ou `/grupo`; regras em `src/lib/grupo-schema.mjs`. O botão leva ao
  primeiro grupo não cheio. Sem cadastro na página, a pedido (11/11/2026). Nunca invente convite.
- **Proteção do conteúdo** (pedido de 11/11/2026): texto e imagem sem seleção nem arrastar
  (`global.css`, logo abaixo do `html`), sem botão direito, copiar e atalhos do DevTools
  (F12, Ctrl+Shift+I/J/C, Ctrl+U, Ctrl+S) em `src/scripts/protecao.ts`, carregado pelo `Base`.
  Campos continuam editáveis e copiar link/cupom passa pelo `copiar()` do `comum.ts`, nunca por
  seleção. Não impede inspeção de verdade (menu do navegador, JS desligado, curl): não prometa isso.
- **As regras de uma oferta** moram em `src/lib/oferta-schema.mjs`, usado pelo site, pelo script e
  pelo painel. Montar o JSON, formatá-lo e a foto 800 px ficam em `src/lib/oferta-arquivo.mjs` e
  `src/lib/foto-oferta.mjs`, também compartilhados: não duplique essa lógica no script nem no painel.
- **Painel `/painel`** (pedido de 16/11/2026): o Matheus publica sozinho pelo celular. A página é
  estática (`src/pages/painel.astro` + `src/scripts/painel.ts`, sem `Base` nem proteção de
  conteúdo); a API em `src/painel/` só existe na Vercel e no `dev` (`integrations/painel.mjs`,
  `prerender: false`), e grava um commit no `main` pela API do GitHub (`GITHUB_TOKEN` e
  `PAINEL_SENHA` nas variáveis da Vercel; ver README). Um commit do painel aparece no `git log`
  como `oferta #<n>: ...`: dê `git pull` antes de mexer em ofertas pelo terminal.
- **Cores e componentes base** em `src/styles/global.css`. Texto branco só sobre `--red-txt`,
  `--orange-txt`, `--magalu` ou `--ali` (passam no contraste AA); sobre `--shopee` só em texto
  grande de botão (o `.btn` usa a Archivo Black registrada como 900).
- **Logo**: `<Logo />` (letras da Anton em SVG, `src/lib/marca.mjs`). Não carregue a Anton como
  fonte da página.
- **Astro 7** junta texto de elementos vizinhos por padrão; o `compressHTML: true` do config evita
  isso. Não tire.
- **JavaScript da home** abaixo de 15 KB; hoje ~6 KB. Nada de biblioteca no navegador.
- Animação nova: em `transform`/`translate`/`rotate`/`opacity`, com `data-anima` no bloco (para
  parar fora da tela); o `prefers-reduced-motion` do global.css desliga tudo.
- Link de loja sempre pelo `<BotaoLoja>` (aba nova, `rel="nofollow sponsored noopener"`,
  `data-loja`/`data-oferta`).
- Endereço absoluto (canonical, OG, sitemap) sempre por `urlDoSite` de `src/site.config.ts`, nunca
  `site.dominio` direto: no build da Vercel ele vira o domínio de produção do projeto.

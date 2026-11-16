// A API do /painel (/api/painel/<ação>) roda no servidor. Ela só é ligada na
// Vercel (onde o adaptador transforma a rota numa função) e no `npm run dev`.
// O `npm run build` no computador continua sendo o site estático puro.
export default function painel() {
  return {
    name: 'bdh-painel',
    hooks: {
      'astro:config:setup': ({ command, injectRoute }) => {
        if (command !== 'dev' && !process.env.VERCEL) return;
        injectRoute({ pattern: '/api/painel/[acao]', entrypoint: './src/painel/api.ts', prerender: false });
      },
    },
  };
}

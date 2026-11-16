// Leitura e escrita dos JSON das ofertas para os scripts de terminal.
// O formato do arquivo e a validação moram em src/lib/oferta-arquivo.mjs,
// que o /painel também usa.
import fs from 'node:fs';
import path from 'node:path';
import { ofertaParaJson, problemasDaOferta, proximoNumeroDe } from '../../src/lib/oferta-arquivo.mjs';

export { agoraBrasilia } from '../../src/lib/oferta-arquivo.mjs';

export const RAIZ = path.resolve(import.meta.dirname, '../..');
export const PASTA = path.join(RAIZ, 'src/content/ofertas');

/** @returns {{ arquivo: string, dados: Record<string, any> }[]} */
export function lerTodas() {
  if (!fs.existsSync(PASTA)) return [];
  return fs
    .readdirSync(PASTA)
    .filter((f) => f.endsWith('.json'))
    .map((f) => ({ arquivo: path.join(PASTA, f), dados: JSON.parse(fs.readFileSync(path.join(PASTA, f), 'utf8')) }));
}

export function proximoNumero() {
  return proximoNumeroDe(lerTodas().map((o) => o.dados.numero));
}

export function acharPorNumero(numero) {
  return lerTodas().find((o) => Number(o.dados.numero) === Number(numero));
}

/** Grava com as chaves na ordem do modelo e os links numa linha cada. */
export function gravar(arquivo, dados) {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true });
  fs.writeFileSync(arquivo, ofertaParaJson(dados));
}

/** Valida com o mesmo schema do site. Devolve a lista de problemas legíveis. */
export const validar = problemasDaOferta;

/** O domínio do site, lido do src/site.config.ts (sem compilar TypeScript). */
export function dominio() {
  const texto = fs.readFileSync(path.join(RAIZ, 'src/site.config.ts'), 'utf8');
  return texto.match(/dominio:\s*["']([^"']+)["']/)?.[1] ?? 'https://baratodahora.com.br';
}

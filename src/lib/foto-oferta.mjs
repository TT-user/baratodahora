// A foto de uma oferta: quadrada, 800 px, fundo branco, produto ocupando o
// quadro. Usada pelo `npm run nova-oferta` e pelo /painel, para a foto sair
// igual pelos dois caminhos. Só no servidor (sharp).
import sharp from 'sharp';

/** @param {Buffer | Uint8Array} entrada @returns {Promise<Buffer>} WebP 800×800 */
export async function prepararFoto(entrada) {
  let base = sharp(entrada).rotate().flatten({ background: '#ffffff' });
  try {
    // corta a sobra branca em volta (fotos de loja costumam ter muita)
    const aparado = await base.clone().trim({ background: '#ffffff', threshold: 12 }).toBuffer();
    base = sharp(aparado);
  } catch {
    // imagem toda de uma cor só: segue sem aparar
  }
  return base
    .resize(752, 752, { fit: 'contain', background: '#ffffff' })
    .extend({ top: 24, bottom: 24, left: 24, right: 24, background: '#ffffff' })
    .webp({ quality: 82 })
    .toBuffer();
}

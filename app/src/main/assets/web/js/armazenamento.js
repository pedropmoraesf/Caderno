// Guarda cadernos e páginas em arquivos (pela ponte nativa). Tudo é salvo sozinho.
import { arq } from './nativo.js';
import { paraJSON, deJSON, novoId } from './tinta.js';

export const CAPAS = ['#2f6fb5', '#c0392b', '#27ae60', '#8e44ad', '#f39c12', '#16a085', '#2c3e50', '#d35400', '#e84393', '#6d4c41'];

let indice = null;

export function carregarIndice() {
  if (indice) return indice;
  try { indice = JSON.parse(arq.ler('indice.json') || 'null'); } catch (e) { indice = null; }
  if (!indice || !Array.isArray(indice.cadernos)) indice = { v: 1, cadernos: [], ultimo: null, cfg: {} };
  indice.cfg = Object.assign({ dedo: false, botaoBorracha: true, idioma: 'pt-BR', reconhecer: true, papel: 'pautado', corPapel: 'branco' }, indice.cfg || {});
  return indice;
}

let tIndice = 0;
export function salvarIndice(ja) {
  clearTimeout(tIndice);
  const f = () => arq.gravar('indice.json', JSON.stringify(indice));
  if (ja) f(); else tIndice = setTimeout(f, 400);
}

export function cfg() { return carregarIndice().cfg; }

export function criarCaderno(titulo, capa, papel, corPapel) {
  const idx = carregarIndice();
  const id = 'c' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
  const agora = Date.now();
  const pag = novoId();
  const meta = { id, titulo, papel: papel || idx.cfg.papel, corPapel: corPapel || idx.cfg.corPapel, ordem: [pag], camera: null, criado: agora };
  arq.gravar(`cadernos/${id}/meta.json`, JSON.stringify(meta));
  idx.cadernos.unshift({ id, titulo, capa: capa || CAPAS[idx.cadernos.length % CAPAS.length], criado: agora, mod: agora, npag: 1 });
  idx.ultimo = id;
  salvarIndice(true);
  return id;
}

export function apagarCaderno(id) {
  const idx = carregarIndice();
  idx.cadernos = idx.cadernos.filter(c => c.id !== id);
  if (idx.ultimo === id) idx.ultimo = idx.cadernos[0]?.id || null;
  arq.apagar(`cadernos/${id}`);
  salvarIndice(true);
}

export function entrada(id) { return carregarIndice().cadernos.find(c => c.id === id); }

export function lerMeta(id) {
  try { return JSON.parse(arq.ler(`cadernos/${id}/meta.json`) || 'null'); } catch (e) { return null; }
}

let tMeta = new Map();
export function salvarMeta(meta, ja) {
  clearTimeout(tMeta.get(meta.id));
  const f = () => {
    arq.gravar(`cadernos/${meta.id}/meta.json`, JSON.stringify(meta));
    const e = entrada(meta.id);
    if (e) { e.titulo = meta.titulo; e.npag = meta.ordem.length; e.mod = Date.now(); salvarIndice(); }
  };
  if (ja) f(); else tMeta.set(meta.id, setTimeout(f, 500));
}

// --------------------------------------------------------------- páginas
export function novaPagina(id) {
  return { id: id || novoId(), tracos: [], textos: [], hwr: {}, carregada: true, suja: false };
}

export function lerPagina(cadId, pagId) {
  const p = novaPagina(pagId);
  try {
    const s = arq.ler(`cadernos/${cadId}/p/${pagId}.json`);
    if (s) {
      const o = JSON.parse(s);
      p.tracos = (o.t || []).map(deJSON);
      p.textos = o.x || [];
      p.hwr = o.h || {};
    }
  } catch (e) { console.warn('página corrompida', pagId, e); }
  return p;
}

const tPag = new Map();
export function salvarPagina(cadId, pag, ja) {
  pag.suja = true;
  const chave = cadId + '/' + pag.id;
  clearTimeout(tPag.get(chave));
  const f = () => {
    tPag.delete(chave);
    if (!pag.suja) return;
    const o = { id: pag.id, t: pag.tracos.map(paraJSON), x: pag.textos, h: pag.hwr };
    if (arq.gravar(`cadernos/${cadId}/p/${pag.id}.json`, JSON.stringify(o))) pag.suja = false;
    const e = entrada(cadId);
    if (e) { e.mod = Date.now(); salvarIndice(); }
  };
  if (ja) f(); else tPag.set(chave, setTimeout(f, 700));
}

export function apagarPaginaArquivo(cadId, pagId) { arq.apagar(`cadernos/${cadId}/p/${pagId}.json`); }

// grava tudo que estiver pendente (ao sair do app)
export function gravarPendentes() {
  for (const [k, t] of tPag) { clearTimeout(t); }
  return [...tPag.keys()];
}

// --------------------------------------------------------------- índice de texto (busca)
export function lerTexto(cadId) {
  try { return JSON.parse(arq.ler(`cadernos/${cadId}/texto.json`) || '{}'); } catch (e) { return {}; }
}
const tTexto = new Map();
export function salvarTexto(cadId, obj, ja) {
  clearTimeout(tTexto.get(cadId));
  const f = () => { tTexto.delete(cadId); arq.gravar(`cadernos/${cadId}/texto.json`, JSON.stringify(obj)); };
  if (ja) f(); else tTexto.set(cadId, setTimeout(f, 800));
}

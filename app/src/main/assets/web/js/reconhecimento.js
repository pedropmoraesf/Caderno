// Reconhecimento da escrita à mão (para a busca). Usa o modelo neural do ML Kit no aparelho,
// por linha de escrita. Guarda o texto reconhecido junto da página e num índice por caderno.
import * as S from './armazenamento.js';
import { linhasDeBase, LARG } from './papel.js';
import { chamada, ouvir } from './nativo.js';

const N = window.Nativo;
let estado = N ? 'nada' : 'indisponivel';
const ouvintesEstado = [];
export const aoEstado = f => ouvintesEstado.push(f);
const avisar = () => ouvintesEstado.forEach(f => f(estado));
export const estadoAtual = () => estado;

let obterPagina = null;     // (cadId, pagId) => página carregada (do editor) ou null

export function iniciar(fnPagina) {
  obterPagina = fnPagina;
  if (!N) return;
  ouvir('hwr-estado', (ok, d) => {
    estado = ok ? 'pronto' : 'erro';
    avisar();
    if (ok) processar();
  });
  preparar();
  // o modelo pode terminar de baixar enquanto o app estava em segundo plano
  setInterval(() => { if (estado !== 'pronto') { const e = N.hwrEstado(S.cfg().idioma); if (e === 'pronto') { estado = 'pronto'; avisar(); processar(); } } }, 5000);
}

export function preparar() {
  if (!N) return;
  const e = N.hwrPreparar(S.cfg().idioma);
  estado = e.startsWith('erro') ? 'erro' : e;
  avisar();
}

const fila = new Map();
let timer = 0, ocupado = false;

export function agendar(cadId, pag) {
  if (!S.cfg().reconhecer) return;
  atualizarTextosDigitados(cadId, pag);
  if (!N) return;
  fila.set(cadId + '/' + pag.id, { cadId, pagId: pag.id });
  clearTimeout(timer);
  timer = setTimeout(processar, 1600);
}

export function pendentes() { return fila.size; }

async function processar() {
  if (estado !== 'pronto' || ocupado) return;
  ocupado = true;
  try {
    while (fila.size) {
      const [chave, item] = fila.entries().next().value;
      fila.delete(chave);
      await reconhecerPagina(item.cadId, item.pagId);
    }
  } finally { ocupado = false; }
}

function mediana(a) { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; }

// agrupa os traços em linhas de escrita
export function agrupar(pag, papel) {
  const base = linhasDeBase(papel);
  const tr = pag.tracos.filter(t => t.tipo !== 'marcador');
  const linhas = new Map();
  if (base) {
    for (const t of tr) {
      const ys = [];
      for (let i = 1; i < t.pts.length; i += 4) ys.push(t.pts[i]);
      const k = Math.floor((mediana(ys) - base.y0) / base.passo) + 1;
      if (!linhas.has(k)) linhas.set(k, []);
      linhas.get(k).push(t);
    }
  } else {
    // sem pauta: junta traços que se sobrepõem na vertical
    const ord = [...tr].sort((a, b) => (a.bbox[1] + a.bbox[3]) - (b.bbox[1] + b.bbox[3]));
    const grupos = [];
    for (const t of ord) {
      const cy = (t.bbox[1] + t.bbox[3]) / 2, h = t.bbox[3] - t.bbox[1];
      let g = grupos.find(g => cy > g.y0 - h * 0.25 && cy < g.y1 + h * 0.25);
      if (!g) { g = { y0: t.bbox[1], y1: t.bbox[3], tr: [] }; grupos.push(g); }
      g.y0 = Math.min(g.y0, t.bbox[1]); g.y1 = Math.max(g.y1, t.bbox[3]); g.tr.push(t);
    }
    grupos.forEach((g, i) => linhas.set('g' + Math.round(g.y0), g.tr));
  }
  // dentro da linha: na ordem em que foram escritos
  for (const [k, l] of linhas) l.sort((a, b) => pag.tracos.indexOf(a) - pag.tracos.indexOf(b));
  return linhas;
}

async function reconhecerPagina(cadId, pagId) {
  let pag = obterPagina && obterPagina(cadId, pagId);
  let doArquivo = false;
  if (!pag) { pag = S.lerPagina(cadId, pagId); doArquivo = true; }
  const meta = S.lerMeta(cadId);
  if (!meta) return;
  const linhas = agrupar(pag, meta.papel);
  const base = linhasDeBase(meta.papel);
  const novo = {};
  let mudou = false;
  const chaves = [...linhas.keys()].sort((a, b) => (typeof a === 'number' ? a : parseFloat(String(a).slice(1))) - (typeof b === 'number' ? b : parseFloat(String(b).slice(1))));
  let anterior = '';
  for (const k of chaves) {
    const tr = linhas.get(k);
    const sig = tr.map(t => t.id + ':' + t.pts.length).join(',');
    const velho = pag.hwr[k];
    if (velho && velho.s === sig) { novo[k] = velho; anterior = velho.t; continue; }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const tracos = [];
    let relogio = 0;
    for (const t of tr) {
      const p = t.pts, arr = [];
      for (let i = 0; i < p.length; i += 4) arr.push(+p[i].toFixed(1), +p[i + 1].toFixed(1), Math.round(relogio + p[i + 3]));
      relogio += (p[p.length - 1] || 0) + 120;
      tracos.push(arr);
      x0 = Math.min(x0, t.bbox[0]); y0 = Math.min(y0, t.bbox[1]); x1 = Math.max(x1, t.bbox[2]); y1 = Math.max(y1, t.bbox[3]);
    }
    try {
      const r = JSON.parse(await chamada(id => N.hwrReconhecer(id, JSON.stringify({
        idioma: S.cfg().idioma, w: LARG, h: base ? base.passo * 1.6 : (y1 - y0) * 1.2, pre: anterior.slice(-20), tracos,
      }))));
      if (r.length) {
        novo[k] = { t: r[0].t, a: r.slice(1).map(c => c.t), b: [Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1)], s: sig };
        anterior = r[0].t;
        mudou = true;
      }
    } catch (e) {
      if (String(e.message).includes('modelo-ausente')) { estado = 'baixando'; avisar(); fila.set(cadId + '/' + pagId, { cadId, pagId }); return; }
      console.warn('hwr', e.message);
    }
  }
  if (Object.keys(pag.hwr).length !== Object.keys(novo).length) mudou = true;
  pag.hwr = novo;
  if (mudou) {
    S.salvarPagina(cadId, pag, doArquivo);
    atualizarIndice(cadId, pag);
  }
}

// índice de texto por caderno: { pagId: [{t, a, b, d?}] } (d = digitado)
const cacheIdx = new Map();
function indiceDe(cadId) {
  if (!cacheIdx.has(cadId)) cacheIdx.set(cadId, S.lerTexto(cadId));
  return cacheIdx.get(cadId);
}
function atualizarIndice(cadId, pag) {
  const idx = indiceDe(cadId);
  const lista = Object.values(pag.hwr).map(h => ({ t: h.t, a: h.a, b: h.b }));
  for (const x of pag.textos) lista.push({ t: x.txt, a: [], b: [Math.round(x.x), Math.round(x.y), Math.round(x.x + x.w), Math.round(x.y + (x._h || x.tam * 1.4))], d: 1 });
  idx[pag.id] = lista;
  S.salvarTexto(cadId, idx);
}
function atualizarTextosDigitados(cadId, pag) { atualizarIndice(cadId, pag); }
export function removerPaginaIndice(cadId, pagId) { const idx = indiceDe(cadId); delete idx[pagId]; S.salvarTexto(cadId, idx); }
export function indice(cadId) { return indiceDe(cadId); }
export function esquecerCaderno(cadId) { cacheIdx.delete(cadId); }

// reconhece traços avulsos (converter seleção em texto)
export async function reconhecerTracos(tracos) {
  if (!N || estado !== 'pronto') throw new Error(estado === 'baixando' ? 'O modelo de reconhecimento ainda está sendo baixado.' : 'Reconhecimento indisponível neste aparelho.');
  let relogio = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const arr = tracos.map(t => {
    const p = t.pts, a = [];
    for (let i = 0; i < p.length; i += 4) a.push(+p[i].toFixed(1), +p[i + 1].toFixed(1), Math.round(relogio + p[i + 3]));
    relogio += (p[p.length - 1] || 0) + 120;
    x0 = Math.min(x0, t.bbox[0]); y0 = Math.min(y0, t.bbox[1]); x1 = Math.max(x1, t.bbox[2]); y1 = Math.max(y1, t.bbox[3]);
    return a;
  });
  const r = JSON.parse(await chamada(id => N.hwrReconhecer(id, JSON.stringify({ idioma: S.cfg().idioma, w: x1 - x0, h: y1 - y0, pre: '', tracos: arr }))));
  return r.map(c => c.t);
}

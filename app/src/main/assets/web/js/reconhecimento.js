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
    if (ok) { releituraGeral(); processar(); }
  });
  preparar();
  // o modelo pode terminar de baixar enquanto o app estava em segundo plano
  setInterval(() => { if (estado !== 'pronto') { const e = N.hwrEstado(S.cfg().idioma); if (e === 'pronto') { estado = 'pronto'; avisar(); releituraGeral(); processar(); } } }, 5000);
}

// 1.1: a separação das linhas mudou; relê uma vez todas as páginas já escritas
function releituraGeral() {
  const c = S.cfg();
  if ((c.hwrVersao || 1) >= 2 || !c.reconhecer) return;
  for (const cad of S.carregarIndice().cadernos) {
    const meta = S.lerMeta(cad.id);
    if (meta) for (const pagId of meta.ordem) fila.set(cad.id + '/' + pagId, { cadId: cad.id, pagId });
  }
  c.hwrVersao = 2;
  S.salvarIndice(true);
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

function centroY(t) {
  const ys = [];
  for (let i = 1; i < t.pts.length; i += 4) ys.push(t.pts[i]);
  return mediana(ys);
}

// Altura de referência de uma linha de escrita. A pauta é só um ponto de partida:
// muita gente escreve maior que a linha do caderno.
function alturaRef(tr, papel) {
  const base = linhasDeBase(papel);
  const hs = tr.map(t => t.bbox[3] - t.bbox[1]).filter(h => h > 3);
  const hMed = hs.length ? mediana(hs) : 30;
  return base ? Math.max(base.passo, hMed * 0.95) : Math.max(18, hMed * 1.3);
}

// Agrupa os traços em linhas de escrita pela geometria e pela ordem em que foram escritos,
// como faz o teclado de escrita do Google: a letra pode passar da pauta, subir ou descer na
// linha, e pingos e acentos feitos depois vão para a palavra de baixo. Linhas muito afastadas
// na horizontal (duas colunas) viram trechos separados.
export function agrupar(pag, papel) {
  const tr = pag.tracos.filter(t => t.tipo !== 'marcador' && t.pts.length >= 4);
  const H = alturaRef(tr, papel);
  const linhas = [];
  for (const t of tr) {                       // pag.tracos está na ordem em que foi escrito
    const cy = centroY(t);
    const w = t.bbox[2] - t.bbox[0], h = t.bbox[3] - t.bbox[1];
    const marca = h < H * 0.3 && w < H * 0.6;   // pingo do i, acento, vírgula, ponto
    let melhor = null, dm = 1e9;
    for (const L of linhas) {
      const dy = cy - L.cy;                   // > 0: abaixo do centro da linha
      if (marca ? (dy < -H * 0.95 || dy > H * 0.45) : Math.abs(dy) > H * 0.55) continue;
      const gap = t.bbox[0] > L.x1 ? t.bbox[0] - L.x1 : L.x0 > t.bbox[2] ? L.x0 - t.bbox[2] : 0;
      if (gap > (marca ? H * 0.8 : H * 5)) continue;
      const d = Math.abs(marca ? dy + H * 0.35 : dy) + gap * 0.08 + (L === linhas[linhas.length - 1] ? 0 : H * 0.05);
      if (d < dm) { dm = d; melhor = L; }
    }
    if (!melhor) { melhor = { cy, soma: 0, peso: 0, x0: t.bbox[0], x1: t.bbox[2], tr: [] }; linhas.push(melhor); }
    melhor.tr.push(t);
    melhor.x0 = Math.min(melhor.x0, t.bbox[0]); melhor.x1 = Math.max(melhor.x1, t.bbox[2]);
    if (!marca) { const p = Math.max(1, h); melhor.soma += cy * p; melhor.peso += p; melhor.cy = melhor.soma / melhor.peso; }
  }
  // junta linhas que acabaram muito próximas e sobrepostas
  linhas.sort((a, b) => a.cy - b.cy);
  for (let i = 0; i < linhas.length; i++) for (let j = i + 1; j < linhas.length; j++) {
    const A = linhas[i], B = linhas[j];
    if (!B.tr.length || B.cy - A.cy > H * 0.4) continue;
    if (B.x0 > A.x1 + H * 2 || A.x0 > B.x1 + H * 2) continue;
    A.tr.push(...B.tr); A.x0 = Math.min(A.x0, B.x0); A.x1 = Math.max(A.x1, B.x1);
    A.soma += B.soma; A.peso += B.peso; if (A.peso) A.cy = A.soma / A.peso;
    B.tr = [];
  }
  // separa trechos muito distantes na horizontal (colunas)
  const out = new Map();
  for (const L of linhas) {
    if (!L.tr.length) continue;
    const ord = [...L.tr].sort((a, b) => a.bbox[0] - b.bbox[0]);
    const trechos = [];
    let cur = null;
    for (const t of ord) {
      if (cur && t.bbox[0] - cur.x1 <= H * 4) { cur.tr.push(t); cur.x1 = Math.max(cur.x1, t.bbox[2]); }
      else { cur = { x0: t.bbox[0], x1: t.bbox[2], tr: [t] }; trechos.push(cur); }
    }
    for (const c of trechos) {
      c.tr.sort((a, b) => pag.tracos.indexOf(a) - pag.tracos.indexOf(b));   // na ordem em que foram escritos
      out.set('L' + Math.round(L.cy) + 'x' + Math.round(c.x0), c.tr);
    }
  }
  out.H = H;
  return out;
}

// Tinta de uma linha para o reconhecedor: todos os pontos, com o tempo real de cada traço
// (pausas longas entre traços são encurtadas).
function tintaDaLinha(tr) {
  let relogio = 0, ant = null;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  const tracos = [];
  for (const t of tr) {
    const p = t.pts, dur = p[p.length - 1] || 0;
    let ini = 0;
    if (ant) {
      const vao = (t.ts && ant.ts) ? t.ts - (ant.ts + (ant.pts[ant.pts.length - 1] || 0)) : 150;
      ini = relogio + Math.max(40, Math.min(1500, vao));
    }
    const arr = [];
    for (let i = 0; i < p.length; i += 4) arr.push(+p[i].toFixed(2), +p[i + 1].toFixed(2), Math.round(ini + p[i + 3]));
    tracos.push(arr);
    relogio = ini + dur;
    ant = t;
    x0 = Math.min(x0, t.bbox[0]); y0 = Math.min(y0, t.bbox[1]); x1 = Math.max(x1, t.bbox[2]); y1 = Math.max(y1, t.bbox[3]);
  }
  return { tracos, b: [x0, y0, x1, y1] };
}

function ordemChave(k) { const m = /^L(-?\d+)x(-?\d+)$/.exec(k); return m ? [+m[1], +m[2]] : [0, 0]; }

async function reconhecerPagina(cadId, pagId) {
  let pag = obterPagina && obterPagina(cadId, pagId);
  let doArquivo = false;
  if (!pag) { pag = S.lerPagina(cadId, pagId); doArquivo = true; }
  const meta = S.lerMeta(cadId);
  if (!meta) return;
  const linhas = agrupar(pag, meta.papel);
  const H = linhas.H;
  const novo = {};
  let mudou = false;
  const chaves = [...linhas.keys()].sort((a, b) => { const A = ordemChave(a), B = ordemChave(b); return Math.abs(A[0] - B[0]) > H * 0.4 ? A[0] - B[0] : A[1] - B[1]; });
  let anterior = '';
  for (const k of chaves) {
    const tr = linhas.get(k);
    const sig = tr.map(t => t.id + ':' + t.pts.length).join(',');
    const velho = Object.values(pag.hwr).find(v => v.s === sig);
    if (velho) { novo[k] = velho; anterior = velho.t; continue; }
    const { tracos, b } = tintaDaLinha(tr);
    try {
      const r = JSON.parse(await chamada(id => N.hwrReconhecer(id, JSON.stringify({
        idioma: S.cfg().idioma, w: Math.max(b[2] - b[0] + H, H * 6), h: H * 1.25, pre: anterior.slice(-30), tracos,
      }))));
      if (r.length) {
        novo[k] = { t: r[0].t.trim(), a: r.slice(1).map(c => c.t.trim()), b: b.map(Math.round), s: sig };
        anterior = r[0].t.trim();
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
  const ord = [...tracos].sort((a, b) => (a.ts || 0) - (b.ts || 0));
  const linhas = agrupar({ tracos: ord }, null);
  const H = linhas.H;
  const chaves = [...linhas.keys()].sort((a, b) => { const A = ordemChave(a), B = ordemChave(b); return Math.abs(A[0] - B[0]) > H * 0.4 ? A[0] - B[0] : A[1] - B[1]; });
  const porLinha = [];
  let anterior = '';
  for (const k of chaves) {
    const { tracos: arr, b } = tintaDaLinha(linhas.get(k));
    const r = JSON.parse(await chamada(id => N.hwrReconhecer(id, JSON.stringify({ idioma: S.cfg().idioma, w: Math.max(b[2] - b[0] + H, H * 6), h: H * 1.25, pre: anterior.slice(-30), tracos: arr }))));
    if (r.length) { porLinha.push(r.map(c => c.t.trim())); anterior = r[0].t.trim(); }
  }
  if (!porLinha.length) return [];
  if (porLinha.length === 1) return porLinha[0];
  // várias linhas: a leitura principal e variações trocando uma linha por vez
  const principal = porLinha.map(l => l[0]);
  const out = [principal.join('\n')];
  for (let i = 0; i < porLinha.length && out.length < 5; i++)
    for (let j = 1; j < porLinha[i].length && out.length < 5; j++) out.push(principal.map((t, k) => k === i ? porLinha[i][j] : t).join('\n'));
  return out;
}

// para testes (não grava nada): reconhece as linhas de uma página qualquer
export async function testar(pag, papel) {
  const linhas = agrupar(pag, papel), H = linhas.H, out = [];
  const chaves = [...linhas.keys()].sort((a, b) => { const A = ordemChave(a), B = ordemChave(b); return Math.abs(A[0] - B[0]) > H * 0.4 ? A[0] - B[0] : A[1] - B[1]; });
  let anterior = '';
  for (const k of chaves) {
    const { tracos, b } = tintaDaLinha(linhas.get(k));
    const r = JSON.parse(await chamada(id => N.hwrReconhecer(id, JSON.stringify({ idioma: S.cfg().idioma, w: Math.max(b[2] - b[0] + H, H * 6), h: H * 1.25, pre: anterior.slice(-30), tracos }))));
    out.push({ k, n: linhas.get(k).length, t: r.map(c => c.t.trim()) });
    if (r.length) anterior = r[0].t.trim();
  }
  return out;
}

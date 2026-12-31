// Editor do caderno: câmera (rolagem/zoom), desenho das páginas, entrada da S Pen e dos dedos,
// ferramentas (canetas, marca-texto, borracha, laço, texto), seleção, desfazer/refazer.
import { LARG, ALT, VAO, desenharPapel, CORES_PAPEL } from './papel.js';
import * as T from './tinta.js';
import * as S from './armazenamento.js';
import { vibrar } from './nativo.js';

const PASSO = ALT + VAO;
export const E = {
  cad: null,                  // { meta, paginas: [{id, tracos, textos, hwr, carregada}] }
  cam: { x: 0, y: 0, z: 1 },
  W: 1, H: 1, dpr: 1,
  ferr: 'caneta',
  caneta: { tipo: 'caneta', cor: '#1b1b1f', tam: 1.2 },
  marcador: { cor: '#ffe14d', tam: 1 },
  borracha: { modo: 'traco', tam: 2 },
  texto: { cor: '#1b1b1f', tam: 30 },
  sel: null,
  desfazer: [], refazer: [],
  temCaneta: false,
  aoMudar: null,              // (pag, cadId) => {}   página alterada
  aoCamera: null,             // () => {}             rolou/zoom
  aoSelecao: null,            // (sel) => {}
  aoHistorico: null,          // () => {}
};

let cPag, cVivo, cPrev, gPag, gVivo, gPrev, area, caixaTexto;
let pedido = false;

export function iniciar(elArea) {
  area = elArea;
  cPag = area.querySelector('#c-pag');
  cVivo = area.querySelector('#c-vivo');
  gPag = cPag.getContext('2d', { alpha: false });
  gVivo = cVivo.getContext('2d', { desynchronized: true }) || cVivo.getContext('2d');
  // camada da previsão: o pedacinho do traço que a caneta ainda vai fazer (some a cada quadro)
  cPrev = document.createElement('canvas'); cPrev.id = 'c-prev';
  cPrev.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none;touch-action:none';
  area.insertBefore(cPrev, cVivo);
  gPrev = cPrev.getContext('2d', { desynchronized: true }) || cPrev.getContext('2d');
  caixaTexto = area.querySelector('#caixa-texto');
  new ResizeObserver(redimensionar).observe(area);
  redimensionar();
  ligarEntrada();
}

function redimensionar() {
  const r = area.getBoundingClientRect();
  E.W = Math.max(1, r.width); E.H = Math.max(1, r.height);
  E.dpr = Math.min(3, window.devicePixelRatio || 1);
  for (const c of [cPag, cVivo, cPrev]) {
    c.width = Math.round(E.W * E.dpr); c.height = Math.round(E.H * E.dpr);
    c.style.width = E.W + 'px'; c.style.height = E.H + 'px';
  }
  if (E.cad) { limitarCamera(); pedirDesenho(); }
}

// ------------------------------------------------------------------ câmera
const MARGEM = 24;
export function zoomAjuste() { return E.W / (LARG + 2 * MARGEM); }
function limitarCamera() {
  const c = E.cam, zf = zoomAjuste();
  c.z = Math.max(zf * 0.45, Math.min(zf * 6, c.z));
  const vw = E.W / c.z, vh = E.H / c.z;
  if (vw >= LARG + 2 * MARGEM) c.x = (LARG - vw) / 2;
  else c.x = Math.max(-MARGEM, Math.min(LARG + MARGEM - vw, c.x));
  const total = E.cad ? E.cad.paginas.length * PASSO - VAO : ALT;
  const maxY = Math.max(-MARGEM, total + MARGEM + 60 - vh);
  c.y = Math.max(-MARGEM - 40, Math.min(maxY, c.y));
}

export function paginaAtual() {
  if (!E.cad) return 0;
  const yc = E.cam.y + E.H / E.cam.z * 0.35;
  return Math.max(0, Math.min(E.cad.paginas.length - 1, Math.floor(yc / PASSO)));
}

export function irParaPagina(k, yLocal = null, destaque = null) {
  if (!E.cad) return;
  k = Math.max(0, Math.min(E.cad.paginas.length - 1, k));
  const alvoY = k * PASSO + (yLocal == null ? -MARGEM : Math.max(-MARGEM, yLocal - E.H / E.cam.z * 0.3));
  animarCamera({ x: E.cam.x, y: alvoY, z: E.cam.z });
  if (destaque) { realce = { k, b: destaque, t0: performance.now() + 300 }; animarRealce(); }
}

let anim = 0;
function animarCamera(alvo, ms = 380) {
  cancelAnimationFrame(anim);
  const de = { ...E.cam }, t0 = performance.now();
  const passo = (t) => {
    const u = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - u, 3);
    E.cam.x = de.x + (alvo.x - de.x) * e; E.cam.y = de.y + (alvo.y - de.y) * e; E.cam.z = de.z + (alvo.z - de.z) * e;
    limitarCamera(); pedirDesenho(); cameraMudou();
    if (u < 1) anim = requestAnimationFrame(passo);
  };
  anim = requestAnimationFrame(passo);
}

let realce = null;
function animarRealce() {
  const f = () => {
    desenharVivo();
    if (realce && performance.now() - realce.t0 < 2600) requestAnimationFrame(f);
    else { realce = null; desenharVivo(); }
  };
  requestAnimationFrame(f);
}

let tCam = 0;
function cameraMudou() {
  E.aoCamera && E.aoCamera();
  posicionarCaixaTexto();
  clearTimeout(tCam);
  tCam = setTimeout(() => { if (E.cad) { E.cad.meta.camera = { ...E.cam, zr: E.cam.z / zoomAjuste() }; S.salvarMeta(E.cad.meta); } }, 600);
}

// tela -> documento
function paraDoc(cx, cy) {
  const r = area.getBoundingClientRect();
  return { x: E.cam.x + (cx - r.left) / E.cam.z, y: E.cam.y + (cy - r.top) / E.cam.z };
}
// documento -> (página, coordenadas locais)
function paraPagina(d, fixo = null) {
  let k = fixo != null ? fixo : Math.floor(d.y / PASSO);
  if (fixo == null) {
    const ly = d.y - k * PASSO;
    if (ly > ALT) k += ly > ALT + VAO / 2 ? 1 : 0;
    k = Math.max(0, Math.min(E.cad.paginas.length - 1, k));
  }
  return { k, x: d.x, y: d.y - k * PASSO };
}

// ------------------------------------------------------------------ abrir caderno
export function abrir(meta) {
  salvarTudo();
  E.cad = { meta, paginas: meta.ordem.map(id => ({ id, tracos: [], textos: [], hwr: {}, carregada: false })) };
  E.desfazer = []; E.refazer = []; E.sel = null;
  fecharTexto(true);
  const zf = zoomAjuste();
  if (meta.camera) { E.cam = { x: meta.camera.x, y: meta.camera.y, z: (meta.camera.zr || 1) * zf }; }
  else E.cam = { x: -MARGEM, y: -MARGEM - 20, z: zf };
  limitarCamera();
  garantirPaginaVazia();
  pedirDesenho(); desenharVivo();
  E.aoHistorico && E.aoHistorico();
  cameraMudou();
}

export function pagina(k) {
  const p = E.cad.paginas[k];
  if (p && !p.carregada) Object.assign(p, S.lerPagina(E.cad.meta.id, p.id), { carregada: true });
  return p;
}

function vazia(p) { return p.carregada ? (p.tracos.length === 0 && p.textos.length === 0) : false; }

// "páginas infinitas": sempre existe uma página em branco no fim
function garantirPaginaVazia() {
  const ps = E.cad.paginas;
  const ult = pagina(ps.length - 1);
  if (!vazia(ult)) {
    const np = S.novaPagina();
    ps.push(np);
    E.cad.meta.ordem.push(np.id);
    S.salvarMeta(E.cad.meta);
    E.aoCamera && E.aoCamera();
  }
}

export function mudou(k) {
  const p = E.cad.paginas[k];
  S.salvarPagina(E.cad.meta.id, p);
  if (k >= E.cad.paginas.length - 1) garantirPaginaVazia();
  E.aoMudar && E.aoMudar(p, E.cad.meta.id, k);
}

export function salvarTudo() {
  if (!E.cad) return;
  for (const p of E.cad.paginas) if (p.suja) S.salvarPagina(E.cad.meta.id, p, true);
  E.cad.meta.camera = { ...E.cam, zr: E.cam.z / zoomAjuste() };
  S.salvarMeta(E.cad.meta, true);
  S.salvarIndice(true);
}

// ------------------------------------------------------------------ desenho
export function pedirDesenho() {
  if (pedido) return;
  pedido = true;
  requestAnimationFrame(desenhar);
}

function visiveis() {
  const k0 = Math.max(0, Math.floor(E.cam.y / PASSO));
  const k1 = Math.min(E.cad.paginas.length - 1, Math.floor((E.cam.y + E.H / E.cam.z) / PASSO));
  const out = [];
  for (let k = k0; k <= k1; k++) out.push(k);
  return out;
}

function transformarPagina(g, k) {
  const z = E.cam.z * E.dpr;
  g.setTransform(z, 0, 0, z, -E.cam.x * z, (k * PASSO - E.cam.y) * z);
}

function desenhar() {
  pedido = false;
  if (!E.cad) return;
  const g = gPag;
  const escuro = CORES_PAPEL[E.cad.meta.corPapel]?.escuro;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.fillStyle = escuro ? '#121418' : '#e7e3da';
  g.fillRect(0, 0, cPag.width, cPag.height);
  const sel = E.sel;
  for (const k of visiveis()) {
    const p = pagina(k);
    transformarPagina(g, k);
    // sombra da folha
    g.fillStyle = escuro ? 'rgba(0,0,0,.45)' : 'rgba(60,50,30,.16)';
    g.fillRect(4, 6, LARG, ALT);
    g.save();
    g.beginPath(); g.rect(0, 0, LARG, ALT); g.clip();
    const top = k * PASSO;
    const v0 = Math.max(0, E.cam.y - top), v1 = Math.min(ALT, E.cam.y + E.H / E.cam.z - top);
    const h0 = E.cam.x, h1 = E.cam.x + E.W / E.cam.z;
    desenharPapel(g, E.cad.meta.papel, E.cad.meta.corPapel, [v0, v1], E.cam.z);
    for (const t of p.tracos) {
      const b = t.bbox;
      if (b[3] < v0 || b[1] > v1 || b[2] < h0 || b[0] > h1) continue;
      T.desenharTraco(g, t, sel && sel.k === k && sel.ids.has(t.id));
    }
    for (const x of p.textos) {
      if (editando && editando.obj === x) continue;
      desenharTexto(g, x, sel && sel.k === k && sel.ids.has(x.id));
    }
    g.restore();
    // número da página
    g.fillStyle = escuro ? '#6b7280' : '#a8a296';
    g.font = '20px sans-serif'; g.textAlign = 'center';
    g.fillText(String(k + 1), LARG / 2, ALT + 26);
    g.textAlign = 'left';
  }
}

export function linhasTexto(g, x) {
  g.font = `${x.tam}px "Segoe UI", Roboto, sans-serif`;
  const out = [];
  for (const par of String(x.txt).split('\n')) {
    let linha = '';
    for (const pal of par.split(/(\s+)/)) {
      const tent = linha + pal;
      if (g.measureText(tent).width > x.w && linha.trim()) { out.push(linha.trimEnd()); linha = pal.trimStart(); }
      else linha = tent;
    }
    out.push(linha);
  }
  return out;
}

function desenharTexto(g, x, destaque) {
  const ls = linhasTexto(g, x);
  g.fillStyle = x.cor; g.textBaseline = 'alphabetic';
  ls.forEach((l, i) => g.fillText(l, x.x, x.y + x.tam * (1 + i * 1.3)));
  const h = x.tam * (0.35 + ls.length * 1.3);
  x._h = h;
  if (destaque) {
    g.save(); g.strokeStyle = '#ff8a00'; g.setLineDash([6, 5]); g.lineWidth = 2;
    g.strokeRect(x.x - 6, x.y - 4, x.w + 12, h + 8); g.restore();
  }
}

// camada viva: traço em andamento, laço, seleção, cursor da caneta, realce de busca
let vivo = null, laco = null, cursor = null;
// Traço ao vivo desenhado aos pedaços: só os segmentos novos, sem apagar e redesenhar o traço
// inteiro a cada ponto (é o que mais pesa no atraso). Tintas translúcidas continuam inteiras.
function desenharVivoPedaco() {
  const v = vivo;
  if (!v) return;
  if (!T.incremental(v.tipo)) { desenharVivo(); return; }
  const p = v.pts, n = p.length / 4;
  if (n < 1) return;
  const g = gVivo, c = T.CANETAS[v.tipo] || T.CANETAS.caneta;
  transformarPagina(g, v.k);
  g.save(); g.beginPath(); g.rect(0, 0, LARG, ALT); g.clip();
  g.globalAlpha = v.alfa ?? c.alfa;
  g.fillStyle = v.cor;
  const t = { tipo: v.tipo, tam: v.tam };
  let i0 = v.feito || 0;
  if (i0 === 0) { const r = T.larguraPonto(t, p, 0) / 2; g.beginPath(); g.arc(p[0], p[1], r, 0, Math.PI * 2); g.fill(); i0 = 1; }
  for (let i = i0; i < n; i++) {
    const ax = p[i * 4 - 4], ay = p[i * 4 - 3], bx = p[i * 4], by = p[i * 4 + 1];
    const ra = T.larguraPonto(t, p, i - 1) / 2, rb = T.larguraPonto(t, p, i) / 2;
    let dx = bx - ax, dy = by - ay; const d = Math.hypot(dx, dy) || 1; dx /= d; dy /= d;
    const nx = -dy, ny = dx;
    g.beginPath();
    g.moveTo(ax + nx * ra, ay + ny * ra); g.lineTo(bx + nx * rb, by + ny * rb);
    g.lineTo(bx - nx * rb, by - ny * rb); g.lineTo(ax - nx * ra, ay - ny * ra); g.closePath();
    g.moveTo(bx + rb, by); g.arc(bx, by, rb, 0, Math.PI * 2);
    g.fill();
  }
  v.feito = n;
  g.restore();
}

// previsão do traço (eventos previstos do navegador), limitada a alguns pixels
function desenharPrevisao(e) {
  const g = gPrev;
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cPrev.width, cPrev.height);
  const v = vivo;
  if (!v || !e.getPredictedEvents || !T.incremental(v.tipo)) return;
  const pr = e.getPredictedEvents();
  if (!pr.length || v.pts.length < 4) return;
  const n = v.pts.length;
  let lx = v.pts[n - 4], ly = v.pts[n - 3];
  const lim = 14 / E.cam.z;          // no máximo ~14 px de tela à frente
  transformarPagina(g, v.k);
  g.save(); g.beginPath(); g.rect(0, 0, LARG, ALT); g.clip();
  const c = T.CANETAS[v.tipo] || T.CANETAS.caneta;
  g.globalAlpha = (v.alfa ?? c.alfa) * 0.9;
  g.strokeStyle = v.cor; g.lineCap = 'round'; g.lineJoin = 'round';
  g.lineWidth = T.larguraPonto({ tipo: v.tipo, tam: v.tam }, v.pts, n / 4 - 1);
  g.beginPath(); g.moveTo(lx, ly);
  let andou = 0;
  for (const ev of pr) {
    const d = paraDoc(ev.clientX, ev.clientY), x = d.x, y = d.y - v.k * PASSO;
    const s = Math.hypot(x - lx, y - ly);
    if (andou + s > lim) { const f = (lim - andou) / (s || 1); g.lineTo(lx + (x - lx) * f, ly + (y - ly) * f); break; }
    andou += s; g.lineTo(x, y); lx = x; ly = y;
  }
  g.stroke();
  g.restore();
}
function limparPrevisao() { gPrev.setTransform(1, 0, 0, 1, 0, 0); gPrev.clearRect(0, 0, cPrev.width, cPrev.height); }

function desenharVivo() {
  const g = gVivo;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, cVivo.width, cVivo.height);
  if (!E.cad) return;
  if (vivo && vivo.pts.length >= 4) {
    transformarPagina(g, vivo.k);
    g.save(); g.beginPath(); g.rect(0, 0, LARG, ALT); g.clip();
    const t = T.criarTraco(vivo.tipo, vivo.cor, vivo.tam, vivo.pts, vivo.alfa !== undefined ? { alfa: vivo.alfa } : null);
    T.desenharTraco(g, t);
    g.restore();
  }
  if (laco && laco.pts.length > 2) {
    transformarPagina(g, laco.k);
    g.save();
    g.beginPath();
    g.moveTo(laco.pts[0], laco.pts[1]);
    for (let i = 2; i < laco.pts.length; i += 2) g.lineTo(laco.pts[i], laco.pts[i + 1]);
    g.fillStyle = 'rgba(255,138,0,.07)'; g.fill();
    g.setLineDash([7 / E.cam.z, 6 / E.cam.z]); g.lineWidth = 1.6 / E.cam.z; g.strokeStyle = '#ff8a00'; g.stroke();
    g.restore();
  }
  if (E.sel) {
    const s = E.sel, b = s.bbox;
    transformarPagina(g, s.k);
    g.save();
    g.lineWidth = 1.5 / E.cam.z; g.strokeStyle = '#ff8a00'; g.setLineDash([6 / E.cam.z, 5 / E.cam.z]);
    g.strokeRect(b[0], b[1], b[2] - b[0], b[3] - b[1]);
    g.setLineDash([]);
    const r = 9 / E.cam.z;
    for (const [hx, hy] of alcas(b)) {
      g.beginPath(); g.arc(hx, hy, r, 0, Math.PI * 2);
      g.fillStyle = '#fff'; g.fill(); g.lineWidth = 2 / E.cam.z; g.stroke();
    }
    g.restore();
  }
  if (cursor && !vivo) {
    const z = E.cam.z * E.dpr;
    g.setTransform(1, 0, 0, 1, 0, 0);
    const r = Math.max(2, raioFerramenta() * E.cam.z) * E.dpr;
    g.beginPath(); g.arc(cursor.x * E.dpr, cursor.y * E.dpr, r, 0, Math.PI * 2);
    g.lineWidth = 1.2 * E.dpr; g.strokeStyle = 'rgba(60,60,60,.75)'; g.stroke();
    g.beginPath(); g.arc(cursor.x * E.dpr, cursor.y * E.dpr, r + E.dpr, 0, Math.PI * 2);
    g.strokeStyle = 'rgba(255,255,255,.75)'; g.stroke();
  }
  if (realce) {
    const u = (performance.now() - realce.t0) / 2600;
    if (u > 0) {
      transformarPagina(g, realce.k);
      const b = realce.b, a = Math.max(0, Math.sin(Math.min(1, u) * Math.PI));
      g.save();
      g.fillStyle = `rgba(255,214,0,${0.35 * a})`;
      g.strokeStyle = `rgba(255,140,0,${0.9 * a})`; g.lineWidth = 3 / E.cam.z;
      const m = 10;
      g.beginPath(); g.roundRect(b[0] - m, b[1] - m, b[2] - b[0] + 2 * m, b[3] - b[1] + 2 * m, 12); g.fill(); g.stroke();
      g.restore();
    }
  }
}

function raioFerramenta() {
  if (E.ferr === 'borracha' || borrachaTemp) return raioBorracha();
  if (E.ferr === 'marcador') return T.CANETAS.marcador.base * E.marcador.tam / 2;
  if (E.ferr === 'caneta') return T.CANETAS[E.caneta.tipo].base * E.caneta.tam / 2;
  return 3;
}
const raioBorracha = () => 5 + E.borracha.tam * 5;

function alcas(b) { return [[b[0], b[1]], [b[2], b[1]], [b[0], b[3]], [b[2], b[3]]]; }

// ------------------------------------------------------------------ histórico
function registrar(op) {
  E.desfazer.push(op);
  if (E.desfazer.length > 300) E.desfazer.shift();
  E.refazer = [];
  E.aoHistorico && E.aoHistorico();
}

function aplicar(op, inverso) {
  const k = E.cad.paginas.findIndex(p => p.id === op.pid);
  if (k < 0) return;
  const p = pagina(k);
  const add = (op.tipo === 'add') !== inverso;
  if (op.tipo === 'add' || op.tipo === 'del') {
    if (add) {
      for (const it of op.tracos) p.tracos.splice(Math.min(it.i ?? p.tracos.length, p.tracos.length), 0, it.t);
      for (const it of op.textos || []) p.textos.splice(Math.min(it.i ?? p.textos.length, p.textos.length), 0, it.x);
    } else {
      const ids = new Set(op.tracos.map(it => it.t.id));
      p.tracos = p.tracos.filter(t => !ids.has(t.id));
      const idsx = new Set((op.textos || []).map(it => it.x.id));
      p.textos = p.textos.filter(x => !idsx.has(x.id));
    }
  } else if (op.tipo === 'mod') {
    const lista = inverso ? op.antes : op.depois;
    for (const j of lista.tracos) {
      const i = p.tracos.findIndex(t => t.id === j.i);
      if (i >= 0) p.tracos[i] = T.deJSON(j);
    }
    for (const j of lista.textos) {
      const i = p.textos.findIndex(x => x.id === j.id);
      if (i >= 0) p.textos[i] = { ...j };
    }
  } else if (op.tipo === 'txt') {
    const alvo = inverso ? op.antes : op.depois, outro = inverso ? op.depois : op.antes;
    const i = p.textos.findIndex(x => x.id === (outro || alvo).id);
    if (alvo && i >= 0) p.textos[i] = { ...alvo };
    else if (alvo) p.textos.push({ ...alvo });
    else if (i >= 0) p.textos.splice(i, 1);
  }
  limparSelecao();
  mudou(k);
  pedirDesenho();
}

export function desfazer() {
  fecharTexto();
  if (!E.desfazer.length) return false;
  let op;
  do { op = E.desfazer.pop(); aplicar(op, true); E.refazer.push(op); } while (op.junto && E.desfazer.length);
  E.aoHistorico && E.aoHistorico();
  return true;
}
export function refazer() {
  if (!E.refazer.length) return false;
  let op = E.refazer.pop();
  aplicar(op, false); E.desfazer.push(op);
  while (E.refazer.length && E.refazer[E.refazer.length - 1].junto) { op = E.refazer.pop(); aplicar(op, false); E.desfazer.push(op); }
  E.aoHistorico && E.aoHistorico();
  return true;
}

// ------------------------------------------------------------------ entrada
const toques = new Map();
let gesto = null, inercia = 0, ultimaCaneta = 0, borrachaTemp = false;

function ehBorrachaTemp(e) {
  if (e.pointerType !== 'pen') return false;
  return (e.buttons & 32) !== 0 || e.button === 5 || ((e.buttons & 2) !== 0 && S.cfg().botaoBorracha);
}

function ligarEntrada() {
  const alvo = cVivo;
  alvo.addEventListener('pointerdown', baixar);
  alvo.addEventListener('pointermove', mover);
  // pointerrawupdate chega assim que a caneta manda o ponto (o pointermove espera o próximo quadro)
  if ('onpointerrawupdate' in window) alvo.addEventListener('pointerrawupdate', moverBruto);
  alvo.addEventListener('pointerup', subir);
  alvo.addEventListener('pointercancel', subir);
  alvo.addEventListener('pointerleave', e => { if (e.pointerType === 'pen' && !vivo) { cursor = null; desenharVivo(); } });
  alvo.addEventListener('contextmenu', e => e.preventDefault());
  alvo.addEventListener('wheel', e => {
    e.preventDefault();
    if (e.ctrlKey) zoomEm(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0025));
    else { E.cam.y += e.deltaY / E.cam.z; E.cam.x += e.deltaX / E.cam.z; limitarCamera(); pedirDesenho(); desenharVivo(); cameraMudou(); }
  }, { passive: false });
}

function zoomEm(cx, cy, f) {
  const d = paraDoc(cx, cy);
  E.cam.z *= f;
  limitarCamera();
  const r = area.getBoundingClientRect();
  E.cam.x = d.x - (cx - r.left) / E.cam.z;
  E.cam.y = d.y - (cy - r.top) / E.cam.z;
  limitarCamera(); pedirDesenho(); desenharVivo(); cameraMudou();
}

function desenhaCom(e) {
  if (e.pointerType === 'pen' || e.pointerType === 'mouse') return true;
  return S.cfg().dedo && !E.temCaneta;
}

function baixar(e) {
  if (!E.cad) return;
  if (e.pointerType === 'pen') { E.temCaneta = true; ultimaCaneta = performance.now(); }
  if (desenhaCom(e) && !gesto) {
    if (e.pointerType === 'pen') for (const id of [...toques.keys()]) toques.delete(id);  // a palma apoiada não vale
    cVivo.setPointerCapture(e.pointerId);
    acaoBaixar(e);
    return;
  }
  if (e.pointerType !== 'touch') return;
  // rejeição de palma: dedos logo depois da caneta ou com área de contato grande são ignorados
  if (performance.now() - ultimaCaneta < 700 || vivo) return;
  if ((e.width || 0) > 60 && (e.height || 0) > 60) return;
  cancelAnimationFrame(inercia);
  toques.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t0: performance.now() });
  cVivo.setPointerCapture(e.pointerId);
  iniciarGesto();
}

function iniciarGesto() {
  const pts = [...toques.values()];
  if (pts.length === 1) gesto = { tipo: 'pan', ult: { x: pts[0].x, y: pts[0].y }, vel: [], t0: performance.now(), moveu: false, dedos: 1 };
  else if (pts.length >= 2) {
    const [a, b] = pts;
    gesto = { tipo: 'pinca', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, z0: E.cam.z, m0: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
      doc: paraDoc((a.x + b.x) / 2, (a.y + b.y) / 2), t0: gesto?.t0 || performance.now(), moveu: false, dedos: Math.max(gesto?.dedos || 0, pts.length) };
  }
}

function mover(e) {
  if (e.pointerType === 'pen') ultimaCaneta = performance.now();
  if (toques.has(e.pointerId)) {
    const t = toques.get(e.pointerId);
    t.x = e.clientX; t.y = e.clientY;
    if (Math.hypot(t.x - t.x0, t.y - t.y0) > 10) gesto && (gesto.moveu = true);
    const pts = [...toques.values()];
    if (gesto?.tipo === 'pan' && pts.length === 1) {
      const dx = t.x - gesto.ult.x, dy = t.y - gesto.ult.y;
      gesto.ult = { x: t.x, y: t.y };
      gesto.vel.push({ dx, dy, t: performance.now() });
      if (gesto.vel.length > 6) gesto.vel.shift();
      E.cam.x -= dx / E.cam.z; E.cam.y -= dy / E.cam.z;
      limitarCamera(); pedirDesenho(); desenharVivo(); cameraMudou();
    } else if (gesto?.tipo === 'pinca' && pts.length >= 2) {
      const [a, b] = pts;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      E.cam.z = gesto.z0 * d / gesto.d0;
      limitarCamera();
      const r = area.getBoundingClientRect();
      E.cam.x = gesto.doc.x - (m.x - r.left) / E.cam.z;
      E.cam.y = gesto.doc.y - (m.y - r.top) / E.cam.z;
      limitarCamera(); pedirDesenho(); desenharVivo(); cameraMudou();
    }
    return;
  }
  if (!desenhaCom(e)) return;
  if (e.pointerType === 'pen' && e.buttons === 0 && !vivo) {
    const r = area.getBoundingClientRect();
    cursor = { x: e.clientX - r.left, y: e.clientY - r.top };
    desenharVivo();
    return;
  }
  acaoMover(e);
}

function subir(e) {
  if (toques.has(e.pointerId)) {
    toques.delete(e.pointerId);
    const agora = performance.now();
    if (toques.size === 0 && gesto) {
      // toque com 2 dedos = desfazer, 3 dedos = refazer
      if (!gesto.moveu && agora - gesto.t0 < 300 && gesto.dedos >= 2) { gesto.dedos >= 3 ? refazer() : desfazer(); vibrar('clique'); }
      else if (gesto.tipo === 'pan' && gesto.vel.length) iniciarInercia(gesto.vel);
      gesto = null;
    } else if (toques.size) iniciarGesto();
    return;
  }
  acaoSubir(e);
}

function iniciarInercia(vel) {
  const recentes = vel.filter(v => performance.now() - v.t < 90);
  if (!recentes.length) return;
  let vx = 0, vy = 0;
  for (const v of recentes) { vx += v.dx; vy += v.dy; }
  vx /= recentes.length; vy /= recentes.length;
  const passo = () => {
    vx *= 0.94; vy *= 0.94;
    if (Math.abs(vx) + Math.abs(vy) < 0.4) return;
    E.cam.x -= vx / E.cam.z; E.cam.y -= vy / E.cam.z;
    limitarCamera(); pedirDesenho(); desenharVivo(); cameraMudou();
    inercia = requestAnimationFrame(passo);
  };
  inercia = requestAnimationFrame(passo);
}

// ------------------------------------------------------------------ ações das ferramentas
let arrasto = null, apagando = null;

function pontos(e) {
  const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
  return evs.length ? evs : [e];
}

function pressao(ev) {
  if (ev.pointerType === 'pen') return ev.pressure > 0 ? ev.pressure : 0.5;
  return 0.5;
}

function acaoBaixar(e) {
  cursor = null;
  fecharTexto();
  const d = paraDoc(e.clientX, e.clientY);
  const pp = paraPagina(d);
  borrachaTemp = ehBorrachaTemp(e);
  const ferr = borrachaTemp ? 'borracha' : E.ferr;
  if (ferr === 'laco' || (E.sel && ferr !== 'borracha')) {
    if (E.sel && E.sel.k === pp.k) {
      const b = E.sel.bbox, tol = 16 / E.cam.z;
      const h = alcas(b).findIndex(([hx, hy]) => Math.hypot(hx - pp.x, hy - pp.y) < tol * 1.4);
      if (h >= 0) { arrasto = { tipo: 'escala', h, ini: pp, bbox0: [...b], antes: instantaneo(E.sel) }; return; }
      if (pp.x > b[0] - tol && pp.x < b[2] + tol && pp.y > b[1] - tol && pp.y < b[3] + tol) {
        arrasto = { tipo: 'mover', ini: pp, ult: pp, antes: instantaneo(E.sel) }; return;
      }
    }
    if (E.sel) { limparSelecao(); if (ferr !== 'laco') return; }
    laco = { k: pp.k, pts: [pp.x, pp.y] };
    return;
  }
  if (ferr === 'texto') { abrirTexto(pp.k, pp.x, pp.y); return; }
  if (ferr === 'borracha') {
    apagando = { k: pp.k, removidos: [], cortados: [] };
    apagarEm(pp.k, pp.x, pp.y);
    return;
  }
  // caneta / marca-texto
  const cfgF = ferr === 'marcador' ? { tipo: 'marcador', cor: E.marcador.cor, tam: E.marcador.tam } : { ...E.caneta };
  vivo = { k: pp.k, pts: [], t0: e.timeStamp, ts: Date.now(), ...cfgF, pid: e.pointerId, feito: 0 };
  addPonto(e);
  if (T.incremental(vivo.tipo)) { const v = vivo; vivo = null; desenharVivo(); vivo = v; desenharVivoPedaco(); }
  else desenharVivo();
}

function addPonto(ev) {
  const d = paraDoc(ev.clientX, ev.clientY);
  const x = d.x, y = d.y - vivo.k * PASSO;
  const p = vivo.pts, n = p.length;
  if (n >= 4 && Math.hypot(x - p[n - 4], y - p[n - 3]) < 0.35 / Math.max(0.5, E.cam.z)) {
    p[n - 2] = Math.max(p[n - 2], pressao(ev));
    return;
  }
  p.push(x, y, pressao(ev), Math.max(0, ev.timeStamp - vivo.t0));
}

function moverBruto(e) {
  if (!vivo || e.pointerId !== vivo.pid) return;
  vivo.bruto = true;
  for (const ev of pontos(e)) addPonto(ev);
  desenharVivoPedaco();
}

function acaoMover(e) {
  if (vivo && e.pointerId === vivo.pid) {
    if (!vivo.bruto) { for (const ev of pontos(e)) addPonto(ev); desenharVivoPedaco(); }
    desenharPrevisao(e);
    return;
  }
  const d = paraDoc(e.clientX, e.clientY);
  if (laco) {
    const pp = paraPagina(d, laco.k);
    laco.pts.push(pp.x, pp.y);
    desenharVivo();
    return;
  }
  if (apagando) {
    for (const ev of pontos(e)) { const q = paraPagina(paraDoc(ev.clientX, ev.clientY), apagando.k); apagarEm(apagando.k, q.x, q.y); }
    const r = area.getBoundingClientRect();
    cursor = { x: e.clientX - r.left, y: e.clientY - r.top };
    desenharVivo();
    return;
  }
  if (arrasto && E.sel) {
    const pp = paraPagina(d, E.sel.k);
    if (arrasto.tipo === 'mover') {
      const dx = pp.x - arrasto.ult.x, dy = pp.y - arrasto.ult.y;
      arrasto.ult = pp;
      moverSelecao(dx, dy, 1, 1);
    } else {
      const b0 = arrasto.bbox0, h = arrasto.h;
      const ax = h % 2 === 0 ? b0[2] : b0[0], ay = h < 2 ? b0[3] : b0[1];       // canto oposto fixo
      const w0 = Math.max(4, Math.abs((h % 2 === 0 ? b0[0] : b0[2]) - ax)), h0 = Math.max(4, Math.abs((h < 2 ? b0[1] : b0[3]) - ay));
      const s = Math.max(0.08, Math.max(Math.abs(pp.x - ax) / w0, Math.abs(pp.y - ay) / h0));
      restaurar(arrasto.antes, E.sel);
      escalarSelecao(ax, ay, s);
    }
  }
}

function acaoSubir(e) {
  if (vivo && e.pointerId === vivo.pid) {
    const v = vivo;
    vivo = null;
    limparPrevisao();
    if (v.pts.length >= 4) {
      // o traço fica exatamente como foi escrito (sem simplificar nem trocar por forma)
      const t = T.criarTraco(v.tipo, v.cor, v.tam, v.pts, { ts: v.ts });
      const p = pagina(v.k);
      p.tracos.push(t);
      registrar({ tipo: 'add', pid: p.id, tracos: [{ t, i: p.tracos.length - 1 }] });
      // desenha só o traço novo na camada da página (sem redesenhar tudo)
      transformarPagina(gPag, v.k);
      gPag.save(); gPag.beginPath(); gPag.rect(0, 0, LARG, ALT); gPag.clip();
      T.desenharTraco(gPag, t);
      gPag.restore();
      mudou(v.k);
    }
    desenharVivo();
    borrachaTemp = false;
    return;
  }
  if (laco) {
    const l = laco; laco = null;
    if (l.pts.length > 6) selecionarLaco(l.k, l.pts);
    desenharVivo();
    return;
  }
  if (apagando) {
    const a = apagando; apagando = null;
    const p = pagina(a.k);
    if (a.removidos.length || a.cortados.length) {
      registrar({ tipo: 'del', pid: p.id, tracos: a.removidos, textos: [] });
      if (a.cortados.length) {
        // pedaços novos da borracha de área: registrados como inserção encadeada
        const vivos = a.cortados.filter(t => p.tracos.includes(t));
        if (vivos.length) { E.desfazer.push({ tipo: 'add', pid: p.id, tracos: vivos.map(t => ({ t, i: p.tracos.indexOf(t) })), junto: true }); }
      }
      mudou(a.k);
      vibrar('');
    }
    borrachaTemp = false;
    cursor = null;
    pedirDesenho(); desenharVivo();
    return;
  }
  if (arrasto) {
    const a = arrasto; arrasto = null;
    if (E.sel) {
      const depois = instantaneo(E.sel);
      if (JSON.stringify(depois) !== JSON.stringify(a.antes)) {
        registrar({ tipo: 'mod', pid: pagina(E.sel.k).id, antes: a.antes, depois });
        mudou(E.sel.k);
      }
      E.aoSelecao && E.aoSelecao(E.sel);
    }
  }
}

function apagarEm(k, x, y) {
  const p = pagina(k), r = raioBorracha();
  if (E.borracha.modo === 'traco') {
    let mudouAlgo = false;
    for (let i = p.tracos.length - 1; i >= 0; i--) {
      const t = p.tracos[i];
      if (T.distanciaTraco(t, x, y) <= r) {
        apagando.removidos.push({ t, i });
        p.tracos.splice(i, 1);
        mudouAlgo = true;
      }
    }
    if (mudouAlgo) pedirDesenho();
  } else {
    let mudouAlgo = false;
    for (let i = p.tracos.length - 1; i >= 0; i--) {
      const t = p.tracos[i];
      const pedacos = T.cortarTraco(t, x, y, r);
      if (!pedacos) continue;
      if (apagando.cortados.includes(t)) apagando.cortados.splice(apagando.cortados.indexOf(t), 1);
      else apagando.removidos.push({ t, i });
      p.tracos.splice(i, 1, ...pedacos);
      apagando.cortados.push(...pedacos);
      mudouAlgo = true;
    }
    if (mudouAlgo) pedirDesenho();
  }
}

// ------------------------------------------------------------------ seleção
function selecionarLaco(k, poly) {
  const p = pagina(k);
  const ids = new Set();
  for (const t of p.tracos) if (T.tracoNoLaco(t, poly)) ids.add(t.id);
  for (const x of p.textos) if (T.dentroPoligono(poly, x.x + x.w / 2, x.y + (x._h || x.tam) / 2)) ids.add(x.id);
  if (!ids.size) { limparSelecao(); return; }
  E.sel = { k, ids, bbox: null };
  atualizarBboxSel();
  pedirDesenho(); desenharVivo();
  vibrar('');
  E.aoSelecao && E.aoSelecao(E.sel);
}

function atualizarBboxSel() {
  const s = E.sel, p = pagina(s.k);
  let b = [1e9, 1e9, -1e9, -1e9];
  for (const t of p.tracos) if (s.ids.has(t.id)) b = [Math.min(b[0], t.bbox[0]), Math.min(b[1], t.bbox[1]), Math.max(b[2], t.bbox[2]), Math.max(b[3], t.bbox[3])];
  for (const x of p.textos) if (s.ids.has(x.id)) b = [Math.min(b[0], x.x - 4), Math.min(b[1], x.y - 4), Math.max(b[2], x.x + x.w + 4), Math.max(b[3], x.y + (x._h || x.tam * 1.4) + 4)];
  s.bbox = b;
}

export function limparSelecao() {
  if (!E.sel) return;
  E.sel = null;
  pedirDesenho(); desenharVivo();
  E.aoSelecao && E.aoSelecao(null);
}

function instantaneo(sel) {
  const p = pagina(sel.k);
  return {
    tracos: p.tracos.filter(t => sel.ids.has(t.id)).map(T.paraJSON),
    textos: p.textos.filter(x => sel.ids.has(x.id)).map(x => ({ ...x })),
  };
}
function restaurar(snap, sel) {
  const p = pagina(sel.k);
  for (const j of snap.tracos) { const i = p.tracos.findIndex(t => t.id === j.i); if (i >= 0) p.tracos[i] = T.deJSON(j); }
  for (const j of snap.textos) { const i = p.textos.findIndex(x => x.id === j.id); if (i >= 0) p.textos[i] = { ...j }; }
}

function moverSelecao(dx, dy) {
  const s = E.sel, p = pagina(s.k);
  for (const t of p.tracos) if (s.ids.has(t.id)) T.transformar(t, 1, 1, dx, dy);
  for (const x of p.textos) if (s.ids.has(x.id)) { x.x += dx; x.y += dy; }
  atualizarBboxSel(); pedirDesenho(); desenharVivo();
}

function escalarSelecao(ax, ay, s) {
  const sel = E.sel, p = pagina(sel.k);
  for (const t of p.tracos) if (sel.ids.has(t.id)) T.transformar(t, s, s, ax * (1 - s), ay * (1 - s));
  for (const x of p.textos) if (sel.ids.has(x.id)) { x.x = ax + (x.x - ax) * s; x.y = ay + (x.y - ay) * s; x.w *= s; x.tam *= s; }
  atualizarBboxSel(); pedirDesenho(); desenharVivo();
}

export function excluirSelecao() {
  const s = E.sel; if (!s) return;
  const p = pagina(s.k);
  const tr = [], tx = [];
  p.tracos.forEach((t, i) => { if (s.ids.has(t.id)) tr.push({ t, i }); });
  p.textos.forEach((x, i) => { if (s.ids.has(x.id)) tx.push({ x, i }); });
  p.tracos = p.tracos.filter(t => !s.ids.has(t.id));
  p.textos = p.textos.filter(x => !s.ids.has(x.id));
  registrar({ tipo: 'del', pid: p.id, tracos: tr, textos: tx });
  limparSelecao(); mudou(s.k); pedirDesenho();
}

export function corSelecao(cor) {
  const s = E.sel; if (!s) return;
  const antes = instantaneo(s), p = pagina(s.k);
  for (const t of p.tracos) if (s.ids.has(t.id)) { t.cor = cor; t._path = null; }
  for (const x of p.textos) if (s.ids.has(x.id)) x.cor = cor;
  registrar({ tipo: 'mod', pid: p.id, antes, depois: instantaneo(s) });
  mudou(s.k); pedirDesenho();
}

export function duplicarSelecao() {
  const s = E.sel; if (!s) return;
  const p = pagina(s.k), novos = new Set(), tr = [], tx = [];
  for (const t of p.tracos.filter(t => s.ids.has(t.id))) {
    const c = T.deJSON(T.paraJSON(t)); c.id = T.novoId(); T.transformar(c, 1, 1, 24, 24);
    p.tracos.push(c); novos.add(c.id); tr.push({ t: c, i: p.tracos.length - 1 });
  }
  for (const x of p.textos.filter(x => s.ids.has(x.id))) {
    const c = { ...x, id: T.novoId(), x: x.x + 24, y: x.y + 24 };
    p.textos.push(c); novos.add(c.id); tx.push({ x: c, i: p.textos.length - 1 });
  }
  registrar({ tipo: 'add', pid: p.id, tracos: tr, textos: tx });
  E.sel = { k: s.k, ids: novos, bbox: null };
  atualizarBboxSel(); mudou(s.k); pedirDesenho(); desenharVivo();
  E.aoSelecao && E.aoSelecao(E.sel);
}

export function tracosSelecionados() {
  const s = E.sel; if (!s) return [];
  return pagina(s.k).tracos.filter(t => s.ids.has(t.id));
}

// troca a seleção por um texto digitado (usado por "converter em texto")
export function substituirPorTexto(txt) {
  const s = E.sel; if (!s) return;
  const p = pagina(s.k), b = s.bbox;
  const tr = [];
  p.tracos.forEach((t, i) => { if (s.ids.has(t.id)) tr.push({ t, i }); });
  p.tracos = p.tracos.filter(t => !s.ids.has(t.id));
  const tam = Math.max(18, Math.min(60, (b[3] - b[1]) * 0.55));
  const x = { id: T.novoId(), x: b[0], y: b[1], w: Math.max(120, b[2] - b[0] + 40), txt, cor: tr[0]?.t.cor || E.texto.cor, tam };
  p.textos.push(x);
  registrar({ tipo: 'del', pid: p.id, tracos: tr, textos: [] });
  E.desfazer.push({ tipo: 'add', pid: p.id, tracos: [], textos: [{ x, i: p.textos.length - 1 }], junto: true });
  limparSelecao(); mudou(s.k); pedirDesenho();
}

// posição da seleção na tela (para a barra de ações)
export function retanguloSelecaoTela() {
  const s = E.sel; if (!s) return null;
  const b = s.bbox, top = s.k * PASSO;
  return { x0: (b[0] - E.cam.x) * E.cam.z, y0: (top + b[1] - E.cam.y) * E.cam.z, x1: (b[2] - E.cam.x) * E.cam.z, y1: (top + b[3] - E.cam.y) * E.cam.z };
}

// ------------------------------------------------------------------ caixas de texto
let editando = null;
function abrirTexto(k, x, y, obj = null) {
  const p = pagina(k);
  if (!obj) obj = p.textos.find(t => x >= t.x - 6 && x <= t.x + t.w + 6 && y >= t.y - 6 && y <= t.y + (t._h || t.tam * 1.4) + 6) || null;
  const novo = !obj;
  if (novo) obj = { id: T.novoId(), x, y: y - E.texto.tam * 0.8, w: Math.min(LARG - x - 30, 560), txt: '', cor: E.texto.cor, tam: E.texto.tam };
  editando = { k, obj, antes: novo ? null : { ...obj } };
  caixaTexto.value = obj.txt;
  caixaTexto.hidden = false;
  caixaTexto.style.color = obj.cor;
  posicionarCaixaTexto();
  pedirDesenho();
  setTimeout(() => caixaTexto.focus(), 30);
}

function posicionarCaixaTexto() {
  if (!editando) return;
  const o = editando.obj, z = E.cam.z, top = editando.k * PASSO;
  Object.assign(caixaTexto.style, {
    left: (o.x - E.cam.x) * z + 'px', top: (top + o.y - E.cam.y) * z + 'px',
    width: Math.max(80, o.w * z) + 'px', fontSize: o.tam * z + 'px', lineHeight: (o.tam * 1.3 * z) + 'px',
  });
  caixaTexto.style.height = 'auto';
  caixaTexto.style.height = Math.max(o.tam * 1.5 * z, caixaTexto.scrollHeight) + 'px';
}

export function fecharTexto(descartar) {
  if (!editando) return;
  const ed = editando; editando = null;
  caixaTexto.hidden = true;
  caixaTexto.blur();
  if (descartar) { pedirDesenho(); return; }
  const p = pagina(ed.k);
  const txt = caixaTexto.value.replace(/\s+$/, '');
  const existe = p.textos.includes(ed.obj);
  if (!txt) {
    if (existe) { p.textos.splice(p.textos.indexOf(ed.obj), 1); registrar({ tipo: 'txt', pid: p.id, antes: ed.antes, depois: null }); mudou(ed.k); }
  } else if (txt !== (ed.antes?.txt ?? null)) {
    ed.obj.txt = txt;
    if (!existe) p.textos.push(ed.obj);
    registrar({ tipo: 'txt', pid: p.id, antes: ed.antes, depois: { ...ed.obj } });
    mudou(ed.k);
  }
  pedirDesenho();
}

export function ligarCaixaTexto() {
  caixaTexto.addEventListener('input', posicionarCaixaTexto);
  caixaTexto.addEventListener('blur', () => setTimeout(() => { if (editando && document.activeElement !== caixaTexto) fecharTexto(); }, 120));
}

// ------------------------------------------------------------------ exportação
export function renderizarPagina(k, largPx) {
  const esc = largPx / LARG;
  const cv = document.createElement('canvas');
  cv.width = Math.round(LARG * esc); cv.height = Math.round(ALT * esc);
  const g = cv.getContext('2d');
  g.setTransform(esc, 0, 0, esc, 0, 0);
  const p = pagina(k);
  desenharPapel(g, E.cad.meta.papel, E.cad.meta.corPapel, null, esc);
  for (const t of p.tracos) T.desenharTraco(g, t);
  for (const x of p.textos) desenharTexto(g, x, false);
  return cv;
}

export function ferramenta(nome) {
  E.ferr = nome;
  if (nome !== 'laco') limparSelecao();
  fecharTexto();
  desenharVivo();
}

export function redesenhar() { pedirDesenho(); desenharVivo(); }

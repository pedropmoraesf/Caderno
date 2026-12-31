// Caderno — junta as peças: barra, ferramentas, cadernos, busca, menu e configurações.
import * as Ed from './editor.js';
import { E } from './editor.js';
import * as S from './armazenamento.js';
import * as R from './reconhecimento.js';
import { buscar } from './busca.js';
import { CANETAS, criarTraco, desenharTraco } from './tinta.js';
import { PAPEIS, CORES_PAPEL, LARG, ALT, desenharPapel } from './papel.js';
import { $, $$, el, aviso, folha, gaveta, balao, menu, confirmar, perguntar, fecharTopo, temCamada, IC } from './ui.js';
import * as Nat from './nativo.js';
window.__R = R; window.__T = { criarTraco };

const CORES = ['#1b1b1f', '#5f6368', '#ffffff', '#d93025', '#f57c00', '#f9ab00', '#188038', '#00a3a3',
  '#1a73e8', '#1e3a8a', '#7b1fa2', '#e91e63', '#795548', '#ff6f61', '#8bc34a', '#4fc3f7'];
const CORES_MARCADOR = ['#ffe14d', '#b5f26d', '#7fe3ff', '#ff9ecf', '#ffb35c', '#c7a6ff'];

const app = { recentes: [] };

// ---------------------------------------------------------------- início
function iniciar() {
  S.carregarIndice();
  Ed.iniciar($('#area'));
  Ed.ligarCaixaTexto();
  montarBarra();
  montarFerramentas();
  E.aoCamera = atualizarPagina;
  E.aoHistorico = atualizarHistorico;
  E.aoSelecao = mostrarBarraSelecao;
  E.aoMudar = (pag, cadId) => R.agendar(cadId, pag);
  R.iniciar((cadId, pagId) => E.cad && E.cad.meta.id === cadId ? E.cad.paginas.find(p => p.id === pagId && p.carregada) || null : null);
  R.aoEstado(atualizarEstadoHwr);
  const idx = S.carregarIndice();
  let id = idx.ultimo && S.entrada(idx.ultimo) ? idx.ultimo : idx.cadernos[0]?.id;
  if (!id) id = S.criarCaderno('Meu caderno', S.CAPAS[0]);
  abrirCaderno(id);
  // a busca precisa do índice das páginas que já existem
  document.addEventListener('visibilitychange', () => { if (document.hidden) Ed.salvarTudo(); });
  Nat.barras('#ffffff', true);
  setTimeout(() => $('#abertura').classList.add('sai'), 250);
  setTimeout(() => $('#abertura').remove(), 900);
}

function abrirCaderno(id) {
  const meta = S.lerMeta(id);
  if (!meta) { aviso('Não foi possível abrir este caderno', 'erro'); return; }
  const idx = S.carregarIndice();
  idx.ultimo = id;
  S.salvarIndice();
  Ed.abrir(meta);
  $('#t-nome').textContent = meta.titulo;
  const e = S.entrada(id);
  document.documentElement.style.setProperty('--capa', e?.capa || '#2f6fb5');
  atualizarPagina();
}

window.Aplicativo = {
  voltar() {
    if (temCamada()) { fecharTopo(); return true; }
    if (E.sel) { Ed.limparSelecao(); return true; }
    Ed.fecharTexto();
    Ed.salvarTudo();
    return false;
  },
  pausar() { Ed.fecharTexto(); Ed.salvarTudo(); },
  retomar() { Ed.redesenhar(); },
};

// ---------------------------------------------------------------- barra superior
function montarBarra() {
  $('#b-cadernos').innerHTML = IC.menu;
  $('#b-desfazer').innerHTML = IC.desfazer;
  $('#b-refazer').innerHTML = IC.refazer;
  $('#b-busca').innerHTML = IC.busca;
  $('#b-mais').innerHTML = IC.mais;
  $('#b-cadernos').onclick = abrirCadernos;
  $('#b-desfazer').onclick = () => Ed.desfazer();
  $('#b-refazer').onclick = () => Ed.refazer();
  $('#b-busca').onclick = abrirBusca;
  $('#b-mais').onclick = e => abrirMenu(e.currentTarget);
  $('#t-nome').onclick = renomearAtual;
  $('#t-pag').onclick = irParaPagina;
}

function atualizarPagina() {
  if (!E.cad) return;
  const k = Ed.paginaAtual(), n = E.cad.paginas.length;
  $('#t-pag').textContent = `${k + 1} / ${n}`;
  if (E.sel) posicionarBarraSelecao();
}
function atualizarHistorico() {
  $('#b-desfazer').disabled = !E.desfazer.length;
  $('#b-refazer').disabled = !E.refazer.length;
}

async function renomearAtual() {
  const m = E.cad.meta;
  const n = await perguntar('Nome do caderno', m.titulo);
  if (!n) return;
  m.titulo = n;
  S.salvarMeta(m, true);
  $('#t-nome').textContent = n;
}

async function irParaPagina() {
  const n = E.cad.paginas.length;
  const v = await perguntar(`Ir para a página (1–${n})`, String(Ed.paginaAtual() + 1));
  const k = parseInt(v, 10);
  if (k >= 1 && k <= n) Ed.irParaPagina(k - 1);
}

// ---------------------------------------------------------------- ferramentas
const FERRS = [
  { id: 'caneta', ic: IC.caneta, nome: 'Caneta' },
  { id: 'marcador', ic: IC.marcador, nome: 'Marca-texto' },
  { id: 'borracha', ic: IC.borracha, nome: 'Borracha' },
  { id: 'laco', ic: IC.laco, nome: 'Seleção' },
  { id: 'texto', ic: IC.texto, nome: 'Texto' },
];

function montarFerramentas() {
  const barra = $('#ferramentas');
  barra.innerHTML = '';
  for (const f of FERRS) {
    const b = el('button', { class: 'ferr', 'data-f': f.id, title: f.nome, html: f.ic });
    b.onclick = () => {
      if (E.ferr === f.id && ['caneta', 'marcador', 'borracha', 'texto'].includes(f.id)) abrirAjuste(f.id, b);
      else { Ed.ferramenta(f.id); atualizarFerramentas(); }
    };
    barra.append(b);
  }
  barra.append(el('span', { class: 'sep' }));
  const cor = el('button', { class: 'ferr cor-atual', id: 'b-cor', title: 'Cor' }, el('span', { class: 'bolinha' }));
  cor.onclick = () => abrirAjuste(E.ferr === 'marcador' ? 'marcador' : E.ferr === 'texto' ? 'texto' : 'caneta', cor);
  barra.append(cor);
  atualizarFerramentas();
}

function atualizarFerramentas() {
  $$('#ferramentas .ferr[data-f]').forEach(b => b.classList.toggle('ativo', b.dataset.f === E.ferr));
  const c = E.ferr === 'marcador' ? E.marcador.cor : E.ferr === 'texto' ? E.texto.cor : E.caneta.cor;
  const bol = $('#b-cor .bolinha');
  bol.style.background = c;
  bol.classList.toggle('clara', c.toLowerCase() === '#ffffff');
}

function previa(tipo, cor, tam, larg = 220, alt = 46) {
  const cv = el('canvas', { width: larg * 2, height: alt * 2, class: 'previa' });
  cv.style.width = larg + 'px'; cv.style.height = alt + 'px';
  const g = cv.getContext('2d');
  g.scale(2, 2);
  const pts = [];
  for (let i = 0; i <= 40; i++) {
    const u = i / 40;
    pts.push(14 + u * (larg - 28), alt / 2 + Math.sin(u * Math.PI * 2) * alt * 0.22, 0.25 + 0.75 * Math.sin(u * Math.PI), i * 12);
  }
  desenharTraco(g, criarTraco(tipo, cor, tam, pts));
  return cv;
}

function gradeCores(lista, atual, escolher) {
  const g = el('div', { class: 'cores' });
  for (const c of [...lista, ...app.recentes.filter(x => !lista.includes(x)).slice(0, 6)]) {
    g.append(el('button', { class: 'cor' + (c.toLowerCase() === atual.toLowerCase() ? ' sel' : '') + (c.toLowerCase() === '#ffffff' ? ' clara' : ''), style: { background: c }, onclick: () => escolher(c) }));
  }
  g.append(el('button', { class: 'cor mais', title: 'Outra cor', html: IC.paleta, onclick: () => seletorCor(atual, c => { app.recentes.unshift(c); app.recentes = [...new Set(app.recentes)].slice(0, 6); escolher(c); }) }));
  return g;
}

function abrirAjuste(ferr, ancora) {
  let c;
  const corpo = el('div', { class: 'ajuste' });
  const redesenhar = () => { corpo.innerHTML = ''; montar(); atualizarFerramentas(); };
  const montar = () => {
    if (ferr === 'caneta') {
      const tipos = el('div', { class: 'tipos' });
      for (const [k, v] of Object.entries(CANETAS)) {
        if (k === 'marcador') continue;
        tipos.append(el('button', { class: 'tipo' + (E.caneta.tipo === k ? ' sel' : ''), onclick: () => { E.caneta.tipo = k; redesenhar(); } },
          previa(k, E.caneta.cor === '#ffffff' ? '#1b1b1f' : E.caneta.cor, 1.1, 64, 34), el('small', {}, v.nome)));
      }
      corpo.append(tipos, previa(E.caneta.tipo, E.caneta.cor === '#ffffff' ? '#888' : E.caneta.cor, E.caneta.tam, 300, 54));
      corpo.append(deslizador('Espessura', 0.3, 6, 0.1, E.caneta.tam, v => { E.caneta.tam = v; corpo.querySelector('.previa:last-of-type')?.replaceWith(previa(E.caneta.tipo, E.caneta.cor, v, 300, 54)); }));
      corpo.append(gradeCores(CORES, E.caneta.cor, cor => { E.caneta.cor = cor; redesenhar(); }));
    } else if (ferr === 'marcador') {
      corpo.append(previa('marcador', E.marcador.cor, E.marcador.tam, 300, 54));
      corpo.append(deslizador('Espessura', 0.4, 3, 0.1, E.marcador.tam, v => { E.marcador.tam = v; corpo.querySelector('.previa')?.replaceWith(previa('marcador', E.marcador.cor, v, 300, 54)); }));
      corpo.append(gradeCores(CORES_MARCADOR, E.marcador.cor, cor => { E.marcador.cor = cor; redesenhar(); }));
    } else if (ferr === 'borracha') {
      const modos = el('div', { class: 'segmentos' },
        el('button', { class: E.borracha.modo === 'traco' ? 'sel' : '', onclick: () => { E.borracha.modo = 'traco'; redesenhar(); } }, 'Apagar traço inteiro'),
        el('button', { class: E.borracha.modo === 'area' ? 'sel' : '', onclick: () => { E.borracha.modo = 'area'; redesenhar(); } }, 'Apagar só onde passar'));
      corpo.append(modos, deslizador('Tamanho', 0.5, 8, 0.5, E.borracha.tam, v => E.borracha.tam = v));
      corpo.append(el('button', { class: 'bt perigo largo', onclick: async () => { c.fechar(); if (await confirmar('Limpar página?', 'Apaga tudo o que está nesta página.', 'Limpar', true)) limparPagina(); } }, 'Limpar esta página'));
      corpo.append(el('p', { class: 'dica' }, 'Dica: segure o botão da S Pen para apagar sem trocar de ferramenta.'));
    } else if (ferr === 'texto') {
      corpo.append(deslizador('Tamanho da letra', 16, 72, 1, E.texto.tam, v => E.texto.tam = v));
      corpo.append(gradeCores(CORES, E.texto.cor, cor => { E.texto.cor = cor; redesenhar(); }));
    }
  };
  montar();
  c = balao(ancora, corpo, atualizarFerramentas);
}

function deslizador(rotulo, min, max, passo, valor, mudar) {
  const v = el('span', { class: 'valor' }, String(valor));
  const inp = el('input', { type: 'range', min, max, step: passo, value: valor });
  inp.oninput = () => { v.textContent = inp.value; mudar(parseFloat(inp.value)); };
  return el('label', { class: 'deslizador' }, el('span', {}, rotulo), inp, v);
}

function seletorCor(inicial, escolher) {
  let [h, s, v] = hexHsv(inicial);
  let c;
  const quad = el('canvas', { width: 240, height: 160, class: 'sv' });
  const matiz = el('canvas', { width: 240, height: 18, class: 'mz' });
  const amostra = el('div', { class: 'amostra' });
  const hex = el('input', { type: 'text', value: inicial, maxlength: 7 });
  const pintar = () => {
    const g = quad.getContext('2d');
    g.fillStyle = `hsl(${h},100%,50%)`; g.fillRect(0, 0, 240, 160);
    let gr = g.createLinearGradient(0, 0, 240, 0); gr.addColorStop(0, '#fff'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 240, 160);
    gr = g.createLinearGradient(0, 0, 0, 160); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, '#000'); g.fillStyle = gr; g.fillRect(0, 0, 240, 160);
    g.strokeStyle = v > 0.5 ? '#000' : '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(s * 240, (1 - v) * 160, 7, 0, 7); g.stroke();
    const m = matiz.getContext('2d');
    const gm = m.createLinearGradient(0, 0, 240, 0);
    for (let i = 0; i <= 6; i++) gm.addColorStop(i / 6, `hsl(${i * 60},100%,50%)`);
    m.fillStyle = gm; m.fillRect(0, 0, 240, 18);
    m.fillStyle = '#fff'; m.fillRect(h / 360 * 240 - 2, 0, 4, 18);
    const cor = hsvHex(h, s, v);
    amostra.style.background = cor; hex.value = cor;
  };
  const arrastar = (cv, f) => {
    const mv = e => { const r = cv.getBoundingClientRect(); f(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))); pintar(); };
    cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); mv(e); cv.onpointermove = mv; });
    cv.addEventListener('pointerup', () => cv.onpointermove = null);
  };
  arrastar(quad, (x, y) => { s = x; v = 1 - y; });
  arrastar(matiz, x => { h = x * 360; });
  hex.onchange = () => { if (/^#[0-9a-f]{6}$/i.test(hex.value)) { [h, s, v] = hexHsv(hex.value); pintar(); } };
  const corpo = el('div', { class: 'dialogo seletor' }, el('h3', {}, 'Escolher cor'), quad, matiz, el('div', { class: 'linha' }, amostra, hex),
    el('div', { class: 'botoes' }, el('button', { class: 'bt', onclick: () => c.fechar() }, 'Cancelar'),
      el('button', { class: 'bt pri', onclick: () => { c.fechar(); escolher(hsvHex(h, s, v)); } }, 'Usar cor')));
  c = folha(null, corpo);
  pintar();
}
function hexHsv(hx) {
  const n = parseInt(hx.slice(1), 16), r = (n >> 16 & 255) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, mx ? d / mx : 0, mx];
}
function hsvHex(h, s, v) {
  const f = n => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return '#' + [f(5), f(3), f(1)].map(x => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

function limparPagina() {
  const k = Ed.paginaAtual(), p = Ed.pagina(k);
  if (!p.tracos.length && !p.textos.length) return;
  E.desfazer.push({ tipo: 'del', pid: p.id, tracos: p.tracos.map((t, i) => ({ t, i })), textos: p.textos.map((x, i) => ({ x, i })) });
  E.refazer = [];
  p.tracos = []; p.textos = [];
  Ed.mudou(k); Ed.redesenhar(); atualizarHistorico();
}

// ---------------------------------------------------------------- barra da seleção
function mostrarBarraSelecao(sel) {
  const b = $('#barra-sel');
  if (!sel) { b.hidden = true; return; }
  b.hidden = false;
  b.innerHTML = '';
  b.append(
    el('button', { title: 'Cor', html: IC.paleta, onclick: e => { const c = balao(e.currentTarget, gradeCores(CORES, '#000000', cor => { c.fechar(); Ed.corSelecao(cor); })); } }),
    el('button', { title: 'Duplicar', html: IC.copiar, onclick: () => Ed.duplicarSelecao() }),
    el('button', { title: 'Converter em texto', html: IC.converter, onclick: converterSelecao }),
    el('button', { title: 'Excluir', class: 'perigo', html: IC.lixo, onclick: () => Ed.excluirSelecao() }));
  posicionarBarraSelecao();
}
function posicionarBarraSelecao() {
  const r = Ed.retanguloSelecaoTela(), b = $('#barra-sel');
  if (!r) return;
  const w = b.offsetWidth || 200, A = $('#area').getBoundingClientRect();
  let x = (r.x0 + r.x1) / 2 - w / 2, y = r.y0 - 58;
  if (y < 8) y = r.y1 + 12;
  b.style.left = Math.max(8, Math.min(A.width - w - 8, x)) + 'px';
  b.style.top = Math.max(8, Math.min(A.height - 56, y)) + 'px';
}
async function converterSelecao() {
  const tr = Ed.tracosSelecionados();
  if (!tr.length) return;
  try {
    const cands = await R.reconhecerTracos(tr);
    if (!cands.length) { aviso('Não consegui ler essa escrita'); return; }
    let c;
    const lista = el('div', { class: 'menu' });
    for (const t of cands) lista.append(el('button', { class: 'menu-item', onclick: () => { c.fechar(); Ed.substituirPorTexto(t); } }, t));
    c = folha('Converter em texto', el('div', {}, el('p', { class: 'dica' }, 'Escolha o que você escreveu:'), lista));
  } catch (e) { aviso(e.message, 'erro', 3200); }
}

// ---------------------------------------------------------------- cadernos
function abrirCadernos() {
  Ed.salvarTudo();
  let g;
  const lista = el('div', { class: 'capas' });
  const montar = () => {
    lista.innerHTML = '';
    lista.append(el('button', { class: 'capa nova', onclick: novoCaderno }, el('span', { html: IC.novo }), el('b', {}, 'Novo caderno')));
    for (const c of S.carregarIndice().cadernos) {
      const capa = el('div', { class: 'capa' + (E.cad?.meta.id === c.id ? ' atual' : ''), style: { '--cor': c.capa } },
        el('div', { class: 'espiral' }),
        el('div', { class: 'etiqueta' }, el('b', {}, c.titulo), el('small', {}, `${c.npag || 1} pág. · ${quando(c.mod)}`)));
      capa.onclick = () => { g.fechar(); abrirCaderno(c.id); };
      const mais = el('button', { class: 'capa-mais', html: IC.mais, onclick: e => { e.stopPropagation(); opcoesCaderno(c, e.currentTarget, montar, g); } });
      capa.append(mais);
      lista.append(capa);
    }
  };
  montar();
  g = gaveta(el('div', { class: 'cadernos' }, el('h2', {}, 'Meus cadernos'), lista,
    el('div', { class: 'rodape-gaveta' },
      el('button', { class: 'bt-link', onclick: () => { g.fechar(); abrirConfig(); } }, el('span', { html: IC.config }), 'Configurações'),
      el('button', { class: 'bt-link', onclick: () => { g.fechar(); sobre(); } }, el('span', { html: IC.info }), 'Sobre'))));
}

function quando(t) {
  if (!t) return '';
  const d = new Date(t), hoje = new Date();
  if (d.toDateString() === hoje.toDateString()) return 'hoje ' + d.toTimeString().slice(0, 5);
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

async function novoCaderno() {
  const n = await perguntar('Nome do novo caderno', 'Caderno ' + (S.carregarIndice().cadernos.length + 1));
  if (!n) return;
  fecharTopo();
  const id = S.criarCaderno(n, S.CAPAS[S.carregarIndice().cadernos.length % S.CAPAS.length]);
  abrirCaderno(id);
  aviso('Caderno criado');
}

function opcoesCaderno(c, ancora, remontar, gav) {
  menu(ancora, [
    { texto: 'Renomear', icone: IC.editar, acao: async () => {
      const n = await perguntar('Nome do caderno', c.titulo); if (!n) return;
      const m = S.lerMeta(c.id); m.titulo = n; S.salvarMeta(m, true); c.titulo = n; S.salvarIndice(true);
      if (E.cad?.meta.id === c.id) { E.cad.meta.titulo = n; $('#t-nome').textContent = n; }
      remontar();
    } },
    { texto: 'Cor da capa', icone: IC.paleta, acao: () => {
      let f;
      const g = el('div', { class: 'cores' });
      for (const cor of S.CAPAS) g.append(el('button', { class: 'cor', style: { background: cor }, onclick: () => { c.capa = cor; S.salvarIndice(true); f.fechar(); remontar(); if (E.cad?.meta.id === c.id) document.documentElement.style.setProperty('--capa', cor); } }));
      f = folha('Cor da capa', g);
    } },
    '-',
    { texto: 'Excluir caderno', icone: IC.lixo, perigo: true, acao: async () => {
      if (!await confirmar('Excluir "' + c.titulo + '"?', 'Todas as páginas serão apagadas. Isso não pode ser desfeito.', 'Excluir', true)) return;
      const atual = E.cad?.meta.id === c.id;
      S.apagarCaderno(c.id); R.esquecerCaderno(c.id);
      if (atual) {
        const idx = S.carregarIndice();
        const prox = idx.cadernos[0]?.id || S.criarCaderno('Meu caderno', S.CAPAS[0]);
        E.cad = null; abrirCaderno(prox);
      }
      remontar();
    } },
  ]);
}

// ---------------------------------------------------------------- busca
function abrirBusca() {
  Ed.salvarTudo();
  const inp = el('input', { type: 'search', placeholder: 'Buscar no que você escreveu…', autocomplete: 'off' });
  const res = el('div', { class: 'resultados' });
  const est = el('div', { class: 'estado-hwr' });
  const pintarEstado = () => {
    const e = R.estadoAtual();
    est.textContent = e === 'pronto' ? (R.pendentes() ? 'Lendo a escrita recente…' : 'A busca encontra o que você escreveu à mão.')
      : e === 'baixando' ? 'Preparando o reconhecimento de escrita (download único, ~20 MB)…'
      : e === 'indisponivel' ? 'Reconhecimento de escrita indisponível aqui; a busca usa só textos digitados.'
      : 'Reconhecimento indisponível agora (sem internet na primeira vez?). Tentarei de novo.';
  };
  pintarEstado();
  let t = 0;
  inp.oninput = () => { clearTimeout(t); t = setTimeout(executar, 180); };
  const executar = () => {
    res.innerHTML = '';
    const q = inp.value.trim();
    if (q.length < 2) return;
    const r = buscar(q);
    if (!r.length) { res.append(el('p', { class: 'vazio' }, 'Nada encontrado.')); return; }
    for (const it of r) {
      const linha = el('button', { class: 'resultado', onclick: () => {
        c.fechar();
        if (E.cad?.meta.id !== it.cad.id) abrirCaderno(it.cad.id);
        setTimeout(() => Ed.irParaPagina(it.k, it.linha.b[1], it.linha.b), 60);
      } },
        el('span', { class: 'mini-capa', style: { background: it.cad.capa } }),
        el('span', { class: 'r-txt' }, el('b', { html: realcar(it.txt, q) }), el('small', {}, `${it.cad.titulo} · página ${it.k + 1}${it.linha.d ? ' · texto' : ''}`)));
      res.append(linha);
    }
  };
  const c = folha('Buscar', el('div', { class: 'busca' }, inp, est, res));
  setTimeout(() => inp.focus(), 120);
}

function realcar(txt, q) {
  const esc = s => s.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const i = norm(txt).indexOf(norm(q));
  if (i < 0) return esc(txt);
  return esc(txt.slice(0, i)) + '<mark>' + esc(txt.slice(i, i + q.length)) + '</mark>' + esc(txt.slice(i + q.length));
}

// ---------------------------------------------------------------- menu
function abrirMenu(ancora) {
  menu(ancora, [
    { texto: 'Papel da página', icone: IC.pagina, acao: escolherPapel },
    { texto: 'Ir para a página…', icone: IC.topo, acao: irParaPagina },
    '-',
    { texto: 'Exportar página (imagem)', icone: IC.imagem, acao: () => exportarPagina(false) },
    { texto: 'Compartilhar página', icone: IC.compartilhar, acao: () => exportarPagina(true) },
    { texto: 'Exportar caderno (PDF)', icone: IC.pdf, acao: exportarPdf },
    '-',
    { texto: 'Excluir esta página', icone: IC.lixo, perigo: true, acao: excluirPagina },
    { texto: 'Configurações', icone: IC.config, acao: abrirConfig },
  ]);
}

function escolherPapel() {
  let c;
  const m = E.cad.meta;
  const corpo = el('div', { class: 'papeis' });
  const montar = () => {
    corpo.innerHTML = '';
    const tipos = el('div', { class: 'grade-papel' });
    for (const [k, v] of Object.entries(PAPEIS)) {
      const cv = el('canvas', { width: 120, height: 170 });
      const g = cv.getContext('2d');
      g.scale(120 / LARG, 170 / ALT);
      desenharPapel(g, k, m.corPapel, null, 0.12);
      tipos.append(el('button', { class: 'op-papel' + (m.papel === k ? ' sel' : ''), onclick: () => { m.papel = k; aplicar(); } }, cv, el('small', {}, v.nome)));
    }
    const cores = el('div', { class: 'cores' });
    for (const [k, v] of Object.entries(CORES_PAPEL)) cores.append(el('button', { class: 'cor' + (m.corPapel === k ? ' sel' : ''), title: v.nome, style: { background: v.fundo }, onclick: () => { m.corPapel = k; aplicar(); } }));
    corpo.append(tipos, el('h4', {}, 'Cor do papel'), cores, el('p', { class: 'dica' }, 'Vale para todas as páginas deste caderno.'));
  };
  const aplicar = () => { S.salvarMeta(m, true); S.cfg().papel = m.papel; S.cfg().corPapel = m.corPapel; S.salvarIndice(); Ed.redesenhar(); montar(); };
  montar();
  c = folha('Papel', corpo);
}

function base64Canvas(cv) { return cv.toDataURL('image/png').split(',')[1]; }

function exportarPagina(compart) {
  const k = Ed.paginaAtual();
  const cv = Ed.renderizarPagina(k, 1654);
  const nome = `${E.cad.meta.titulo.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'caderno'} - pagina ${k + 1}.png`;
  if (compart) Nat.compartilhar(nome, 'image/png', base64Canvas(cv), 'Compartilhar página');
  else Nat.exportar(nome, 'image/png', base64Canvas(cv)).then(() => aviso('Imagem salva')).catch(e => e.message !== 'cancelado' && aviso('Não foi possível salvar', 'erro'));
}

async function exportarPdf() {
  const N = window.Nativo;
  if (!N) { aviso('PDF disponível no aparelho'); return; }
  const ps = E.cad.paginas.map((p, k) => k).filter(k => { const p = Ed.pagina(k); return p.tracos.length || p.textos.length; });
  if (!ps.length) { aviso('O caderno está vazio'); return; }
  aviso(`Gerando PDF com ${ps.length} página(s)…`);
  await new Promise(r => setTimeout(r, 50));
  N.pdfIniciar();
  for (const k of ps) {
    const cv = Ed.renderizarPagina(k, 1240);
    N.pdfPagina(base64Canvas(cv), 420, 594);   // A5 em pontos
    await new Promise(r => setTimeout(r, 0));
  }
  const b64 = N.pdfTerminar();
  if (!b64) { aviso('Falha ao gerar o PDF', 'erro'); return; }
  const nome = `${E.cad.meta.titulo.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'caderno'}.pdf`;
  Nat.exportar(nome, 'application/pdf', b64).then(() => aviso('PDF salvo')).catch(e => e.message !== 'cancelado' && aviso('Não foi possível salvar', 'erro'));
}

async function excluirPagina() {
  const k = Ed.paginaAtual();
  if (E.cad.paginas.length <= 1) { limparPagina(); return; }
  if (!await confirmar(`Excluir a página ${k + 1}?`, 'As outras páginas sobem uma posição.', 'Excluir', true)) return;
  const p = E.cad.paginas[k];
  E.cad.paginas.splice(k, 1);
  E.cad.meta.ordem.splice(k, 1);
  S.apagarPaginaArquivo(E.cad.meta.id, p.id);
  R.removerPaginaIndice(E.cad.meta.id, p.id);
  S.salvarMeta(E.cad.meta, true);
  E.desfazer = []; E.refazer = []; atualizarHistorico();
  Ed.abrir(E.cad.meta);
  Ed.irParaPagina(Math.min(k, E.cad.paginas.length - 1));
}

// ---------------------------------------------------------------- configurações
function atualizarEstadoHwr() { const x = $('#cfg-hwr'); if (x) x.textContent = textoEstado(); }
function textoEstado() {
  const e = R.estadoAtual();
  return { pronto: 'Pronto', baixando: 'Baixando o modelo…', erro: 'Sem conexão para baixar o modelo', indisponivel: 'Indisponível', nada: '—' }[e] || e;
}

function abrirConfig() {
  const c = S.cfg();
  const chave = (rotulo, desc, campo, aoMudar) => {
    const inp = el('input', { type: 'checkbox' });
    inp.checked = !!c[campo];
    inp.onchange = () => { c[campo] = inp.checked; S.salvarIndice(true); aoMudar && aoMudar(); };
    return el('label', { class: 'opcao' }, el('span', {}, el('b', {}, rotulo), el('small', {}, desc)), inp);
  };
  const idioma = el('select', {},
    el('option', { value: 'pt-BR' }, 'Português (Brasil)'), el('option', { value: 'pt-PT' }, 'Português (Portugal)'),
    el('option', { value: 'en-US' }, 'English (US)'), el('option', { value: 'es-ES' }, 'Español'));
  idioma.value = c.idioma;
  idioma.onchange = () => { c.idioma = idioma.value; S.salvarIndice(true); R.preparar(); };
  folha('Configurações', el('div', { class: 'config' },
    chave('Desenhar com o dedo', 'Desligado: só a S Pen escreve e os dedos rolam a página e dão zoom.', 'dedo'),
    chave('Botão da S Pen apaga', 'Segure o botão lateral da caneta para usar a borracha.', 'botaoBorracha'),
    chave('Ler a escrita para a busca', 'Reconhece o que você escreve, no próprio aparelho.', 'reconhecer'),
    el('label', { class: 'opcao' }, el('span', {}, el('b', {}, 'Idioma da escrita'), el('small', { id: 'cfg-hwr' }, textoEstado())), idioma),
    el('div', { class: 'dica' }, 'Gestos: dois dedos tocando = desfazer · três dedos = refazer. O que você escreve fica exatamente como saiu da caneta.')));
}

function sobre() {
  folha('Caderno', el('div', { class: 'sobre' },
    el('p', {}, 'Um caderno de verdade para a S Pen: páginas infinitas, tudo salvo sozinho, e busca no que você escreveu à mão.'),
    el('p', { class: 'dica' }, 'Versão ' + Nat.versao() + ' · reconhecimento de escrita no aparelho com Google ML Kit (Digital Ink).')));
}

iniciar();

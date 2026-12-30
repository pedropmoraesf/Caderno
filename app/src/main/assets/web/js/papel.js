// Papéis (modelos de página) desenhados em coordenadas da página.
export const LARG = 1000, ALT = 1414, VAO = 36;

export const PAPEIS = {
  pautado:      { nome: 'Pautado escolar' },
  quadriculado: { nome: 'Quadriculado' },
  pontilhado:   { nome: 'Pontilhado' },
  liso:         { nome: 'Liso' },
  caligrafia:   { nome: 'Caligrafia' },
  partitura:    { nome: 'Partitura' },
};

export const CORES_PAPEL = {
  branco: { nome: 'Branco', fundo: '#fffdf8', linha: '#a9c8e8', margem: '#e98d8d', ponto: '#b8c4d2', escuro: false },
  creme:  { nome: 'Creme',  fundo: '#fbf1d7', linha: '#b6c7d6', margem: '#df8f7a', ponto: '#c9bfa5', escuro: false },
  amarelo:{ nome: 'Amarelo',fundo: '#fff4b8', linha: '#b9c99f', margem: '#e48a6b', ponto: '#cfc28c', escuro: false },
  verde:  { nome: 'Verde-claro', fundo: '#eef7ea', linha: '#9fc7a6', margem: '#d99a8a', ponto: '#b3cbb3', escuro: false },
  escuro: { nome: 'Escuro', fundo: '#24282f', linha: '#3f5872', margem: '#7a4a4a', ponto: '#4b5563', escuro: true },
};

export const PAUTA = { y0: 150, passo: 46, margem: 118 };
export const GRADE = 38;

// Linhas de base para agrupar a escrita (usado pelo reconhecimento)
export function linhasDeBase(tipo) {
  if (tipo === 'pautado') return { y0: PAUTA.y0, passo: PAUTA.passo };
  if (tipo === 'caligrafia') return { y0: 190, passo: 92 };
  if (tipo === 'quadriculado' || tipo === 'pontilhado') return { y0: GRADE, passo: GRADE * 1.25 };
  return null;
}

// Desenha o papel. ctx em coordenadas da página; vis = [y0, y1] visível (para economizar)
export function desenharPapel(ctx, tipo, corNome, vis, escala) {
  const cor = CORES_PAPEL[corNome] || CORES_PAPEL.branco;
  ctx.fillStyle = cor.fundo;
  ctx.fillRect(0, 0, LARG, ALT);
  const y0 = Math.max(0, vis ? vis[0] : 0), y1 = Math.min(ALT, vis ? vis[1] : ALT);
  const fino = Math.max(0.9, 1.1 / escala);
  if (tipo === 'pautado') {
    ctx.strokeStyle = cor.linha; ctx.lineWidth = fino * 1.15;
    ctx.beginPath();
    for (let y = PAUTA.y0; y < ALT - 40; y += PAUTA.passo) {
      if (y < y0 - 2 || y > y1 + 2) continue;
      ctx.moveTo(0, y); ctx.lineTo(LARG, y);
    }
    ctx.stroke();
    // linha do cabeçalho, um pouco mais forte
    if (y0 < 110) {
      ctx.strokeStyle = cor.linha; ctx.lineWidth = fino * 1.8;
      ctx.beginPath(); ctx.moveTo(0, 104); ctx.lineTo(LARG, 104); ctx.stroke();
      ctx.fillStyle = cor.escuro ? '#5b6574' : '#9aa7b6';
      ctx.font = '22px sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText('Data: ____ /____ /______', LARG - 40, 82);
      ctx.textAlign = 'left';
    }
    // margem dupla vermelha
    ctx.strokeStyle = cor.margem; ctx.lineWidth = fino * 1.3;
    ctx.beginPath();
    ctx.moveTo(PAUTA.margem, y0); ctx.lineTo(PAUTA.margem, y1);
    ctx.moveTo(PAUTA.margem + 6, y0); ctx.lineTo(PAUTA.margem + 6, y1);
    ctx.stroke();
    // furos do fichário
    ctx.fillStyle = cor.escuro ? '#1a1d22' : '#e9e4d8';
    for (const fy of [ALT * 0.18, ALT * 0.5, ALT * 0.82]) {
      if (fy < y0 - 30 || fy > y1 + 30) continue;
      ctx.beginPath(); ctx.arc(46, fy, 13, 0, Math.PI * 2); ctx.fill();
    }
  } else if (tipo === 'quadriculado') {
    ctx.strokeStyle = cor.linha; ctx.lineWidth = fino * 0.8;
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    for (let x = GRADE; x < LARG; x += GRADE) { ctx.moveTo(x, y0); ctx.lineTo(x, y1); }
    const ini = Math.ceil(y0 / GRADE) * GRADE;
    for (let y = ini; y < y1; y += GRADE) { ctx.moveTo(0, y); ctx.lineTo(LARG, y); }
    ctx.stroke();
    ctx.globalAlpha = 1;
  } else if (tipo === 'pontilhado') {
    ctx.fillStyle = cor.ponto;
    const r = Math.max(1.5, 1.6 / escala);
    const ini = Math.ceil(y0 / GRADE) * GRADE;
    for (let y = ini; y < y1; y += GRADE) for (let x = GRADE; x < LARG; x += GRADE) ctx.fillRect(x - r / 2, y - r / 2, r, r);
  } else if (tipo === 'caligrafia') {
    // pauta de caligrafia: linha de cima, linha média (tracejada), linha de base, linha de baixo
    const passo = 92, alt = 24;
    for (let b = 190; b < ALT - 60; b += passo) {
      if (b < y0 - passo || b - 2 * alt > y1 + passo) continue;
      ctx.strokeStyle = cor.linha; ctx.lineWidth = fino;
      ctx.beginPath(); ctx.moveTo(0, b - 2 * alt); ctx.lineTo(LARG, b - 2 * alt); ctx.stroke();
      ctx.lineWidth = fino * 1.6;
      ctx.beginPath(); ctx.moveTo(0, b); ctx.lineTo(LARG, b); ctx.stroke();
      ctx.lineWidth = fino; ctx.setLineDash([8, 7]);
      ctx.beginPath(); ctx.moveTo(0, b - alt); ctx.lineTo(LARG, b - alt); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.5;
      ctx.beginPath(); ctx.moveTo(0, b + alt); ctx.lineTo(LARG, b + alt); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  } else if (tipo === 'partitura') {
    ctx.strokeStyle = cor.escuro ? '#6b7280' : '#7d8794'; ctx.lineWidth = fino;
    ctx.beginPath();
    for (let s = 150; s < ALT - 100; s += 120) {
      if (s + 48 < y0 || s > y1) continue;
      for (let k = 0; k < 5; k++) { ctx.moveTo(60, s + k * 12); ctx.lineTo(LARG - 60, s + k * 12); }
      ctx.moveTo(60, s); ctx.lineTo(60, s + 48);
      ctx.moveTo(LARG - 60, s); ctx.lineTo(LARG - 60, s + 48);
    }
    ctx.stroke();
  }
}

// Busca no texto reconhecido (escrita à mão) e digitado de todos os cadernos.
import * as S from './armazenamento.js';
import { indice } from './reconhecimento.js';

export function normalizar(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function lev(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let melhor = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (cur[j] < melhor) melhor = cur[j];
    }
    if (melhor > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// pontuação: 3 = trecho exato, 2 = todas as palavras com tolerância, 0 = nada
function casar(q, texto) {
  const t = normalizar(texto);
  if (!t) return 0;
  if (t.includes(q)) return 3;
  const qp = q.split(' ').filter(Boolean), tp = t.split(' ');
  if (!qp.length) return 0;
  const ok = qp.every(w => tp.some(x => x.startsWith(w) || (w.length >= 4 && lev(w, x.slice(0, w.length + 1), Math.floor(w.length / 4)) <= Math.floor(w.length / 4))));
  return ok ? 2 : 0;
}

export function buscar(consulta) {
  const q = normalizar(consulta);
  if (q.length < 2) return [];
  const out = [];
  for (const c of S.carregarIndice().cadernos) {
    const idx = indice(c.id);
    const meta = S.lerMeta(c.id);
    if (!meta) continue;
    for (const [pagId, linhas] of Object.entries(idx)) {
      const k = meta.ordem.indexOf(pagId);
      if (k < 0) continue;
      for (const l of linhas) {
        let s = casar(q, l.t);
        let txt = l.t;
        if (!s) for (const a of l.a || []) { if (casar(q, a) === 3) { s = 1; txt = a; break; } }
        if (s) out.push({ cad: c, k, linha: l, txt, s });
      }
    }
  }
  out.sort((a, b) => b.s - a.s || (b.cad.mod || 0) - (a.cad.mod || 0) || a.k - b.k);
  return out.slice(0, 200);
}

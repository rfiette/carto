// Grilles d'altitude et tracé de formes sur une grille (pas = res mètres, origine en haut à gauche).

export class Grille {
  constructor(a, w, h, res) { this.a = a; this.w = w; this.h = h; this.res = res; }
  // Valeur interpolée au point (x, y) en mètres depuis le coin nord-ouest
  val(x, y) {
    const { a, w, h, res } = this;
    let u = x / res - 0.5, v = y / res - 0.5;
    u = u < 0 ? 0 : u > w - 1.001 ? w - 1.001 : u;
    v = v < 0 ? 0 : v > h - 1.001 ? h - 1.001 : v;
    const j = u | 0, i = v | 0, fu = u - j, fv = v - i, k = i * w + j;
    return (a[k] * (1 - fu) + a[k + 1] * fu) * (1 - fv) + (a[k + w] * (1 - fu) + a[k + w + 1] * fu) * fv;
  }
}

// Moyenne glissante répétée (proche d'un flou gaussien), r en cases
export function flou(a, w, h, r, passes = 2) {
  let src = Float32Array.from(a), dst = new Float32Array(a.length);
  for (let p = 0; p < passes; p++) {
    for (const [n, m, pas, saut] of [[h, w, 1, w], [w, h, w, 1]]) {
      for (let i = 0; i < n; i++) {
        const deb = i * saut;
        let s = 0;
        for (let k = -r; k <= r; k++) s += src[deb + Math.min(m - 1, Math.max(0, k)) * pas];
        for (let j = 0; j < m; j++) {
          dst[deb + j * pas] = s / (2 * r + 1);
          s += src[deb + Math.min(m - 1, j + r + 1) * pas] - src[deb + Math.max(0, j - r) * pas];
        }
      }
      [src, dst] = [dst, src];
    }
  }
  return src;
}

// Remplit un polygone à trous (règle pair-impair) ; f(indice de case)
export function remplir(w, h, res, parties, f) {
  let y0 = Infinity, y1 = -Infinity;
  for (const p of parties) for (const q of p) { y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
  const i0 = Math.max(0, Math.ceil(y0 / res - 0.5)), i1 = Math.min(h - 1, Math.floor(y1 / res - 0.5));
  for (let i = i0; i <= i1; i++) {
    const y = (i + 0.5) * res, xs = [];
    for (const p of parties) {
      for (let k = 0, m = p.length - 1; k < p.length; m = k++) {
        const a = p[m], b = p[k];
        if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const j0 = Math.max(0, Math.ceil(xs[k] / res - 0.5)), j1 = Math.min(w - 1, Math.floor(xs[k + 1] / res - 0.5));
      for (let j = j0; j <= j1; j++) f(i * w + j);
    }
  }
}

// Bande de demi-largeur r autour d'une ligne (ou disque autour d'un point)
export function bande(w, h, res, ligne, r, f) {
  const n = Math.max(1, ligne.length - 1);
  for (let k = 0; k < n; k++) {
    const a = ligne[k], b = ligne[Math.min(k + 1, ligne.length - 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const j0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - r) / res)), j1 = Math.min(w - 1, Math.ceil((Math.max(a[0], b[0]) + r) / res));
    const i0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - r) / res)), i1 = Math.min(h - 1, Math.ceil((Math.max(a[1], b[1]) + r) / res));
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const px = (j + 0.5) * res - a[0], py = (i + 0.5) * res - a[1];
        const t = l2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
        const ex = px - t * dx, ey = py - t * dy;
        if (ex * ex + ey * ey <= r * r) f(i * w + j);
      }
    }
  }
}

// Points régulièrement espacés le long d'une ligne
export function reechantillonner(ligne, pas) {
  const res = [ligne[0]];
  let reste = pas;
  for (let k = 1; k < ligne.length; k++) {
    let [x, y] = ligne[k - 1];
    const [bx, by] = ligne[k];
    let d = Math.hypot(bx - x, by - y);
    while (d >= reste && d > 0) {
      x += ((bx - x) * reste) / d; y += ((by - y) * reste) / d;
      res.push([x, y]); d -= reste; reste = pas;
    }
    reste -= d;
  }
  const f = ligne[ligne.length - 1], l = res[res.length - 1];
  if (Math.hypot(f[0] - l[0], f[1] - l[1]) > pas * 0.05) res.push(f);
  return res;
}

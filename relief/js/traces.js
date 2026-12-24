// Traces GPS : lecture GPX, nettoyage, position à chaque seconde, passage aux postes.

// Renvoie [{ nom, pts: [{ x, y, t }] }] ; projeter(lon, lat) → [x, y] en mètres locaux, t en ms
export function lireGpx(texte, nomFichier, projeter) {
  const d = new DOMParser().parseFromString(texte, 'application/xml'), tous = (n, s) => [...n.getElementsByTagNameNS('*', s)];
  if (tous(d, 'parsererror').length || d.documentElement.localName !== 'gpx') throw new Error(`${nomFichier} n'est pas un fichier GPX.`);
  const base = nomFichier.replace(/\.gpx$/i, '').replace(/_/g, ' '), traces = tous(d, 'trk');
  const res = traces.map(k => ({
    nom: traces.length > 1 ? [...k.children].find(c => c.localName === 'name')?.textContent.trim() || base : base,
    pts: tous(k, 'trkpt').map(p => {
      const [x, y] = projeter(+p.getAttribute('lon'), +p.getAttribute('lat'));
      return { x, y, t: Date.parse([...p.children].find(c => c.localName === 'time')?.textContent) };
    }).filter(p => Number.isFinite(p.t) && Number.isFinite(p.x) && Number.isFinite(p.y)),
  })).filter(r => r.pts.length > 9);
  if (!res.length) throw new Error(`${nomFichier} ne contient pas de trace avec des heures de passage.`);
  return res;
}

// Trace ramenée à une position par seconde
export class Trace {
  constructor(pts) {
    pts = [...pts].sort((a, b) => a.t - b.t);
    const l = [pts[0]]; let rejets = 0;
    for (const p of pts.slice(1)) { // écarte les sauts de GPS (plus de 10 m/s), sauf s'ils durent
      const a = l[l.length - 1], dt = (p.t - a.t) / 1000;
      if (dt <= 0) continue;
      if (Math.hypot(p.x - a.x, p.y - a.y) / dt > 10 && rejets < 5) { rejets++; continue; }
      rejets = 0; l.push(p);
    }
    this.debut = l[0].t;
    const n = this.n = Math.min(86400, Math.floor((l[l.length - 1].t - this.debut) / 1000) + 1), X = new Float32Array(n), Y = new Float32Array(n);
    for (let s = 0, i = 0; s < n; s++) {
      const t = this.debut + s * 1000;
      while (i < l.length - 2 && l[i + 1].t <= t) i++;
      const a = l[i], b = l[i + 1] || a, u = b.t > a.t ? Math.min(1, (t - a.t) / (b.t - a.t)) : 0;
      X[s] = a.x + (b.x - a.x) * u; Y[s] = a.y + (b.y - a.y) * u;
    }
    this.X = X.map((v, i) => (X[Math.max(0, i - 1)] + v + X[Math.min(n - 1, i + 1)]) / 3);
    this.Y = Y.map((v, i) => (Y[Math.max(0, i - 1)] + v + Y[Math.min(n - 1, i + 1)]) / 3);
    this.D = new Float32Array(n);
    for (let i = 1; i < n; i++) this.D[i] = this.D[i - 1] + Math.hypot(this.X[i] - this.X[i - 1], this.Y[i] - this.Y[i - 1]);
  }
  lire(A, t) { t = Math.max(0, Math.min(this.n - 1, t)); const i = Math.min(this.n - 2, Math.floor(t)); return this.n < 2 ? A[0] : A[i] + (A[i + 1] - A[i]) * (t - i); }
  position(t) { return [this.lire(this.X, t), this.lire(this.Y, t)]; }
  distance(a, b) { return this.lire(this.D, b) - this.lire(this.D, a); }

  // Seconde de passage à chaque poste (null si non trouvé), dans l'ordre du circuit
  passages(postes, rayon = 35) {
    const OUBLI = 150, visites = postes.map(p => {
      const l = []; let v = null;
      for (let s = 0; s < this.n; s++) {
        const d = Math.hypot(this.X[s] - p.x, this.Y[s] - p.y);
        if (d > rayon) { v = null; continue; }
        if (!v) l.push(v = { d, t: s, fin: s });
        else if (d < v.d) { v.d = d; v.t = v.fin = s; } else if (d <= v.d + 6) v.fin = s;
      }
      return l;
    });
    // Meilleure suite de passages dans l'ordre : proche des postes, avec le moins d'oublis possible
    let bilan = { c: postes.length * OUBLI, v: null };
    visites.forEach((l, i) => l.forEach(v => {
      v.i = i; v.c = i * OUBLI; v.avant = null;
      for (let j = 0; j < i; j++) for (const a of visites[j]) { const c = a.c + (i - j - 1) * OUBLI; if (a.t < v.t && c < v.c) { v.c = c; v.avant = a; } }
      v.c += v.d;
      const c = v.c + (postes.length - 1 - i) * OUBLI;
      if (c < bilan.c) bilan = { c, v };
    }));
    const res = postes.map(() => null);
    for (let v = bilan.v; v; v = v.avant) res[v.i] = v.i === 0 ? v.fin : v.t; // au départ, on compte quand le coureur s'en va
    return res;
  }
}

// Coureurs simulés, pour essayer sans traces : ils suivent les itinéraires calculés, avec allure, hésitations et bruit GPS
export function simuler(legs, nb = 4) {
  let g = 12345; const al = () => (g = (g * 16807) % 2147483647) / 2147483647;
  const GOUT = [[0.8, 0.1], [0.35, 0.55], [0.5, 0.2], [0.2, 0.7]]; // chances de prendre : le plus rapide, les chemins
  return Array.from({ length: nb }, (_, k) => {
    const pts = [], debut = Date.UTC(2026, 0, 1, 9, 2 * k), rythme = 1 + 0.06 * k; let t = 0, bx = 0, by = 0;
    const noter = (x, y) => { bx = bx * 0.93 + (al() - 0.5) * 1.6; by = by * 0.93 + (al() - 0.5) * 1.6; pts.push({ x: x + bx, y: y + by, t: debut + t * 1000 }); t++; };
    for (const { r } of legs.filter(Boolean)) {
      if (!r?.rapide) continue;
      const u = al(), it = (u < GOUT[k % 4][0] ? r.rapide : u < GOUT[k % 4][0] + GOUT[k % 4][1] ? r.chemin : r.autre) || r.rapide, f = rythme * (0.95 + 0.14 * al());
      for (let s = 0, i = 1; s < it.temps * f; s++) {
        while (i < it.horaire.length - 1 && it.horaire[i] < s / f) i++;
        const a = it.pts[i - 1], b = it.pts[i], v = Math.min(1, (s / f - it.horaire[i - 1]) / (it.horaire[i] - it.horaire[i - 1] || 1));
        noter(a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v);
      }
      const [x, y] = it.pts[it.pts.length - 1];
      if (al() < 0.3) { const n = 20 + Math.floor(30 * al()), R = 12 + 8 * al(); for (let s = 0; s < n; s++) noter(x + R * Math.sin((s / n) * 6.28), y + R * (1 - Math.cos((s / n) * 6.28)) * 0.6); }
      for (let s = 0; s < 3; s++) noter(x, y);
    }
    return { nom: `Simulé ${k + 1}`, pts, simule: true };
  });
}

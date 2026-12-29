// Petits graphiques SVG, avec info-bulle au survol (et tableau équivalent dans la fiche).
import { $, esc, nb } from './etat.js';

const L = 340, G = 40, D = 8;
const pas = v => { const p = 10 ** Math.floor(Math.log10(v)); return [1, 2, 2.5, 5, 10].map(x => x * p).find(x => x >= v); };
function echelle(min, max, h, haut = 10, bas = 20) {
  const s = pas((max - min) / 3 || 1), a = Math.floor(min / s) * s, b = Math.ceil(max / s) * s;
  const y = v => h - bas - (v - a) / (b - a) * (h - bas - haut);
  const g = [];
  for (let v = a; v <= b + 1e-9; v += s) g.push(v);
  return { y, a, b, grille: g.map(v => `<line x1="${G}" x2="${L - D}" y1="${y(v)}" y2="${y(v)}" class="gr"/><text x="${G - 5}" y="${y(v) + 3.5}" class="ax" text-anchor="end">${nb(v, s < 1 ? 1 : 0)}</text>`).join('') };
}
const cadre = (h, titre, corps) => `<svg class="gra" viewBox="0 0 ${L} ${h}" role="img" aria-label="${esc(titre)}">${corps}</svg>`;
const zone = (x, w, h, txt) => `<rect class="zone" x="${x}" y="0" width="${w}" height="${h}" data-bulle="${esc(txt)}"/>`;

/** Barres : une série, et la référence (Gardanne) en trait. */
export function barres(titre, noms, vals, { ref, unite = '', d = 0, classe = 's1', h = 130 } = {}) {
  const e = echelle(0, Math.max(...vals, ...(ref || [0])) || 1, h), w = (L - G - D) / vals.length;
  return cadre(h, titre, e.grille + vals.map((v, i) => {
    const x = G + i * w, b = Math.min(24, w - 3), x0 = x + (w - b) / 2, y = e.y(v), r = Math.min(3, e.y(0) - y);
    return `<g class="col"><path class="${classe}" d="M${x0} ${e.y(0)}V${y + r}q0 ${-r} ${r} ${-r}h${b - 2 * r}q${r} 0 ${r} ${r}V${e.y(0)}z"/>`
      + (ref ? `<line class="ref" x1="${x0 - 1}" x2="${x0 + b + 1}" y1="${e.y(ref[i])}" y2="${e.y(ref[i])}"/>` : '')
      + `<text class="ax" x="${x + w / 2}" y="${h - 6}" text-anchor="middle">${esc(noms[i])}</text>`
      + zone(x, w, h, `${noms[i]} : ${nb(v, d)} ${unite}${ref ? ` (Gardanne ${nb(ref[i], d)})` : ''}`) + '</g>';
  }).join(''));
}

/** Bande des températures : minimales et maximales moyennes. */
export function temperatures(noms, tn, tx, ref) {
  const h = 160, e = echelle(Math.min(...tn, 0), Math.max(...tx, ...ref.tx), h), w = (L - G - D) / 12, x = i => G + (i + .5) * w;
  const ligne = (v, cl) => `<polyline class="${cl}" points="${v.map((t, i) => `${x(i)},${e.y(t)}`).join(' ')}"/>`;
  return cadre(h, 'Températures moyennes par mois', e.grille
    + `<polygon class="bande" points="${tx.map((t, i) => `${x(i)},${e.y(t)}`).join(' ')} ${tn.map((t, i) => `${x(i)},${e.y(t)}`).reverse().join(' ')}"/>`
    + ligne(ref.tx, 'ref') + ligne(ref.tn, 'ref') + ligne(tx, 'l2') + ligne(tn, 'l1')
    + noms.map((m, i) => `<g class="col"><text class="ax" x="${x(i)}" y="${h - 6}" text-anchor="middle">${m[0].toUpperCase()}</text><circle class="p2" cx="${x(i)}" cy="${e.y(tx[i])}" r="4"/><circle class="p1" cx="${x(i)}" cy="${e.y(tn[i])}" r="4"/>`
      + zone(x(i) - w / 2, w, h, `${m} : ${nb(tn[i], 1)} à ${nb(tx[i], 1)} °C (Gardanne ${nb(ref.tn[i], 1)} à ${nb(ref.tx[i], 1)})`) + '</g>').join(''));
}

export function evolution(an) {
  if (an.length < 2) return '';
  const h = 120, v = an.map(a => a[1]), e = echelle(Math.min(...v) * .92, Math.max(...v) * 1.04, h), w = (L - G - D) / an.length, x = i => G + (i + .5) * w;
  return cadre(h, 'Prix médian au m² des maisons par année', e.grille
    + `<polyline class="l2" points="${an.map((a, i) => `${x(i)},${e.y(a[1])}`).join(' ')}"/>`
    + an.map((a, i) => `<g class="col"><circle class="p2 fixe" cx="${x(i)}" cy="${e.y(a[1])}" r="4"/><text class="ax" x="${x(i)}" y="${h - 6}" text-anchor="middle">${a[0]}</text>`
      + zone(x(i) - w / 2, w, h, `${a[0]} : ${nb(a[1])} €/m², ${a[2]} vente${a[2] > 1 ? 's' : ''}`) + '</g>').join(''));
}

/** Horizon vu du terrain et course du soleil. */
export function horizon(hor, courses) {
  const h = 170, x = az => G + (az - 50) / 260 * (L - G - D), y = v => h - 20 - v / 72 * (h - 32);
  const pts = hor.map(([a, v]) => `${x(a).toFixed(1)},${y(Math.max(0, v)).toFixed(1)}`).join(' ');
  const axe = [[90, 'Est'], [180, 'Sud'], [270, 'Ouest']].map(([a, t]) => `<line class="gr" x1="${x(a)}" x2="${x(a)}" y1="8" y2="${y(0)}"/><text class="ax" x="${x(a)}" y="${h - 6}" text-anchor="middle">${t}</text>`).join('');
  return cadre(h, 'Montagnes et course du soleil', axe
    + courses.map(c => { const p = c.pts.filter(([a, v]) => v >= 0 && a >= 50 && a <= 310); const m = p[p.length >> 1];
      return `<polyline class="course" points="${p.map(([a, v]) => `${x(a).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}"/><text class="ax fort" x="${x(m[0]) + 4}" y="${y(m[1]) - 5}">${c.nom}</text>`; }).join('')
    + `<polygon class="relief" points="${x(hor[0][0])},${y(0)} ${pts} ${x(hor.at(-1)[0])},${y(0)}"/>`);
}

document.addEventListener('pointermove', e => {
  const t = e.target.closest?.('[data-bulle]'), b = $('#bulle');
  if (!t) { b.hidden = true; return; }
  b.textContent = t.dataset.bulle; b.hidden = false;
  const r = b.getBoundingClientRect();
  b.style.left = Math.max(6, Math.min(innerWidth - r.width - 6, e.clientX - r.width / 2)) + 'px';
  b.style.top = Math.max(6, e.clientY - r.height - 14) + 'px';
});

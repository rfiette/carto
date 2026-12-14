// Exports : GeoJSON, image PNG géoréférencée (+ fichier .pgw), impression / PDF.

import { SYMBOLE } from './symboles.js?v=1';
import { Vue } from './rendu.js?v=1';

export function versGeoJSON(carte) {
  const crs = carte.meta.crs.replace('EPSG:', '');
  const ferme = r => [...r, r[0]];
  return {
    type: 'FeatureCollection',
    crs: { type: 'name', properties: { name: `urn:ogc:def:crs:EPSG::${crs}` } },
    features: carte.liste.map(o => ({
      type: 'Feature',
      properties: { symbole: o.sym, nom: SYMBOLE[o.sym]?.nom || '', ...(o.texte ? { texte: o.texte } : {}), ...(o.rot ? { rotation: +(o.rot * 180 / Math.PI).toFixed(1) } : {}) },
      geometry: o.type === 'point' || o.type === 'texte' ? { type: 'Point', coordinates: o.pts[0] }
        : o.type === 'surface' ? { type: 'Polygon', coordinates: [ferme(o.pts), ...(o.trous || []).map(ferme)] }
        : { type: 'LineString', coordinates: o.ferme ? ferme(o.pts) : o.pts },
    })),
  };
}

/**
 * Rendu de la carte sur un canvas à l'échelle d'impression.
 * zone : [x0, y0, x1, y1] (m) ; dpi : résolution. Renvoie {canvas, k (px/m), zone}.
 */
export function rendreImage(rendu, zone, dpi = 300, fonds = false) {
  const carte = rendu.carte;
  const k = dpi / 25.4 * 1000 / carte.meta.echelle; // px par m
  let w = Math.round((zone[2] - zone[0]) * k), h = Math.round((zone[3] - zone[1]) * k);
  const max = 16000;
  if (w > max || h > max || w * h > 180e6) throw new Error(`Image trop grande (${w} × ${h} px) : baissez la résolution ou réduisez la zone.`);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
  const vue = new Vue();
  vue.w = w; vue.h = h; vue.k = k; vue.cx = (zone[0] + zone[2]) / 2; vue.cy = (zone[1] + zone[3]) / 2;
  if (fonds) for (const f of rendu.fonds) if (f.visible && f.type === 'image') { ctx.save(); ctx.globalAlpha = f.opacite; const d = rendu.dpr; rendu.dpr = 1; f.dessiner(ctx, vue, rendu); rendu.dpr = d; ctx.restore(); }
  const sel = rendu.selection; rendu.selection = new Set();
  rendu.dessinerObjets(ctx, vue, 1);
  rendu.selection = sel;
  return { canvas: c, k, zone };
}

/** Fichier de calage (world file) d'une image : taille du pixel et centre du pixel haut-gauche. */
export function worldFile(zone, k) {
  const p = 1 / k;
  return [p, 0, 0, -p, zone[0] + p / 2, zone[3] - p / 2].map(v => v.toFixed(6)).join('\n') + '\n';
}

/** Ouvre une fenêtre d'impression : l'image à la taille exacte du papier (impression ou PDF). */
export function imprimer(canvas, zone, echelle, titre) {
  const lmm = (zone[2] - zone[0]) / echelle * 1000, hmm = (zone[3] - zone[1]) / echelle * 1000;
  const url = canvas.toDataURL('image/png');
  const f = window.open('', '_blank');
  if (!f) throw new Error('Fenêtre bloquée par le navigateur : autorisez les fenêtres surgissantes.');
  f.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${titre.replace(/</g, '&lt;')}</title>
<style>@page{size:${Math.ceil(lmm + 10)}mm ${Math.ceil(hmm + 10)}mm;margin:5mm}body{margin:0}img{width:${lmm.toFixed(2)}mm;height:${hmm.toFixed(2)}mm;display:block}</style>
</head><body><img src="${url}" onload="setTimeout(()=>print(),300)"></body></html>`);
  f.document.close();
}

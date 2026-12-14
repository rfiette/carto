// Couches de fond : services WMS (IGN), images géoréférencées, résultats de traitements.

const WMS_IGN = 'https://data.geopf.fr/wms-r/wms';

export const CATALOGUE_WMS = [
  { id: 'ortho', nom: 'Orthophoto IGN', couche: 'HR.ORTHOIMAGERY.ORTHOPHOTOS', format: 'image/jpeg' },
  { id: 'plan', nom: 'Plan IGN', couche: 'GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', format: 'image/png' },
  { id: 'ombrage', nom: 'Ombrage LiDAR HD (MNT)', couche: 'IGNF_LIDAR-HD_MNT_ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW', format: 'image/png' },
  { id: 'ombrage-mns', nom: 'Ombrage LiDAR HD (sursol)', couche: 'IGNF_LIDAR-HD_MNS_ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW', format: 'image/png' },
  { id: 'mnh', nom: 'Hauteur de végétation LiDAR HD (ombrage)', couche: 'IGNF_LIDAR-HD_MNH_ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW', format: 'image/png' },
  { id: 'cadastre', nom: 'Cadastre', couche: 'CADASTRALPARCELS.PARCELLAIRE_EXPRESS', format: 'image/png' },
  { id: 'ortho-ancienne', nom: 'Photos aériennes 1950-1965', couche: 'ORTHOIMAGERY.ORTHOPHOTOS.1950-1965', format: 'image/png' },
  { id: 'irc', nom: 'Orthophoto infrarouge 2024', couche: 'ORTHOIMAGERY.ORTHOPHOTOS.IRC-EXPRESS.2024', format: 'image/jpeg' },
];

let compteur = 0;
const nouvelId = () => 'f' + Date.now().toString(36) + (compteur++);

class Fond {
  constructor(o = {}) {
    this.id = o.id || nouvelId();
    this.nom = o.nom || 'Fond';
    this.visible = o.visible ?? true;
    this.opacite = o.opacite ?? 1;
    this.dessus = o.dessus ?? false;
    this.surChange = () => {};
  }
  config() { return { id: this.id, nom: this.nom, visible: this.visible, opacite: this.opacite, dessus: this.dessus }; }
}

/** Fond WMS : une image demandée pour la vue courante (en EPSG de la carte). */
export class FondWMS extends Fond {
  constructor(o) {
    super(o);
    this.type = 'wms';
    this.url = o.url || WMS_IGN;
    this.couche = o.couche; this.format = o.format || 'image/png'; this.style = o.style || '';
    this.crs = o.crs || 'EPSG:2154';
    this.img = null; this.boiteImg = null; this.enCours = null; this.minuterie = 0; this.erreur = '';
  }
  config() { return { ...super.config(), type: 'wms', url: this.url, couche: this.couche, format: this.format, style: this.style }; }
  urlPour(b, w, h) {
    const p = new URLSearchParams({
      SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap', LAYERS: this.couche, STYLES: this.style,
      CRS: this.crs, BBOX: b.map(v => v.toFixed(2)).join(','), WIDTH: w, HEIGHT: h, FORMAT: this.format, TRANSPARENT: 'TRUE',
    });
    return this.url + '?' + p;
  }
  dessiner(ctx, vue, rendu) {
    this.crs = rendu.carte.meta.crs;
    const b = vue.boite();
    if (this.img && this.boiteImg) dessinerImage(ctx, vue, rendu, this.img, this.boiteImg, true);
    const cle = b.map(v => Math.round(v)).join(',') + this.crs;
    if (cle !== this.cle) {
      this.cle = cle;
      clearTimeout(this.minuterie);
      this.minuterie = setTimeout(() => this.charger(b, vue, rendu), 250);
    }
  }
  charger(b, vue, rendu) {
    const dpr = Math.min(2, rendu.dpr);
    const w = Math.min(4096, Math.round(vue.w * dpr)), h = Math.min(4096, Math.round(vue.h * dpr));
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const jeton = this.enCours = {};
    img.onload = () => { if (this.enCours !== jeton) return; this.img = img; this.boiteImg = b; this.erreur = ''; this.surChange(); };
    img.onerror = () => { if (this.enCours === jeton) { this.erreur = 'Service indisponible'; this.surChange(); } };
    img.src = this.urlPour(b, w, h);
  }
}

/** Image géoréférencée (fichier, ou résultat de traitement LiDAR). */
export class FondImage extends Fond {
  constructor(o) {
    super(o);
    this.type = 'image';
    this.boiteImg = o.boite;        // [x0, y0, x1, y1] en m
    this.img = o.image;             // canvas, ImageBitmap ou <img>
    this.lisse = o.lisse ?? true;
    this.source = o.source || '';   // 'lidar:ombrage', 'fichier'… (pour l'interface)
  }
  config() { return { ...super.config(), type: 'image', boite: this.boiteImg, lisse: this.lisse, source: this.source }; }
  dessiner(ctx, vue, rendu) { if (this.img) dessinerImage(ctx, vue, rendu, this.img, this.boiteImg, this.lisse); }
}

function dessinerImage(ctx, vue, rendu, img, [x0, y0, x1, y1], lisse) {
  const [ax, ay] = vue.versEcran(x0, y1), [bx, by] = vue.versEcran(x1, y0);
  if (bx < 0 || by < 0 || ax > vue.w || ay > vue.h) return;
  rendu.tf(ctx, 1, 0, 0, 1, 0, 0);
  ctx.imageSmoothingEnabled = lisse;
  ctx.drawImage(img, ax, ay, bx - ax, by - ay);
  ctx.imageSmoothingEnabled = true;
}

/** Canvas à partir de pixels RGBA. */
export function canvasDepuisRGBA(rgba, w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer || rgba), w, h), 0, 0);
  return c;
}

export function fondDepuisConfig(c) {
  if (c.type === 'wms') return new FondWMS(c);
  return null; // les images sont restaurées depuis le stockage local
}

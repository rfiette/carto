// Vue 3D : terrain, arbres, rochers, falaises, circuit et itinéraires.
import * as T from '../vendor/three.js';
import { CL } from './isom.js';
import { Grille, flou, reechantillonner } from './geometrie.js';
import { dessinerCarte, dessinerSol } from './carte2d.js';

const TUILE = 250, LOIN = 750;
const attendre = () => new Promise(r => setTimeout(r));
const pas = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const hasard = graine => () => { graine = (graine + 0x6d2b79f5) | 0; let t = Math.imul(graine ^ (graine >>> 15), 1 | graine); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

export class Vue3D {
  constructor(boite) {
    this.boite = boite;
    this.leger = matchMedia('(pointer: coarse)').matches || innerWidth < 820; // téléphone, tablette
    this.rendu = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.rendu.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    boite.appendChild(this.rendu.domElement);
    this.scene = new T.Scene();
    this.scene.background = new T.Color('#cfdde6');
    this.scene.fog = new T.Fog('#cfdde6', 2500, 9000);
    this.camera = new T.PerspectiveCamera(45, 1, 2, 20000);
    this.ctl = new T.MapControls(this.camera, this.rendu.domElement);
    Object.assign(this.ctl, { enableDamping: true, dampingFactor: 0.12, zoomToCursor: true, maxPolarAngle: 1.5, minDistance: 25, maxDistance: 7000, screenSpacePanning: false });
    this.ctl.addEventListener('change', () => this.invalider());
    this.ciel = new T.HemisphereLight('#eaf2ff', '#7a7458', 1.9);
    this.scene.add(this.ciel);
    const soleil = new T.DirectionalLight('#fff2dc', 2.4);
    soleil.position.set(-1, 1.5, -1); // nord-ouest, comme l'ombrage des cartes
    this.scene.add(soleil);
    this.monde = new T.Group(); this.surcouche = new T.Group();
    this.scene.add(this.monde, this.surcouche);
    new ResizeObserver(() => this.taille()).observe(boite);
    this.taille(); this.edition = false; this.pointage();
    const boucle = () => { requestAnimationFrame(boucle); this.image(); };
    boucle();
  }
  taille() {
    const w = Math.max(1, this.boite.clientWidth), h = Math.max(1, this.boite.clientHeight);
    this.rendu.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.invalider();
  }
  invalider() { this.sale = true; }
  image() {
    const t = performance.now(), dt = Math.min(0.25, (t - (this.tAvant || t)) / 1000); this.tAvant = t;
    if (this.vol) this.avancerVol();
    if (this.m) this.surImage?.(dt); // relecture des coureurs
    if (!this.pilotee) this.ctl.update();
    if (!this.sale || !this.m) return;
    this.sale = false;
    const c = this.camera.position, sol = this.sol(c.x + this.L / 2, c.z + this.H / 2);
    if (!this.pilotee && c.y < sol + 6) c.y = sol + 6; // jamais sous terre
    for (const t of this.tuiles) {
      const d = Math.hypot(c.x - t.x, c.y - t.y, c.z - t.z), pres = d < LOIN;
      t.pres.visible = this.arbresVisibles && pres; t.loin.visible = this.arbresVisibles && !pres;
    }
    this.rendu.render(this.scene, this.camera);
    if (this.dessus3D) { // coureurs : par-dessus les arbres, pour ne jamais les perdre de vue
      this.rendu.autoClear = false; this.rendu.clearDepth(); this.rendu.render(this.dessus3D, this.camera); this.rendu.autoClear = true;
    }
  }

  // Altitude affichée (mètres au-dessus du point bas) au point local (x, y)
  sol(x, y) { return this.maille.val(x + this.pasMaille / 2, y + this.pasMaille / 2); }
  pos(x, y, dz = 0) { return new T.Vector3(x - this.L / 2, this.sol(x, y) + dz, y - this.H / 2); }

  async charger(m, dire) {
    this.m = null;
    this.monde.traverse(o => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } });
    this.monde.clear(); this.surcouche.clear(); this.tuiles = [];
    const { L, H, mnt } = m;
    this.L = L; this.H = H; this.arbresVisibles = true;

    dire('Relief…'); await attendre();
    const p = this.pasMaille = Math.max(this.leger ? 5 : 3, Math.sqrt((L * H) / (this.leger ? 2.5e5 : 6e5)));
    const w = Math.floor(L / p) + 1, h = Math.floor(H / p) + 1, z = new Float32Array(w * h);
    let bas = Infinity;
    for (let i = 0, k = 0; i < h; i++) for (let j = 0; j < w; j++, k++) { z[k] = mnt.val(j * p, i * p); bas = Math.min(bas, z[k]); }
    for (let k = 0; k < z.length; k++) z[k] -= bas;
    this.maille = new Grille(z, w, h, p); this.bas = bas;
    const geo = this.geoTerrain(z, w, h, p);

    dire('Dessin de la carte…'); await attendre();
    const max = Math.min(this.rendu.capabilities.maxTextureSize, this.leger ? 4096 : 7168);
    this.textures = {};
    const ombre = this.ombrage(mnt);
    const carte = dessinerCarte(m.objets, L, H, Math.min(4, max / Math.max(L, H)), m.echelle, mnt);
    this.finirCarte(carte, m, ombre);
    this.textures.carte = this.texture(carte);
    dire('Couleurs du sol…'); await attendre();
    this.textures.naturel = this.texture(this.solNaturel(m, ombre));
    if (m.photo) { const k = toile(m.photo.width, m.photo.height); k.getContext('2d').drawImage(m.photo, 0, 0); this.textures.photo = this.texture(k); }
    this.matiere = new T.MeshBasicMaterial({ map: this.textures.naturel });
    this.monde.add(new T.Mesh(geo, this.matiere), this.socle(z, w, h, p));

    dire('Arbres…'); await attendre();
    this.arbres(m);
    dire('Rochers et falaises…'); await attendre();
    this.rochers = new T.Group(); this.monde.add(this.rochers);
    this.reliefs(m);
    this.m = m; this.vueEnsemble(false); this.invalider();
  }

  geoTerrain(z, w, h, p) {
    const pos = new Float32Array(w * h * 3), uv = new Float32Array(w * h * 2), idx = new Uint32Array((w - 1) * (h - 1) * 6);
    for (let i = 0, k = 0; i < h; i++) for (let j = 0; j < w; j++, k++) {
      pos[3 * k] = j * p - this.L / 2; pos[3 * k + 1] = z[k]; pos[3 * k + 2] = i * p - this.H / 2;
      uv[2 * k] = (j * p) / this.L; uv[2 * k + 1] = 1 - (i * p) / this.H;
    }
    for (let i = 0, n = 0; i < h - 1; i++) for (let j = 0; j < w - 1; j++) { const k = i * w + j; idx.set([k, k + w, k + 1, k + 1, k + w, k + w + 1], n); n += 6; }
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('uv', new T.BufferAttribute(uv, 2)); g.setIndex(new T.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    return g;
  }
  // Tranche du terrain, comme une maquette posée sur une table
  socle(z, w, h, p) {
    const v = [], X = j => j * p - this.L / 2, Y = i => i * p - this.H / 2, e = 28;
    const mur = (x0, z0, y0, x1, z1, y1) => v.push(x0, y0, z0, x0, y0 - e, z0, x1, y1, z1, x1, y1, z1, x0, y0 - e, z0, x1, y1 - e, z1);
    for (let j = 0; j < w - 1; j++) { mur(X(j), Y(0), z[j], X(j + 1), Y(0), z[j + 1]); const k = (h - 1) * w + j; mur(X(j), Y(h - 1), z[k], X(j + 1), Y(h - 1), z[k + 1]); }
    for (let i = 0; i < h - 1; i++) { const a = i * w, b = a + w - 1; mur(X(0), Y(i), z[a], X(0), Y(i + 1), z[a + w]); mur(X(w - 1), Y(i), z[b], X(w - 1), Y(i + 1), z[b + w]); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3));
    return new T.Mesh(g, new T.MeshBasicMaterial({ color: '#8d7f68', side: T.DoubleSide }));
  }
  texture(k) {
    const t = new T.CanvasTexture(k);
    t.colorSpace = T.SRGBColorSpace; t.anisotropy = this.rendu.capabilities.getMaxAnisotropy(); t.minFilter = T.LinearMipmapLinearFilter;
    return t;
  }

  // Ombrage calculé sur le relief fin, multiplié dans les textures
  ombrage(mnt) {
    const { w, h, res } = mnt, a = flou(mnt.a, w, h, 1, 1), k = toile(w, h), c = k.getContext('2d'), im = c.createImageData(w, h);
    const s = [-0.5, -0.5, 0.707]; // soleil au nord-ouest, 45° de haut
    for (let i = 0, n = 0; i < h; i++) for (let j = 0; j < w; j++, n++) {
      const gx = (a[n + (j < w - 1 ? 1 : 0)] - a[n - (j ? 1 : 0)]) / (2 * res), gy = (a[n + (i < h - 1 ? w : 0)] - a[n - (i ? w : 0)]) / (2 * res);
      const l = Math.max(0, (-gx * s[0] - gy * s[1] + s[2]) / Math.sqrt(1 + gx * gx + gy * gy));
      const v = 255 * Math.min(1, 0.42 + 0.72 * l);
      im.data[4 * n] = im.data[4 * n + 1] = im.data[4 * n + 2] = v; im.data[4 * n + 3] = 255;
    }
    c.putImageData(im, 0, 0);
    return k;
  }
  finirCarte(k, m, ombre) {
    const c = k.getContext('2d'), z = m.zone, v = toile(z.w, z.h), cv = v.getContext('2d'), im = cv.createImageData(z.w, z.h);
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
    c.globalCompositeOperation = 'multiply'; c.globalAlpha = 0.55; c.drawImage(ombre, 0, 0, k.width, k.height);
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    // Hors carte : la photo, délavée
    for (let n = 0; n < z.a.length; n++) im.data[4 * n + 3] = z.a[n] ? 0 : 255;
    cv.putImageData(im, 0, 0);
    const h = toile(1400, Math.round((1400 * m.H) / m.L)), ch = h.getContext('2d');
    ch.imageSmoothingQuality = 'high'; ch.drawImage(v, 0, 0, h.width, h.height);
    ch.globalCompositeOperation = 'source-in';
    if (m.photo) ch.drawImage(m.photo, 0, 0, h.width, h.height); else { ch.fillStyle = '#b9b9ae'; ch.fillRect(0, 0, h.width, h.height); }
    ch.globalCompositeOperation = 'source-atop'; ch.fillStyle = 'rgba(214,218,214,.62)'; ch.fillRect(0, 0, h.width, h.height);
    c.drawImage(h, 0, 0, k.width, k.height); c.restore();
  }
  // Photo réelle dans les espaces ouverts ; sous les arbres, sol reconstitué d'après la carte
  solNaturel(m, ombre) {
    const w = this.leger ? 2048 : 4096, h = Math.round((w * m.H) / m.L), k = dessinerSol(m.objets, m.L, m.H, w, h), c = k.getContext('2d', { willReadFrequently: true });
    c.setTransform(1, 0, 0, 1, 0, 0);
    const im = c.getImageData(0, 0, w, h), d = im.data, r = m.L / w, al = hasard(7);
    let ph = null;
    if (m.photo) { const q = toile(w, h), cq = q.getContext('2d', { willReadFrequently: true }); cq.drawImage(m.photo, 0, 0, w, h); ph = cq.getImageData(0, 0, w, h).data; }
    const gros = new Grille(Float32Array.from({ length: 256 * 256 }, () => al()), 256, 256, 1);
    for (let i = 0, n = 0; i < h; i++) for (let j = 0; j < w; j++, n += 4) {
      const x = (j + 0.5) * r, y = (i + 0.5) * r, ht = m.mnh ? m.mnh.val(x, y) : 0;
      const tache = 0.88 + 0.16 * gros.val((x / 9) % 255, (y / 9) % 255) + 0.1 * al();
      let R = d[n] * tache, V = d[n + 1] * tache, B = d[n + 2] * tache;
      if (ph) {
        const pr = ph[n], pv = ph[n + 1], pb = ph[n + 2], dehors = 1 - pas(0.2, 0.8, m.zone.val(x, y));
        const t = Math.max(dehors, 0.85 * (m.mnh ? 1 - pas(0.5, 2.5, ht) : 0.6) * pas(50, 95, (pr + pv + pb) / 3));
        R += (pr * 1.12 + 6 - R) * t; V += (pv * 1.12 + 6 - V) * t; B += (pb * 1.1 + 2 - B) * t;
      }
      const om = 1 - 0.22 * pas(2, 9, ht);
      d[n] = R * om; d[n + 1] = V * om; d[n + 2] = B * om;
    }
    c.putImageData(im, 0, 0);
    c.globalCompositeOperation = 'multiply'; c.globalAlpha = 0.9; c.drawImage(ombre, 0, 0, w, h);
    return k;
  }

  // Un arbre par cime détectée dans la hauteur de végétation LiDAR ; à défaut, semis selon la carte
  listeArbres(m) {
    const l = [], { mnh, zone, grille: g } = m, al = hasard(11);
    if (mnh) {
      const { w, h, res } = mnh, a = flou(mnh.a, w, h, 1, 1), R = Math.max(1, Math.round(2 / res));
      for (let i = R; i < h - R; i++) for (let j = R; j < w - R; j++) {
        const k = i * w + j, v = a[k];
        if (v < 2.5) continue;
        let ok = true;
        for (let y = -R; y <= R && ok; y++) for (let x = -R; x <= R; x++) { const u = a[k + y * w + x]; if (u > v || (u === v && (y < 0 || (!y && x < 0)))) { ok = false; break; } }
        const X = (j + 0.5) * res, Y = (i + 0.5) * res;
        if (ok && zone.val(X, Y) > 0.15) l.push(X, Y, Math.min(45, mnh.a[k]));
      }
    } else {
      const parHa = { [CL.FORET]: 220, [CL.VERT1]: 260, [CL.VERT2]: 200, [CL.SEMI]: 12, [CL.CULTURE]: 0 };
      const p = 5;
      for (let y = p; y < m.H - p; y += p) for (let x = p; x < m.L - p; x += p) {
        const X = x + (al() - 0.5) * p, Y = y + (al() - 0.5) * p, c = g.cls[Math.floor(Y / g.res) * g.w + Math.floor(X / g.res)];
        if (al() < ((parHa[c] || 0) * p * p) / 1e4) l.push(X, Y, 8 + 9 * al());
      }
    }
    return l;
  }
  arbres(m) {
    const l = this.listeArbres(m), n = l.length / 3, g = m.grille, al = hasard(3), garde = Math.min(1, (this.leger ? 22000 : 95000) / n), gros = Math.min(1.5, 1 / Math.sqrt(garde));
    this.nbArbres = m.mnh ? n : 0;
    const coul = this.couleurArbre(m.photo, m), paquets = new Map();
    const ajouter = (sorte, x, y, ht, r, c) => {
      const cle = sorte + Math.floor(x / TUILE) + ':' + Math.floor(y / TUILE);
      let q = paquets.get(cle); if (!q) paquets.set(cle, q = { sorte, l: [] });
      q.l.push([x, y, ht, r, c]);
    };
    for (let k = 0; k < l.length; k += 3) if (al() <= garde) {
      const ht = l[k + 2] * (0.95 + 0.1 * al());
      ajouter('a', l[k], l[k + 1], ht, gros * Math.min(4.2, 1.2 + ht * 0.12) * (0.85 + 0.3 * al()), coul(l[k], l[k + 1], al));
    }
    // Sous-bois : buissons d'autant plus serrés que le vert est foncé
    const serre = { [CL.VERT1]: 0.09, [CL.VERT2]: 0.26, [CL.VERT3]: 0.5 }, p = 3.2, moins = this.leger ? 0.3 : 0.8;
    for (let y = p; y < m.H - p; y += p) for (let x = p; x < m.L - p; x += p) {
      const X = x + (al() - 0.5) * p, Y = y + (al() - 0.5) * p, s = serre[g.cls[Math.min(g.h - 1, Math.floor(Y / g.res)) * g.w + Math.min(g.w - 1, Math.floor(X / g.res))]];
      if (s && al() < s * moins) { const v = 0.8 + 0.4 * al(); ajouter('b', X, Y, 1 + 1.6 * al(), 0.8 + 0.8 * al(), [0.36 * v, 0.44 * v, 0.2 * v]); }
    }
    const formes = { a: [formeArbre(6), formeArbre(0)], b: [formeBuisson(1), formeBuisson(0)] };
    const mat = new T.MeshLambertMaterial({ vertexColors: true }), M = new T.Matrix4(), Q = new T.Quaternion(), S = new T.Vector3(), haut = new T.Vector3(0, 1, 0), C = new T.Color();
    for (const { sorte, l: t } of paquets.values()) {
      const pres = new T.InstancedMesh(formes[sorte][0], mat, t.length), loin = new T.InstancedMesh(formes[sorte][1], mat, t.length);
      let sx = 0, sy = 0, sz = 0;
      t.forEach(([x, y, ht, r, c], i) => {
        const P = this.pos(x, y, -0.3); sx += P.x; sy += P.y; sz += P.z;
        M.compose(P, Q.setFromAxisAngle(haut, al() * 6.28), S.set(r, ht, r)); pres.setMatrixAt(i, M);
        pres.setColorAt(i, C.setRGB(...c, T.SRGBColorSpace));
      });
      loin.instanceMatrix = pres.instanceMatrix; loin.instanceColor = pres.instanceColor;
      pres.computeBoundingSphere(); loin.boundingSphere = pres.boundingSphere;
      this.monde.add(pres, loin);
      this.tuiles.push({ pres, loin, x: sx / t.length, y: sy / t.length, z: sz / t.length });
    }
  }
  // La teinte de chaque arbre vient de la photo aérienne, éclaircie car la photo est prise dans l'ombre des cimes
  couleurArbre(photo, m) {
    const defaut = al => { const v = 0.85 + 0.3 * al(); return [0.3 * v, 0.4 * v, 0.21 * v]; };
    if (!photo) return (x, y, al) => defaut(al);
    const w = Math.round(m.L / 3), h = Math.round(m.H / 3), k = toile(w, h), c = k.getContext('2d', { willReadFrequently: true });
    c.imageSmoothingQuality = 'high'; c.drawImage(photo, 0, 0, w, h);
    const d = c.getImageData(0, 0, w, h).data;
    return (x, y, al) => {
      const n = 4 * (Math.min(h - 1, Math.floor(y / 3)) * w + Math.min(w - 1, Math.floor(x / 3)));
      const [R, V, B] = [d[n], d[n + 1], d[n + 2]], base = defaut(al), lum = (R + V + B) / 3 || 1;
      const vise = 0.24 + 0.16 * Math.min(1, lum / 110) + 0.05 * al(); // garde l'écart clair / foncé
      const q = [R, V, B].map(v => (v / lum) * vise);
      return V >= R * 0.93 ? [0.82 * q[0] + 0.28 * base[0], 0.88 * q[1] + 0.17 * base[1], 0.5 * q[2] + 0.35 * base[2]] : base;
    };
  }

  reliefs(m) {
    const al = hasard(5), blocs = [], roche = [], murs = [], batis = [], toits = [], fils = [], sol = (x, y) => this.sol(x, y);
    const bloc = (x, y, r, hf = 0.8) => blocs.push([x, y, r, hf]);
    const tri = (t, a, b, c) => t.push(...a, ...b, ...c);
    const quad = (t, a, b, c, d) => { tri(t, a, b, c); tri(t, a, c, d); };
    const P = (x, y, z) => [x - this.L / 2, z, y - this.H / 2];

    const paroi = (ligne, hmin, ep) => {
      const l = reechantillonner(ligne, 3);
      if (l.length < 2) return;
      const prof = l.map((p, i) => {
        const a = l[Math.max(0, i - 1)], b = l[Math.min(l.length - 1, i + 1)], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        let nx = -(b[1] - a[1]) / d, ny = (b[0] - a[0]) / d;
        const z1 = sol(p[0] + nx * 4, p[1] + ny * 4), z2 = sol(p[0] - nx * 4, p[1] - ny * 4);
        return { p, nx, ny, d: z1 - z2, haut: Math.max(z1, z2), bas: Math.min(z1, z2) };
      });
      const sens = prof.reduce((s, q) => s + q.d, 0) > 0 ? -1 : 1; // la normale pointe vers le bas de la falaise
      const j = v => (al() - 0.5) * v;
      const c = prof.map(({ p, nx, ny, haut, bas }) => {
        nx *= sens; ny *= sens;
        const zb = bas - 1, zh = Math.max(haut + 0.4, bas + hmin) + j(0.8), at = (d, z) => P(p[0] + nx * d, p[1] + ny * d, z), dx = j(0.7);
        return [at(-ep, haut - 1), at(-ep, zh - 0.3), at(ep * 0.35 + dx, zh), at(ep * 0.8 + j(0.9), (zh + zb) / 2 + j(1)), at(ep + dx, zb)];
      });
      for (let i = 1; i < c.length; i++) for (let k = 1; k < 5; k++) quad(roche, c[i - 1][k - 1], c[i][k - 1], c[i][k], c[i - 1][k]);
      for (const e of [c[0], c[c.length - 1]]) for (let k = 1; k < 4; k++) tri(roche, e[0], e[k], e[k + 1]);
    };
    const prisme = (o, ht, plat, cotes, dessus) => {
      const an = o.parties.map(p => { const r = p.length > 200 || plat ? p.slice() : reechantillonner(p, 3); const a = r[0], b = r[r.length - 1]; if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.2) r.pop(); return r; }).filter(r => r.length > 2);
      if (!an.length) return;
      const zmax = Math.max(...an[0].map(p => sol(...p))) + ht, zt = p => (plat ? zmax : sol(...p) + ht);
      const tops = an.map(r => r.map(p => P(...p, zt(p) + (plat ? 0 : (al() - 0.5) * ht * 0.4))));
      an.forEach((r, a) => r.forEach((p, i) => { const k = (i + 1) % r.length; quad(cotes, P(...p, sol(...p) - 1.5), P(...r[k], sol(...r[k]) - 1.5), tops[a][k], tops[a][i]); }));
      const v = an.map(r => r.map(p => new T.Vector2(...p))), tous = tops.flat();
      for (const f of T.ShapeUtils.triangulateShape(v[0], v.slice(1))) tri(dessus, ...f.map(i => tous[i]));
    };
    const mur = (ligne, ht, ep) => {
      const l = reechantillonner(ligne, 4);
      for (let i = 1; i < l.length; i++) {
        const [a, b] = [l[i - 1], l[i]], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = (-(b[1] - a[1]) / d) * ep / 2, ny = ((b[0] - a[0]) / d) * ep / 2;
        const f = (p, s, z) => P(p[0] + nx * s, p[1] + ny * s, sol(...p) + z);
        quad(murs, f(a, 1, -0.5), f(b, 1, -0.5), f(b, 1, ht), f(a, 1, ht)); quad(murs, f(a, -1, -0.5), f(b, -1, -0.5), f(b, -1, ht), f(a, -1, ht)); quad(murs, f(a, 1, ht), f(b, 1, ht), f(b, -1, ht), f(a, -1, ht));
      }
    };
    const poteaux = [];
    const semer = (o, parHa, r0, r1) => { // cailloux dans une surface rocheuse
      const xs = o.parties[0].map(p => p[0]), ys = o.parties[0].map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const n = Math.min(1500, ((x1 - x0) * (y1 - y0) * parHa) / 1e4);
      for (let i = 0; i < n; i++) { const x = x0 + al() * (x1 - x0), y = y0 + al() * (y1 - y0); if (dansPolygone(o.parties, x, y)) bloc(x, y, r0 + al() * (r1 - r0)); }
    };

    for (const o of m.objets) {
      const [x, y] = o.parties[0][0], c = o.code;
      if (o.type === 2) {
        if (c === 201) for (const p of o.parties) paroi(p, 3.5, 1.8);
        if (c === 202 || c === 203) for (const p of o.parties) paroi(p, c === 202 ? 2 : 1, 1.2);
        if (c === 513 || c === 515) for (const p of o.parties) mur(p, 1.3, 0.8);
        if (c === 514) for (const p of o.parties) mur(p, 0.7, 1);
        if (c === 516 || c === 518) for (const p of o.parties) for (const q of reechantillonner(p, 5)) poteaux.push([...q, 1.4, 0.09]);
        if (c === 510 || c === 511) for (const p of o.parties) {
          const q = reechantillonner(p, 90), ht = c === 510 ? 11 : 24;
          for (const s of q) poteaux.push([...s, ht, c === 510 ? 0.18 : 0.6]);
          for (let i = 1; i < q.length; i++) for (const cote of [-1, 0, 1]) for (let u = 0; u < 6; u++) for (const t of [u / 6, (u + 1) / 6]) {
            const a = q[i - 1], b = q[i], X = a[0] + (b[0] - a[0]) * t, Y = a[1] + (b[1] - a[1]) * t;
            fils.push(...P(X + cote * 0.7, Y, sol(...a) * (1 - t) + sol(...b) * t + ht - 3.5 * 4 * t * (1 - t) * 0.4));
          }
        }
      } else if (o.type === 3) {
        if (c === 201) prisme(o, 2, false, roche, roche);
        if (c === 206) prisme(o, 3.5, false, roche, roche);
        if (c === 521) prisme(o, 4.5, true, batis, toits);
        if (c === 208) semer(o, 250, 0.8, 1.8); if (c === 210 || c === 211) semer(o, 250, 0.3, 0.7); if (c === 212) semer(o, 500, 0.4, 0.9);
      } else {
        const a = (o.angle * Math.PI) / 180, dx = Math.sin(a) * 4.5, dy = Math.cos(a) * 4.5;
        if (c === 202) paroi([[x - dx, y - dy], [x + dx, y + dy]], 2, 1.2);
        if (c === 201) bloc(x, y, 3, 1.8);
        if (c === 204) bloc(x, y, 1.3 + al() * 0.5); if (c === 205) bloc(x, y, 2.6, 1); if (c === 206) bloc(x, y, 3.4, 1);
        if (c === 207) for (let i = 0; i < 4; i++) bloc(x + (al() - 0.5) * 7, y + (al() - 0.5) * 7, 1.1 + al());
        if (c === 208 || c === 209) for (let i = 0; i < 5; i++) bloc(x + (al() - 0.5) * 12, y + (al() - 0.5) * 12, 0.7 + al() * 0.8);
        if (c === 210) for (let i = 0; i < 4; i++) bloc(x + (al() - 0.5) * 8, y + (al() - 0.5) * 8, 0.35 + al() * 0.35);
        if (c === 526) bloc(x, y, 0.9, 1.7);
        if (c === 524 || c === 525) poteaux.push([x, y, c === 524 ? 28 : 6, c === 524 ? 1 : 0.3]);
      }
    }
    const solide = (v, couleur, varie) => {
      if (!v.length) return;
      const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(v, 3)); g.computeVertexNormals();
      const col = new Float32Array(v.length), C = new T.Color(couleur);
      for (let k = 0; k < v.length; k += 9) { const f = 1 + (al() - 0.5) * varie; for (let i = 0; i < 9; i += 3) col.set([C.r * f, C.g * f, C.b * f], k + i); }
      g.setAttribute('color', new T.BufferAttribute(col, 3));
      this.rochers.add(new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })));
    };
    solide(roche, '#b5afa2', 0.3); solide(murs, '#a59d8c', 0.25); solide(batis, '#d8ccb4', 0.05); solide(toits, '#8b7b70', 0.05);
    const M = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(), S = new T.Vector3(), C = new T.Color();
    if (blocs.length) {
      const i = new T.InstancedMesh(formeBloc(), new T.MeshLambertMaterial({ flatShading: true }), blocs.length);
      blocs.forEach(([x, y, r, hf], k) => {
        i.setMatrixAt(k, M.compose(this.pos(x, y, r * hf * 0.35), Q.setFromEuler(E.set((al() - 0.5) * 0.4, al() * 6.28, (al() - 0.5) * 0.4)), S.set(r, r * hf, r * (0.8 + 0.3 * al()))));
        i.setColorAt(k, C.set('#bab4a8').multiplyScalar(0.8 + 0.3 * al()));
      });
      this.rochers.add(i);
    }
    if (poteaux.length) {
      const g = new T.CylinderGeometry(0.6, 1, 1, 6).translate(0, 0.5, 0), i = new T.InstancedMesh(g, new T.MeshLambertMaterial({ color: '#7d746a' }), poteaux.length);
      poteaux.forEach(([x, y, ht, r], k) => i.setMatrixAt(k, M.compose(this.pos(x, y, -0.3), Q.identity(), S.set(r, ht, r))));
      this.rochers.add(i);
    }
    if (fils.length) { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(fils, 3)); this.rochers.add(new T.LineSegments(g, new T.LineBasicMaterial({ color: '#444', transparent: true, opacity: 0.6 }))); }
  }

  habiller(nom) { if (this.textures[nom]) { this.matiere.map = this.textures[nom]; this.invalider(); } }
  montrerArbres(v) { this.arbresVisibles = v; this.invalider(); }
  montrerRochers(v) { this.rochers.visible = v; this.invalider(); }

  // --- circuit et itinéraires ---
  trait(pts, couleur, largeur, dz, ordre, options = {}) {
    const xyz = [];
    for (const p of reechantillonner(pts, 4)) { const v = this.pos(...p, dz); xyz.push(v.x, v.y, v.z); }
    if (xyz.length < 6) return;
    // Deux passes : estompé là où un arbre ou une bosse le cache, plein ailleurs
    for (const devant of [false, true]) {
      const g = new T.LineGeometry(); g.setPositions(xyz);
      const mat = new T.LineMaterial({ color: couleur, linewidth: largeur, transparent: true, opacity: devant ? 1 : 0.45, depthTest: devant, depthWrite: false, fog: false, ...options });
      const l = new T.Line2(g, mat);
      if (options.dashed) l.computeLineDistances();
      l.renderOrder = ordre + (devant ? 1 : 0); this.surcouche.add(l);
    }
  }
  etiquette(texte, x, y, fond, encre) {
    const k = toile(128, 160), c = k.getContext('2d');
    c.fillStyle = c.strokeStyle = fond;
    c.beginPath(); c.moveTo(64, 158); c.lineTo(46, 104); c.lineTo(82, 104); c.fill();
    c.beginPath(); c.arc(64, 58, 54, 0, 7); c.fill(); c.lineWidth = 6; c.strokeStyle = '#fff'; c.stroke();
    c.fillStyle = encre; c.font = '700 60px Inter, system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(texte, 64, 62);
    const s = new T.Sprite(new T.SpriteMaterial({ map: this.texture(k), sizeAttenuation: false, depthTest: false, transparent: true, fog: false }));
    s.center.set(0.5, 0); s.scale.set(0.036, 0.045, 1); s.position.copy(this.pos(x, y, 3)); s.renderOrder = 60;
    this.surcouche.add(s);
  }
  // postes : [{x, y, nom}] ; itis : [{pts, couleur}] du dernier au premier plan
  dessiner(postes, actif, itis) {
    this.surcouche.traverse(o => { o.geometry?.dispose(); if (o.material) { o.material.map?.dispose(); o.material.dispose(); } });
    this.surcouche.clear(); this.curseur = null; this.postes = postes;
    const V = '#a626b0', cercle = (p, r) => { const l = []; for (let i = 0; i <= 40; i++) l.push([p.x + r * Math.cos(i * 0.15708), p.y + r * Math.sin(i * 0.15708)]); return l; };
    postes.forEach((p, i) => {
      if (i) {
        const a = postes[i - 1], d = Math.hypot(p.x - a.x, p.y - a.y), u = Math.min(0.45, 26 / d);
        this.trait([[a.x + (p.x - a.x) * u, a.y + (p.y - a.y) * u], [p.x - (p.x - a.x) * u, p.y - (p.y - a.y) * u]], V, actif === i ? 3 : 2, 2, 10);
      }
      if (i === 0) this.trait([0, 1, 2, 0].map(k => [p.x + 26 * Math.sin(k * 2.0944), p.y - 26 * Math.cos(k * 2.0944)]), V, 3.5, 2, 10);
      else this.trait(cercle(p, 24), V, 3.5, 2, 10);
      if (i && i === postes.length - 1) this.trait(cercle(p, 17), V, 3, 2, 10);
      this.etiquette(p.nom, p.x, p.y, V, '#fff');
    });
    itis.forEach(({ pts, couleur }, i) => { this.trait(pts, '#ffffff', 8, 2.2, 20 + i * 4); this.trait(pts, couleur, 5, 2.4, 22 + i * 4); });
    this.circuitDiscret(!!this.discret); this.invalider();
  }
  // À hauteur d'homme, seuls les numéros des postes restent affichés
  circuitDiscret(v) { this.discret = v; for (const o of this.surcouche.children) if (!o.isSprite) o.visible = !v; }
  montrerPoint(x, y, couleur) {
    if (!this.curseur) {
      const k = toile(64, 64), c = k.getContext('2d'); c.fillStyle = '#fff'; c.beginPath(); c.arc(32, 32, 30, 0, 7); c.fill(); c.fillStyle = couleur; c.beginPath(); c.arc(32, 32, 21, 0, 7); c.fill();
      this.curseur = new T.Sprite(new T.SpriteMaterial({ map: this.texture(k), sizeAttenuation: false, depthTest: false, transparent: true, fog: false }));
      this.curseur.scale.set(0.02, 0.02, 1); this.curseur.renderOrder = 70; this.surcouche.add(this.curseur);
    }
    this.curseur.visible = x != null;
    if (x != null) this.curseur.position.copy(this.pos(x, y, 3));
    this.invalider();
  }

  // --- caméra ---
  aller(pos, cible, anime = true) {
    if (!anime || matchMedia('(prefers-reduced-motion: reduce)').matches) { this.vol = null; this.camera.position.copy(pos); this.ctl.target.copy(cible); this.ctl.update(); return this.invalider(); }
    this.vol = { t0: performance.now(), p0: this.camera.position.clone(), c0: this.ctl.target.clone(), pos, cible };
  }
  avancerVol() {
    const v = this.vol, t = Math.min(1, (performance.now() - v.t0) / 900), e = pas(0, 1, t);
    this.camera.position.lerpVectors(v.p0, v.pos, e); this.ctl.target.lerpVectors(v.c0, v.cible, e);
    if (t >= 1) this.vol = null;
    this.invalider();
  }
  recul(largeur, hauteur) { const f = Math.tan((this.camera.fov * Math.PI) / 360); return Math.max(hauteur / (2 * f), largeur / (2 * f * this.camera.aspect)); }
  vueEnsemble(anime = true) {
    const c = this.pos(this.L / 2, this.H / 2), d = this.recul(this.L * 0.9, this.H * 0.75) * 0.82;
    this.aller(new T.Vector3(c.x, c.y + d * 0.68, c.z + d * 0.75), c, anime);
  }
  dessus(a, b) {
    const m = a ? this.pos((a.x + b.x) / 2, (a.y + b.y) / 2) : this.pos(this.L / 2, this.H / 2);
    const d = a ? this.recul(Math.abs(a.x - b.x) * 1.4 + 250, Math.abs(a.y - b.y) * 1.4 + 250) : this.recul(this.L, this.H) * 1.02;
    this.aller(new T.Vector3(m.x, m.y + d, m.z + 1), m);
  }
  // Derrière le poste de départ, en regardant vers l'arrivée
  cadrer(a, b) {
    const A = this.pos(a.x, a.y), B = this.pos(b.x, b.y), l = Math.hypot(B.x - A.x, B.z - A.z) || 1, m = A.clone().lerp(B, 0.45);
    const d = Math.max(300, l * (this.camera.aspect < 1 ? 1.5 : 0.95));
    this.aller(new T.Vector3(m.x - ((B.x - A.x) / l) * d * 0.85, Math.max(A.y, B.y, m.y) + d * 0.75, m.z - ((B.z - A.z) / l) * d * 0.85), m);
  }

  // --- souris et doigt : point du terrain visé, pose et déplacement des postes ---
  viser(e) {
    const r = this.rendu.domElement.getBoundingClientRect(), v = new T.Vector3(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2, 0.5).unproject(this.camera);
    const o = this.camera.position, d = v.sub(o).normalize(), sous = t => { const x = o.x + d.x * t + this.L / 2, y = o.z + d.z * t + this.H / 2; return x < 0 || y < 0 || x > this.L || y > this.H ? null : o.y + d.y * t - this.sol(x, y); };
    for (let t = 1, p = 0; t < 12000;) {
      const s = sous(t);
      if (s !== null && s < 0) {
        let a = p, b = t;
        for (let i = 0; i < 20; i++) { const m = (a + b) / 2, q = sous(m); if (q !== null && q < 0) b = m; else a = m; }
        const x = o.x + d.x * b + this.L / 2, y = o.z + d.z * b + this.H / 2;
        return x > 0 && y > 0 && x < this.L && y < this.H ? { x, y } : null;
      }
      p = t; t += s === null ? 15 : Math.max(1.5, s * 0.3);
    }
    return null;
  }
  pointage() {
    const el = this.rendu.domElement;
    let pris = -1, bas = null;
    const proche = e => {
      if (!this.postes) return -1;
      const r = el.getBoundingClientRect(); let best = -1, bd = 26;
      this.postes.forEach((p, i) => {
        const v = this.pos(p.x, p.y, 2).project(this.camera); if (v.z > 1) return;
        const X = r.left + ((v.x + 1) / 2) * r.width, Y = r.top + ((1 - v.y) / 2) * r.height, haut = r.height * 0.05;
        const d = Math.hypot(e.clientX - X, Math.max(0, Y - haut - e.clientY, e.clientY - Y));
        if (d < bd) { bd = d; best = i; }
      });
      return best;
    };
    el.addEventListener('pointerdown', e => {
      this.vol = null; if (!this.m || e.button > 0 || !e.isPrimary) { bas = null; return; }
      bas = [e.clientX, e.clientY]; pris = this.edition ? proche(e) : -1;
      if (pris >= 0) { this.ctl.enabled = false; el.setPointerCapture(e.pointerId); }
    }, true);
    el.addEventListener('pointermove', e => { if (pris >= 0 && bas && Math.hypot(e.clientX - bas[0], e.clientY - bas[1]) > 4) { const p = this.viser(e); if (p) this.surDeplacer?.(pris, p, false); } });
    el.addEventListener('pointerup', e => {
      const clic = bas && Math.hypot(e.clientX - bas[0], e.clientY - bas[1]) <= 6, i = pris, p = bas && this.m ? this.viser(e) : null;
      pris = -1; bas = null; this.ctl.enabled = true;
      if (!p) return;
      if (i >= 0) { if (!clic) this.surDeplacer?.(i, p, true); } else if (clic && this.edition) this.surPoser?.(p);
    });
    el.addEventListener('pointercancel', () => { pris = -1; bas = null; this.ctl.enabled = true; });
  }
}

function toile(w, h) { const k = document.createElement('canvas'); k.width = w; k.height = h; return k; }
function dansPolygone(parties, x, y) {
  let d = false;
  for (const p of parties) for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < ((p[j][0] - p[i][0]) * (y - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) d = !d;
  return d;
}
// Teinte un volume du bas (sombre) vers le haut (clair)
function teinter(g, f) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) c.set(f(p.getY(i)), 3 * i);
  g.setAttribute('color', new T.BufferAttribute(c, 3)); g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
}
// Arbre de 1 m de haut et 1 m de rayon, mis à l'échelle ensuite
function formeArbre(cotes) {
  const vert = y => { const v = 0.55 + 0.75 * y; return [v, v, v]; };
  if (!cotes) return teinter(new T.ConeGeometry(1, 0.85, 4, 1, true).translate(0, 0.575, 0), vert);
  return T.mergeGeometries([
    teinter(new T.CylinderGeometry(0.05, 0.09, 0.4, 4, 1, true).translate(0, 0.2, 0), () => [1.5, 0.95, 0.8]),
    teinter(new T.ConeGeometry(1, 0.5, cotes, 1).translate(0, 0.47, 0), y => vert(Math.max(0.3, y))),
    teinter(new T.ConeGeometry(0.72, 0.45, cotes, 1).translate(0, 0.775, 0), vert),
  ]);
}
function formeBuisson(detail) { return teinter(new T.IcosahedronGeometry(1, detail ? 1 : 0).scale(1, 0.55, 1).translate(0, 0.35, 0), y => { const v = 0.7 + 0.5 * y; return [v, v, v]; }); }
function formeBloc() {
  const g = new T.IcosahedronGeometry(1, 1), p = g.attributes.position, al = hasard(9), vu = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = [p.getX(i), p.getY(i), p.getZ(i)].map(v => v.toFixed(3)).join();
    if (!vu.has(k)) vu.set(k, 0.78 + 0.35 * al());
    const f = vu.get(k); p.setXYZ(i, p.getX(i) * f, p.getY(i) * f, p.getZ(i) * f);
  }
  g.computeVertexNormals();
  return g;
}

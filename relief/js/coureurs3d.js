// Coureurs dans la vue 3D : personnages animés, traînées, caméra qui suit ou « yeux du coureur ».
import * as T from '../vendor/three.js';

const N = 60; // points d'une traînée courte

export class Coureurs3D {
  constructor(vue) {
    this.vue = vue; this.groupe = new T.Group();
    this.calque = new T.Scene(); this.calque.add(new T.HemisphereLight('#ffffff', '#8a8a80', 2.4), this.groupe); vue.dessus3D = this.calque;
    const soleil = new T.DirectionalLight('#fff2dc', 1.8); soleil.position.set(-1, 1.5, -1); this.calque.add(soleil);
    this.liste = []; this.camera = 'libre'; this.direction = new T.Vector3(0, 0, -1);
  }
  definir(coureurs) { // [{ trace, nom, couleur }]
    for (const c of this.liste) for (const o of [c.corps, c.etiquette, c.queue, c.ligne]) { this.groupe.remove(o); o.traverse(m => { m.geometry?.dispose(); if (m.material) { m.material.map?.dispose(); m.material.dispose(); } }); }
    this.liste = coureurs.map(c => {
      const q = { ...c, corps: personnage(c.couleur), etiquette: this.etiquette(c.nom, c.couleur), queue: this.trait(new Float32Array(N * 3), c.couleur, 5, 40), ligne: null };
      const { X, Y, n } = c.trace, pas = Math.max(1, Math.floor(n / 4000)), v = [];
      for (let s = 0; s < n; s += pas) { const p = this.vue.pos(this.dansX(X[s]), this.dansY(Y[s]), 1.6); v.push(p.x, p.y, p.z); }
      if (v.length < 6) v.push(...v);
      q.pas = pas; q.ligne = this.trait(v, c.couleur, 3, 38);
      this.groupe.add(q.corps, q.etiquette, q.queue, q.ligne);
      return q;
    });
    this.vue.invalider();
  }
  dansX(x) { return Math.max(0, Math.min(this.vue.L, x)); }
  dansY(y) { return Math.max(0, Math.min(this.vue.H, y)); }
  trait(xyz, couleur, largeur, ordre) {
    const g = new T.LineGeometry(); g.setPositions(xyz);
    const l = new T.Line2(g, new T.LineMaterial({ color: couleur, linewidth: largeur, transparent: true, opacity: 0.9, depthTest: false, depthWrite: false, fog: false }));
    l.frustumCulled = false; l.renderOrder = ordre;
    return l;
  }
  etiquette(nom, couleur) {
    const k = document.createElement('canvas'), c = k.getContext('2d'), police = '600 30px Inter, system-ui, sans-serif', court = nom.length > 22 ? nom.slice(0, 21) + '…' : nom;
    c.font = police; k.width = Math.ceil(c.measureText(court).width) + 56; k.height = 46;
    c.fillStyle = 'rgba(19,25,23,.85)'; c.beginPath(); c.roundRect(0, 0, k.width, k.height, 12); c.fill();
    c.fillStyle = couleur; c.beginPath(); c.arc(24, 23, 10, 0, 7); c.fill(); c.lineWidth = 3; c.strokeStyle = '#fff'; c.stroke();
    c.fillStyle = '#fff'; c.font = police; c.textBaseline = 'middle'; c.fillText(court, 42, 24);
    const s = new T.Sprite(new T.SpriteMaterial({ map: this.vue.texture(k), sizeAttenuation: false, depthTest: false, transparent: true, fog: false }));
    s.center.set(0.5, -0.25); s.renderOrder = 65; s.userData.f = k.width / k.height;
    return s;
  }

  // etats : pour chaque coureur { t (seconde de sa trace), visible } ; queue : secondes, ou Infinity pour toute la trace
  placer(etats, queue, choisi, dt) {
    const { vue } = this, cam = vue.camera;
    this.liste.forEach((c, i) => {
      const { trace } = c, t = Math.max(0, Math.min(trace.n - 1, etats[i].t)), [ax, ay] = trace.position(t - 3), [bx, by] = trace.position(t + 5);
      c.avance = Math.hypot(bx - ax, by - ay);
      if (c.avance > 3) c.cap = Math.atan2(bx - ax, by - ay); // à l'arrêt, il garde sa direction
    });
    this.filmer(etats, choisi, dt); // avant les personnages : leur taille dépend de la caméra
    const parPixel = (2 * Math.tan((cam.fov * Math.PI) / 360)) / vue.boite.clientHeight;
    this.liste.forEach((c, i) => {
      const { t, visible } = etats[i], yeux = this.camera === 'yeux' && i === choisi;
      c.corps.visible = visible && !yeux; c.etiquette.visible = visible && !yeux;
      const traces = visible && this.camera !== 'yeux'; // à hauteur d'homme, elles boucheraient la vue
      c.ligne.visible = traces && queue === Infinity; c.queue.visible = traces && queue > 0;
      if (!visible) return;
      const { trace } = c, tt = Math.max(0, Math.min(trace.n - 1, t)), [x, y] = trace.position(tt), P = vue.pos(this.dansX(x), this.dansY(y));
      const d = cam.position.distanceTo(P), taille = Math.max(1, Math.min(10, (d * parPixel * (i === choisi ? 38 : 28)) / 1.75)); // reste visible de loin
      c.corps.position.copy(P); c.corps.scale.setScalar(taille); c.corps.rotation.y = c.cap || 0;
      const vitesse = t === tt ? c.avance / 8 : 0, foulee = Math.min(1, vitesse / 2.5) * 0.9, ph = trace.lire(trace.D, tt) * 2.2 / Math.sqrt(taille);
      c.corps.userData.membres.forEach(([m, sens, amp]) => { m.rotation.x = Math.sin(ph) * foulee * sens * amp; });
      c.etiquette.position.copy(P); c.etiquette.position.y += 1.85 * taille;
      const ht = (i === choisi ? 27 : 22) * parPixel; c.etiquette.scale.set(ht * c.etiquette.userData.f, ht, 1);
      if (c.ligne.visible) c.ligne.geometry.instanceCount = Math.floor(tt / c.pas);
      if (c.queue.visible) {
        const duree = Math.min(tt, queue === Infinity ? c.pas + 1 : queue), a = c.queue.geometry.attributes.instanceStart.data, v = a.array; let av = null;
        for (let k = 0; k < N; k++) {
          const [qx, qy] = trace.position(tt - duree * (1 - k / (N - 1))), q = vue.pos(this.dansX(qx), this.dansY(qy), 1.6);
          if (av) v.set([av.x, av.y, av.z, q.x, q.y, q.z], (k - 1) * 6);
          av = q;
        }
        a.needsUpdate = true; c.queue.material.linewidth = i === choisi ? 7 : 5;
      }
    });
    vue.invalider();
  }
  filmer(etats, choisi, dt) {
    const { vue } = this, c = this.liste[choisi], e = etats[choisi];
    vue.pilotee = false;
    if (this.camera === 'libre' || !c || !e.visible) { this.avant = null; return this.optique(false); }
    const t = Math.max(0, Math.min(c.trace.n - 1, e.t)), [x, y] = c.trace.position(t), P = vue.pos(this.dansX(x), this.dansY(y)), cle = this.camera + choisi;
    const cap = c.cap || 0, dir = new T.Vector3(Math.sin(cap), 0, Math.cos(cap));
    if (this.camera === 'suivre') {
      this.optique(false); vue.vol = null;
      if (this.avant?.cle === cle && P.distanceTo(this.avant.P) < 400) { const d = P.clone().sub(this.avant.P); vue.camera.position.add(d); vue.ctl.target.add(d); }
      else { vue.ctl.target.copy(P); vue.camera.position.copy(P).addScaledVector(dir, -48).add(new T.Vector3(0, 40, 0)); }
    } else {
      this.optique(true); vue.vol = null; vue.pilotee = true;
      if (this.avant?.cle !== cle) this.direction.copy(dir); else this.direction.lerp(dir, 1 - Math.exp(-dt * 3)).normalize();
      if (this.direction.lengthSq() < 0.5) this.direction.copy(dir);
      const loin = P.clone().addScaledVector(this.direction, 22), sol = vue.sol(this.dansX(loin.x + vue.L / 2), this.dansY(loin.z + vue.H / 2)) + 1.6;
      const pente = (this.pente = this.avant?.cle === cle ? this.pente + (sol - P.y - 1.9 - this.pente) * (1 - Math.exp(-dt * 3)) : sol - P.y - 1.9);
      vue.camera.position.set(P.x, P.y + 1.9, P.z);
      vue.ctl.target.set(loin.x, P.y + 1.9 + pente * 0.8, loin.z); vue.camera.lookAt(vue.ctl.target);
    }
    this.avant = { cle, P };
  }
  optique(yeux) { // à hauteur d'homme, les arbres cachent vraiment les autres coureurs ; grand angle et plan proche court pour la vue à hauteur d'homme
    const c = this.vue.camera, fov = yeux ? 68 : 45;
    if (c.fov === fov) return;
    c.fov = fov; c.near = 2; this.vue.ciel.intensity = yeux ? 3.4 : 1.9; this.vue.circuitDiscret(yeux); (yeux ? this.vue.scene : this.calque).add(this.groupe); c.updateProjectionMatrix(); this.vue.ctl.enabled = !yeux;
    if (!yeux) { const d = c.position.clone().sub(this.vue.ctl.target).setY(0).normalize(); c.position.copy(this.vue.ctl.target).addScaledVector(d, 90); c.position.y += 70; }
  }
}

// Personnage d'environ 1,75 m, tourné vers +z
function personnage(couleur) {
  const g = new T.Group(), maillot = new T.MeshLambertMaterial({ color: couleur }), peau = new T.MeshLambertMaterial({ color: '#d9a583' }), sombre = new T.MeshLambertMaterial({ color: '#23282b' }), membres = [];
  const piece = (geo, mat, x, y, z, parent = g) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
  piece(new T.CylinderGeometry(0.2, 0.15, 0.58, 8), maillot, 0, 1.18, 0.03).rotation.x = 0.12;
  piece(new T.IcosahedronGeometry(0.125, 1), peau, 0, 1.62, 0.08);
  for (const s of [-1, 1]) {
    const jambe = new T.Group(); jambe.position.set(0.09 * s, 0.9, 0); g.add(jambe); membres.push([jambe, s, 1]);
    piece(new T.CylinderGeometry(0.085, 0.06, 0.5, 6), sombre, 0, -0.22, 0, jambe); piece(new T.CylinderGeometry(0.055, 0.045, 0.42, 6), peau, 0, -0.64, 0, jambe); piece(new T.BoxGeometry(0.09, 0.07, 0.25), sombre, 0, -0.86, 0.05, jambe);
    const bras = new T.Group(); bras.position.set(0.24 * s, 1.42, 0.05); g.add(bras); membres.push([bras, -s, 0.9]);
    piece(new T.CylinderGeometry(0.05, 0.045, 0.3, 6), maillot, 0, -0.14, 0, bras); const av = piece(new T.CylinderGeometry(0.04, 0.035, 0.28, 6), peau, 0, -0.27, 0.12, bras); av.rotation.x = 1.3;
  }
  g.userData.membres = membres;
  return g;
}

// Calcul en arrière-plan, pour que la vue 3D reste fluide.
import { Chercheur } from './itineraires.js';
let ch = null;
self.onmessage = ({ data: m }) => {
  if (m.type === 'grille') ch = new Chercheur(m.grille);
  if (m.type === 'reglages') ch.regler(m.reglages);
  if (m.type === 'interposte') {
    let r;
    try { r = ch.interposte(m.a, m.b); } catch (e) { r = { erreur: 'Calcul impossible : ' + e.message }; }
    self.postMessage({ id: m.id, r });
  }
};

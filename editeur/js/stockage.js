// Sauvegarde locale (IndexedDB) : la carte, les fonds et les grilles LiDAR survivent au rechargement.

const BASE = 'carto-editeur', VERSION = 1;
let ouverture = null;

function base() {
  if (!ouverture) ouverture = new Promise((ok, ko) => {
    const r = indexedDB.open(BASE, VERSION);
    r.onupgradeneeded = () => { const db = r.result; db.createObjectStore('projet'); db.createObjectStore('grilles'); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
  return ouverture;
}

async function op(magasin, mode, f) {
  const db = await base();
  return new Promise((ok, ko) => {
    const tx = db.transaction(magasin, mode);
    const req = f(tx.objectStore(magasin));
    tx.oncomplete = () => ok(req?.result);
    tx.onerror = () => ko(tx.error);
    tx.onabort = () => ko(tx.error);
  });
}

export const lire = (magasin, cle) => op(magasin, 'readonly', s => s.get(cle));
export const ecrire = (magasin, cle, valeur) => op(magasin, 'readwrite', s => s.put(valeur, cle));
export const effacer = (magasin, cle) => op(magasin, 'readwrite', s => s.delete(cle));
export const vider = magasin => op(magasin, 'readwrite', s => s.clear());
export const cles = magasin => op(magasin, 'readonly', s => s.getAllKeys());

/** Télécharge un fichier généré. */
export function telecharger(nom, contenu, type = 'application/octet-stream') {
  const blob = contenu instanceof Blob ? contenu : new Blob([contenu], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = nom;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

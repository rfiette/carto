// Heatmap : coloration des cartes selon le nombre de courses.
// ── HEATMAP ──────────────────────────────────────────────────────────────────
let heatmapActif = false;

function couleurHeatmap(nb, max) {
  if(max === 0) return '#2a3347';
  const t = nb / max; // 0 à 1
  // Dégradé : gris(0) → vert(peu) → orange(moyen) → rouge(beaucoup)
  if(nb === 0) return '#2a3347'; // gris foncé = aucune course
  if(t < 0.33) {
    // vert → jaune
    const r = Math.round(34  + (240-34)  * (t/0.33));
    const g = Math.round(211 + (161-211) * (t/0.33));
    const b = Math.round(160 + (61-160)  * (t/0.33));
    return `rgb(${r},${g},${b})`;
  } else if(t < 0.66) {
    // jaune → orange
    const u = (t-0.33)/0.33;
    const r = Math.round(240);
    const g = Math.round(161 + (96-161) * u);
    const b = Math.round(61  + (60-61)  * u);
    return `rgb(${r},${g},${b})`;
  } else {
    // orange → rouge vif
    const u = (t-0.66)/0.34;
    const r = Math.round(240);
    const g = Math.round(96  * (1-u*0.5));
    const b = Math.round(60  * (1-u*0.3));
    return `rgb(${r},${g},${b})`;
  }
}


// Nombre de courses de la carte la plus utilisée (recalculé quand les courses changent)
function heatmapMax(){
  const v=Object.values(coursesParCarte).map(l=>l.length).filter(n=>n>0);
  return v.length?Math.max(...v):0;
}
// Style heatmap d'une carte (le même partout : coloration globale et désélection)
function styleHeatmap(p,max){
  const nb=(coursesParCarte[p.numero]||coursesParCarte[p.id_ffco]||[]).length;
  const col=couleurHeatmap(nb,max);
  const sans=themeActuel()==='nuit'?'#ffffff':'#4A524C'; // carte sans course : visible sur fond clair comme sombre
  return {
    color:       nb === 0 ? sans : col,
    fillColor:   nb === 0 ? sans : col,
    fillOpacity: nb === 0 ? 0.12 : 0.40,
    weight:      nb === 0 ? 1   : 2,
    opacity:     nb === 0 ? 0.5 : 1.0,
    dashArray:   nb === 0 ? '4 3' : null
  };
}
function appliquerHeatmapLayer(layer){
  if(!layer||!layer.feature) return;
  layer.setStyle(styleHeatmap(layer.feature.properties,heatmapMax()));
}

function toggleHeatmap() {
  heatmapActif = !heatmapActif;
  const btn = document.getElementById('btn-heatmap');
  const legend = document.getElementById('heatmap-legend');

  btn.setAttribute('aria-pressed', String(heatmapActif));
  if(heatmapActif) {
    btn.classList.add('active');
    legend.classList.add('visible');
    appliquerHeatmap();
  } else {
    btn.classList.remove('active');
    legend.classList.remove('visible');
    // Restaurer les styles normaux
    eachCarteLayer(l => l.setStyle(activeL===l ? ss(l.feature) : sb(l.feature)));
  }
}

function appliquerHeatmap() {
  if(!geoLayer || !heatmapActif) return;

  // Compter les courses par carte (clé = numero)
  const comptage = {};
  Object.entries(coursesParCarte).forEach(([id, courses]) => {
    comptage[id] = courses.length;
  });

  const valeurs = Object.values(comptage).filter(v => v > 0);
  const max = valeurs.length ? Math.max(...valeurs) : 0;
  const avecCourses = valeurs.length;
  const sansCourses = cartes.filter(f => !comptage[f.properties.numero] && !comptage[f.properties.id_ffco]).length;

  // Mettre à jour la légende
  document.getElementById('heatmap-max').textContent = max + ' course' + (max>1?'s':'');
  document.getElementById('heatmap-nb').textContent = avecCourses;
  document.getElementById('heatmap-sans').textContent = sansCourses;

  // Le masquage des cartes filtrées est géré par filtrer() ; ici on ne fait que colorer
  eachCarteLayer(l => l.setStyle(styleHeatmap(l.feature.properties, max)));
}

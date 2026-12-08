// Carte Leaflet : fonds, styles, chargement des cartes, polygones, cartes superposées, fiches.
// ── FONDS DE CARTE ──
// CARTO exige désormais une clé API (gratuite : https://carto.com/basemaps/apikey).
// Renseigner CARTO_KEY pour utiliser le fond CARTO ; sinon fond sombre Esri (sans clé).
const CARTO_KEY='';
const LAYERS={
  dark:   CARTO_KEY
    ? L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png?key='+CARTO_KEY,{attribution:'© OSM © CARTO',subdomains:'abcd',maxZoom:19})
    : L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}',{attribution:'© Esri',maxZoom:16}),
  osm:    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap',maxZoom:19}),
  aerial: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{attribution:'© Esri',maxZoom:19}),
};
// Overlay noms de villes (langue locale = français en France) — utilisé sur dark et aerial
const cityLabels = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',{attribution:'© Esri',maxZoom:19,opacity:0.9});
// Libellés du fond sombre Esri (le fond CARTO dark_all les inclut déjà)
const darkLabels = CARTO_KEY ? null : L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}',{maxZoom:16});
let currentBaseLayer=LAYERS.dark;

const map=L.map('map',{zoomControl:false}).setView([46.5,2.5],6);
LAYERS.dark.addTo(map);
if(darkLabels)darkLabels.addTo(map);
L.control.zoom({position:'bottomright'}).addTo(map);

// Déplacer le sélecteur dans le conteneur map Leaflet
map.getContainer().appendChild(document.getElementById('layer-ctrl'));
document.getElementById('layer-ctrl').style.position='absolute';

function setLayer(name,btn){
  map.removeLayer(currentBaseLayer);
  if(map.hasLayer(cityLabels))map.removeLayer(cityLabels);
  if(darkLabels&&map.hasLayer(darkLabels))map.removeLayer(darkLabels);
  currentBaseLayer=LAYERS[name];
  currentBaseLayer.addTo(map);
  currentBaseLayer.bringToBack();
  if(name==='aerial'){cityLabels.addTo(map);}
  if(name==='dark'&&darkLabels){darkLabels.addTo(map);}
  if(geoLayer)geoLayer.bringToFront();
  document.querySelectorAll('.layer-btn').forEach(b=>b.classList.remove('active'));
  btn.classList.add('active');
}

// ── STYLES MAP ──
const sA={color:"#3d8ef0",fillColor:"#3d8ef0",fillOpacity:.12,weight:1.5,opacity:.7,dashArray:null};
const sO={color:"#f0a13d",fillColor:"#f0a13d",fillOpacity:.12,weight:1.5,opacity:.7,dashArray:null};
const sAH={...sA,fillOpacity:.25,weight:2.5,opacity:1};
const sOH={...sO,fillOpacity:.25,weight:2.5,opacity:1};
const sAS={...sA,fillOpacity:.35,weight:3,opacity:1};
const sOS={...sO,fillOpacity:.35,weight:3,opacity:1};
const sb=f=>f.properties.obsolete?sO:sA;
const sh=f=>f.properties.obsolete?sOH:sAH;
const ss=f=>f.properties.obsolete?sOS:sAS;

// ── CHARGEMENT ──
function setLoad(pct,msg){
  document.getElementById('lfill').style.width=pct+'%';
  if(msg!==undefined)document.getElementById('s-load').textContent=msg;
}
function parseSurface(s){if(!s)return 0;return parseFloat(String(s).replace(',','.').replace(/[^\d.]/g,''))||0;}

function indexFeature(f){
  const p=f.properties;
  p.surface_num=parseSurface(p.surface);
  if(p.specialite)specialites.add(p.specialite);
  if(p.echelle)echelles.add(p.echelle);
  if(p.niveau)p.niveau.split(/[,;]/).forEach(v=>{const t=v.trim();if(t)niveaux.add(t);});
  if(p.annee)annees.add(p.annee);
  if(p.cartographes)p.cartographes.split(/[,;]/).forEach(c=>{const t=c.trim();if(t)cartographes.add(t);});
}

async function chargerDept(dept){
  try{
    const r=await fetch(DATA_URL+dept+'.geojson');
    if(!r.ok)return 0;
    const data=await r.json();
    data.features.forEach(f=>{f.properties._dept=dept;f.properties.obsolete=false;f.properties._uid='c'+(uidSeq++);cartes.push(f);indexFeature(f);});
    ajouterLayers(data.features);
    return data.features.length;
  }catch(e){return 0;}
}
let obsLoading=false;
// Obsolètes : données chargées en arrière-plan (compteur, tableau, stats),
// mais polygones créés seulement quand on les affiche ou qu'on en ouvre une
let obsEnAttente=[];
function creerCalquesObs(){
  if(!obsEnAttente.length)return;
  const f=obsEnAttente;obsEnAttente=[];
  ajouterLayers(f);
  // Appliquer tout de suite les filtres en cours aux nouveaux polygones
  const vis=new Set(filtrees.map(x=>x.properties._uid));
  f.forEach(x=>{const l=layerMap[x.properties._uid];const el=l&&l.getElement?.();if(!el)return;
    l._vis=vis.has(x.properties._uid);el.style.display=l._vis?'':'none';
    });
}
async function chargerObsDept(dept){
  try{
    const r=await fetch(DATA_URL+dept+'_obsoletes.geojson');
    if(!r.ok)return 0;
    const data=await r.json();
    data.features.forEach(f=>{f.properties._dept=dept;f.properties.obsolete=true;f.properties._uid='c'+(uidSeq++);cartes.push(f);indexFeature(f);});
    obsEnAttente.push(...data.features);
    return data.features.length;
  }catch(e){return 0;}
}
async function chargerObs(){
  if(obsCharges||obsLoading)return;
  obsLoading=true;
  try{
    setLoad(undefined,'Obsolètes...');
    let total=0;const BATCH=8;
    for(let i=0;i<DEPTS.length;i+=BATCH){
      const batch=DEPTS.slice(i,i+BATCH);
      const res=await Promise.all(batch.map(d=>chargerObsDept(d)));
      res.forEach(n=>{total+=n;});
      setLoad(undefined,batch[batch.length-1]+'...(obs)');
      majFiltresDyn();filtrer();
    }
    document.getElementById('s-obs').textContent=total;
    setLoad(100,'');
    obsCharges=true;
  }catch(e){
    setLoad(100,'');
    console.warn('Erreur chargement obsolètes:',e);
  }
  obsLoading=false;
}
async function init(){
  let total=0;const BATCH=8;
  for(let i=0;i<DEPTS.length;i+=BATCH){
    const batch=DEPTS.slice(i,i+BATCH);
    const res=await Promise.all(batch.map(d=>chargerDept(d)));
    res.forEach(n=>{total+=n;});
    setLoad(5+Math.min((i+BATCH)/DEPTS.length,1)*90,batch[batch.length-1]+'...');
    majFiltresDyn();filtrer();
  }
  document.getElementById('s-act').textContent=total;
  setLoad(100,'');document.getElementById('s-load').textContent='';
  // Charger les obsolètes en arrière-plan après les actives
  chargerObs();
}

// ── LAYERS ──
function ajouterLayers(features){
  if(!geoLayer)geoLayer=L.geoJSON([],{style:f=>sb(f),onEachFeature:bind}).addTo(map);
  const news=features.filter(f=>f.geometry&&!layerMap[f.properties._uid]);
  if(news.length)geoLayer.addData({type:"FeatureCollection",features:news});
  if(heatmapActif){const max=heatmapMax();news.forEach(f=>{const l=layerMap[f.properties._uid];if(l)l.setStyle(styleHeatmap(f.properties,max));});}
}
function bind(feature,layer){
  const p=feature.properties;
  layerMap[p._uid]=layer;
  layer.bindTooltip(esc(p.nom||p.id_ffco),{sticky:true});
  // Contenu généré à l'ouverture : toujours à jour (courses chargées ou non)
  layer.bindPopup(()=>popup(p),{maxWidth:320});
  layer.off('click',layer._openPopup,layer); // l'ouverture au clic passe par clicCarte
  layer.on('click',e=>clicCarte(e.latlng,p._uid));
  layer.on('mouseover',()=>{
    if(heatmapActif) return; // pas de survol en mode heatmap
    if(activeL!==layer)layer.setStyle(sh(feature));
  });
  layer.on('mouseout',()=>{
    if(heatmapActif) return;
    if(activeL!==layer)layer.setStyle(sb(feature));
  });
}
// ── CARTES SUPERPOSÉES ──
// Point dans polygone (lat/lng), anneaux GeoJSON [lng,lat]
function pointDansAnneau(lng,lat,ring){
  let inside=false;
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const xi=ring[i][0],yi=ring[i][1],xj=ring[j][0],yj=ring[j][1];
    if(((yi>lat)!==(yj>lat))&&(lng<(xj-xi)*(lat-yi)/(yj-yi)+xi))inside=!inside;
  }
  return inside;
}
function pointDansGeom(g,lng,lat){
  if(!g)return false;
  const polys=g.type==='Polygon'?[g.coordinates]:g.type==='MultiPolygon'?g.coordinates:[];
  return polys.some(poly=>pointDansAnneau(lng,lat,poly[0])&&!poly.slice(1).some(h=>pointDansAnneau(lng,lat,h)));
}
// Clic sur un polygone : s'il y a plusieurs cartes à cet endroit, proposer de choisir
function clicCarte(latlng,uid){
  const vis=new Set(filtrees.map(f=>f.properties._uid));
  const ici=[];
  eachCarteLayer(l=>{
    const p=l.feature.properties;
    if(!vis.has(p._uid))return;
    if(!l.getBounds().contains(latlng))return;
    if(pointDansGeom(l.feature.geometry,latlng.lng,latlng.lat))ici.push(l);
  });
  if(ici.length<=1){select(uid);return;}
  // Les plus petites d'abord (souvent celles cachées sous une grande)
  ici.sort((a,b)=>(a.feature.properties.surface_num||0)-(b.feature.properties.surface_num||0));
  const html='<div class="pchoix"><div class="pchoix-titre">'+ici.length+' cartes à cet endroit</div>'+
    ici.map(l=>{const p=l.feature.properties;
      return '<div class="sugg-item'+(p.obsolete?' obs':'')+'" role="button" tabindex="0" onclick="select('+jsArg(p._uid)+')">'+
        '<div class="sugg-name">'+esc(p.nom||p.numero||'—')+'</div>'+
        '<div class="sugg-meta">'+(p._dept?'<span class="tag td">'+esc(p._dept)+'</span>':'')+(p.obsolete?'<span class="tag to">obs.</span>':'')+(p.echelle?'<span class="tag te">'+esc(p.echelle)+'</span>':'')+(p.annee?'<span class="tag te">'+esc(p.annee)+'</span>':'')+(p.surface_num?'<span class="tag te">'+p.surface_num.toFixed(2)+' km²</span>':'')+'</div></div>';
    }).join('')+'</div>';
  L.popup({maxWidth:320,className:'popup-choix'}).setLatLng(latlng).setContent(html).openOn(map);
}

// Parcourt tous les polygones, y compris ceux masqués par les filtres
function eachCarteLayer(fn){for(const k in layerMap)fn(layerMap[k]);}

// Carte sans polygone (≈ 2 400 dans les données) : fiche ouverte à ses coordonnées, ou message si elle n'en a pas
function ouvrirSansContour(id){
  const f=cartes.find(x=>x.properties._uid===id);if(!f)return;
  const p=f.properties;
  const lat=parseFloat(String(p.latitude||'').replace(',','.')),lng=parseFloat(String(p.longitude||'').replace(',','.'));
  const aCoord=isFinite(lat)&&isFinite(lng)&&(lat||lng);
  const note='<div class="pnote">'+(aCoord?'📍 Pas de contour pour cette carte : position indiquée par ses coordonnées.':'Pas de contour ni de coordonnées pour cette carte : elle ne peut pas être située.')+'</div>';
  const centre=aCoord?[lat,lng]:map.getCenter();
  if(aCoord)map.setView(centre,Math.max(map.getZoom(),13));
  if(activeL){activeL.setStyle(heatmapActif?styleHeatmap(activeL.feature.properties,heatmapMax()):sb(activeL.feature));activeL=null;}
  L.popup({maxWidth:320}).setLatLng(centre).setContent(note+popup(p)).openOn(map);
}

function selectZoom(id){
  if(!layerMap[id])creerCalquesObs();
  const layer=layerMap[id];
  if(!layer){ouvrirSansContour(id);return;}
  // Sélectionner sans recentrer ni ouvrir : un recentrage suivi du zoom décalait la fiche hors de l'écran
  select(id,{sansOuvrir:true});
  let ouverte=false;
  const ouvrir=()=>{if(ouverte||activeL!==layer)return;ouverte=true;layer.openPopup();};
  // La fiche s'ouvre une fois le zoom terminé (Leaflet la recadre alors dans l'écran)
  map.once('moveend',ouvrir);
  map.fitBounds(layer.getBounds(),{maxZoom:14,padding:[40,40]});
  setTimeout(ouvrir,1500); // filet de sécurité si aucun déplacement n'a lieu
}
function select(id,opts={}){
  if(activeL){
    if(heatmapActif) appliquerHeatmapLayer(activeL);
    else activeL.setStyle(sb(activeL.feature));
  }
  if(!layerMap[id])creerCalquesObs();
  const layer=layerMap[id];if(!layer)return;
  activeL=layer;
  // Carte masquée par les filtres (ex. obsolète ouverte depuis le tableau des courses) : l'afficher
  if(layer._vis===false){const el=layer.getElement?.();if(el)el.style.display='';layer._vis=true;}
  if(heatmapActif){
    // Garder la couleur heatmap, juste épaissir le contour blanc
    appliquerHeatmapLayer(layer);
    const currentColor = layer.options.color;
    layer.setStyle({color:'#ffffff', weight:3, opacity:1,
      fillColor: currentColor, fillOpacity: layer.options.fillOpacity});
  } else {
    layer.setStyle(ss(layer.feature));
  }
  if(opts.sansOuvrir)return;
  // Centrer sur la carte sans changer le zoom
  map.panTo(layer.getBounds().getCenter());
  layer.openPopup();
}

// ── POPUP ──
function pRow(lbl,val){return val?'<div><div class="pfl">'+lbl+'</div><div class="pfv">'+esc(val)+'</div></div>':'';}
function popup(p){
  const dept=p._dept||'',obs=p.obsolete;
  const mini=MINI_URL+(obs?dept+'_obsoletes':dept)+'/'+p.id_ffco+'.png';
  const _courses=coursesParCarte[p.numero]||coursesParCarte[p.id_ffco]||[];const nbCourses=_courses.length;
  const coursesLabel=coursesChargees?('Dernières courses'+(nbCourses>5?' (5/'+nbCourses+')':nbCourses>0?' ('+nbCourses+')':'')):('Dernières courses');
  return '<div class="pi">'
    +'<img class="pmini" src="'+esc(mini)+'" onerror="this.style.display=\'none\';" alt="">'
    +'<div class="pnom">'+esc(p.nom||'—')+'</div>'
    +'<div class="ptags">'
    +'<span class="ptag" style="background:'+(obs?'rgba(240,96,96,.15)':'rgba(34,211,160,.15)')+';color:'+(obs?'var(--red)':'var(--green)')+'">'+(obs?'Obsolète':'Active')+'</span>'
    +(dept?'<span class="ptag" style="background:rgba(61,142,240,.12);color:var(--accent)">'+esc(dept)+' — '+esc(NDEPT[dept]||'')+'</span>':'')
    +(p.specialite?'<span class="ptag" style="background:rgba(255,255,255,.06);color:var(--muted)">'+esc(p.specialite)+'</span>':'')
    +(p.format?'<span class="ptag" style="background:rgba(255,255,255,.06);color:var(--muted)">'+esc(p.format)+'</span>':'')
    +'</div><div class="pdiv"></div>'
    +'<div class="pgrid">'
    +pRow('Numéro',p.numero)+pRow('Échelle',p.echelle)
    +pRow('Surface',p.surface)+pRow('Année',p.annee)
    +pRow('Commune',p.commune)+pRow('Niveau',p.niveau)
    +'</div>'
    +(p.cartographes?'<div style="margin-top:8px">'+pRow('Cartographes',p.cartographes)+'</div>':'')
    +(p.contacts?'<div style="margin-top:4px">'+pRow('Contacts',p.contacts)+'</div>':'')
    +(p.observations?'<div style="margin-top:4px">'+pRow('Observations',p.observations)+'</div>':'')
    +(p.valide?'<div style="margin-top:4px">'+pRow('Validée',p.valide)+'</div>':'')
    +(()=>{const u=p.url||(p.id_ffco&&String(p.id_ffco).match(/^\d+$/)?'https://www.ffcorientation.fr/licencie/cartographie/cartotheque/'+p.id_ffco+'/':'');const su=safeUrl(u);return su?'<a class="plink" href="'+su+'" target="_blank" rel="noopener">↗ Voir sur FFCO</a>':'';})()
    +'<div class="pdiv"></div>'
    +'<div class="pcourses-title">'+coursesLabel+'</div>'
    +buildCoursesHTML(p.numero, p.id_ffco)
    +(ADMIN_ACTIF?'<button onclick="fermerPopupEtAdmin()" style="display:block;width:100%;margin-top:10px;padding:6px;background:rgba(61,142,240,.1);border:1px solid var(--accent);border-radius:5px;color:var(--accent);font-size:11px;cursor:pointer;font-family:var(--mono)">✏️ Saisir une course</button>':'')
    +'</div>';
}

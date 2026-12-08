// Carte Leaflet : fonds, thème jour/nuit, styles, chargement des cartes, polygones, cartes superposées, fiche.
// ── FONDS DE CARTE ──
// « Plan » suit le thème : gris clair le jour, gris foncé la nuit (Esri, sans clé).
// CARTO exige une clé API (gratuite : https://carto.com/basemaps/apikey) : si CARTO_KEY est renseignée, on l'utilise.
const CARTO_KEY='';
const esri=n=>'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/'+n+'/MapServer/tile/{z}/{y}/{x}';
const carto=n=>L.tileLayer('https://{s}.basemaps.cartocdn.com/'+n+'/{z}/{x}/{y}{r}.png?key='+CARTO_KEY,{attribution:'© OSM © CARTO',subdomains:'abcd',maxZoom:19});
const PLAN={
  jour: CARTO_KEY ? {base:carto('light_all'),labels:null}
    : {base:L.tileLayer(esri('World_Light_Gray_Base'),{attribution:'© Esri',maxZoom:16}),labels:L.tileLayer(esri('World_Light_Gray_Reference'),{maxZoom:16})},
  nuit: CARTO_KEY ? {base:carto('dark_all'),labels:null}
    : {base:L.tileLayer(esri('World_Dark_Gray_Base'),{attribution:'© Esri',maxZoom:16}),labels:L.tileLayer(esri('World_Dark_Gray_Reference'),{maxZoom:16})},
};
const LAYERS={
  osm:    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap',maxZoom:19}),
  aerial: L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{attribution:'© Esri',maxZoom:19}),
};
// Noms de villes par-dessus la photo aérienne (langue locale = français en France)
const cityLabels = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',{attribution:'© Esri',maxZoom:19,opacity:0.9});
let fondActuel='plan';

const map=L.map('map',{zoomControl:false}).setView([46.5,2.5],6);
L.control.zoom({position:'topleft'}).addTo(map);

// Les éléments posés sur la carte (fiche, heatmap, fonds) ne doivent pas la faire bouger
['fiche','btn-heatmap','heatmap-legend','layer-ctrl'].forEach(id=>{
  const el=document.getElementById(id);
  L.DomEvent.disableClickPropagation(el);L.DomEvent.disableScrollPropagation(el);
});

function themeActuel(){return document.documentElement.dataset.theme==='nuit'?'nuit':'jour';}
function appliquerFond(){
  [PLAN.jour.base,PLAN.jour.labels,PLAN.nuit.base,PLAN.nuit.labels,LAYERS.osm,LAYERS.aerial,cityLabels]
    .forEach(l=>{if(l&&map.hasLayer(l))map.removeLayer(l);});
  const fond=fondActuel==='plan'?PLAN[themeActuel()]:{base:LAYERS[fondActuel],labels:fondActuel==='aerial'?cityLabels:null};
  fond.base.addTo(map);fond.base.bringToBack();
  if(fond.labels)fond.labels.addTo(map);
  if(geoLayer)geoLayer.bringToFront();
}
function setLayer(name){
  if(name!=='plan'&&!LAYERS[name])return;
  fondActuel=name;
  appliquerFond();
  document.querySelectorAll('.layer-btn').forEach(b=>{const on=b.dataset.fond===name;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});
}

// ── STYLES MAP ── (couleurs selon le thème ; obsolètes en gris)
const COUL={jour:{act:'#D2571A',obs:'#6B736D',sel:'#7A2A05'},nuit:{act:'#F08A3C',obs:'#9AA8A1',sel:'#FFFFFF'}};
let sA,sO,sAH,sOH,sAS,sOS;
function majStyles(){
  const c=COUL[themeActuel()];
  sA={color:c.act,fillColor:c.act,fillOpacity:.14,weight:1.5,opacity:.85,dashArray:null};
  sO={color:c.obs,fillColor:c.obs,fillOpacity:.12,weight:1.5,opacity:.8,dashArray:null};
  sAH={...sA,fillOpacity:.28,weight:2.5,opacity:1};
  sOH={...sO,fillOpacity:.28,weight:2.5,opacity:1};
  sAS={...sA,fillOpacity:.4,weight:3,opacity:1,color:c.sel};
  sOS={...sO,fillOpacity:.35,weight:3,opacity:1,color:c.sel};
}
majStyles();
const sb=f=>f.properties.obsolete?sO:sA;
const sh=f=>f.properties.obsolete?sOH:sAH;
const ss=f=>f.properties.obsolete?sOS:sAS;

// ── THÈME JOUR / NUIT ── (le thème de départ est posé dans index.html, avant l'affichage)
function setTheme(t){
  if(t!=='jour'&&t!=='nuit')return;
  document.documentElement.dataset.theme=t;
  try{localStorage.setItem('cartoco-theme',t);}catch(e){}
  majBoutonsTheme();
  majStyles();
  if(fondActuel==='plan')appliquerFond();
  if(heatmapActif)appliquerHeatmap();
  else eachCarteLayer(l=>l.setStyle(activeL===l?ss(l.feature):sb(l.feature)));
}
function majBoutonsTheme(){
  const t=themeActuel();
  document.getElementById('btn-jour').setAttribute('aria-pressed',String(t==='jour'));
  document.getElementById('btn-nuit').setAttribute('aria-pressed',String(t==='nuit'));
  document.querySelector('meta[name=theme-color]').setAttribute('content',t==='nuit'?'#131917':'#FFFFFF');
}
majBoutonsTheme();
appliquerFond();

// ── CHARGEMENT ──
function setLoad(pct,msg){
  if(pct!==undefined)document.getElementById('lfill').style.width=pct+'%';
  if(msg!==undefined)document.getElementById('s-load').textContent=msg;
}
function parseSurface(s){if(!s)return 0;return parseFloat(String(s).replace(',','.').replace(/[^\d.]/g,''))||0;}

function indexFeature(f){
  const p=f.properties;
  parUid[p._uid]=f;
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
    setLoad(undefined,'Obsolètes…');
    let total=0;const BATCH=8;
    for(let i=0;i<DEPTS.length;i+=BATCH){
      const batch=DEPTS.slice(i,i+BATCH);
      const res=await Promise.all(batch.map(d=>chargerObsDept(d)));
      res.forEach(n=>{total+=n;});
      majFiltresDyn();filtrer();
    }
    document.getElementById('s-obs').textContent=total.toLocaleString('fr-FR');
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
    setLoad(5+Math.min((i+BATCH)/DEPTS.length,1)*90,'Chargement… '+Math.round(Math.min((i+BATCH)/DEPTS.length,1)*100)+' %');
    majFiltresDyn();filtrer();
  }
  document.getElementById('s-act').textContent=total.toLocaleString('fr-FR');
  setLoad(100,'');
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
      return '<button class="sugg-item'+(p.obsolete?' obs':'')+'" onclick="select('+jsArg(p._uid)+')">'+
        '<span class="sugg-name">'+esc(p.nom||p.numero||'—')+'</span>'+
        '<span class="sugg-meta">'+[p._dept,p.obsolete?'obsolète':'',p.echelle,p.annee,p.surface_num?p.surface_num.toFixed(2)+' km²':''].filter(Boolean).map(esc).join(' · ')+'</span></button>';
    }).join('')+'</div>';
  L.popup({maxWidth:320,className:'popup-choix'}).setLatLng(latlng).setContent(html).openOn(map);
}

// Parcourt tous les polygones, y compris ceux masqués par les filtres
function eachCarteLayer(fn){for(const k in layerMap)fn(layerMap[k]);}

// ── SÉLECTION ──
// Marges à garder libres autour de la carte : la fiche couvre la droite (ordinateur) ou le bas (mobile)
function margesFiche(){
  const f=document.getElementById('fiche');
  if(!f.classList.contains('open'))return {droite:0,bas:0};
  return innerWidth>768?{droite:f.offsetWidth+16,bas:0}:{droite:0,bas:f.offsetHeight+8};
}
// Ouvrir une carte depuis la liste, un tableau ou la recherche : zoom dessus, fiche ouverte
function selectZoom(id){
  if(!layerMap[id])creerCalquesObs();
  const layer=layerMap[id];
  if(!layer){ // carte sans polygone (≈ 2 400) : fiche seule, centrée sur ses coordonnées si elle en a
    deselectionner();
    const f=parUid[id];if(!f)return;
    const c=coordsCarte(f.properties);
    if(c)map.setView(c,Math.max(map.getZoom(),13));
    ouvrirFiche(f.properties);
    return;
  }
  select(id,{sansCentrer:true});
  const m=margesFiche();
  map.fitBounds(layer.getBounds(),{maxZoom:14,paddingTopLeft:[40,40],paddingBottomRight:[40+m.droite,40+m.bas]});
}
function coordsCarte(p){
  const lat=parseFloat(String(p.latitude||'').replace(',','.')),lng=parseFloat(String(p.longitude||'').replace(',','.'));
  return isFinite(lat)&&isFinite(lng)&&(lat||lng)?[lat,lng]:null;
}
function deselectionner(){
  if(!activeL)return;
  if(heatmapActif) appliquerHeatmapLayer(activeL);
  else activeL.setStyle(sb(activeL.feature));
  activeL=null;
}
function select(id,opts={}){
  map.closePopup(); // liste de choix des cartes superposées
  deselectionner();
  if(!layerMap[id])creerCalquesObs();
  const layer=layerMap[id];if(!layer)return;
  activeL=layer;
  // Carte masquée par les filtres (ex. obsolète ouverte depuis le tableau des courses) : l'afficher
  if(layer._vis===false){const el=layer.getElement?.();if(el)el.style.display='';layer._vis=true;}
  if(heatmapActif){
    // Garder la couleur heatmap, juste épaissir le contour
    appliquerHeatmapLayer(layer);
    const currentColor = layer.options.color;
    layer.setStyle({color:themeActuel()==='nuit'?'#ffffff':'#1F2623', weight:3, opacity:1,
      fillColor: currentColor, fillOpacity: layer.options.fillOpacity});
  } else {
    layer.setStyle(ss(layer.feature));
  }
  ouvrirFiche(layer.feature.properties);
  if(opts.sansCentrer)return;
  // Centrer la carte dans la partie visible (hors fiche), sans changer le zoom
  const m=margesFiche(),t=map.getSize();
  const ici=map.latLngToContainerPoint(layer.getBounds().getCenter());
  map.panBy([ici.x-(t.x-m.droite)/2,ici.y-(t.y-m.bas)/2]);
}

// ── FICHE ── (par-dessus la carte, à droite ; en bas sur mobile)
let ficheUid=null;
function ouvrirFiche(p){
  const f=document.getElementById('fiche');
  f.innerHTML=ficheHTML(p);
  f.classList.add('open');
  f.scrollTop=0;
  ficheUid=p._uid;
  marquerLigneActive(p._uid);
}
function fermerFiche(){
  const f=document.getElementById('fiche');
  f.classList.remove('open');f.innerHTML='';
  ficheUid=null;
  deselectionner();
  marquerLigneActive(null);
}
// Contenu à jour (ex. courses arrivées après l'ouverture)
function rafraichirFiche(){if(ficheUid&&parUid[ficheUid])document.getElementById('fiche').innerHTML=ficheHTML(parUid[ficheUid].properties);}

function pRow(lbl,val){return val?'<dt>'+lbl+'</dt><dd>'+esc(val)+'</dd>':'';}
function lienFFCO(p){return safeUrl(p.url||(p.id_ffco&&String(p.id_ffco).match(/^\d+$/)?'https://www.ffcorientation.fr/licencie/cartographie/cartotheque/'+p.id_ffco+'/':''));}
function ficheHTML(p){
  const dept=p._dept||'',obs=p.obsolete;
  const mini=MINI_URL+(obs?dept+'_obsoletes':dept)+'/'+p.id_ffco+'.png';
  const nbCourses=(coursesParCarte[p.numero]||coursesParCarte[p.id_ffco]||[]).length;
  const coursesLabel='Dernières courses'+(coursesChargees&&nbCourses>5?' (5 sur '+nbCourses+')':coursesChargees&&nbCourses>0?' ('+nbCourses+')':'');
  const chiffre=(lbl,val)=>'<div class="fch"><div class="fch-l">'+lbl+'</div><div class="fch-v">'+esc(val||'—')+'</div></div>';
  const lien=lienFFCO(p);
  return '<button class="fiche-close" onclick="fermerFiche()" aria-label="Fermer la fiche">'
      +'<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>'
    +'<img class="pmini" src="'+esc(mini)+'" onerror="this.remove()" alt="Aperçu de la carte '+esc(p.nom||'')+'">'
    +'<div class="fiche-corps">'
    +'<div class="ptags"><span class="badge-'+(obs?'obs">Obsolète':'act">Active')+'</span>'
    +(p.specialite?'<span class="ptag">'+esc(p.specialite)+'</span>':'')
    +(p.type_carte?'<span class="ptag">'+esc(p.type_carte)+'</span>':'')+'</div>'
    +'<div class="fiche-num">'+esc(p.numero||'')+'</div>'
    +'<h2 class="pnom">'+esc(p.nom||'—')+'</h2>'
    +'<div class="fiche-lieu">'+[p.commune,dept?(NDEPT[dept]||'')+' ('+dept+')':''].filter(Boolean).map(esc).join(' · ')+'</div>'
    +(layerMap[p._uid]?'':'<div class="pnote">'+(coordsCarte(p)?'Pas de contour pour cette carte : position indiquée par ses coordonnées.':'Pas de contour ni de coordonnées pour cette carte : elle ne peut pas être située.')+'</div>')
    +'<div class="fiche-chiffres">'+chiffre('Échelle',p.echelle)+chiffre('Surface',p.surface_num?p.surface_num.toLocaleString('fr-FR',{maximumFractionDigits:2})+' km²':'')+chiffre('Année',p.annee)+'</div>'
    +'<dl class="fiche-dl">'
    +pRow('Niveau',p.niveau)+pRow('Format',p.format)+pRow('Cartographes',p.cartographes)
    +pRow('Base',p.base)+pRow('Propriétaire',p.proprietaire)+pRow('Contacts',p.contacts)
    +pRow('Observations',p.observations)+pRow('Validée',p.valide)
    +'</dl>'
    +'<div class="pcourses"><h3 class="pcourses-title">'+coursesLabel+'</h3>'+buildCoursesHTML(p.numero, p.id_ffco)+'</div>'
    +(lien?'<a class="btn-primary plink" href="'+lien+'" target="_blank" rel="noopener">Voir sur FFCO'
      +'<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg></a>':'')
    +(ADMIN_ACTIF?'<button class="btn-sec" onclick="fermerPopupEtAdmin()">Saisir une course</button>':'')
    +'</div>';
}

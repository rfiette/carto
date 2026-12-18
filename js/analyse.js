// Analyse GPX : replay de traces sur une carte de course d'orientation.
// Tout se passe dans le navigateur : les fichiers ne sont envoyés nulle part.
//
//  1. Carte de CO : KMZ (déjà calé) ou image calée en 3 points (ou plus) par l'utilisateur.
//  2. Traces GPX : une par coureur, avec longueur, durée et allure.
//  3. Replay : départ à l'heure réelle ou groupé, vitesse ×1 à ×100, queue ou trace parcourue.

'use strict';

function esc(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

// ── OUTILS ──────────────────────────────────────────────────────────────

const R_TERRE=6371008.8;
function distance(a,b){ // mètres, formule de haversine
  const r=Math.PI/180,dLat=(b.lat-a.lat)*r,dLng=(b.lng-a.lng)*r;
  const h=Math.sin(dLat/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(dLng/2)**2;
  return 2*R_TERRE*Math.asin(Math.min(1,Math.sqrt(h)));
}
function fmtDuree(ms,toujoursHeures){
  if(!isFinite(ms))return '--:--';
  const s=Math.max(0,Math.round(ms/1000)),h=Math.floor(s/3600),m=Math.floor(s%3600/60),ss=s%60;
  const p=n=>String(n).padStart(2,'0');
  return (h||toujoursHeures)?h+':'+p(m)+':'+p(ss):p(m)+':'+p(ss);
}
function fmtHeure(ms){return new Date(ms).toLocaleTimeString('fr-FR',{hour:'2-digit',minute:'2-digit',second:'2-digit'});}
function fmtDist(m){return m>=1000?(m/1000).toFixed(2).replace('.',',')+' km':Math.round(m)+' m';}
function fmtAllure(ms,m){ // min/km
  if(!(m>0)||!isFinite(ms))return '—';
  const s=Math.round(ms/m); // secondes par km
  return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')+' /km';
}

// ── LECTURE GPX ─────────────────────────────────────────────────────────

function lireGPX(texte,nomFichier){
  const doc=new DOMParser().parseFromString(texte,'application/xml');
  if(doc.getElementsByTagName('parsererror').length)throw new Error('fichier GPX illisible');
  let noeuds=[...doc.getElementsByTagNameNS('*','trkpt')];
  if(!noeuds.length)noeuds=[...doc.getElementsByTagNameNS('*','rtept')];
  const pts=[];
  for(const n of noeuds){
    const lat=parseFloat(n.getAttribute('lat')),lng=parseFloat(n.getAttribute('lon'));
    if(!isFinite(lat)||!isFinite(lng))continue;
    const tEl=n.getElementsByTagNameNS('*','time')[0];
    const t=tEl?Date.parse(tEl.textContent.trim()):NaN;
    pts.push({lat,lng,t:isFinite(t)?t:null});
  }
  if(pts.length<2)throw new Error('aucune trace dans le fichier');
  // Nom : celui de la trace, sinon celui du fichier
  const nomEl=doc.querySelector('trk > name')||doc.querySelector('metadata > name');
  const nom=(nomEl&&nomEl.textContent.trim())||nomFichier.replace(/\.gpx$/i,'');
  // Horaires utilisables seulement s'ils sont présents partout et croissants
  let avecTemps=pts.every(p=>p.t!==null);
  if(avecTemps)for(let i=1;i<pts.length;i++)if(pts[i].t<pts[i-1].t){avecTemps=false;break;}
  // Distance cumulée
  let d=0;pts[0].d=0;
  for(let i=1;i<pts.length;i++){d+=distance(pts[i-1],pts[i]);pts[i].d=d;}
  return {nom,fichier:nomFichier,pts,avecTemps,dist:d,t0:avecTemps?pts[0].t:null,t1:avecTemps?pts[pts.length-1].t:null};
}

// ── LECTURE KMZ (zip) ───────────────────────────────────────────────────
// Lecteur zip minimal : répertoire central + décompression « deflate » native du navigateur.

async function lireZip(buffer){
  const v=new DataView(buffer),u8=new Uint8Array(buffer);
  let fin=-1;
  for(let i=buffer.byteLength-22;i>=Math.max(0,buffer.byteLength-65557);i--)
    if(v.getUint32(i,true)===0x06054b50){fin=i;break;}
  if(fin<0)throw new Error('KMZ illisible');
  const nb=v.getUint16(fin+10,true);
  let p=v.getUint32(fin+16,true);
  const fichiers={};
  for(let k=0;k<nb;k++){
    if(v.getUint32(p,true)!==0x02014b50)throw new Error('KMZ illisible');
    const methode=v.getUint16(p+10,true),taille=v.getUint32(p+20,true);
    const lNom=v.getUint16(p+28,true),lExtra=v.getUint16(p+30,true),lCom=v.getUint16(p+32,true);
    const local=v.getUint32(p+42,true);
    const nom=new TextDecoder().decode(u8.subarray(p+46,p+46+lNom));
    const debut=local+30+v.getUint16(local+26,true)+v.getUint16(local+28,true);
    fichiers[nom]={methode,donnees:u8.subarray(debut,debut+taille)};
    p+=46+lNom+lExtra+lCom;
  }
  return {
    noms:Object.keys(fichiers),
    async lire(nom){
      const f=fichiers[nom];if(!f)return null;
      if(f.methode===0)return new Blob([f.donnees]);
      if(f.methode!==8)throw new Error('compression non gérée');
      return new Response(new Blob([f.donnees]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    }
  };
}

// Projection en mètres (Web Mercator) pour les calculs de géométrie
const proj=ll=>L.CRS.EPSG3857.project(L.latLng(ll));
const deproj=p=>L.CRS.EPSG3857.unproject(L.point(p.x,p.y));

// Coins haut-gauche, haut-droit, bas-gauche d'un LatLonBox KML (avec rotation, en degrés, sens trigonométrique)
function coinsLatLonBox(n,s,e,w,rot){
  const hg=proj([n,w]),hd=proj([n,e]),bg=proj([s,w]),bd=proj([s,e]);
  const c={x:(hg.x+bd.x)/2,y:(hg.y+bd.y)/2},a=(rot||0)*Math.PI/180;
  const tourne=p=>deproj({x:c.x+(p.x-c.x)*Math.cos(a)-(p.y-c.y)*Math.sin(a),y:c.y+(p.x-c.x)*Math.sin(a)+(p.y-c.y)*Math.cos(a)});
  return {hg:tourne(hg),hd:tourne(hd),bg:tourne(bg)};
}

async function lireKMZ(fichier){
  const zip=await lireZip(await fichier.arrayBuffer());
  const nomKml=zip.noms.find(n=>/\.kml$/i.test(n));
  if(!nomKml)throw new Error('pas de fichier KML dans le KMZ');
  const doc=new DOMParser().parseFromString(await (await zip.lire(nomKml)).text(),'application/xml');
  const dossier=nomKml.includes('/')?nomKml.slice(0,nomKml.lastIndexOf('/')+1):'';
  const tuiles=[];
  for(const go of doc.getElementsByTagNameNS('*','GroundOverlay')){
    const href=go.getElementsByTagNameNS('*','href')[0];
    if(!href)continue;
    const chemin=decodeURIComponent(href.textContent.trim());
    let blob=await zip.lire(chemin)||await zip.lire(dossier+chemin);
    if(!blob)continue;
    const type=/\.png$/i.test(chemin)?'image/png':/\.gif$/i.test(chemin)?'image/gif':'image/jpeg';
    blob=new Blob([blob],{type});
    let coins=null;
    const quad=go.getElementsByTagNameNS('*','LatLonQuad')[0];
    const box=go.getElementsByTagNameNS('*','LatLonBox')[0];
    if(quad){ // 4 coins : bas-gauche, bas-droit, haut-droit, haut-gauche (lng,lat)
      const c=quad.getElementsByTagNameNS('*','coordinates')[0].textContent.trim().split(/\s+/).map(s=>s.split(',').map(Number));
      if(c.length>=4)coins={hg:L.latLng(c[3][1],c[3][0]),hd:L.latLng(c[2][1],c[2][0]),bg:L.latLng(c[0][1],c[0][0])};
    } else if(box){
      const val=t=>parseFloat((box.getElementsByTagNameNS('*',t)[0]||{}).textContent);
      const rot=val('rotation');
      coins=coinsLatLonBox(val('north'),val('south'),val('east'),val('west'),isFinite(rot)?rot:0);
    }
    if(coins)tuiles.push({url:URL.createObjectURL(blob),coins});
  }
  if(!tuiles.length)throw new Error('aucune image calée dans le KMZ');
  return tuiles;
}

// ── CALQUE IMAGE AVEC TRANSFORMATION AFFINE ─────────────────────────────
// L'image est placée par ses coins haut-gauche, haut-droit et bas-gauche (rotation, échelle, cisaillement).

const CalqueAffine=L.Layer.extend({
  options:{opacity:1,pane:'carteco'},
  initialize(url,coins,options){this._url=url;this._coins=coins;L.setOptions(this,options);},
  onAdd(){
    if(!this._img){
      const img=this._img=L.DomUtil.create('img','leaflet-image-layer an-calque');
      if(this._map.options.zoomAnimation&&L.Browser.any3d)img.classList.add('leaflet-zoom-animated');
      img.alt='';img.draggable=false;
      img.onload=()=>{this._l=img.naturalWidth;this._h=img.naturalHeight;this._reset();this.fire('load');};
      img.src=this._url;
    }
    this._img.style.opacity=this.options.opacity;
    this.getPane().appendChild(this._img);
    this._reset();
  },
  onRemove(){this._img.remove();},
  getEvents(){
    const e={zoom:this._reset,viewreset:this._reset};
    if(this._map.options.zoomAnimation&&L.Browser.any3d)e.zoomanim=this._animer;
    return e;
  },
  setCoins(coins){this._coins=coins;if(this._map)this._reset();return this;},
  setOpacity(o){this.options.opacity=o;if(this._img)this._img.style.opacity=o;return this;},
  getBounds(){
    const {hg,hd,bg}=this._coins;
    const bd=L.latLng(hd.lat+bg.lat-hg.lat,hd.lng+bg.lng-hg.lng);
    return L.latLngBounds([hg,hd,bg,bd]);
  },
  _matrice(versPoint){
    if(!this._l)return 'scale(0)';
    const a=versPoint(this._coins.hg),b=versPoint(this._coins.hd),c=versPoint(this._coins.bg);
    return 'matrix('+[(b.x-a.x)/this._l,(b.y-a.y)/this._l,(c.x-a.x)/this._h,(c.y-a.y)/this._h,a.x,a.y].join(',')+')';
  },
  _reset(){if(this._map&&this._img)this._img.style.transform=this._matrice(ll=>this._map.latLngToLayerPoint(ll));},
  _animer(e){this._img.style.transform=this._matrice(ll=>this._map._latLngToNewLayerPoint(ll,e.zoom,e.center));}
});

// Transformation affine image (pixels) → terrain (mètres) par moindres carrés, à partir de 3 paires ou plus
function resoudreAffine(paires){
  // Système normal 3×3 pour chaque coordonnée : [x y 1]·[a b c] = X
  const M=[[0,0,0],[0,0,0],[0,0,0]],vx=[0,0,0],vy=[0,0,0];
  for(const {img,geo} of paires){
    const g=proj(geo),u=[img.x,img.y,1];
    for(let i=0;i<3;i++){for(let j=0;j<3;j++)M[i][j]+=u[i]*u[j];vx[i]+=u[i]*g.x;vy[i]+=u[i]*g.y;}
  }
  const res=(A,b)=>{ // Cramer
    const det=m=>m[0][0]*(m[1][1]*m[2][2]-m[1][2]*m[2][1])-m[0][1]*(m[1][0]*m[2][2]-m[1][2]*m[2][0])+m[0][2]*(m[1][0]*m[2][1]-m[1][1]*m[2][0]);
    const D=det(A);if(Math.abs(D)<1e-9)return null;
    return [0,1,2].map(k=>det(A.map((l,i)=>l.map((v,j)=>j===k?b[i]:v)))/D);
  };
  const cx=res(M,vx),cy=res(M,vy);
  if(!cx||!cy)return null;
  const f=(x,y)=>({x:cx[0]*x+cx[1]*y+cx[2],y:cy[0]*x+cy[1]*y+cy[2]});
  // Écart de chaque point, en mètres sur le terrain (approximatif : échelle Mercator corrigée de la latitude)
  const ecarts=paires.map(({img,geo})=>{const g=proj(geo),p=f(img.x,img.y);return Math.hypot(g.x-p.x,g.y-p.y)*Math.cos(L.latLng(geo).lat*Math.PI/180);});
  return {versGeo:(x,y)=>deproj(f(x,y)),ecarts};
}

// ── CARTE PRINCIPALE ────────────────────────────────────────────────────

const ign=couche=>'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER='+couche+'&STYLE=normal&TILEMATRIXSET=PM&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=image/png';
const creerFonds=()=>({
  osm:L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'© OpenStreetMap',maxNativeZoom:19,maxZoom:21}),
  ign:L.tileLayer(ign('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2'),{attribution:'© IGN',maxNativeZoom:19,maxZoom:21}),
  aerial:L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{attribution:'© Esri',maxNativeZoom:19,maxZoom:21}),
});
const fonds=creerFonds();
let fondActuel='osm';

const map=L.map('map',{zoomControl:true,maxZoom:21}).setView([46.6,2.4],6);
map.createPane('carteco').style.zIndex=350;
map.createPane('coureurs').style.zIndex=450;
const rendu=L.svg({padding:0.5});
const renduCoureurs=L.svg({pane:'coureurs',padding:0.5});
fonds.osm.addTo(map);

function setFond(f){
  if(!fonds[f])return;
  map.removeLayer(fonds[fondActuel]);fondActuel=f;fonds[f].addTo(map);
  document.querySelectorAll('.layer-ctrl [data-fond]').forEach(b=>b.classList.toggle('active',b.dataset.fond===f));
}

// ── THÈME ───────────────────────────────────────────────────────────────

function setTheme(t){
  if(t!=='jour'&&t!=='nuit')return;
  document.documentElement.dataset.theme=t;
  try{localStorage.setItem('cartoco-theme',t);}catch(e){}
  majTheme();
}
function majTheme(){
  const t=document.documentElement.dataset.theme;
  document.getElementById('btn-jour').setAttribute('aria-pressed',String(t==='jour'));
  document.getElementById('btn-nuit').setAttribute('aria-pressed',String(t==='nuit'));
  document.querySelector('meta[name=theme-color]').content=t==='nuit'?'#131917':'#FFFFFF';
}
majTheme();

function togglePanneau(ouvrir){
  const p=document.getElementById('panneau');
  ouvrir=ouvrir===undefined?!p.classList.contains('open'):ouvrir;
  p.classList.toggle('open',ouvrir);
  document.getElementById('pn-backdrop').classList.toggle('open',ouvrir);
  document.getElementById('btn-panneau').setAttribute('aria-expanded',String(ouvrir));
}

// ── CARTE DE CO ─────────────────────────────────────────────────────────

const carteCO={nom:'',calques:[],image:null,cle:null,opacite:1};

function retirerCarte(){
  carteCO.calques.forEach(c=>map.removeLayer(c));
  carteCO.calques=[];carteCO.image=null;carteCO.nom='';
  majCarteInfo();majVide();
}
function setOpaciteCarte(o){carteCO.opacite=o;carteCO.calques.forEach(c=>c.setOpacity(o));}
function majCarteInfo(){
  const ok=carteCO.calques.length>0;
  document.getElementById('carte-info').hidden=!ok;
  document.getElementById('carte-nom').textContent=carteCO.nom;
  document.getElementById('btn-recaler').hidden=!carteCO.image;
}
function poserCarte(tuiles,nom){
  carteCO.calques.forEach(c=>map.removeLayer(c));
  carteCO.nom=nom;
  carteCO.calques=tuiles.map(t=>new CalqueAffine(t.url,t.coins,{opacity:carteCO.opacite}).addTo(map));
  majCarteInfo();majVide();
}

async function chargerFichierCarte(f){
  if(!f)return;
  try{
    if(/\.kmz$/i.test(f.name)){
      const tuiles=await lireKMZ(f);
      carteCO.image=null;
      poserCarte(tuiles,f.name);
      cadrer();
    } else if(/^image\//.test(f.type)||/\.(jpe?g|png|gif|webp)$/i.test(f.name)){
      const url=URL.createObjectURL(f);
      const dim=await new Promise((ok,ko)=>{const i=new Image();i.onload=()=>ok({l:i.naturalWidth,h:i.naturalHeight});i.onerror=()=>ko(new Error('image illisible'));i.src=url;});
      carteCO.image={url,nom:f.name,...dim};
      carteCO.cle='cartoco-calage:'+f.name+':'+f.size;
      // Calage déjà fait pour cette image sur cet appareil : on le réutilise
      let memo=null;try{memo=JSON.parse(localStorage.getItem(carteCO.cle));}catch(e){}
      if(memo&&memo.paires&&memo.paires.length>=3&&appliquerCalage(memo.paires))cadrer();
      else ouvrirCalage();
    } else throw new Error('format non reconnu (KMZ, JPG ou PNG attendu)');
  }catch(e){alert('Carte non chargée : '+e.message);}
}

function appliquerCalage(paires){
  const im=carteCO.image,aff=resoudreAffine(paires);
  if(!im||!aff)return false;
  const coins={hg:aff.versGeo(0,0),hd:aff.versGeo(im.l,0),bg:aff.versGeo(0,im.h)};
  carteCO.paires=paires.map(p=>({img:{...p.img},geo:L.latLng(p.geo)}));
  poserCarte([{url:im.url,coins}],im.nom);
  try{localStorage.setItem(carteCO.cle,JSON.stringify({paires:carteCO.paires}));}catch(e){}
  return true;
}

// ── CALAGE (fenêtre en deux volets) ─────────────────────────────────────

const calage={imgMap:null,geoMap:null,paires:[],calques:null,apercu:null};

function iconeNum(n,cote){return L.divIcon({className:'cal-pt cal-pt-'+cote,html:'<span>'+n+'</span>',iconSize:[28,28],iconAnchor:[14,14]});}

function ouvrirCalage(){
  const im=carteCO.image;if(!im)return;
  document.getElementById('calage').hidden=false;
  if(!calage.imgMap){
    calage.imgMap=L.map('cal-img',{crs:L.CRS.Simple,minZoom:-6,maxZoom:4,zoomSnap:0.25,attributionControl:false});
    calage.geoMap=L.map('cal-geo',{maxZoom:21});
    calage.fond=creerFonds()[fondActuel].addTo(calage.geoMap);
    calage.imgMap.on('click',e=>ajouterPoint('img',{x:e.latlng.lng,y:-e.latlng.lat}));
    calage.geoMap.on('click',e=>ajouterPoint('geo',e.latlng));
  }
  calage.imgMap.invalidateSize();calage.geoMap.invalidateSize();
  if(calage.calqueImg)calage.imgMap.removeLayer(calage.calqueImg);
  const bornes=[[-im.h,0],[0,im.l]];
  calage.calqueImg=L.imageOverlay(im.url,bornes).addTo(calage.imgMap);
  calage.imgMap.fitBounds(bornes);
  // Fond centré sur les traces chargées, sinon sur l'ancien calage, sinon la vue actuelle
  const b=bornesTraces();
  if(carteCO.paires&&carteCO.image===im)calage.geoMap.fitBounds(L.latLngBounds(carteCO.paires.map(p=>p.geo)).pad(0.5));
  else if(b)calage.geoMap.fitBounds(b.pad(0.1));
  else calage.geoMap.setView(map.getCenter(),map.getZoom());
  calage.paires=(carteCO.paires&&carteCO.image===im)?carteCO.paires.map(p=>({img:{...p.img},geo:L.latLng(p.geo)})):[];
  if(calage.traces)calage.geoMap.removeLayer(calage.traces);
  calage.traces=L.layerGroup(coureurs.map(c=>L.polyline(c.pts,{color:c.couleur,weight:2,opacity:.8,interactive:false}))).addTo(calage.geoMap);
  dessinerCalage();
}

function ajouterPoint(cote,val){
  let p=calage.paires.find(p=>!p[cote]);
  if(!p){p={img:null,geo:null};calage.paires.push(p);}
  p[cote]=val;
  dessinerCalage();
}
function annulerPointCalage(){
  calage.paires.pop();
  dessinerCalage();
}

function dessinerCalage(){
  if(calage.marques)calage.marques.forEach(m=>m.remove());
  calage.marques=[];
  const completes=calage.paires.filter(p=>p.img&&p.geo);
  const aff=completes.length>=3?resoudreAffine(completes):null;
  calage.paires.forEach((p,i)=>{
    const n=i+1;
    if(p.img){
      const m=L.marker([-p.img.y,p.img.x],{icon:iconeNum(n,'img'),draggable:true}).addTo(calage.imgMap);
      m.on('dragend',()=>{const ll=m.getLatLng();p.img={x:ll.lng,y:-ll.lat};dessinerCalage();});
      calage.marques.push(m);
    }
    if(p.geo){
      const m=L.marker(p.geo,{icon:iconeNum(n,'geo'),draggable:true}).addTo(calage.geoMap);
      m.on('dragend',()=>{p.geo=m.getLatLng();dessinerCalage();});
      calage.marques.push(m);
    }
  });
  // Aperçu de la carte calée, en transparence, sur le fond
  if(aff){
    const im=carteCO.image,coins={hg:aff.versGeo(0,0),hd:aff.versGeo(im.l,0),bg:aff.versGeo(0,im.h)};
    if(!calage.apercu){
      if(!calage.geoMap.getPane('carteco'))calage.geoMap.createPane('carteco').style.zIndex=350;
      calage.apercu=new CalqueAffine(im.url,coins,{opacity:.6}).addTo(calage.geoMap);
    } else {
      if(calage.apercu._url!==im.url){calage.geoMap.removeLayer(calage.apercu);calage.apercu=new CalqueAffine(im.url,coins,{opacity:.6}).addTo(calage.geoMap);}
      else calage.apercu.setCoins(coins);
      if(!calage.geoMap.hasLayer(calage.apercu))calage.apercu.addTo(calage.geoMap);
    }
  } else if(calage.apercu)calage.geoMap.removeLayer(calage.apercu);
  // Consigne
  const enCours=calage.paires.find(p=>!p.img||!p.geo);
  let txt;
  if(enCours)txt='Point '+(calage.paires.indexOf(enCours)+1)+' : cliquez sur le même point '+(enCours.img?'sur le fond de carte (à droite).':'sur la carte de CO (à gauche).');
  else if(completes.length<3)txt='Point '+(completes.length+1)+' sur 3 : cliquez un point bien reconnaissable (croisement, bâtiment…) sur la carte de CO, puis le même sur le fond de carte. Choisissez des points éloignés les uns des autres.';
  else {
    const max=Math.max(...aff.ecarts);
    txt='Calage prêt : vérifiez l\'aperçu à droite. Vous pouvez déplacer les points ou en ajouter d\'autres pour plus de précision'+(completes.length>3?' (écart maximal : '+Math.round(max)+' m)':'')+'.';
  }
  document.getElementById('calage-consigne').textContent=txt;
  document.getElementById('calage-valider').disabled=!aff||!!enCours;
  document.getElementById('calage-annuler-pt').disabled=!calage.paires.length;
}

function validerCalage(){
  const completes=calage.paires.filter(p=>p.img&&p.geo);
  if(completes.length<3||!appliquerCalage(completes))return;
  fermerCalage();
  cadrer();
}
function fermerCalage(){document.getElementById('calage').hidden=true;}

// ── COUREURS ────────────────────────────────────────────────────────────

const COULEURS=['#E6194B','#1F6FFF','#FF8C00','#00A8C6','#7B2FF7','#1B1B1B','#00A65A','#FF4FA3','#8C6D00','#0B3D91'];
const coureurs=[];
let numCoureur=0;

async function chargerGPX(fichiers){
  const erreurs=[];
  for(const f of fichiers){
    try{
      const g=lireGPX(await f.text(),f.name);
      ajouterCoureur(g);
    }catch(e){erreurs.push(f.name+' : '+e.message);}
  }
  if(erreurs.length)alert('Traces non chargées :\n'+erreurs.join('\n'));
  // Départs très éloignés (courses différentes) : départ groupé
  const avec=coureurs.filter(c=>c.avecTemps);
  if(avec.length>1&&mode==='reel'){
    const t0s=avec.map(c=>c.t0);
    if(Math.max(...t0s)-Math.min(...t0s)>12*3600e3)setMode('groupe');
  }
  if(resultatsIOF){apparierResultats();majSelectCategorie();}
  majPassages();
  majVisibilite();
  majTimeline();
  if(!carteCO.calques.length)cadrer();
  majVide();
}

function ajouterCoureur(g){
  const c={...g,id:++numCoureur,couleur:COULEURS[(numCoureur-1)%COULEURS.length],visible:true};
  c.trace=L.polyline([],{color:c.couleur,weight:4,opacity:.85,renderer:rendu,interactive:false,lineJoin:'round'}).addTo(map);
  c.marque=L.circleMarker(c.pts[0],{radius:7,weight:2.5,color:'#fff',fillColor:c.couleur,fillOpacity:1,renderer:renduCoureurs});
  c.marque.bindTooltip(esc(c.nom),{permanent:true,direction:'right',offset:[8,0],className:'an-nom'});
  c.marque.addTo(map);
  if(!noms)c.marque.closeTooltip();
  coureurs.push(c);
  renderListe();
}
function retirerCoureur(id){
  const i=coureurs.findIndex(c=>c.id===id);if(i<0)return;
  const c=coureurs[i];map.removeLayer(c.trace);map.removeLayer(c.marque);
  coureurs.splice(i,1);
  renderListe();majPassages();majTimeline();majVide();
}
function basculerCoureur(id,v){
  const c=coureurs.find(c=>c.id===id);if(!c)return;
  c.visible=v;
  majVisibilite();
  dessiner();
}
// Calques d'un coureur sur la carte selon estAffiche (case cochée, duel en cours)
function majVisibilite(){
  for(const c of coureurs){
    const v=estAffiche(c);
    for(const l of [c.trace,c.marque]){
      if(v&&!map.hasLayer(l)){l.addTo(map);if(l===c.marque&&!noms)c.marque.closeTooltip();}
      else if(!v&&map.hasLayer(l))map.removeLayer(l);
    }
  }
}
function renommer(id,nom){
  const c=coureurs.find(c=>c.id===id);if(!c)return;
  c.nom=nom.trim()||c.nom;
  c.marque.setTooltipContent(esc(c.nom));
  renderInter();
}
function recolorer(id,couleur){
  const c=coureurs.find(c=>c.id===id);if(!c)return;
  c.couleur=couleur;c.trace.setStyle({color:couleur});c.marque.setStyle({fillColor:couleur});
  renderInter();
}

function renderListe(){
  const ul=document.getElementById('liste-coureurs');
  document.getElementById('nb-coureurs').textContent=coureurs.length?'('+coureurs.length+')':'';
  ul.innerHTML=coureurs.map(c=>{
    const duree=c.avecTemps?c.t1-c.t0:NaN;
    return '<li class="an-coureur" data-id="'+c.id+'">'+
      '<input type="checkbox" class="an-vis" '+(c.visible?'checked':'')+' aria-label="Afficher '+esc(c.nom)+'" onchange="basculerCoureur('+c.id+',this.checked)">'+
      '<label class="an-pastille" style="background:'+esc(c.couleur)+'" title="Changer la couleur"><input type="color" value="'+esc(c.couleur)+'" oninput="recolorer('+c.id+',this.value);this.parentNode.style.background=this.value"></label>'+
      '<div class="an-c-corps">'+
        '<input class="an-c-nom" value="'+esc(c.nom)+'" aria-label="Nom du coureur" onchange="renommer('+c.id+',this.value)">'+
        '<div class="an-c-stats">'+
          '<span title="Longueur de la trace">'+fmtDist(c.dist)+'</span>'+
          '<span title="Durée">'+(c.avecTemps?fmtDuree(duree):'sans horaire')+'</span>'+
          (c.avecTemps?'<span title="Allure moyenne">'+fmtAllure(duree,c.dist)+'</span>':'')+
        '</div>'+
        '<div class="an-c-live" data-live="'+c.id+'"></div>'+
        htmlResultatCoureur(c)+
      '</div>'+
      '<button class="an-suppr" onclick="retirerCoureur('+c.id+')" aria-label="Retirer '+esc(c.nom)+'" title="Retirer">×</button>'+
    '</li>';
  }).join('');
  dessiner();
}

function bornesTraces(){
  if(!coureurs.length)return null;
  return L.latLngBounds(coureurs.flatMap(c=>c.pts.map(p=>[p.lat,p.lng])));
}
function cadrer(){
  let b=bornesTraces();
  carteCO.calques.forEach(c=>{b=b?b.extend(c.getBounds()):L.latLngBounds(c.getBounds().getSouthWest(),c.getBounds().getNorthEast());});
  const bc=bornesCircuit();if(bc)b=b?b.extend(bc):bc;
  if(b&&b.isValid())map.fitBounds(b,{padding:[30,30]});
}
function majVide(){document.getElementById('vide').hidden=coureurs.length>0||carteCO.calques.length>0;}

// ── REPLAY ──────────────────────────────────────────────────────────────

let mode='reel';           // 'reel' : heure réelle ; 'groupe' : tous partent ensemble
let modeTrace='parcourue'; // 'parcourue', 'entiere' ou durée de la queue en secondes
let noms=true;
let vitesse=10;
let lecture=false;
let T=0;                   // position dans la course, en ms depuis le début de la timeline
let timeline={debut:0,duree:0};
let dernierInstant=null;

function majTimeline(){
  const avec=coureurs.filter(c=>c.avecTemps);
  if(!avec.length)timeline={debut:0,duree:0};
  else if(mode==='reel'){
    const d=Math.min(...avec.map(c=>c.t0)),f=Math.max(...avec.map(c=>c.t1));
    timeline={debut:d,duree:f-d};
  } else timeline={debut:0,duree:Math.max(...avec.map(c=>c.t1-depart(c)))};
  T=Math.min(T,timeline.duree);
  const cur=document.getElementById('curseur');
  cur.max=Math.round(timeline.duree/1000);cur.disabled=!timeline.duree;
  document.getElementById('btn-play').disabled=!timeline.duree;
  document.getElementById('duree').textContent=fmtDuree(timeline.duree);
  if(!timeline.duree&&lecture)pause();
  dessiner();
}

// Instant absolu (ms) de la course du coureur correspondant à la position T
// Heure de départ d'un coureur : passage au départ du circuit s'il est détecté, sinon début du GPX
const depart=c=>c.tDep??c.t0;
const instantCoureur=c=>mode==='reel'?timeline.debut+T:depart(c)+T;

// Indice du dernier point dont l'horaire est ≤ t (recherche dichotomique)
function indice(pts,t){
  let a=0,b=pts.length-1;
  if(t<=pts[0].t)return 0;
  if(t>=pts[b].t)return b;
  while(b-a>1){const m=(a+b)>>1;if(pts[m].t<=t)a=m;else b=m;}
  return a;
}
function position(c,t){
  const p=c.pts,i=indice(p,t),a=p[i],b=p[Math.min(i+1,p.length-1)];
  const k=(b.t>a.t&&t>a.t)?Math.min(1,(t-a.t)/(b.t-a.t)):0;
  return {i,lat:a.lat+(b.lat-a.lat)*k,lng:a.lng+(b.lng-a.lng)*k,d:a.d+(b.d-a.d)*k};
}

let derniereMajListe=0;
function dessiner(){
  const maintenant=performance.now(),majListe=maintenant-derniereMajListe>200||!lecture;
  if(majListe)derniereMajListe=maintenant;
  for(const c of coureurs){
    if(!estAffiche(c))continue;
    if(tronconSel!==null){dessinerTroncon(c);continue;}
    const live=majListe&&document.querySelector('[data-live="'+c.id+'"]');
    if(!c.avecTemps){ // pas d'horaire : trace entière, pas de replay
      c.trace.setLatLngs(c.pts);c.marque.setLatLng(c.pts[c.pts.length-1]);c.marque.setStyle({opacity:1,fillOpacity:1});
      if(live)live.textContent='';
      continue;
    }
    const t=instantCoureur(c),pos=position(c,t);
    let pts;
    if(modeTrace==='entiere')pts=c.pts;
    else if(modeTrace==='parcourue')pts=c.pts.slice(0,pos.i+1).concat([pos]);
    else {const j=indice(c.pts,t-(+modeTrace)*1000);pts=c.pts.slice(j+1,pos.i+1).concat([pos]);if(t-(+modeTrace)*1000>c.pts[0].t)pts.unshift(position(c,t-(+modeTrace)*1000));}
    c.trace.setLatLngs(pts);
    c.marque.setLatLng([pos.lat,pos.lng]);
    const t0=depart(c),avant=t<t0,fini=t>=c.t1;
    c.marque.setStyle({fillOpacity:avant?.35:1,opacity:avant?.5:1});
    if(live){
      const d0=c.passages&&c.passages[0]?c.passages[0].d:0;
      live.textContent=avant?'départ dans '+fmtDuree(t0-t):fmtDuree(Math.min(t,c.t1)-t0)+' · '+fmtDist(Math.max(0,pos.d-d0))+(fini?' · arrivé':'');
      live.classList.toggle('fini',fini);
    }
  }
  document.getElementById('horloge').textContent=!timeline.duree?'--:--:--':mode==='reel'?fmtHeure(timeline.debut+T):fmtDuree(T,true);
  if(!lecture||majListe)document.getElementById('curseur').value=Math.round(T/1000);
  if(majListe&&typeof majDuelLive==='function')majDuelLive();
}

function boucle(instant){
  if(!lecture)return;
  if(dernierInstant!==null)T+=(instant-dernierInstant)*vitesse;
  dernierInstant=instant;
  if(T>=timeline.duree){T=timeline.duree;dessiner();pause();return;}
  dessiner();
  requestAnimationFrame(boucle);
}
function lecturer(){
  if(!timeline.duree)return;
  if(T>=timeline.duree)T=0;
  if(tronconSel!==null)choisirTroncon(null);
  lecture=true;dernierInstant=null;
  majBoutonPlay();
  requestAnimationFrame(boucle);
}
function pause(){lecture=false;majBoutonPlay();dessiner();}
function lectureOuPause(){lecture?pause():lecturer();}
function majBoutonPlay(){
  document.getElementById('ic-play').hidden=lecture;
  document.getElementById('ic-pause').hidden=!lecture;
  const b=document.getElementById('btn-play');
  b.setAttribute('aria-label',lecture?'Pause':'Lecture');b.title=(lecture?'Pause':'Lecture')+' (espace)';
}
function allerA(s){if(tronconSel!==null)choisirTroncon(null);T=Math.max(0,Math.min(timeline.duree,s*1000));dernierInstant=null;dessiner();}

function setMode(m){
  if(m===mode)return;
  // On garde le même instant pour le premier coureur, autant que possible
  mode=m;
  document.getElementById('mode-reel').setAttribute('aria-pressed',String(m==='reel'));
  document.getElementById('mode-groupe').setAttribute('aria-pressed',String(m==='groupe'));
  T=0;
  majTimeline();
}
function setTrace(v){modeTrace=v;dessiner();}
function setNoms(v){
  noms=v;
  coureurs.forEach(c=>{if(!estAffiche(c))return;v?c.marque.openTooltip():c.marque.closeTooltip();});
}

// Clavier : espace = lecture/pause, flèches = ±10 s (±1 min avec Maj)
document.addEventListener('keydown',e=>{
  if(e.target.closest('input,select,textarea,button')&&e.key!=='Escape')return;
  if(e.key===' '){e.preventDefault();lectureOuPause();}
  else if(e.key==='ArrowRight'||e.key==='ArrowLeft'){
    if(!timeline.duree)return;
    e.preventDefault();
    allerA(T/1000+(e.key==='ArrowRight'?1:-1)*(e.shiftKey?60:10));
  } else if(e.key==='Escape'&&!document.getElementById('calage').hidden)fermerCalage();
  else if(e.key==='Escape'&&traceEnCours)terminerTrace();
});

// ── GLISSER-DÉPOSER ─────────────────────────────────────────────────────

(function(){
  const zone=document.querySelector('.an-carte'),depot=document.getElementById('depot');
  let n=0;
  zone.addEventListener('dragenter',e=>{e.preventDefault();n++;depot.hidden=false;});
  zone.addEventListener('dragover',e=>e.preventDefault());
  zone.addEventListener('dragleave',()=>{if(--n<=0){n=0;depot.hidden=true;}});
  zone.addEventListener('drop',e=>{
    e.preventDefault();n=0;depot.hidden=true;
    const f=[...e.dataTransfer.files];
    const gpx=f.filter(x=>/\.gpx$/i.test(x.name)),autres=f.filter(x=>!/\.gpx$/i.test(x.name));
    if(gpx.length)chargerGPX(gpx);
    if(autres.length)chargerFichierCarte(autres[0]);
  });
})();

majVide();

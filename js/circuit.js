// Circuit de CO : départ, postes, arrivée ; détection des passages ; temps intermédiaires.
// Chargé après analyse.js (utilise map, coureurs, distance, fmtDuree…).

'use strict';

const COUL_CIRCUIT='#B5179E';
const circuit={nom:'',postes:[],score:false};  // postes : {type:'depart'|'poste'|'arrivee', code, lat, lng} ; score : postes dans n'importe quel ordre
let circuitsImportes=null;          // circuits d'un fichier IOF XML (choix dans une liste)
const controlesIOF={};              // tous les postes connus (fichier des circuits) : code → {code,type,lat,lng}
let rayonDetection=25;              // mètres autour du poste
let traceEnCours=false;
let tronconSel=null;                // k : tronçon du poste k-1 au poste k
let affichageInter='temps';         // 'temps' ou 'itineraire'

map.createPane('circuit').style.zIndex=380;
const renduCircuit=L.svg({pane:'circuit',padding:0.5});
const calqueCircuit=L.layerGroup().addTo(map);

// Nom court d'un poste : D, 1, 2…, A
const etiquette=k=>{const p=circuit.postes[k];return p.type==='depart'?'D':p.type==='arrivee'?'A':String(k);};
const longueurDroite=k=>distance(circuit.postes[k-1],circuit.postes[k]);
function bornesCircuit(){return circuit.postes.length?L.latLngBounds(circuit.postes.map(p=>[p.lat,p.lng])):null;}

// ── DESSIN ──────────────────────────────────────────────────────────────

const RAYON_PX={depart:15,poste:13,arrivee:15};

function iconePoste(p,k,angle){
  const st='fill="none" stroke="'+COUL_CIRCUIT+'" stroke-width="2.5"';
  let svg;
  if(p.type==='depart')svg='<polygon points="15,0 -7.5,13 -7.5,-13" transform="rotate('+angle.toFixed(1)+')" '+st+' stroke-linejoin="round"/>';
  else if(p.type==='arrivee')svg='<circle r="10" '+st+'/><circle r="15" '+st+'/>';
  else svg='<circle r="13" '+st+'/>';
  return L.divIcon({
    className:'cc-sym'+(traceEnCours?' cc-edit':''),
    html:'<svg width="40" height="40" viewBox="-20 -20 40 40" aria-hidden="true">'+svg+'</svg>'+(p.type==='poste'?'<span class="cc-num">'+k+'</span>':''),
    iconSize:[40,40],iconAnchor:[20,20]
  });
}

function dessinerCircuit(){
  calqueCircuit.clearLayers();
  const P=circuit.postes;
  if(!P.length)return;
  const px=P.map(p=>map.latLngToLayerPoint(p));
  // Traits entre les postes, arrêtés au bord des symboles (pas de traits pour une course au score)
  for(let k=1;k<P.length&&!circuit.score;k++){
    const a=px[k-1],b=px[k],v=b.subtract(a),l=v.distanceTo(L.point(0,0));
    const ra=RAYON_PX[P[k-1].type]+2,rb=RAYON_PX[P[k].type]+2;
    if(l<=ra+rb)continue;
    const a2=a.add(v.multiplyBy(ra/l)),b2=b.subtract(v.multiplyBy(rb/l));
    L.polyline([map.layerPointToLatLng(a2),map.layerPointToLatLng(b2)],{
      color:COUL_CIRCUIT,weight:tronconSel===k?4:2.5,opacity:tronconSel!==null&&tronconSel!==k?.45:.95,
      renderer:renduCircuit,interactive:false
    }).addTo(calqueCircuit);
  }
  P.forEach((p,k)=>{
    const suiv=px[k+1]||px[k-1];
    const angle=suiv&&k<P.length-1?Math.atan2(suiv.y-px[k].y,suiv.x-px[k].x)*180/Math.PI:-90;
    const m=L.marker(p,{icon:iconePoste(p,circuit.score&&p.code?p.code:k,angle),pane:traceEnCours?'markerPane':'circuit',
      interactive:traceEnCours,draggable:traceEnCours,keyboard:false,title:traceEnCours?'Glisser pour déplacer, clic droit pour supprimer':''});
    if(traceEnCours){
      m.on('dragend',()=>{const ll=m.getLatLng();p.lat=ll.lat;p.lng=ll.lng;majCircuit();});
      m.on('contextmenu',()=>{P.splice(k,1);if(P[0])P[0].type='depart';majCircuit();majBandeau();});
    }
    m.addTo(calqueCircuit);
  });
}
map.on('zoomend',dessinerCircuit);

function majCircuit(){
  dessinerCircuit();
  majPassages();
  majResume();
}

function majResume(){
  const P=circuit.postes,n=P.filter(p=>p.type==='poste').length;
  let l=0;for(let k=1;k<P.length;k++)l+=longueurDroite(k);
  const plusieurs=circuitsImportes&&circuitsImportes.length>1;
  document.getElementById('circuit-resume').textContent=P.length<2?'':circuit.score?'Course au score · '+n+' poste'+(n>1?'s':''):
    (circuit.nom&&!plusieurs?circuit.nom+' · ':'')+n+' poste'+(n>1?'s':'')+' · '+fmtDist(l)+' à vol d\'oiseau';
  document.getElementById('chk-score').checked=circuit.score;
  document.getElementById('circuit-info').hidden=P.length<2||traceEnCours;
}

// ── TRACÉ À LA SOURIS ───────────────────────────────────────────────────

function commencerTrace(){
  if(traceEnCours)return;
  choisirTroncon(null);
  traceEnCours=true;
  const P=circuit.postes;
  if(P.length&&P[P.length-1].type==='arrivee')P[P.length-1].type='poste';
  map.doubleClickZoom.disable();
  map.getContainer().classList.add('cc-trace');
  document.getElementById('bandeau-trace').hidden=false;
  togglePanneau(false);
  majCircuit();majBandeau();
}
function terminerTrace(){
  if(!traceEnCours)return;
  traceEnCours=false;
  const P=circuit.postes;
  if(P.length>=2)P[P.length-1].type='arrivee';
  map.doubleClickZoom.enable();
  map.getContainer().classList.remove('cc-trace');
  document.getElementById('bandeau-trace').hidden=true;
  majCircuit();
  if(P.length>=2)toggleInter(true);
}
function annulerDernierPoste(){circuit.postes.pop();majCircuit();majBandeau();}
function majBandeau(){
  const P=circuit.postes;
  document.getElementById('bandeau-texte').textContent=!P.length?'Cliquez sur la carte pour placer le départ.':
    'Cliquez pour placer le poste '+P.length+'. Le dernier point placé sera l\'arrivée.';
  document.getElementById('bandeau-annuler').disabled=!P.length;
  document.getElementById('bandeau-terminer').disabled=P.length===1;
}
map.on('click',e=>{
  if(!traceEnCours)return;
  circuit.postes.push({type:circuit.postes.length?'poste':'depart',code:'',lat:e.latlng.lat,lng:e.latlng.lng});
  majCircuit();majBandeau();
});

function effacerCircuit(){
  circuit.postes=[];circuit.nom='';circuit.score=false;circuitsImportes=null;
  document.getElementById('sel-circuit').hidden=true;
  choisirTroncon(null);
  majCircuit();
}

// ── IMPORT / EXPORT IOF XML 3.0 ─────────────────────────────────────────

const enfant=(el,nom)=>{const e=el.getElementsByTagNameNS('*',nom)[0];return e?e.textContent.trim():'';};

function lireIOF(texte){
  const doc=new DOMParser().parseFromString(texte,'application/xml');
  if(doc.getElementsByTagName('parsererror').length)throw new Error('fichier XML illisible');
  const ctrl={};
  for(const el of doc.getElementsByTagNameNS('*','Control')){
    if(el.parentNode.localName!=='RaceCourseData')continue;
    const pos=el.getElementsByTagNameNS('*','Position')[0];
    ctrl[enfant(el,'Id')]={type:el.getAttribute('type')||'Control',
      lat:pos?parseFloat(pos.getAttribute('lat')):NaN,lng:pos?parseFloat(pos.getAttribute('lng')):NaN};
  }
  for(const [id,c] of Object.entries(ctrl))if(isFinite(c.lat)&&isFinite(c.lng))controlesIOF[id]={code:id,...c};
  const circuits=[...doc.getElementsByTagNameNS('*','Course')].map((co,i)=>({
    nom:enfant(co,'Name')||'Circuit '+(i+1),
    postes:[...co.getElementsByTagNameNS('*','CourseControl')].map(cc=>{
      const id=enfant(cc,'Control'),c=ctrl[id],ty=cc.getAttribute('type')||(c&&c.type);
      if(!c)throw new Error('poste '+id+' inconnu');
      if(!isFinite(c.lat)||!isFinite(c.lng))throw new Error('le poste '+id+' n\'a pas de position GPS (exportez en IOF XML 3.0 depuis une carte géoréférencée)');
      return {type:ty==='Start'?'depart':ty==='Finish'?'arrivee':'poste',code:id,lat:c.lat,lng:c.lng};
    })
  })).filter(c=>c.postes.length>=2);
  // Fichier sans circuit, seulement des postes : course au score (comme sur Livelox)
  if(!circuits.length){
    const tous=Object.entries(ctrl).filter(([,c])=>isFinite(c.lat)&&isFinite(c.lng))
      .map(([id,c])=>({type:c.type==='Start'?'depart':c.type==='Finish'?'arrivee':'poste',code:id,lat:c.lat,lng:c.lng}));
    const rang={depart:0,poste:1,arrivee:2};
    tous.sort((a,b)=>rang[a.type]-rang[b.type]);
    if(tous.filter(p=>p.type==='poste').length)circuits.push({nom:'Score',score:true,postes:tous});
  }
  if(!circuits.length)throw new Error('aucun circuit (format IOF XML 3.0 attendu)');
  return circuits;
}

async function importerCircuit(f){
  if(!f)return;
  try{
    circuitsImportes=lireIOF(await f.text());
    const sel=document.getElementById('sel-circuit');
    sel.innerHTML=circuitsImportes.map((c,i)=>'<option value="'+i+'">'+esc(c.nom)+'</option>').join('');
    sel.hidden=circuitsImportes.length<2;
    choisirCircuit(0);
    cadrer();
    toggleInter(true);
  }catch(e){alert('Circuit non chargé : '+e.message);}
}
function choisirCircuit(i){
  const c=circuitsImportes&&circuitsImportes[i];if(!c)return;
  if(traceEnCours)terminerTrace();
  choisirTroncon(null);
  circuit.nom=c.nom;circuit.postes=c.postes.map(p=>({...p}));circuit.score=!!c.score;
  majCircuit();
}

function exporterCircuit(){
  const P=circuit.postes;if(P.length<2)return;
  let n=30;
  const ids=P.map(p=>p.code||(p.type==='depart'?'S1':p.type==='arrivee'?'F1':String(++n)));
  const typeIOF=p=>p.type==='depart'?'Start':p.type==='arrivee'?'Finish':'Control';
  let l=0;for(let k=1;k<P.length;k++)l+=longueurDroite(k);
  const vus=new Set();
  const controles=P.map((p,k)=>{
    if(vus.has(ids[k]))return '';vus.add(ids[k]);
    return '    <Control'+(p.type!=='poste'?' type="'+typeIOF(p)+'"':'')+'><Id>'+esc(ids[k])+'</Id><Position lng="'+p.lng.toFixed(7)+'" lat="'+p.lat.toFixed(7)+'"/></Control>\n';
  }).join('');
  const xml='<?xml version="1.0" encoding="UTF-8"?>\n'+
    '<CourseData xmlns="http://www.orienteering.org/datastandard/3.0" iofVersion="3.0" createTime="'+new Date().toISOString()+'" creator="CartoCO France">\n'+
    '  <Event><Name>'+esc(circuit.nom||'Circuit')+'</Name></Event>\n  <RaceCourseData>\n'+controles+
    '    <Course>\n      <Name>'+esc(circuit.nom||'Circuit')+'</Name>\n      <Length>'+Math.round(l)+'</Length>\n'+
    P.map((p,k)=>'      <CourseControl type="'+typeIOF(p)+'"><Control>'+esc(ids[k])+'</Control></CourseControl>\n').join('')+
    '    </Course>\n  </RaceCourseData>\n</CourseData>\n';
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([xml],{type:'application/xml'}));
  a.download=(circuit.nom||'circuit').replace(/[^\w-]+/g,'_')+'.xml';
  document.body.appendChild(a);a.click();a.remove();
}

// ── DÉTECTION DES PASSAGES ──────────────────────────────────────────────
// Postes pris dans l'ordre : pour chacun, premier passage dans le rayon après le poste précédent,
// au point le plus proche du poste. Départ : sortie du cercle de départ. Poste jamais atteint : null.

function detecter(c){
  if(circuit.score)return detecterScore(c);
  const P=circuit.postes,pts=c.pts,n=pts.length,res=[];
  let s=0;
  for(const p of P){
    let best=-1,bestD=Infinity,dedans=false;
    for(let i=s;i<n;i++){
      const d=distance(pts[i],p);
      if(d<=rayonDetection){
        dedans=true;
        if(p.type==='depart')best=i;
        else if(d<bestD){best=i;bestD=d;}
      } else if(dedans)break;
    }
    if(best<0){res.push(null);continue;}
    res.push({i:best,t:pts[best].t,d:pts[best].d,j:res.length});
    s=best;
  }
  return res;
}

function majPassages(){
  const ok=circuit.postes.length>=2;
  for(const c of coureurs){
    c.horsCircuit=[];
    // Temps des puces si la trace est rattachée aux résultats et que les postes ont leurs codes, sinon détection GPS
    c.passages=!ok?null:c.resultat&&circuitAvecCodes()?passagesOfficiels(c):detecter(c);
    c.tDep=ok&&c.passages[0]&&c.passages[0].t!=null?c.passages[0].t:null;
  }
  renderInter();
  majTimeline();
}

// Course au score : départ = sortie du premier passage au départ, arrivée = dernier passage à l'arrivée,
// chaque poste = premier passage dans le rayon entre les deux, dans n'importe quel ordre
function detecterScore(c){
  const P=circuit.postes,pts=c.pts,n=pts.length,res=P.map(()=>null);
  const dans=(i,p)=>distance(pts[i],p)<=rayonDetection;
  const passage=(i,k)=>({i,t:pts[i].t,d:pts[i].d,j:k});
  let iDep=0,iFin=n-1;
  const kd=P.findIndex(p=>p.type==='depart'),ka=P.findIndex(p=>p.type==='arrivee');
  if(kd>=0){
    let best=-1,dedans=false;
    for(let i=0;i<n;i++){if(dans(i,P[kd])){dedans=true;best=i;}else if(dedans)break;}
    if(best>=0){res[kd]=passage(best,kd);iDep=best;}
  }
  if(ka>=0){
    let i=n-1;
    while(i>iDep&&!dans(i,P[ka]))i--;
    if(i>iDep){
      while(i-1>iDep&&dans(i-1,P[ka]))i--;
      let best=i;
      for(let x=i;x<n&&dans(x,P[ka]);x++)if(distance(pts[x],P[ka])<distance(pts[best],P[ka]))best=x;
      res[ka]=passage(best,ka);iFin=best;
    }
  }
  P.forEach((p,k)=>{
    if(p.type!=='poste')return;
    let best=-1,bd=Infinity,dedans=false;
    for(let i=iDep;i<=iFin;i++){
      const d=distance(pts[i],p);
      if(d<=rayonDetection){dedans=true;if(d<bd){bd=d;best=i;}}
      else if(dedans)break;
    }
    if(best>=0)res[k]=passage(best,k);
  });
  return res;
}

function setScore(v){
  circuit.score=!!v;
  choisirTroncon(null);
  majCircuit();
}

// Tableau d'une course au score : postes pointés, temps, ordre de passage
function renderScore(zone){
  const P=circuit.postes,postes=P.map((p,k)=>({p,k})).filter(x=>x.p.type==='poste'),N=postes.length;
  const kd=P.findIndex(p=>p.type==='depart'),ka=P.findIndex(p=>p.type==='arrivee');
  const lignes=coureurs.filter(c=>c.passages&&dansCategorie(c)).map(c=>{
    const pa=c.passages,dep=kd>=0?pa[kd]:null,fin=ka>=0?pa[ka]:null;
    const cle=x=>pa[x.k].t??pa[x.k].i;
    const vus=postes.filter(x=>pa[x.k]).sort((a,b)=>cle(a)-cle(b));
    const r=c.resultat,officiel=!!(r&&pa.some(p=>p&&p.officiel));
    return {c,n:vus.length,ordre:vus.map(x=>x.p.code||String(x.k)),
      total:officiel?(r.statut==='OK'?r.temps:null):dep&&fin&&dep.t!=null&&fin.t!=null?fin.t-dep.t:null,
      dist:dep&&fin&&!(fin.officiel&&!c.avecTemps)?fin.d-dep.d:null};
  });
  const source=lignes.some(l=>l.c.passages.some(p=>p&&p.officiel))?'Temps des puces électroniques':'Temps GPS : passages à moins de '+rayonDetection+' m des postes';
  document.getElementById('inter-source').textContent=source;
  if(!lignes.length){zone.innerHTML='<p class="an-aide inter-vide">Ajoutez des traces GPX pour voir les temps.</p>';return;}
  lignes.sort((a,b)=>(b.n-a.n)||((a.total??Infinity)-(b.total??Infinity)));
  let h='<table class="inter inter-score"><thead><tr><th class="col-nom" scope="col">Coureur</th><th scope="col">Postes<small>sur '+N+'</small></th><th scope="col">Temps</th><th scope="col">Distance</th><th scope="col" class="col-ordre">Ordre de passage</th></tr></thead><tbody>';
  lignes.forEach((l,i)=>{
    h+='<tr><th scope="row" class="col-nom"><span class="inter-place">'+(i+1)+'</span><span class="inter-pastille" style="background:'+esc(l.c.couleur)+'"></span>'+esc(l.c.nom)+'</th>'+
      '<td class="total"><b>'+l.n+'</b></td><td class="total"><b>'+(l.total!=null?fmtDuree(l.total):'—')+'</b></td>'+
      '<td class="total">'+(l.dist!=null?fmtDist(l.dist):'—')+'</td>'+
      '<td class="col-ordre">'+(l.ordre.length?l.ordre.map(esc).join(' → '):'—')+'</td></tr>';
  });
  zone.innerHTML=h+'</tbody></table>';
}

// Résultats d'un coureur : temps et longueur de chaque tronçon, temps cumulé
// Un tronçon compte si ses deux postes se suivent sur le circuit du coureur (variantes)
function resultats(c){
  const pa=c.passages,n=circuit.postes.length-1,dep=pa[0],troncons=[],hors=c.horsCircuit||[];
  for(let k=1;k<=n;k++){
    const a=pa[k-1],b=pa[k],suivis=a&&b&&b.j===a.j+1;
    troncons.push({
      t:suivis&&a.t!=null&&b.t!=null?b.t-a.t:null,
      d:suivis&&!(b.officiel&&!c.avecTemps)?b.d-a.d:null, // pas de longueur sans horaire GPS pour situer la puce
      cumul:dep&&b&&dep.t!=null&&b.t!=null?b.t-dep.t:null,
      manque:!b&&!hors[k],
      hors:!!hors[k-1]||!!hors[k]||!!(a&&b&&!suivis)
    });
  }
  const fin=pa[n],r=c.resultat,officiel=!!(r&&pa.some(p=>p&&p.officiel));
  return {c,troncons,officiel,
    complet:officiel?r.statut==='OK':pa.every(Boolean),
    statut:officiel?r.statut:null,
    total:officiel?(r.statut==='OK'?r.temps:null):troncons[n-1].cumul,
    dist:dep&&fin?fin.d-dep.d:null};
}

// ── TABLEAU DES INTERMÉDIAIRES ──────────────────────────────────────────

function toggleInter(ouvrir){
  const el=document.getElementById('inter'),btn=document.getElementById('btn-inter');
  if(ouvrir===undefined)ouvrir=el.hidden;
  if(btn.disabled)ouvrir=false;
  el.hidden=!ouvrir;
  btn.setAttribute('aria-expanded',String(ouvrir));
  btn.classList.toggle('active',ouvrir);
  map.invalidateSize();
  if(ouvrir&&vueBas==='duel')renderDuel(); // largeur du graphique
  majDuelEtat();
}
function setAffichageInter(v){
  affichageInter=v;
  document.getElementById('inter-temps').setAttribute('aria-pressed',String(v==='temps'));
  document.getElementById('inter-itin').setAttribute('aria-pressed',String(v==='itineraire'));
  renderInter();
}

function renderInter(){
  renderDuel();
  const P=circuit.postes,n=P.length-1,btn=document.getElementById('btn-inter'),zone=document.getElementById('inter-table');
  btn.disabled=n<1;
  if(n<1){toggleInter(false);zone.innerHTML='';return;}
  document.getElementById('inter-itin').parentNode.hidden=circuit.score;
  document.getElementById('troncon-info').hidden=circuit.score;
  if(circuit.score)return renderScore(zone);
  const lignes=coureurs.filter(c=>c.passages&&dansCategorie(c)).map(resultats);
  const source=lignes.some(l=>l.officiel)?'Temps des puces électroniques':'Temps GPS : passages à moins de '+rayonDetection+' m des postes';
  document.getElementById('inter-source').textContent=source;
  if(!lignes.length){zone.innerHTML='<p class="an-aide inter-vide">Ajoutez des traces GPX pour voir les temps.</p>';return;}
  const temps=affichageInter==='temps';
  const val=x=>x?(temps?x.t:x.d):null;
  const valTotal=l=>temps?l.total:l.dist;
  // Rangs par tronçon et au total (coureurs complets seulement pour le total)
  const classement=k=>lignes.map(l=>val(l.troncons[k])).filter(v=>v!=null).sort((a,b)=>a-b);
  const rangs=[...Array(n)].map((_,k)=>classement(k));
  const cle=l=>l.total??(l.dist!=null?1e12+l.dist:null); // au temps ; à défaut d'horaire, à la longueur
  const rangsTotal=lignes.filter(l=>l.complet&&cle(l)!=null).map(cle).sort((a,b)=>a-b);
  lignes.sort((a,b)=>(b.complet-a.complet)||((cle(a)??Infinity)-(cle(b)??Infinity)));
  let droitTotal=0;for(let k=1;k<=n;k++)droitTotal+=longueurDroite(k);

  const pct=(d,droit)=>{const r=Math.round((d/droit-1)*100);return (r>0?'+':'')+r+' %';};
  const cellule=(x,k,droit)=>{
    if(x&&x.hors)return '<td class="vide" title="Tronçon absent du circuit de ce coureur (variante)">var.</td>';
    if(x&&x.manque)return '<td class="pm" title="Poste manquant">PM</td>';
    const v=val(x);
    if(v==null)return '<td class="vide">—</td>';
    const r=rangs[k].indexOf(v)+1;
    return '<td class="'+(r===1&&rangs[k].length>1?'best':'')+(tronconSel===k+1?' sel':'')+'" onclick="choisirTroncon('+(k+1)+')">'+
      (temps?'<b>'+fmtDuree(v)+'</b><sup>'+r+'</sup><small>'+(x.cumul!=null?fmtDuree(x.cumul):'')+'</small>'
            :'<b>'+Math.round(v)+' m</b><sup>'+r+'</sup><small>'+pct(v,droit)+'</small>')+'</td>';
  };
  let h='<table class="inter"><thead><tr><th class="col-nom" scope="col">Coureur</th><th scope="col">'+(temps?'Temps':'Longueur')+'<small>'+(temps?'':fmtDist(droitTotal))+'</small></th>';
  for(let k=1;k<=n;k++)
    h+='<th scope="col" class="cc-leg'+(tronconSel===k?' sel':'')+'" tabindex="0" role="button" aria-pressed="'+(tronconSel===k)+'" title="Comparer les itinéraires de ce tronçon" onclick="choisirTroncon('+k+')" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();choisirTroncon('+k+')}">'+
      etiquette(k-1)+'–'+etiquette(k)+'<small>'+fmtDist(longueurDroite(k))+'</small></th>';
  h+='</tr></thead><tbody>';
  for(const l of lignes){
    const vt=valTotal(l),r=l.complet&&cle(l)!=null?rangsTotal.indexOf(cle(l))+1:null;
    h+='<tr><th scope="row" class="col-nom"><span class="inter-place">'+(r||'')+'</span><span class="inter-pastille" style="background:'+esc(l.c.couleur)+'"></span>'+esc(l.c.nom)+'</th>';
    h+=!l.complet?'<td class="pm" title="'+esc(l.statut?TITRES_STATUT[l.statut]||l.statut:'Poste(s) manquant(s)')+'">'+esc(l.statut?libelleStatut(l.statut):'PM')+'</td>':
      vt==null?'<td class="vide">—</td>':
      '<td class="total"><b>'+(temps?fmtDuree(vt):fmtDist(vt))+'</b>'+(temps?'':'<small>'+pct(vt,droitTotal)+'</small>')+'</td>';
    l.troncons.forEach((x,k)=>{h+=cellule(x,k,longueurDroite(k+1));});
    h+='</tr>';
  }
  zone.innerHTML=h+'</tbody></table>';
}

// ── COMPARAISON D'ITINÉRAIRES SUR UN TRONÇON ────────────────────────────

function choisirTroncon(k){
  if(k!==null&&k===tronconSel)k=null; // re-cliquer : retour au replay
  tronconSel=k;
  if(k!==null){
    if(lecture)pause();
    // Cadrage sur les deux postes et les itinéraires
    let b=L.latLngBounds([circuit.postes[k-1],circuit.postes[k]]);
    for(const c of coureurs){
      const a=c.passages&&c.passages[k-1],z=c.passages&&c.passages[k];
      if(estAffiche(c)&&a&&z)c.pts.slice(a.i,z.i+1).forEach(p=>b.extend(p));
    }
    map.fitBounds(b,{padding:[50,50],maxZoom:18});
  } else coureurs.forEach(c=>{if(estAffiche(c)&&noms)c.marque.openTooltip();});
  document.getElementById('troncon-info').textContent=k!==null?'Tronçon '+etiquette(k-1)+'–'+etiquette(k)+' : cliquez de nouveau pour revenir au replay.':'Cliquez un tronçon pour comparer les itinéraires.';
  dessinerCircuit();
  renderInter();
  dessiner();
}

function dessinerTroncon(c){
  const a=c.passages&&c.passages[tronconSel-1],b=c.passages&&c.passages[tronconSel];
  c.trace.setLatLngs(a&&b?c.pts.slice(a.i,b.i+1):[]);
  c.marque.setStyle({opacity:0,fillOpacity:0});
  c.marque.closeTooltip();
}

function setRayon(v){rayonDetection=+v;majPassages();}

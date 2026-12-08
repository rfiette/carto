// Filtres (barre du haut), listes déroulantes multi-choix, recherche, liste des cartes, tiroir mobile.
// ── DROPDOWN ENGINE ──────────────────────────────────────────────────────────
const DS={};
// keepOrder : garder l'ordre fourni (ex. échelles triées numériquement) au lieu du tri alphabétique
function initDrop(id,items,cb,desc,keepOrder){
  if(!DS[id])DS[id]=new Set();
  const list=document.getElementById(id+'-list');if(!list)return;
  let sorted=[...items].filter(Boolean);
  if(!keepOrder)sorted.sort();
  if(desc)sorted=sorted.reverse();
  list._items=sorted;list._cb=cb;
  renderDropList(id,list._q||'');updateDropLabel(id);
}
function renderDropList(id,q){
  const list=document.getElementById(id+'-list');if(!list)return;
  list._q=q;
  const f=q?list._items.filter(v=>v.toLowerCase().includes(q.toLowerCase())):list._items;
  const html=[];
  f.forEach(v=>{
    const chk=DS[id]&&DS[id].has(v)?'checked':'';
    const safe=v.replace(/&/g,'&amp;').replace(/"/g,'&quot;');
    const cbId='cb-'+id+'-'+v.length+'_'+Math.abs(v.split('').reduce((a,c)=>a+c.charCodeAt(0),0));
    html.push('<div class="msdrop-item"><input type="checkbox" id="'+cbId+'" data-dropid="'+id+'" value="'+safe+'" '+chk+' onchange="onDCEvt(this)"><label for="'+cbId+'">'+esc(v)+'</label></div>');
  });
  list.innerHTML=html.join('')||'<div class="msdrop-vide">Aucun choix</div>';
}
function filterDropItems(id,q){renderDropList(id,q);}
function onDCEvt(cb){
  const id=cb.getAttribute('data-dropid');
  onDC(id,cb);
}
function onDC(id,cb){
  if(!DS[id])DS[id]=new Set();
  cb.checked?DS[id].add(cb.value):DS[id].delete(cb.value);
  updateDropLabel(id);
  const list=document.getElementById(id+'-list');if(list&&list._cb)list._cb();
}
const DROP_LBL={'drop-ligue-sb':'Ligue','drop-dept-sb':'Département','drop-spe-sb':'Spécialité','drop-ech-sb':'Échelle','drop-carto-sb':'Cartographe',
  'drop-ligue-mt':'Ligues','drop-dept-mt':'Tous depts','drop-spe-mt':'Spécialités','drop-ech-mt':'Échelles','drop-niv-mt':'Niveaux','drop-carto-mt':'Cartographes','drop-annee-mt':'Années'};
function updateDropLabel(id){
  const n=DS[id]?DS[id].size:0;
  const base=DROP_LBL[id]||'Tous';
  // Un seul choix : on l'affiche (ex. « 13 — Bouches-du-Rhône ») ; plusieurs : leur nombre
  const lbl=document.getElementById(id+'-label');if(lbl)lbl.textContent=n===1?[...DS[id]][0]:n?base+' · '+n:base;
  const cnt=document.getElementById(id+'-count');if(cnt)cnt.textContent=n+' sél.';
  const btn=document.querySelector('#'+id+'>.msdrop-btn');if(btn)btn.classList.toggle('sel',n>0);
}
// Vider une liste sans relancer le filtrage (on filtre une seule fois après)
function viderDrop(id){DS[id]=new Set();renderDropList(id,'');updateDropLabel(id);}
function clearDrop(id){
  viderDrop(id);
  const list=document.getElementById(id+'-list');if(list&&list._cb)list._cb();
}
function fermerDrops(){
  document.querySelectorAll('.msdrop-panel.open').forEach(p=>{p.classList.remove('open');const b=p.previousElementSibling;if(b){b.classList.remove('open');b.setAttribute('aria-expanded','false');}});
}
function toggleDrop(id){
  const panel=document.getElementById(id+'-panel');if(!panel)return;
  const wasOpen=panel.classList.contains('open');
  fermerDrops();
  if(!wasOpen){
    panel.classList.add('open');
    const b=panel.previousElementSibling;if(b){b.classList.add('open');b.setAttribute('aria-expanded','true');}
    setTimeout(()=>{const i=panel.querySelector('input[type=text]');if(i)i.focus();},50);
  }
}
function matchDrop(id,value){
  const sel=DS[id];if(!sel||sel.size===0)return true;
  if(!value)return false;
  const vals=value.split(/[,;]/).map(v=>v.trim());
  for(const s of sel){if(vals.some(v=>v===s))return true;}
  return false;
}
// Codes des départements choisis dans une liste « NN — Nom »
function deptsChoisis(id){return new Set([...(DS[id]||[])].map(v=>v.split(' — ')[0]));}
document.addEventListener('click',e=>{if(!e.target.closest('.msdrop'))fermerDrops();});

// ── FILTRES ──────────────────────────────────────────────────────────────────
function echellesTriees(){return [...echelles].filter(Boolean).sort((a,b)=>(parseInt(a.split('/')[1])||0)-(parseInt(b.split('/')[1])||0));}
function majFiltresDyn(){
  const deptItems=DEPTS.map(d=>d+' — '+(NDEPT[d]||d));
  majLigues();
  initDrop('drop-dept-sb',deptItems,()=>filtrer());
  initDrop('drop-spe-sb',specialites,()=>filtrer());
  initDrop('drop-ech-sb',echellesTriees(),()=>filtrer(),false,true);
  initDrop('drop-carto-sb',cartographes,()=>filtrer());
  initDrop('drop-ligue-mt', [...Object.entries(LIGUES).map(([c,l])=>c+' — '+l.nom).sort(), 'AU — Autres'], ()=>renderTableau());
  initDrop('drop-dept-mt',deptItems,()=>renderTableau());
  initDrop('drop-spe-mt',specialites,()=>renderTableau());
  initDrop('drop-ech-mt',echellesTriees(),()=>renderTableau(),false,true);
  initDrop('drop-niv-mt',niveaux,()=>renderTableau());
  initDrop('drop-carto-mt',cartographes,()=>renderTableau());
  initDrop('drop-annee-mt',annees,()=>renderTableau(),true);
}

function getFiltrees(){
  const q=document.getElementById('search').value.toLowerCase().trim();
  const selDepts=deptsChoisis('drop-dept-sb');
  return cartes.filter(f=>{
    const p=f.properties;
    if(p.obsolete&&!showObs)return false;
    if(!p.obsolete&&!showAct)return false;
    if(selDepts.size>0&&!selDepts.has(p._dept))return false;
    if(!matchLigue(p._dept))return false;
    if(!matchDrop('drop-spe-sb',p.specialite))return false;
    if(!matchDrop('drop-ech-sb',p.echelle))return false;
    if(!matchDrop('drop-carto-sb',p.cartographes))return false;
    if(q&&!texteRecherche(p).includes(q))return false;
    return true;
  });
}

// Regroupe les appels pendant la frappe (évite de tout recalculer à chaque lettre)
const _timers={};
function differer(cle,fn,ms=180){clearTimeout(_timers[cle]);_timers[cle]=setTimeout(fn,ms);}
function filtrerDiffere(){differer('carte',filtrer);}

function filtrer(){
  clearTimeout(_timers.carte);
  filtrees=getFiltrees();
  if(showObs)creerCalquesObs();
  // Ne toucher qu'aux polygones dont la visibilité change
  if(geoLayer){
    const vis=new Set(filtrees.map(f=>f.properties._uid));
    eachCarteLayer(l=>{
      const v=vis.has(l.feature.properties._uid);
      if(l._vis===v)return;
      const el=l.getElement?.();if(!el)return;
      l._vis=v;el.style.display=v?'':'none';
    });
  }
  document.getElementById('rcnt').textContent=filtrees.length.toLocaleString('fr-FR');
  document.getElementById('rcnt-mob').textContent=filtrees.length.toLocaleString('fr-FR');
  listeMax=LISTE_PAS;
  renderListe();
  // Si le tableau ou les stats sont ouverts, les rafraîchir
  if(document.getElementById('modal').classList.contains('open')){
    if(currentTab==='tableau') renderTableau();
    else if(currentTab==='courses') renderCoursesTab();
    else renderStats();
  }
}

// ── LISTE DES CARTES (colonne de gauche) ──────────────────────────────────────
const LISTE_PAS=200;
let listeMax=LISTE_PAS;
function trierListe(data){
  const tri=document.getElementById('tri').value;
  const lib=p=>(p.nom||p.numero||'').trim();
  const nom=(a,b)=>lib(a.properties).localeCompare(lib(b.properties),'fr');
  if(tri==='nom')return data.sort(nom);
  if(tri==='surface')return data.sort((a,b)=>(b.properties.surface_num||0)-(a.properties.surface_num||0)||nom(a,b));
  return data.sort((a,b)=>(parseInt(b.properties.annee)||0)-(parseInt(a.properties.annee)||0)||nom(a,b));
}
function ligneListe(p){
  const actif=activeL&&activeL.feature.properties._uid===p._uid;
  const sous=[p.numero,p.commune,p._dept].filter(Boolean).map(esc).join(' · ');
  return '<button class="lrow'+(p.obsolete?' obs':'')+(actif?' on':'')+'" data-id="'+esc(p._uid)+'">'
    +'<span class="lrow-txt"><span class="lrow-nom">'+esc(p.nom||p.numero||'—')+'</span><span class="lrow-sous">'+sous+'</span></span>'
    +'<span class="lrow-ech">'+esc(p.echelle||'—')+'</span>'
    +'<span class="lrow-an">'+esc(p.annee||'—')+'</span>'
    +'<span class="lrow-st"><span class="badge-'+(p.obsolete?'obs">Obsolète':'act">Active')+'</span></span>'
    +'</button>';
}
function renderListe(){
  const box=document.getElementById('liste');if(!box)return;
  if(!filtrees.length){
    box.innerHTML=cartes.length?'<div class="liste-vide"><p>Aucune carte ne correspond aux filtres.</p><button class="breset" onclick="reset()">Réinitialiser les filtres</button></div>'
      :'<div class="liste-vide"><p>Chargement des cartes…</p></div>';
    return;
  }
  const data=trierListe(filtrees.slice());
  const reste=data.length-listeMax;
  box.innerHTML=data.slice(0,listeMax).map(f=>ligneListe(f.properties)).join('')
    +(reste>0?'<button class="liste-plus" onclick="listeMax+=LISTE_PAS;renderListe()">Afficher '+Math.min(reste,LISTE_PAS)+' de plus <span>('+reste.toLocaleString('fr-FR')+' restantes)</span></button>':'');
}
// Ligne de la carte sélectionnée surlignée dans la liste
function marquerLigneActive(uid){
  document.querySelectorAll('#liste .lrow.on').forEach(r=>r.classList.remove('on'));
  if(!uid)return;
  const r=document.querySelector('#liste .lrow[data-id="'+CSS.escape(uid)+'"]');
  if(r)r.classList.add('on');
}
// Clavier : flèche bas de la recherche vers la liste, puis flèches dans la liste (Entrée ouvre la carte)
document.getElementById('search').addEventListener('keydown',e=>{
  if(e.key==='ArrowDown'){const r=document.querySelector('#liste .lrow');if(r){e.preventDefault();r.focus();}}
});
document.getElementById('liste').addEventListener('keydown',e=>{
  const r=e.target.closest('.lrow');if(!r||(e.key!=='ArrowDown'&&e.key!=='ArrowUp'))return;
  e.preventDefault();
  const v=e.key==='ArrowDown'?r.nextElementSibling:r.previousElementSibling;
  if(v&&v.matches('.lrow'))v.focus();else if(e.key==='ArrowUp')document.getElementById('search').focus();
});
document.getElementById('liste').addEventListener('click',e=>{
  const r=e.target.closest('.lrow');if(!r)return;
  toggleSidebar(false);selectZoom(r.dataset.id);
});

// Tiroir des filtres et de la liste (mobile)
function toggleSidebar(open){
  const sb=document.getElementById('sidebar');
  if(open===undefined)open=!sb.classList.contains('open');
  sb.classList.toggle('open',open);
  document.getElementById('sb-backdrop').classList.toggle('open',open);
  const btn=document.getElementById('btn-filtres');
  btn.classList.toggle('active',open);btn.setAttribute('aria-expanded',String(open));
  if(!open)document.getElementById('search').blur();
}

function majPillsStatut(){
  const a=document.getElementById('p-act'),o=document.getElementById('p-obs');
  a.className='pill'+(showAct?' ag':'');a.setAttribute('aria-pressed',String(showAct));
  o.className='pill'+(showObs?' ao':'');o.setAttribute('aria-pressed',String(showObs));
}
function toggleStatut(type,btn){
  if(type==='act')showAct=!showAct;
  else{showObs=!showObs;if(showObs&&!obsCharges)chargerObs();}
  majPillsStatut();
  filtrer();
}

function reset(){
  document.getElementById('search').value='';
  ['drop-ligue-sb','drop-dept-sb','drop-spe-sb','drop-ech-sb','drop-carto-sb'].forEach(viderDrop);
  document.querySelectorAll('.fbar .msdrop-search input').forEach(i=>{i.value='';});
  filtrer();
}

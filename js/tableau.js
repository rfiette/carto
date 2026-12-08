// Fenêtre tableau : synchro des filtres, tableau des cartes, stats, tableau des courses, export.
// ── MODAL ────────────────────────────────────────────────────────────────────
function ouvrirModal(tab){
  appliquerFiltresCarteVersTableau();
  document.getElementById('modal').classList.add('open');
  switchTab(tab||'tableau');
}

// ── SYNCHRO FILTRES CARTE ↔ TABLEAU ──
// Filtres communs : recherche, statut, ligue, département, spécialité, échelle, cartographe.
// Filtres propres au tableau (niveau, année, polygone) : conservés d'une ouverture à l'autre.
function setDrop(id,values){
  DS[id]=new Set(values);updateDropLabel(id);renderDropList(id,'');
}
function setSelectValues(id,values){
  const sel=document.getElementById(id);if(!sel)return;
  [...sel.options].forEach(o=>{o.selected=values.has(o.value);});
}
function appliquerFiltresCarteVersTableau(){
  document.getElementById('mt-search').value=document.getElementById('search').value.trim();
  document.getElementById('mt-statut').value=(showAct&&!showObs)?'active':(!showAct&&showObs)?'obsolete':'';
  setDrop('drop-ligue-mt',DS['drop-ligue-sb']||[]);
  setDrop('drop-dept-mt',[...getSelectedValues('f-dept')].map(d=>d+' — '+(NDEPT[d]||d)));
  setDrop('drop-spe-mt',filtresSpe);
  setDrop('drop-ech-mt',getSelectedValues('f-ech'));
  setDrop('drop-carto-mt',getSelectedValues('f-carto'));
}

function fermerModal(){
  document.getElementById('modal').classList.remove('open');
  document.querySelectorAll('header .hbtn[data-tab]').forEach(b=>b.classList.remove('active'));
  // Appliquer les filtres tableau à la carte
  appliquerFiltresTableauVersCarte();
}

function appliquerFiltresTableauVersCarte(){
  document.getElementById('search').value=document.getElementById('mt-search').value.trim();
  const statut=document.getElementById('mt-statut').value;
  showAct=statut!=='obsolete';
  showObs=statut!=='active';
  document.getElementById('p-act').className='pill'+(showAct?' ag':'');
  document.getElementById('p-obs').className='pill'+(showObs?' ao':'');
  if(showObs&&!obsCharges)chargerObs();
  setDrop('drop-ligue-sb',DS['drop-ligue-mt']||[]);
  setSelectValues('f-dept',new Set([...(DS['drop-dept-mt']||[])].map(v=>v.split(' — ')[0])));
  filtresSpe=new Set(DS['drop-spe-mt']||[]);
  document.querySelectorAll('#p-spe .pill').forEach(el=>el.className='pill'+(filtresSpe.has(el.getAttribute('data-spe'))?' aa':''));
  setSelectValues('f-ech',new Set(DS['drop-ech-mt']||[]));
  setSelectValues('f-carto',new Set(DS['drop-carto-mt']||[]));
  filtrer();
}
// Boutons de l'en-tête : ouvrir le tableau, ou changer d'onglet s'il est déjà ouvert
function naviguer(tab){
  if(document.getElementById('modal').classList.contains('open')){
    if(currentTab===tab)fermerModal();else switchTab(tab);
  } else ouvrirModal(tab);
}
function fermerModalSiOuvert(){
  if(document.getElementById('modal').classList.contains('open'))fermerModal();
}

function switchTab(tab){
  currentTab=tab;
  document.getElementById('modal-title').textContent={tableau:'Tableau des cartes',courses:'Tableau des courses',stats:'Statistiques'}[tab]||'Tableau';
  document.querySelectorAll('header .hbtn[data-tab]').forEach(b=>b.classList.toggle('active',b.dataset.tab===tab));
  document.querySelectorAll('.modal-view').forEach(v=>v.classList.remove('active'));
  document.getElementById('view-'+tab).classList.add('active');
  document.getElementById('modal-filters').style.display=tab==='tableau'?'flex':'none';
  document.getElementById('courses-filters').style.display=tab==='courses'?'flex':'none';
  if(tab==='tableau'){
    renderTableau();
  } else if(tab==='courses'){
    initCoursesFilters();
    renderCoursesTab();
  } else {
    document.getElementById('modal-count').textContent='';
    renderStats();
  }
}

// ── TABLEAU ──────────────────────────────────────────────────────────────────
function getDataTableau(){
  const q=document.getElementById('mt-search').value.toLowerCase().trim();
  // Lire les départements depuis le dropdown multi
  const selDeptMt=DS['drop-dept-mt'];
  const statut=document.getElementById('mt-statut').value;
  const poly=document.getElementById('mt-poly').value;
  // Partir de TOUTES les cartes (inclut sans polygone) + appliquer filtres sidebar + filtres tableau
  return cartes.filter(f=>{
    const p=f.properties;
    if(statut==='active'&&p.obsolete)return false;
    if(statut==='obsolete'&&!p.obsolete)return false;
    // "Act. + Obs." (statut vide) → tout afficher, sans tenir compte de la sidebar
    if(poly==='avec'&&!f.geometry)return false;
    if(poly==='sans'&&f.geometry)return false;
    // Filtre ligue tableau
    const selLigueMt=DS['drop-ligue-mt'];
    if(selLigueMt&&selLigueMt.size>0){
      const ld=DEPT_LIGUE[p._dept]||[];
      let ok=false;
      for(const s of selLigueMt){const code=s.split(' — ')[0];if(code==='AU'&&ld.length===0){ok=true;break;}else if(ld.includes(code)){ok=true;break;}}
      if(!ok)return false;
    }
    // Filtre département multi
    if(selDeptMt&&selDeptMt.size>0){
      const deptCodes=new Set([...selDeptMt].map(s=>s.split(' — ')[0]));
      if(!deptCodes.has(p._dept))return false;
    }
    if(!matchDrop('drop-spe-mt',p.specialite))return false;
    if(!matchDrop('drop-ech-mt',p.echelle))return false;
    if(!matchDrop('drop-carto-mt',p.cartographes))return false;
    const selNiv=DS['drop-niv-mt'];
    if(selNiv&&selNiv.size>0){const vals=(p.niveau||'').split(/[,;]/).map(v=>v.trim());let ok=false;for(const s of selNiv){if(vals.some(v=>v===s)){ok=true;break;}}if(!ok)return false;}
    if(!matchDrop('drop-annee-mt',p.annee))return false;
    if(q&&!texteRecherche(p).includes(q))return false;
    return true;
  });
}

function sortTableau(col){
  if(sortCol===col)sortDir*=-1;else{sortCol=col;sortDir=1;}
  document.querySelectorAll('.dtable th').forEach(th=>{th.className='';if(th.getAttribute('onclick')==="sortTableau('"+col+"')")th.className=sortDir===1?'sort-asc':'sort-desc';});
  renderTableau();
}

function renderTableau(){
  _tableauData=getDataTableau();
  _tableauData.sort((a,b)=>{
    if(sortCol==='surface_num')return(a.properties.surface_num-b.properties.surface_num)*sortDir;
    if(sortCol==='annee')return((parseInt(a.properties.annee)||0)-(parseInt(b.properties.annee)||0))*sortDir;
    const va=(a.properties[sortCol]||'').toString().toLowerCase();
    const vb=(b.properties[sortCol]||'').toString().toLowerCase();
    return va<vb?-sortDir:va>vb?sortDir:0;
  });
  const MAX=2000,slice=_tableauData.slice(0,MAX);
  document.getElementById('modal-count').textContent=_tableauData.length+' cartes';
  document.getElementById('modal-footer').textContent=_tableauData.length+' cartes'+(_tableauData.length>MAX?' (max '+MAX+')':'');
  document.getElementById('tbody').innerHTML=slice.map(f=>{
    const p=f.properties;
    const surf=p.surface_num?p.surface_num.toFixed(2)+' km²':'—';
    const miniSrc=MINI_URL+(p.obsolete?p._dept+'_obsoletes':p._dept)+'/'+p.id_ffco+'.png';
    return '<tr role="button" tabindex="0" data-mini="'+esc(miniSrc)+'" onclick="fermerModal();selectZoom('+jsArg(p._uid)+')">'
      +'<td title="'+esc(p.nom)+'">'+esc(p.nom||'—')+'</td>'
      +'<td>'+esc(p._dept)+'</td>'
      +'<td>'+esc(p.specialite||'—')+'</td>'
      +'<td>'+esc(p.echelle||'—')+'</td>'
      +'<td>'+esc(p.annee||'—')+'</td>'
      +'<td style="text-align:right;font-family:var(--mono)">'+surf+'</td>'
      +'<td>'+esc(p.commune||'—')+'</td>'
      +'<td title="'+esc(p.cartographes)+'">'+esc(p.cartographes||'—')+'</td>'
      +'<td>'+esc(p.niveau||'—')+'</td>'
      +'<td>'+esc(p.format||'—')+'</td>'
      +'<td>'+esc(p.numero||'—')+'</td>'
      +'<td>'+(p.obsolete?'<span class="badge-obs">Obs.</span>':'<span class="badge-act">Active</span>')+'</td>'
      +'</tr>';
  }).join('');
}

function resetTableau(){
  document.getElementById('mt-search').value='';
  document.getElementById('mt-statut').value='';
  document.getElementById('mt-poly').value='';
  ['drop-ligue-mt','drop-dept-mt','drop-spe-mt','drop-ech-mt','drop-niv-mt','drop-carto-mt','drop-annee-mt'].forEach(id=>clearDrop(id));
  renderTableau();
}

// ── STATS ─────────────────────────────────────────────────────────────────────
function barChart(data,max,color){
  return data.slice(0,10).map(([lbl,val])=>{
    const pct=max?Math.round(val/max*100):0;
    return '<div class="stat-bar-row"><div class="stat-bar-label" title="'+esc(lbl)+'">'+esc(lbl)+'</div><div class="stat-bar-track"><div class="stat-bar-fill" style="width:'+pct+'%;background:'+color+'"></div></div><div class="stat-bar-val">'+val+'</div></div>';
  }).join('');
}

function renderStats(){
  // Utiliser les données du tableau (déjà filtrées) ou les filtrees de la carte
  const data=getDataTableau(); // mêmes filtres que le tableau (synchronisés avec la carte)
  const nbActives=data.filter(f=>!f.properties.obsolete).length;
  const nbObs=data.filter(f=>f.properties.obsolete).length;
  const avecPoly=data.filter(f=>f.geometry).length;
  const surfaces=data.map(f=>f.properties.surface_num).filter(v=>v>0);
  const surfTotal=surfaces.reduce((a,b)=>a+b,0);
  const surfMoy=surfaces.length?surfTotal/surfaces.length:0;
  const surfMax=surfaces.length?Math.max(...surfaces):0;
  const cntSpe={};data.forEach(f=>{const s=f.properties.specialite||'Non renseigné';cntSpe[s]=(cntSpe[s]||0)+1;});
  const topSpe=Object.entries(cntSpe).sort((a,b)=>b[1]-a[1]);
  const cntCarto={};data.forEach(f=>{const c=f.properties.cartographes||'';c.split(/[,;]/).forEach(v=>{const t=v.trim();if(t)cntCarto[t]=(cntCarto[t]||0)+1;});});
  const topCarto=Object.entries(cntCarto).sort((a,b)=>b[1]-a[1]);
  const cntDept={};data.forEach(f=>{const d=f.properties._dept||'??';cntDept[d]=(cntDept[d]||0)+1;});
  const topDept=Object.entries(cntDept).sort((a,b)=>b[1]-a[1]).map(([d,n])=>[(d+' '+(NDEPT[d]||'')).trim(),n]);
  const cntAnnee={};data.forEach(f=>{const a=f.properties.annee;if(a)cntAnnee[a]=(cntAnnee[a]||0)+1;});
  const topAnnee=Object.entries(cntAnnee).sort((a,b)=>b[0]-a[0]);
  const grandesCartes=data.filter(f=>f.properties.surface_num>10).sort((a,b)=>b.properties.surface_num-a.properties.surface_num).slice(0,10);
  document.getElementById('stats-content').innerHTML=`
    <div class="stat-card"><h3>Vue d'ensemble</h3><div class="stat-big">${data.length.toLocaleString()}</div><div class="stat-sub">cartes dans la sélection</div>
    <div style="margin-top:12px;display:flex;flex-direction:column;gap:5px;font-size:12px">
      <div style="display:flex;justify-content:space-between"><span style="color:var(--muted)">Actives</span><span>${nbActives.toLocaleString()}</span></div>
      <div style="display:flex;justify-content:space-between"><span style="color:var(--muted)">Obsolètes</span><span>${nbObs.toLocaleString()}</span></div>
      <div style="display:flex;justify-content:space-between"><span style="color:var(--muted)">Avec polygone</span><span>${avecPoly.toLocaleString()}</span></div>
    </div></div>
    <div class="stat-card"><h3>Surfaces</h3><div class="stat-big">${surfTotal.toFixed(0)} km²</div><div class="stat-sub">surface totale cartographiée</div>
    <div style="margin-top:12px;display:flex;flex-direction:column;gap:5px;font-size:12px">
      <div style="display:flex;justify-content:space-between"><span style="color:var(--muted)">Moyenne</span><span>${surfMoy.toFixed(2)} km²</span></div>
      <div style="display:flex;justify-content:space-between"><span style="color:var(--muted)">Maximum</span><span>${surfMax.toFixed(2)} km²</span></div>
      <div style="display:flex;justify-content:space-between"><span style="color:var(--muted)">Cartes > 10 km²</span><span>${data.filter(f=>f.properties.surface_num>10).length}</span></div>
    </div></div>
    <div class="stat-card"><h3>Top spécialités</h3>${barChart(topSpe,topSpe[0]?.[1],'var(--accent)')}</div>
    <div class="stat-card"><h3>Top cartographes</h3>${barChart(topCarto,topCarto[0]?.[1],'var(--green)')}</div>
    <div class="stat-card"><h3>Top départements</h3>${barChart(topDept,topDept[0]?.[1],'var(--orange)')}</div>
    <div class="stat-card"><h3>Dernières années</h3>${barChart(topAnnee,topAnnee[0]?.[1],'var(--purple)')}</div>
    <div class="stat-card" style="grid-column:1/-1"><h3>Plus grandes cartes — top 10</h3>
    <table style="width:100%;font-size:11px;border-collapse:collapse">
      <tr style="font-family:var(--mono);font-size:10px;color:var(--muted)"><th style="text-align:left;padding:4px 8px">Nom</th><th>Dept</th><th>Spécialité</th><th>Année</th><th style="text-align:right">Surface</th><th>Statut</th></tr>
      ${grandesCartes.map(f=>{const p=f.properties;return '<tr role="button" tabindex="0" style="border-top:1px solid var(--border);cursor:pointer" onclick="fermerModal();selectZoom('+jsArg(p._uid)+')"><td style="padding:5px 8px;font-weight:500">'+esc(p.nom||'—')+'</td><td style="padding:5px 8px">'+esc(p._dept)+'</td><td style="padding:5px 8px">'+esc(p.specialite||'—')+'</td><td style="padding:5px 8px;font-family:var(--mono)">'+esc(p.annee||'—')+'</td><td style="padding:5px 8px;text-align:right;font-family:var(--mono);color:var(--accent)">'+p.surface_num.toFixed(2)+' km²</td><td style="padding:5px 8px">'+(p.obsolete?'<span class="badge-obs">Obs.</span>':'<span class="badge-act">Active</span>')+'</td></tr>';}).join('')}
    </table></div>`;
}

// ── EXPORT CSV ────────────────────────────────────────────────────────────────
// ── TABLEAU DES COURSES ───────────────────────────────────────────────────────
let coursesSortCol='date', coursesSortDir=-1; // desc par défaut

// ── Normalisation des dates ────────────────────────────────────────────────
// Gère DD/MM/YYYY, D/M/YYYY, YYYY-MM-DD, YYYY/MM/DD
function _parseDate(str){
  if(!str) return null;
  str=str.trim();
  let m;
  // DD/MM/YYYY ou D/M/YYYY
  m=str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if(m) return new Date(+m[3],+m[2]-1,+m[1]);
  // YYYY-MM-DD
  m=str.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if(m) return new Date(+m[1],+m[2]-1,+m[3]);
  // YYYY/MM/DD
  m=str.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if(m) return new Date(+m[1],+m[2]-1,+m[3]);
  return null;
}
function _dateTs(str){ const d=_parseDate(str); return d?d.getTime():0; }
function _dateYear(str){ const d=_parseDate(str); return d?String(d.getFullYear()):''; }
function _dateFmt(str){
  const d=_parseDate(str);
  if(!d) return str||'—';
  return String(d.getDate()).padStart(2,'0')+'/'+String(d.getMonth()+1).padStart(2,'0')+'/'+d.getFullYear();
}

function _flatCourses(){
  const carteMap={};
  cartes.forEach(f=>{
    const p=f.properties;
    if(p.numero) carteMap[String(p.numero)]=p;
    if(p.id_ffco) carteMap[String(p.id_ffco)]=p;
  });
  const all=[];
  Object.entries(coursesParCarte).forEach(([id,courses])=>{
    const p=carteMap[String(id)]||{};
    courses.forEach(c=>all.push({...c,id_carte:id,_uid:p._uid||'',carte_nom:p.nom||id,carte_dept:p._dept||'',_ts:_dateTs(c.date),_year:_dateYear(c.date)}));
  });
  return all;
}

function initCoursesFilters(){
  const all=_flatCourses();
  // Types
  const types=[...new Set(all.map(c=>c.type).filter(Boolean))].sort();
  const selType=document.getElementById('ct-type');
  if(selType){
    const prev=selType.value;
    selType.innerHTML='<option value="">Tous types</option>'+types.map(t=>'<option value="'+esc(t)+'"'+(t===prev?' selected':'')+'>'+esc(t)+'</option>').join('');
  }
  // Années — extraites avec parsing correct, triées numériquement desc
  const annees=[...new Set(all.map(c=>c._year).filter(Boolean))].sort((a,b)=>+b-+a);
  const selAnnee=document.getElementById('ct-annee');
  if(selAnnee){
    const prev=selAnnee.value;
    selAnnee.innerHTML='<option value="">Toutes années</option>'+annees.map(a=>'<option value="'+a+'"'+(a===prev?' selected':'')+'>'+a+'</option>').join('');
  }
}

function sortCourses(col){
  if(coursesSortCol===col) coursesSortDir*=-1; else{coursesSortCol=col;coursesSortDir=col==='date'?-1:1;}
  document.querySelectorAll('#view-courses .dtable th').forEach(th=>{
    th.className='';
    if(th.getAttribute('onclick')==="sortCourses('"+col+"')")th.className=coursesSortDir===1?'sort-asc':'sort-desc';
  });
  renderCoursesTab();
}

function renderCoursesTab(){
  if(!coursesChargees){
    document.getElementById('tbody-courses').innerHTML='<tr><td colspan="5" style="padding:20px;text-align:center;color:var(--muted);font-style:italic">⏳ Chargement des courses…</td></tr>';
    document.getElementById('modal-count').textContent='—';
    return;
  }
  const q=(document.getElementById('ct-search')?.value||'').toLowerCase().trim();
  const typeF=document.getElementById('ct-type')?.value||'';
  const anneeF=document.getElementById('ct-annee')?.value||'';

  let data=_flatCourses().filter(c=>{
    if(typeF&&c.type!==typeF)return false;
    if(anneeF&&c._year!==anneeF)return false;
    if(q){const h=[c.nom,c.type,c.carte_nom,c.carte_dept,_dateFmt(c.date),c._year].filter(Boolean).join(' ').toLowerCase();if(!h.includes(q))return false;}
    return true;
  });

  data.sort((a,b)=>{
    if(coursesSortCol==='date') return (a._ts-b._ts)*coursesSortDir;
    const va=(a[coursesSortCol]||'').toString().toLowerCase();
    const vb=(b[coursesSortCol]||'').toString().toLowerCase();
    return va<vb?-coursesSortDir:va>vb?coursesSortDir:0;
  });

  document.getElementById('modal-count').textContent=data.length+' course'+(data.length>1?'s':'');
  document.getElementById('modal-footer').textContent=data.length+' course'+(data.length>1?'s':'')
    +(coursesSansCarte?' · '+coursesSansCarte+' course'+(coursesSansCarte>1?'s':'')+' sans carte associée dans la feuille (non affichée'+(coursesSansCarte>1?'s':'')+')':'');

  const MAX=2000;
  document.getElementById('tbody-courses').innerHTML=data.slice(0,MAX).map(c=>{
    const lien=safeUrl(c.lien)?'<a href="'+safeUrl(c.lien)+'" target="_blank" rel="noopener" onclick="event.stopPropagation()" style="color:var(--accent);font-size:10px;margin-left:4px">↗</a>':'';
    return '<tr role="button" tabindex="0" onclick="fermerModal();selectZoom('+jsArg(c._uid)+')" title="Voir sur la carte">'
      +'<td style="font-family:var(--mono);white-space:nowrap">'+esc(_dateFmt(c.date))+'</td>'
      +'<td>'+esc(c.nom||'—')+lien+'</td>'
      +'<td><span class="pcourse-type '+typeClass(c.type)+'">'+esc(c.type||'—')+'</span></td>'
      +'<td style="color:var(--accent)">'+esc(c.carte_nom||'—')+'</td>'
      +'<td>'+esc(c.carte_dept||'—')+'</td>'
      +'</tr>';
  }).join('');
}

function resetCoursesTab(){
  document.getElementById('ct-search').value='';
  document.getElementById('ct-type').value='';
  document.getElementById('ct-annee').value='';
  renderCoursesTab();
}

function exportCSV(){
  const cols=['nom','_dept','specialite','echelle','annee','surface','commune','cartographes','niveau','format','numero','obsolete'];
  const hdrs=['Nom','Dept','Spécialité','Échelle','Année','Surface','Commune','Cartographes','Niveau','Format','Numéro','Statut'];
  const rows=_tableauData.map(f=>{const p=f.properties;return cols.map(c=>'"'+String(c==='obsolete'?(p[c]?'Obsolète':'Active'):(p[c]||'')).replace(/"/g,'""')+'"').join(';');});
  const a=document.createElement('a');a.href='data:text/csv;charset=utf-8,'+encodeURIComponent('\uFEFF'+hdrs.join(';')+'\n'+rows.join('\n'));a.download='cartes_co.csv';a.click();
}

document.getElementById('modal').addEventListener('click',e=>{if(e.target===document.getElementById('modal'))fermerModal();});

// ── MINIATURE TOOLTIP TABLEAU ─────────────────────────────────────────────────
(function(){
  const tip=document.getElementById('mini-tooltip');
  const img=document.getElementById('mini-tooltip-img');
  const tbody=document.getElementById('tbody');
  let lastSrc='';
  let currentTr=null;
  tbody.addEventListener('mouseover',e=>{
    const tr=e.target.closest('tr[data-mini]');
    if(!tr){tip.style.display='none';currentTr=null;return;}
    const src=tr.getAttribute('data-mini');
    if(src&&src!==lastSrc){lastSrc=src;img.src=src;}
    currentTr=tr;
    tip.style.display='block';
  });
  tbody.addEventListener('mousemove',e=>{
    if(!currentTr)return;
    const rect=currentTr.getBoundingClientRect();
    let x=e.clientX-110,y=rect.bottom+4;
    if(x+290>window.innerWidth)x=window.innerWidth-290;
    if(x<0)x=0;
    if(y+290>window.innerHeight)y=rect.top-294;
    tip.style.left=x+'px';tip.style.top=y+'px';
  });
  tbody.addEventListener('mouseleave',()=>{tip.style.display='none';lastSrc='';currentTr=null;});
  img.addEventListener('error',()=>{tip.style.display='none';});
})();

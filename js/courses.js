// Courses : lecture de la feuille Google publiée (CSV), affichage dans les fiches.
// ── COURSES (Google Sheets) ──────────────────────────────────────────────────
const SHEETS_URL="https://docs.google.com/spreadsheets/d/e/2PACX-1vQhqFcBzhbCxSUpxHoRj_-fBxYtO-iSyrSXf8OMegz23F2ggaWpARJEftWAMCC-LFX6R5vUIF6Uxog5/pub?gid=0&single=true&output=csv";
let coursesParCarte={},coursesChargees=false,coursesSansCarte=0;

async function chargerCourses(){
  try{
    const r=await fetch(SHEETS_URL);
    const txt=await r.text();
    const sep=txt.slice(0,txt.indexOf('\n')>0?txt.indexOf('\n'):txt.length).includes(';')?';':',';
    const rows=parseCsv(txt,sep);
    if(rows.length<2)return;
    const headers=rows[0].map(h=>h.trim().toLowerCase());
    const idx={id:headers.indexOf('id_carte'),nom:headers.indexOf('nom'),date:headers.indexOf('date'),type:headers.indexOf('type'),dept:headers.indexOf('dept'),lien:headers.indexOf('lien')};
    if(idx.id===-1){console.warn('Courses: colonne id_carte manquante');return;}
    const result={};let sansId=0;
    for(let i=1;i<rows.length;i++){
      const cells=rows[i];
      if(cells.every(c=>!c.trim()))continue; // ligne vide
      const id=(cells[idx.id]||'').trim();
      if(!id){sansId++;continue;}
      if(!result[id])result[id]=[];
      result[id].push({nom:(cells[idx.nom]||'').trim(),date:(cells[idx.date]||'').trim(),type:(cells[idx.type]||'').trim(),dept:(cells[idx.dept]||'').trim(),lien:(cells[idx.lien]||'').trim()});
    }
    Object.keys(result).forEach(id=>{result[id].sort((a,b)=>_dateTs(b.date)-_dateTs(a.date));});
    coursesParCarte=result;coursesChargees=true;coursesSansCarte=sansId;
    const total=Object.values(result).reduce((s,v)=>s+v.length,0);
    console.log('Courses chargées:',total,'sur',Object.keys(result).length,'cartes');
    // Rafraîchir la popup ouverte si besoin
    if(map._popup && activeL){
      const p = activeL.feature.properties;
      map._popup.setContent(popup(p));
    }
    if(heatmapActif) appliquerHeatmap();
    // Rafraîchir le tableau des courses si ouvert
    if(currentTab==='courses') { initCoursesFilters(); renderCoursesTab(); }
  }catch(e){console.warn('Courses: erreur',e);}
}

// Lecture CSV (RFC 4180) : champs entre guillemets, "" pour un guillemet, retours à la ligne dans un champ
function parseCsv(txt,sep){
  const rows=[];let row=[],cur='',inQ=false;
  for(let i=0;i<txt.length;i++){
    const c=txt[i];
    if(inQ){
      if(c==='"'){if(txt[i+1]==='"'){cur+='"';i++;}else inQ=false;}
      else cur+=c;
    }else if(c==='"')inQ=true;
    else if(c===sep){row.push(cur);cur='';}
    else if(c==='\n'||c==='\r'){
      if(c==='\r'&&txt[i+1]==='\n')i++;
      row.push(cur);rows.push(row);row=[];cur='';
    }else cur+=c;
  }
  if(cur!==''||row.length){row.push(cur);rows.push(row);}
  return rows;
}

function typeClass(type){
  const t=(type||'').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
  // Championnats (y compris "Challenge PACA - Chpt Ligue …")
  if(/chpt|champ|finale/.test(t))return 'type-champ';
  // Challenges / circuits
  if(/challenge|aoc|casco|co tour|coupe/.test(t))return 'type-nat';
  // Courses départementales / promotion
  if(/paot|pato|provom|promo|departementale/.test(t))return 'type-pato';
  // Formats loisirs / spécifiques
  if(/trail|raid|score|nuit|sprint|festival|entr/.test(t))return 'type-entr';
  return 'type-autre';
}

function buildCoursesHTML(id_carte, id_fallback){
  if(!coursesChargees)return '<div class="pcourses-loading">⏳ Chargement des courses…</div>';
  // Chercher par numero puis par id_ffco numérique
  const courses=coursesParCarte[id_carte]||(id_fallback?coursesParCarte[id_fallback]:null);
  if(!courses||courses.length===0)return '<div class="pcourses-empty">Aucune course enregistrée.</div>';
  return courses.slice(0,5).map(c=>
    '<div class="pcourse">'
    +'<div class="pcourse-date">'+esc(_dateFmt(c.date))+'</div>'
    +'<div class="pcourse-info">'
    +'<div class="pcourse-nom">'+esc(c.nom||'—')+(safeUrl(c.lien)?'<a class="pcourse-link" href="'+safeUrl(c.lien)+'" target="_blank" rel="noopener">↗</a>':'')+'</div>'
    +'<span class="pcourse-type '+typeClass(c.type)+'">'+esc(c.type||'—')+'</span>'
    +'</div></div>'
  ).join('');
}

// Saisie admin des courses (Google Sheets) — désactivée tant que ADMIN_ACTIF vaut false.
// ── ADMIN GOOGLE SHEETS ──────────────────────────────────────────────────────
const ADMIN_CLIENT_ID = "923093647594-dtnib5m32v6ta443d8mqkbc989pa8sa7.apps.googleusercontent.com";
const ADMIN_SHEET_ID  = "1W-UqeQ5KQx0gar8FMDCx2i_QmwpoSzCOXbDeLpJByKk";
const ADMIN_SCOPE     = "https://www.googleapis.com/auth/spreadsheets";
const ADMIN_RANGE     = "Feuille1!A:F"; // colonnes: id_carte, nom, date, type, dept, lien

let adminToken  = null;
let adminCarte  = null; // carte sélectionnée pour la saisie
let tokenClient = null;

function initAdminGoogle(){
  if(typeof google === 'undefined') return;
  tokenClient = google.accounts.oauth2.initTokenClient({
    client_id: ADMIN_CLIENT_ID,
    scope: ADMIN_SCOPE,
    callback: (resp) => {
      if(resp.error) { showAdminMsg('Erreur Google : '+resp.error, 'err'); return; }
      adminToken = resp.access_token;
      document.getElementById('admin-btn').classList.add('logged');
      document.getElementById('admin-icon').textContent = '✏️';
      document.getElementById('admin-label').textContent = 'Admin ✓';
      renderAdminForm();
    }
  });
}

// Appeler après chargement GIS
window.addEventListener('load', ()=>{ setTimeout(initAdminGoogle, 1000); });

function ouvrirAdmin(carteProps){
  if(carteProps){
    // Appelé depuis popup : carte déjà connue
    adminCarte = carteProps;
    document.getElementById('admin-overlay').classList.add('open');
    renderAdminForm();
  } else {
    // Appelé depuis bouton Admin : mode recherche
    adminCarte = null;
    document.getElementById('admin-overlay').classList.add('open');
    renderAdminSearch();
  }
}

function fermerAdmin(){
  document.getElementById('admin-overlay').classList.remove('open');
}


function renderAdminSearch(){
  const body = document.getElementById('admin-body');
  body.innerHTML = `
    <div class="admin-body">
      <div class="afield">
        <label>Rechercher une carte</label>
        <input type="text" id="admin-search-input" placeholder="Nom, commune, numéro, cartographe…"
          oninput="filtrerCartesAdmin(this.value)" autocomplete="off">
      </div>
      <div id="admin-search-results" style="max-height:320px;overflow-y:auto;margin-top:4px;"></div>
    </div>
    <div class="admin-actions">
      <button class="abtn abtn-cancel" onclick="fermerAdmin()">Fermer</button>
    </div>`;
  // Focus automatique
  setTimeout(()=>document.getElementById('admin-search-input')?.focus(), 100);
  filtrerCartesAdmin('');
}

function filtrerCartesAdmin(q){
  const res = document.getElementById('admin-search-results');
  if(!res) return;
  const lq = q.toLowerCase().trim();

  // Chercher dans toutes les cartes chargées
  const matches = cartes.filter(f => {
    if(f.properties.obsolete) return false; // ignorer obsolètes par défaut
    if(!lq) return true;
    return texteRecherche(f.properties).includes(lq);
  }).slice(0, 30);

  if(!matches.length){
    res.innerHTML = '<div style="padding:12px;font-size:12px;color:var(--muted);font-style:italic">Aucune carte trouvée</div>';
    return;
  }

  res.innerHTML = matches.map(f => {
    const p = f.properties;
    const nbC = (coursesParCarte[p.numero||p.id_ffco]||[]).length;
    const badge = nbC > 0
      ? '<span style="font-size:10px;font-family:var(--mono);background:rgba(34,211,160,.15);color:var(--green);padding:1px 5px;border-radius:3px;margin-left:6px">'+nbC+' course'+(nbC>1?'s':'')+'</span>'
      : '';
    return '<div data-id="'+esc(p._uid)+'" onclick="selectionnerCarteAdmin(this.getAttribute(\'data-id\'))" style="padding:9px 12px;cursor:pointer;border-bottom:1px solid var(--border);transition:background .1s" onmouseover="this.style.background=\'var(--surface2)\'" onmouseout="this.style.background=\'\'">'
      + '<div style="font-size:12px;font-weight:500">'+esc(p.nom)+badge+'</div>'
      + '<div style="font-size:10px;font-family:var(--mono);color:var(--muted);margin-top:2px">'
      + esc(p._dept) + ' · ' + esc(p.echelle) + ' · ' + esc(p.specialite) + ' · ' + esc(p.commune)
      + '</div>'
      + '</div>';
  }).join('');
}

function selectionnerCarteAdmin(uid){
  const feat = cartes.find(f => f.properties._uid === uid);
  if(!feat) return;
  adminCarte = feat.properties;
  renderAdminForm();
  // Centrer la carte sur le polygone sélectionné
  const layer = layerMap[uid];
  if(layer) map.panTo(layer.getBounds().getCenter());
}

function renderAdminForm(){
  const body = document.getElementById('admin-body');
  const p = adminCarte;

  if(!adminToken){
    body.innerHTML = `
      <div class="admin-login">
        <p>Connecte-toi avec ton compte Google pour saisir des courses.</p>
        <button class="abtn abtn-save" onclick="demanderToken()">🔑 Connexion Google</button>
      </div>`;
    return;
  }

  // Courses existantes pour cette carte
  const courses = (coursesParCarte[p.numero||p.id_ffco]||[]);
  const coursesHTML = courses.length ? courses.slice(0,5).map((c,i)=>
    `<div class="course-row">
      <span class="course-row-date">${esc(_dateFmt(c.date))}</span>
      <span class="course-row-nom" title="${esc(c.nom)}">${esc(c.nom)}</span>
      <span class="pcourse-type ${typeClass(c.type)}">${esc(c.type)}</span>
      <button class="course-row-del" onclick="supprimerCourse(${jsArg(p.numero||p.id_ffco)},${i})" title="Supprimer">✕</button>
    </div>`
  ).join('') : '<div style="font-size:12px;color:var(--muted);font-style:italic">Aucune course enregistrée</div>';

  body.innerHTML = `
    <div class="admin-body">
      <div id="admin-msg" class="admin-msg"></div>
      <div class="admin-carte">
        <div class="admin-carte-nom">${esc(p.nom||'—')}</div>
        <div class="admin-carte-sub">${esc(p.numero||p.id_ffco)} · ${esc(p._dept)} · ${esc(p.echelle)}</div>
      </div>

      <div class="afield">
        <label>Nom de la course *</label>
        <input type="text" id="a-nom" placeholder="Ex: PATO BdR printemps 2025">
      </div>
      <div class="admin-row">
        <div class="afield">
          <label>Date *</label>
          <input type="date" id="a-date" value="${dateLocaleISO()}">
        </div>
        <div class="afield">
          <label>Type</label>
          <input type="text" id="a-type" list="a-type-list" placeholder="Choisir ou saisir un type" autocomplete="off">
          <datalist id="a-type-list">${typesCourses().map(t=>'<option value="'+esc(t)+'">').join('')}</datalist>
        </div>
      </div>
      <div class="afield">
        <label>Lien résultats (optionnel)</label>
        <input type="url" id="a-lien" placeholder="https://orienteering.fr/...">
      </div>

      ${courses.length ? `<div class="courses-list">
        <div class="courses-list-title">Courses existantes (${courses.length})</div>
        ${coursesHTML}
      </div>` : ''}
    </div>
    <div class="admin-actions">
      <button class="abtn abtn-cancel" onclick="fermerAdmin()">Annuler</button>
      <button class="abtn abtn-save" id="a-save-btn" onclick="sauvegarderCourse()">💾 Enregistrer</button>
    </div>`;
}

// Types déjà utilisés dans la feuille (les plus fréquents d'abord)
function dateLocaleISO(){
  const d=new Date();
  return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
}
function typesCourses(){
  const n={};
  Object.values(coursesParCarte).forEach(l=>l.forEach(c=>{if(c.type)n[c.type]=(n[c.type]||0)+1;}));
  return Object.keys(n).sort((a,b)=>n[b]-n[a]||a.localeCompare(b));
}

function demanderToken(){
  if(tokenClient) tokenClient.requestAccessToken();
  else { alert('Google Identity Services pas encore chargé. Réessaie dans 2 secondes.'); }
}

async function sauvegarderCourse(){
  const nom  = document.getElementById('a-nom')?.value?.trim();
  const date = document.getElementById('a-date')?.value?.trim();
  const type = document.getElementById('a-type')?.value?.trim();
  const lien = document.getElementById('a-lien')?.value?.trim();
  const p    = adminCarte;

  if(!nom || !date) { showAdminMsg('Le nom et la date sont obligatoires.', 'err'); return; }

  const btn = document.getElementById('a-save-btn');
  btn.disabled = true; btn.textContent = '⏳ Enregistrement...';

  const row = [p.numero||p.id_ffco, nom, date, type||'', p._dept||'', lien||''];

  try{
    const resp = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${ADMIN_SHEET_ID}/values/${ADMIN_RANGE}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + adminToken,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ values: [row] })
      }
    );

    if(!resp.ok){
      const err = await resp.json();
      throw new Error(err.error?.message || resp.statusText);
    }

    showAdminMsg('✓ Course enregistrée !', 'ok');
    btn.textContent = '✓ Enregistré';

    // Mettre à jour le cache local immédiatement
    const key = p.numero||p.id_ffco;
    if(!coursesParCarte[key]) coursesParCarte[key]=[];
    coursesParCarte[key].unshift({nom, date, type:type||'', dept:p._dept||'', lien:lien||''});
    coursesParCarte[key].sort((a,b)=>_dateTs(b.date)-_dateTs(a.date));

    // Fermer et rafraîchir heatmap si active
    setTimeout(()=>fermerAdmin(), 800);
    if(heatmapActif) setTimeout(()=>appliquerHeatmap(), 900);

  }catch(e){
    showAdminMsg('Erreur : ' + e.message, 'err');
    btn.disabled = false; btn.textContent = '💾 Enregistrer';
  }
}

async function supprimerCourse(idCarte, indexLocal){
  if(!confirm('Supprimer cette course ?')) return;

  // Trouver la ligne dans le Sheets
  try{
    // Lire toutes les valeurs
    const resp = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${ADMIN_SHEET_ID}/values/${ADMIN_RANGE}`,
      { headers: { 'Authorization': 'Bearer ' + adminToken } }
    );
    const data = await resp.json();
    const rows = data.values || [];

    // Trouver la ligne correspondante (header + données)
    const course = (coursesParCarte[idCarte]||[])[indexLocal];
    if(!course) return;

    let rowIndex = -1;
    for(let i=1; i<rows.length; i++){
      if(rows[i][0]===idCarte && rows[i][1]===course.nom && (rows[i][2]===course.date || (_dateTs(rows[i][2]) && _dateTs(rows[i][2])===_dateTs(course.date)))){
        rowIndex = i+1; // 1-based
        break;
      }
    }
    if(rowIndex < 0){ alert('Ligne introuvable dans le Sheets.'); return; }

    // Supprimer la ligne via batchUpdate
    const sheetResp = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${ADMIN_SHEET_ID}:batchUpdate`,
      {
        method: 'POST',
        headers: { 'Authorization': 'Bearer ' + adminToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requests: [{
            deleteDimension: {
              range: { sheetId: 0, dimension: 'ROWS', startIndex: rowIndex-1, endIndex: rowIndex }
            }
          }]
        })
      }
    );

    if(!sheetResp.ok) throw new Error('Erreur suppression');

    // Mettre à jour cache local
    coursesParCarte[idCarte].splice(indexLocal,1);
    showAdminMsg('✓ Course supprimée.', 'ok');
    setTimeout(()=>renderAdminForm(), 800);

  }catch(e){
    alert('Erreur suppression : '+e.message);
  }
}

function showAdminMsg(msg, type){
  const el = document.getElementById('admin-msg');
  if(!el) return;
  el.textContent = msg;
  el.className = 'admin-msg ' + type;
  setTimeout(()=>{ if(el) el.className='admin-msg'; }, 4000);
}


function fermerPopupEtAdmin(){
  const props = activeL ? activeL.feature.properties : null;
  map.closePopup();
  ouvrirAdmin(props);
}

/* ==================== Dashboard PROG (estado, planilha, gráficos, painéis, drill-down, sidebar) ==================== */
const STATE = {
  loaded: false,
  currentDash: '1',
  geoJson: null,
  charts: {},          
  provUH: [],          
  provCC: [],          
  uhEntregues: [],     
  uhEntreguesRegiao: [],   
  uhAndamentoRegiao: [],   
  uhEntreguesMonthly: {},  
  uhContratadas: [],   
  ccEntregues: [],     
  ccEmitidas: [],      
  ccEmitidasRegiao: [],    
  ccEmitidasMonthly: {},   
  m8: [],                  
  m8Regiao: [],            
  m8Monthly: {},           
  urbConsolidada: [],  
  urbFamilias: [],     
  urbM2: [],           
  melhorias: [],       
  reformas: [],        
  m11: [],             
};


const TEAL  = ['#1e3a8a','#2563eb','#60a5fa','#93c5fd','#bfdbfe'];
const MULTI = [
  '#2563eb', 
  '#2E6FA8', 
  '#5A7FA8', 
  '#E05A3A', 
  '#F0A500', 
  '#7b90b8', 
  '#7C6FCD', 
  '#C8D8C0',
  '#3A7D7A', 
  '#B8C8C0', 
];

const ERROR_VALS = new Set(['#REF!','#N/A','#VALUE!','#NULL!','#DIV/0!','#NAME?','#NUM!']);

function safeNum(v) {
  if (v === null || v === undefined) return 0;
  if (typeof v === 'number') return isNaN(v) ? 0 : v;
  if (typeof v === 'string' && ERROR_VALS.has(v.trim())) return 0;
  const n = parseFloat(String(v).replace(',','.'));
  return isNaN(n) ? 0 : n;
}
function safeStr(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string' && ERROR_VALS.has(v.trim())) return '';
  return String(v).trim();
}
function safeField(r, name) {
  if (r[name] !== undefined && r[name] !== null) return r[name];
  const alt = name.replace(/º/g, '°');
  if (r[alt] !== undefined && r[alt] !== null) return r[alt];
  const alt2 = name.replace(/°/g, 'º');
  if (r[alt2] !== undefined && r[alt2] !== null) return r[alt2];
  return null;
}
function fmtNum(n) {
  return Math.round(n).toLocaleString('pt-BR');
}


const fileInput = document.getElementById('file-input');
const uploadZone = document.getElementById('fab-upload');
const uploadStatus = document.getElementById('fab-status');
const uploadMsg = document.getElementById('upload-msg');

uploadZone.addEventListener('dragover', e => { e.preventDefault(); uploadZone.style.background = 'var(--t500)'; });
uploadZone.addEventListener('dragleave', () => { uploadZone.style.background = ''; });
uploadZone.addEventListener('drop', e => {
  e.preventDefault();
  uploadZone.style.background = '';
  const f = e.dataTransfer.files[0];
  if (f) processFile(f);
});
fileInput.addEventListener('change', e => {
  if (e.target.files[0]) processFile(e.target.files[0]);
});

function setUploadStatus(type, msg) {
  uploadStatus.className = 'fab-status ' + type + (msg ? ' visible' : '');
  uploadMsg.textContent = msg;
}




function processFile(file) {
  setUploadStatus('ok', 'Enviando planilha…');
  const formData = new FormData();
  formData.append('file', file);

  fetch('/prog/upload', { method: 'POST', body: formData })
    .then(r => r.json())
    .then(data => {
      if (data.ok) {
        setUploadStatus('ok', 'Dados subidos com sucesso');
        setTimeout(() => setUploadStatus('', ''), 3000);
        loadPlanilhaFromServer();
      } else {
        setUploadStatus('err', data.msg || 'Erro no upload');
      }
    })
    .catch(err => setUploadStatus('err', 'Erro: ' + err.message));
}

function loadPlanilhaFromServer() {
  fetch('/prog/planilha')
    .then(r => {
      if (!r.ok) throw new Error('Planilha não disponível');
      try { window._srvLastMod = r.headers.get('Last-Modified') || ''; } catch(e) { window._srvLastMod = ''; }
      return r.arrayBuffer();
    })
    .then(buffer => {
      try {
        const wb = XLSX.read(buffer, { type: 'array', cellDates: true, cellFormula: false });
        Object.keys(STATE.charts).forEach(id => {
          try { STATE.charts[id].destroy(); } catch(e) {}
        });
        STATE.charts = {};
        parseAllSheets(wb);
        STATE.loaded = true;
        document.getElementById('data-ref').classList.add('visible');
        setDataRef(wb);
        showDash(STATE.currentDash);
      } catch(err) {
        setUploadStatus('err', 'Erro ao processar: ' + err.message);
        console.error(err);
      }
    })
    .catch(err => console.log('Sem planilha no servidor:', err.message));
}


function sheetToObjects(wb, sheetName, headerRow = 0) {
  const ws = wb.Sheets[sheetName];
  if (!ws) return [];
  const raw = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: false });
  if (raw.length <= headerRow) return [];
  const headers = raw[headerRow].map(h => safeStr(h));
  const result = [];
  for (let i = headerRow + 1; i < raw.length; i++) {
    const row = raw[i];
    if (!row || row.every(v => v === null || v === '')) continue;
    const obj = {};
    headers.forEach((h, idx) => { if (h) obj[h] = row[idx] ?? null; });
    result.push(obj);
  }
  return result;
}
const REGIOES_MAP = {
  'NORTE': ['CASA VERDE-CACHOEIRINHA','FREGUESIA-BRASILANDIA','JACANA-TREMEMBE','PERUS','PIRITUBA-JARAGUA','SANTANA-TUCURUVI','VILA MARIA-VILA GUILHERME'],
  'LESTE': ['ARICANDUVA-FORMOSA-CARRAO','CIDADE TIRADENTES','ERMELINO MATARAZZO','GUAIANASES','ITAIM PAULISTA','ITAQUERA','MOOCA','PENHA','SAO MATEUS','SAO MIGUEL','SAPOPEMBA','VILA PRUDENTE'],
  'SUL':   ['CAMPO LIMPO','CAPELA DO SOCORRO','CIDADE ADEMAR','JABAQUARA','M BOI MIRIM','PARELHEIROS','SANTO AMARO','VILA MARIANA'],
  'OESTE': ['BUTANTA','LAPA','PINHEIROS'],
  'CENTRO':['IPIRANGA','SE']
};
const SUB_TO_REGIAO = {};
Object.entries(REGIOES_MAP).forEach(([r, subs]) => subs.forEach(s => SUB_TO_REGIAO[s] = r));

function buildMatrixResult(subTotals, monthlyMap) {
  const rows = Object.entries(subTotals).map(([sub, total]) => ({ Subprefeitura: sub, Total: total }));
  rows.sort((a, b) => a.Subprefeitura.localeCompare(b.Subprefeitura));
  const regionTotals = {};
  rows.forEach(r => { const reg = SUB_TO_REGIAO[r.Subprefeitura] || 'OUTROS'; regionTotals[reg] = (regionTotals[reg] || 0) + r.Total; });
  const byRegion = Object.entries(regionTotals).map(([Regiao, Total]) => ({ Regiao, Total }));
  const allMonths = [...new Set(Object.values(monthlyMap).flatMap(m => Object.keys(m)))].sort();
  const monthlyRows = rows
    .filter(r => monthlyMap[r.Subprefeitura])
    .map(r => ({ sub: r.Subprefeitura, vals: allMonths.map(m => monthlyMap[r.Subprefeitura][m] || 0) }))
    .filter(r => r.vals.some(v => v > 0));
  return { rows, byRegion, byRegionAndamento: byRegion, monthly: { headers: allMonths, rows: monthlyRows } };
}
function combineMatrixResults(...results) {
  const subTotals = {}, monthlyMap = {};
  results.forEach(res => {
    if (!res) return;
    (res.rows || []).forEach(r => {
      if (!r || !r.Subprefeitura) return;
      const sub = String(r.Subprefeitura).trim().toUpperCase();
      subTotals[sub] = (subTotals[sub] || 0) + safeNum(r.Total);
    });
    const headers = (res.monthly && res.monthly.headers) || [];
    ((res.monthly && res.monthly.rows) || []).forEach(row => {
      if (!row || !row.sub) return;
      const sub = String(row.sub).trim().toUpperCase();
      if (!monthlyMap[sub]) monthlyMap[sub] = {};
      headers.forEach((h, i) => {
        monthlyMap[sub][h] = (monthlyMap[sub][h] || 0) + (row.vals[i] || 0);
      });
    });
  });
  return buildMatrixResult(subTotals, monthlyMap);
}

function parseMesAno(val) {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString().slice(0, 7);
  const s = String(val).trim();
  const m = s.match(/^(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[2]}-${String(m[1]).padStart(2,'0')}`;
  if (s.length >= 7) return s.slice(0, 7);
  return '';
}

function sheetToMatrixFromConsolidada(wb) {
  const ws = wb.Sheets['CONSOLIDADA PROVISÃO'];
  if (!ws) return { headers: [], rows: [], byRegion: [], byRegionAndamento: [], monthly: { headers: [], rows: [] } };
  const raw = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: false });
  const hdr = raw[0] || [];
  let idxUH = 10, idxSub = 17, idxEstagio = 34, idxAno = 43, idxMes = 42;
  hdr.forEach((h, i) => {
    if (!h) return;
    const s = String(h).trim().toUpperCase();
    if (s === 'N° HIS') idxUH = i;
    else if (s === 'SUBPREFEITURA') idxSub = i;
    else if (s === 'ESTÁGIO ÚNICO') idxEstagio = i;
    else if (s === 'ANO DA ENTREGA') idxAno = i;
    else if (s === 'MÊS/ANO DE ENTREGA') idxMes = i;
  });
  const subTotals = {}, monthlyMap = {};
  for (let i = 1; i < raw.length; i++) {
    const row = raw[i]; if (!row) continue;
    if (String(row[idxEstagio] || '').trim() !== 'E00 - UH ENTREGUE') continue;
    const ano = parseInt(String(row[idxAno] || '0').trim());
    if (!ano || ano < 2025) continue;
    const uh = parseFloat(row[idxUH]); if (!uh || uh <= 0) continue;
    const sub = row[idxSub] ? String(row[idxSub]).trim().toUpperCase() : 'NÃO SE APLICA';
    subTotals[sub] = (subTotals[sub] || 0) + uh;
    const mk = parseMesAno(row[idxMes]);
    if (mk) { if (!monthlyMap[sub]) monthlyMap[sub] = {}; monthlyMap[sub][mk] = (monthlyMap[sub][mk] || 0) + uh; }
  }
  return buildMatrixResult(subTotals, monthlyMap);
}
function sheetToMatrixFromConsolidadaCC(wb) {
  const ws = wb.Sheets['CONSOLIDADA PROV_CC'];
  if (!ws) return { headers: [], rows: [], byRegion: [], byRegionAndamento: [], monthly: { headers: [], rows: [] } };
  const raw = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: false });
  const hdr = raw[0] || [];
  let idxUH = 5, idxSub = 8, idxAnoEmissao = 19, idxMesEmissao = 17;
  hdr.forEach((h, i) => {
    if (!h) return;
    const s = String(h).trim().toUpperCase();
    if (s === 'N° HIS') idxUH = i;
    else if (s === 'SUBPREFEITURA') idxSub = i;
    else if (s === 'ANO DE EMISSÃO DA CARTA') idxAnoEmissao = i;
    else if (s === 'MÊS/ANO DE EMISSÃO') idxMesEmissao = i;
  });
  const subTotals = {}, monthlyMap = {};
  for (let i = 1; i < raw.length; i++) {
    const row = raw[i]; if (!row) continue;
    const anoRaw = String(row[idxAnoEmissao] || '').trim();
    const ano = parseInt(anoRaw.substring(0, 4));
    if (!ano || ano < 2025) continue;
    let uh = 0; try { uh = parseFloat(String(row[idxUH]).replace(',','.')); } catch(e) {}
    if (!uh || uh <= 0) continue;
    const sub = row[idxSub] ? String(row[idxSub]).trim().toUpperCase() : 'NÃO SE APLICA';
    subTotals[sub] = (subTotals[sub] || 0) + uh;
    const mk = parseMesAno(row[idxMesEmissao]);
    if (mk) { if (!monthlyMap[sub]) monthlyMap[sub] = {}; monthlyMap[sub][mk] = (monthlyMap[sub][mk] || 0) + uh; }
  }
  return buildMatrixResult(subTotals, monthlyMap);
}

function sheetToMatrix(wb, sheetName) {
  const ws = wb.Sheets[sheetName];
  if (!ws) return { headers: [], rows: [], byRegion: [], byRegionAndamento: [], monthly: { headers: [], rows: [] } };

  const raw = XLSX.utils.sheet_to_json(ws, { header: 1, defval: null, raw: true });
  const rows = [];
  for (let i = 3; i <= 34 && i < raw.length; i++) {
    const row = raw[i];
    if (!row) continue;
    const sub   = row[1];
    const total = row[2];
    if (!sub) continue;
    rows.push({ Subprefeitura: String(sub), Total: typeof total === 'number' ? total : 0 });
  }
  const byRegion = [];
  for (let i = 47; i <= 51 && i < raw.length; i++) {
    const row = raw[i];
    if (!row || !row[1]) continue;
    byRegion.push({ Regiao: String(row[1]).trim(), Total: typeof row[2] === 'number' ? row[2] : 0 });
  }
  const byRegionAndamento = [];
  for (let i = 64; i <= 68 && i < raw.length; i++) {
    const row = raw[i];
    if (!row || !row[1]) continue;
    byRegionAndamento.push({ Regiao: String(row[1]).trim(), Total: typeof row[2] === 'number' ? row[2] : 0 });
  }
  const headerRow = raw[2] || [];
  const monthHeaders = [];
  for (let c = 3; c < headerRow.length; c++) {
    const h = headerRow[c];
    if (!h) break;
    let label = '';
    if (h instanceof Date) {
      label = h.toISOString().slice(0, 7);
    } else if (typeof h === 'number' && h > 40000) {
      const d = new Date((h - 25569) * 86400 * 1000);
      label = d.toISOString().slice(0, 7);
    } else {
      label = String(h).slice(0, 7);
    }
    monthHeaders.push(label);
  }

  const monthlyRows = [];
  for (let i = 3; i <= 34 && i < raw.length; i++) {
    const row = raw[i];
    if (!row || !row[1]) continue;
    const sub = String(row[1]);
    const vals = monthHeaders.map((_, ci) => {
      const v = row[3 + ci];
      return typeof v === 'number' ? v : 0;
    });
    if (vals.some(v => v > 0)) monthlyRows.push({ sub, vals });
  }

  return { rows, byRegion, byRegionAndamento, monthly: { headers: monthHeaders, rows: monthlyRows } };
}

function parseAllSheets(wb) {
  STATE.provUH       = sheetToObjects(wb, 'CONSOLIDADA PROVISÃO');
  
  console.log('=== CARREGAMENTO STATE.provUH ===');
  console.log('Total de registros:', STATE.provUH.length);
  if (STATE.provUH.length > 0) {
    console.log('Primeira linha:', STATE.provUH[0]);
    console.log('Colunas disponíveis:', Object.keys(STATE.provUH[0]));
    
    const colsCriticas = [
      'ESTÁGIO ÚNICO',
      'MÊS/ANO PREVISTO PARA CONCLUSÃO DA OBRA',
      'Nº UHS DEMANDA FECHADA',
      'N° HIS'
    ];
    console.log('Verificação de colunas:');
    colsCriticas.forEach(col => {
      const existe = col in STATE.provUH[0];
      console.log(`  ${col}: ${existe ? '✓' : '✗'}`);
      if (existe && STATE.provUH[0][col] !== null) {
        console.log(`    Exemplo de valor: ${STATE.provUH[0][col]}`);
      }
    });
    
    const e03Count = STATE.provUH.filter(r => {
      const estagio = String(r['ESTÁGIO ÚNICO'] || '');
      return estagio.startsWith('E03');
    }).length;
    console.log(`Registros com E03: ${e03Count}`);
  }
  console.log('=== FIM CARREGAMENTO ===');
  
  STATE.provCC       = sheetToObjects(wb, 'CONSOLIDADA PROV_CC');
  STATE.urbConsolidada = sheetToObjects(wb, 'CONSOLIDADA URBANIZAÇÃO');
  STATE.melhorias    = sheetToObjects(wb, 'CONSOLIDADA MELHORIAS');
  STATE.reformas     = sheetToObjects(wb, 'CONSOLIDADA REFORMAS');
  STATE.coords = buildCoords(wb);

  const uhE = wb.SheetNames.includes('UH_ENTREGUES')
    ? sheetToMatrix(wb, 'UH_ENTREGUES')
    : sheetToMatrixFromConsolidada(wb);
  STATE.uhEntregues        = uhE.rows;
  STATE.uhEntreguesRegiao  = uhE.byRegion;
  STATE.uhAndamentoRegiao  = uhE.byRegionAndamento;
  STATE.uhEntreguesMonthly = uhE.monthly;

  const uhC = sheetToMatrix(wb, 'UH_CONTRATADAS');
  STATE.uhContratadas = uhC.rows;

  const ccE = sheetToMatrix(wb, 'CC_ENTREGUES');
  STATE.ccEntregues = ccE.rows;

  const ccEm = wb.SheetNames.includes('CC_EMITIDAS')
    ? sheetToMatrix(wb, 'CC_EMITIDAS')
    : sheetToMatrixFromConsolidadaCC(wb);
  STATE.ccEmitidas        = ccEm.rows;
  STATE.ccEmitidasRegiao  = ccEm.byRegion;
  STATE.ccEmitidasMonthly = ccEm.monthly;         

  const uf = sheetToMatrix(wb, 'URB - FAMILIAS (M10)');
  STATE.urbFamilias = uf.rows;
  const um = sheetToMatrix(wb, 'URB - M2 (M10)');
  STATE.urbM2 = um.rows;
  const m11 = sheetToMatrix(wb, 'M11 - Conjuntos Reformados');
  STATE.m11 = m11.rows;
  
  const m8 = wb.SheetNames.includes('UH ENTREGUES+CC EMITIDAS (M8)')
    ? sheetToMatrix(wb, 'UH ENTREGUES+CC EMITIDAS (M8)')
    : combineMatrixResults(uhE, ccEm);
  STATE.m8        = m8.rows;
  STATE.m8Regiao  = m8.byRegion;
  STATE.m8Monthly = m8.monthly;
}


const DASH_TITLES = {
  '1':    'UHs entregues + Cartas de Crédito emitidas (2025–2028)',
  '1.1':  'Unidades habitacionais entregues (2025–2028)',
  '1.2':  'Cartas de Crédito emitidas/entregues por responsável',
  '1.3a': 'UHs/CCs por tipo de demanda |Fechada × Aberta',
  '1.3b': 'UHs/CCs por tipo de demanda | Entidades × Gov. do Estado',
  '2':    'Unidades habitacionais com obras contratadas',
  '3':    'UHs contratadas | obras em andamento e concluídas',
  '3.1a': 'Obras em andamento | Demanda Entidades × Gov. Estado',
  '3.1b': 'Obras em andamento | Demanda Fechada × Aberta',
  '4':    'UHs contratadas | obras a iniciar',
  '5':    'Demanda fechada e próximas conclusões (até outubro de 2026)',
  '6':    'Obras concluídas e a concluir (até outubro de 2026)',
  '7':    'Setores de urbanização entregues 2025',
  '8':    'Setores de urbanização contratados',
  '9':    'Reformas de conjuntos | concluídas, contratadas e a contratar',
  '10':   'Reformas de conjuntos habitacionais concluídas',
  '11':   'Reformas de conjuntos habitacionais contratadas',
  '12':   'Melhorias habitacionais | Pode Entrar Melhorias',
  '13':   'Balanço da Gestão 2021–2028',
};



function showDash(id) {
  if (typeof closeDrill === 'function') closeDrill(true);
  STATE.currentDash = id;

  document.querySelectorAll('.nav-item').forEach(el => {
    el.classList.toggle('active', el.dataset.dash === id);
  });

  const titleEl = document.getElementById('topbar-title');
  if (titleEl) titleEl.textContent = DASH_TITLES[id] || 'Painel de Monitoramento Habitacional';

  Object.keys(STATE.charts).forEach(k => {
    try { STATE.charts[k].destroy(); } catch(e) {}
  });
  STATE.charts = {};

  const content = document.getElementById('content');

  if (!STATE.loaded) {
    content.innerHTML = `
    <div id="empty-state">
      <div class="empty-icon">
        <svg viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>
      </div>
      <h2>Aguarde os dados serem carregados</h2>
      <p>O dashboard será exibido automaticamente assim que os dados forem processados.</p>
      <button class="empty-btn" onclick="document.getElementById('file-input').click()">Carregar planilha</button>
    </div>`;
    return;
  }

  const RENDERERS = {
    '1':    renderDash1,
    '1.1':  renderDash1_1,
    '1.2':  renderDash1_2,
    '1.3a': renderDash1_3a,
    '1.3b': renderDash1_3b,
    '2':    renderDash2,
    '3':    renderDash3,
    '3.1a': renderDash3_1a,
    '3.1b': renderDash3_1b,
    '4':    renderDash4,
    '5':    renderDash5,
    '6':    renderDash6,
    '7':    renderDash7,
    '8':    renderDash8,
    '9':    renderDash9,
    '10':   renderDash10,
    '11':   renderDash11,
    '12':   renderDash12,
    '13':   renderDash13,
  };

  const renderer = RENDERERS[id];
  if (renderer) {
    content.innerHTML = '';
    renderer(content);
  } else {
    renderPlaceholder(content, id);
  }
}


function renderPlaceholder(el, id) {
  el.innerHTML = `
  <div class="section-header">
    <span class="section-num">${id}</span>
    <span class="section-title">${DASH_TITLES[id] || ''}</span>
  </div>
  <div class="placeholder-dash">
    <div class="empty-icon"><svg viewBox="0 0 24 24" style="stroke:var(--text-3);fill:none;stroke-width:1.5;width:32px;height:32px"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/></svg></div>
    <h3>Em construção</h3>
    <p>Este dashboard será implementado na próxima iteração.</p>
  </div>`;
}
const SP_GEOJSON_FALLBACK = {"type":"FeatureCollection","features":[{"type":"Feature","properties":{"nome":"PERUS","name":"PERUS"},"geometry":{"type":"Polygon","coordinates":[[[-46.855,-23.356],[-46.838,-23.34],[-46.818,-23.336],[-46.797,-23.342],[-46.78,-23.352],[-46.768,-23.365],[-46.758,-23.381],[-46.753,-23.4],[-46.755,-23.42],[-46.762,-23.437],[-46.775,-23.449],[-46.793,-23.455],[-46.812,-23.454],[-46.832,-23.446],[-46.847,-23.432],[-46.857,-23.413],[-46.86,-23.392],[-46.856,-23.372],[-46.855,-23.356]]]}},{"type":"Feature","properties":{"nome":"PIRITUBA-JARAGUA","name":"PIRITUBA-JARAGUA"},"geometry":{"type":"Polygon","coordinates":[[[-46.793,-23.412],[-46.775,-23.402],[-46.758,-23.4],[-46.745,-23.408],[-46.736,-23.422],[-46.73,-23.44],[-46.729,-23.46],[-46.733,-23.478],[-46.741,-23.493],[-46.754,-23.503],[-46.769,-23.508],[-46.785,-23.505],[-46.799,-23.494],[-46.808,-23.477],[-46.81,-23.457],[-46.805,-23.437],[-46.797,-23.422],[-46.793,-23.412]]]}},{"type":"Feature","properties":{"nome":"FREGUESIA-BRASILANDIA","name":"FREGUESIA-BRASILANDIA"},"geometry":{"type":"Polygon","coordinates":[[[-46.745,-23.395],[-46.728,-23.385],[-46.71,-23.382],[-46.694,-23.386],[-46.681,-23.397],[-46.673,-23.412],[-46.669,-23.43],[-46.671,-23.45],[-46.678,-23.467],[-46.691,-23.479],[-46.706,-23.485],[-46.723,-23.484],[-46.739,-23.474],[-46.749,-23.457],[-46.752,-23.438],[-46.748,-23.417],[-46.745,-23.395]]]}},{"type":"Feature","properties":{"nome":"CASA VERDE-CACHOEIRINHA","name":"CASA VERDE-CACHOEIRINHA"},"geometry":{"type":"Polygon","coordinates":[[[-46.703,-23.415],[-46.686,-23.408],[-46.669,-23.408],[-46.655,-23.415],[-46.644,-23.428],[-46.637,-23.445],[-46.636,-23.463],[-46.641,-23.479],[-46.652,-23.49],[-46.667,-23.495],[-46.682,-23.493],[-46.696,-23.483],[-46.705,-23.467],[-46.708,-23.449],[-46.705,-23.43],[-46.703,-23.415]]]}},{"type":"Feature","properties":{"nome":"SANTANA-TUCURUVI","name":"SANTANA-TUCURUVI"},"geometry":{"type":"Polygon","coordinates":[[[-46.658,-23.416],[-46.641,-23.41],[-46.625,-23.411],[-46.611,-23.42],[-46.601,-23.434],[-46.597,-23.451],[-46.598,-23.469],[-46.606,-23.484],[-46.62,-23.493],[-46.636,-23.495],[-46.652,-23.489],[-46.662,-23.474],[-46.665,-23.455],[-46.661,-23.435],[-46.658,-23.416]]]}},{"type":"Feature","properties":{"nome":"JACANA-TREMEMBE","name":"JACANA-TREMEMBE"},"geometry":{"type":"Polygon","coordinates":[[[-46.64,-23.386],[-46.622,-23.378],[-46.604,-23.377],[-46.588,-23.384],[-46.576,-23.397],[-46.571,-23.414],[-46.571,-23.433],[-46.578,-23.45],[-46.59,-23.462],[-46.605,-23.468],[-46.622,-23.467],[-46.637,-23.458],[-46.647,-23.442],[-46.648,-23.423],[-46.643,-23.403],[-46.64,-23.386]]]}},{"type":"Feature","properties":{"nome":"VILA MARIA-VILA GUILHERME","name":"VILA MARIA-VILA GUILHERME"},"geometry":{"type":"Polygon","coordinates":[[[-46.632,-23.453],[-46.614,-23.446],[-46.598,-23.447],[-46.583,-23.455],[-46.573,-23.469],[-46.57,-23.487],[-46.573,-23.506],[-46.583,-23.52],[-46.598,-23.527],[-46.615,-23.527],[-46.63,-23.519],[-46.64,-23.504],[-46.641,-23.484],[-46.635,-23.466],[-46.632,-23.453]]]}},{"type":"Feature","properties":{"nome":"PENHA","name":"PENHA"},"geometry":{"type":"Polygon","coordinates":[[[-46.575,-23.465],[-46.557,-23.459],[-46.541,-23.46],[-46.527,-23.469],[-46.517,-23.484],[-46.514,-23.502],[-46.518,-23.521],[-46.529,-23.534],[-46.545,-23.54],[-46.562,-23.539],[-46.577,-23.53],[-46.585,-23.514],[-46.584,-23.494],[-46.578,-23.477],[-46.575,-23.465]]]}},{"type":"Feature","properties":{"nome":"ERMELINO MATARAZZO","name":"ERMELINO MATARAZZO"},"geometry":{"type":"Polygon","coordinates":[[[-46.49,-23.454],[-46.472,-23.449],[-46.456,-23.452],[-46.442,-23.462],[-46.433,-23.477],[-46.43,-23.495],[-46.434,-23.513],[-46.445,-23.525],[-46.461,-23.53],[-46.478,-23.527],[-46.492,-23.517],[-46.499,-23.5],[-46.498,-23.48],[-46.493,-23.465],[-46.49,-23.454]]]}},{"type":"Feature","properties":{"nome":"SAO MIGUEL","name":"SAO MIGUEL"},"geometry":{"type":"Polygon","coordinates":[[[-46.452,-23.44],[-46.434,-23.435],[-46.418,-23.438],[-46.404,-23.449],[-46.396,-23.465],[-46.394,-23.483],[-46.399,-23.501],[-46.411,-23.514],[-46.428,-23.519],[-46.445,-23.516],[-46.458,-23.505],[-46.464,-23.488],[-46.462,-23.468],[-46.456,-23.451],[-46.452,-23.44]]]}},{"type":"Feature","properties":{"nome":"ITAIM PAULISTA","name":"ITAIM PAULISTA"},"geometry":{"type":"Polygon","coordinates":[[[-46.437,-23.441],[-46.419,-23.436],[-46.402,-23.44],[-46.388,-23.452],[-46.381,-23.468],[-46.38,-23.487],[-46.386,-23.505],[-46.399,-23.516],[-46.416,-23.519],[-46.433,-23.514],[-46.445,-23.502],[-46.45,-23.485],[-46.447,-23.465],[-46.441,-23.45],[-46.437,-23.441]]]}},{"type":"Feature","properties":{"nome":"GUAIANASES","name":"GUAIANASES"},"geometry":{"type":"Polygon","coordinates":[[[-46.457,-23.51],[-46.438,-23.505],[-46.421,-23.509],[-46.407,-23.521],[-46.399,-23.538],[-46.398,-23.557],[-46.406,-23.575],[-46.42,-23.585],[-46.438,-23.587],[-46.455,-23.58],[-46.465,-23.564],[-46.465,-23.543],[-46.46,-23.524],[-46.457,-23.51]]]}},{"type":"Feature","properties":{"nome":"CIDADE TIRADENTES","name":"CIDADE TIRADENTES"},"geometry":{"type":"Polygon","coordinates":[[[-46.412,-23.556],[-46.393,-23.551],[-46.376,-23.555],[-46.362,-23.567],[-46.355,-23.584],[-46.354,-23.603],[-46.363,-23.62],[-46.378,-23.629],[-46.396,-23.63],[-46.412,-23.622],[-46.421,-23.606],[-46.42,-23.585],[-46.415,-23.568],[-46.412,-23.556]]]}},{"type":"Feature","properties":{"nome":"ITAQUERA","name":"ITAQUERA"},"geometry":{"type":"Polygon","coordinates":[[[-46.501,-23.509],[-46.482,-23.504],[-46.465,-23.508],[-46.451,-23.52],[-46.444,-23.537],[-46.444,-23.557],[-46.453,-23.574],[-46.468,-23.582],[-46.485,-23.582],[-46.5,-23.573],[-46.508,-23.556],[-46.507,-23.534],[-46.503,-23.519],[-46.501,-23.509]]]}},{"type":"Feature","properties":{"nome":"SAO MATEUS","name":"SAO MATEUS"},"geometry":{"type":"Polygon","coordinates":[[[-46.491,-23.559],[-46.472,-23.554],[-46.455,-23.559],[-46.442,-23.572],[-46.436,-23.59],[-46.437,-23.611],[-46.448,-23.628],[-46.464,-23.635],[-46.482,-23.633],[-46.496,-23.622],[-46.502,-23.603],[-46.499,-23.581],[-46.494,-23.565],[-46.491,-23.559]]]}},{"type":"Feature","properties":{"nome":"SAPOPEMBA","name":"SAPOPEMBA"},"geometry":{"type":"Polygon","coordinates":[[[-46.551,-23.554],[-46.532,-23.549],[-46.516,-23.554],[-46.503,-23.568],[-46.498,-23.587],[-46.501,-23.607],[-46.513,-23.622],[-46.53,-23.628],[-46.548,-23.623],[-46.56,-23.609],[-46.562,-23.588],[-46.556,-23.568],[-46.551,-23.554]]]}},{"type":"Feature","properties":{"nome":"ARICANDUVA-FORMOSA-CARRAO","name":"ARICANDUVA-FORMOSA-CARRAO"},"geometry":{"type":"Polygon","coordinates":[[[-46.519,-23.519],[-46.5,-23.514],[-46.483,-23.518],[-46.469,-23.53],[-46.463,-23.548],[-46.465,-23.568],[-46.476,-23.583],[-46.493,-23.589],[-46.511,-23.585],[-46.523,-23.572],[-46.526,-23.552],[-46.522,-23.533],[-46.519,-23.519]]]}},{"type":"Feature","properties":{"nome":"VILA PRUDENTE","name":"VILA PRUDENTE"},"geometry":{"type":"Polygon","coordinates":[[[-46.581,-23.547],[-46.562,-23.542],[-46.547,-23.547],[-46.535,-23.56],[-46.531,-23.579],[-46.535,-23.599],[-46.547,-23.613],[-46.564,-23.617],[-46.581,-23.61],[-46.59,-23.595],[-46.589,-23.574],[-46.584,-23.557],[-46.581,-23.547]]]}},{"type":"Feature","properties":{"nome":"MOOCA","name":"MOOCA"},"geometry":{"type":"Polygon","coordinates":[[[-46.611,-23.525],[-46.592,-23.52],[-46.577,-23.524],[-46.565,-23.536],[-46.56,-23.554],[-46.563,-23.573],[-46.574,-23.585],[-46.591,-23.589],[-46.608,-23.584],[-46.619,-23.569],[-46.619,-23.549],[-46.614,-23.533],[-46.611,-23.525]]]}},{"type":"Feature","properties":{"nome":"IPIRANGA","name":"IPIRANGA"},"geometry":{"type":"Polygon","coordinates":[[[-46.611,-23.566],[-46.592,-23.561],[-46.576,-23.566],[-46.564,-23.579],[-46.56,-23.599],[-46.565,-23.619],[-46.579,-23.63],[-46.598,-23.633],[-46.615,-23.625],[-46.622,-23.607],[-46.62,-23.586],[-46.614,-23.571],[-46.611,-23.566]]]}},{"type":"Feature","properties":{"nome":"SE","name":"SE"},"geometry":{"type":"Polygon","coordinates":[[[-46.675,-23.518],[-46.657,-23.513],[-46.642,-23.517],[-46.631,-23.53],[-46.628,-23.549],[-46.632,-23.568],[-46.645,-23.579],[-46.663,-23.581],[-46.678,-23.572],[-46.685,-23.555],[-46.682,-23.535],[-46.675,-23.518]]]}},{"type":"Feature","properties":{"nome":"VILA MARIANA","name":"VILA MARIANA"},"geometry":{"type":"Polygon","coordinates":[[[-46.658,-23.558],[-46.639,-23.553],[-46.625,-23.558],[-46.615,-23.571],[-46.612,-23.591],[-46.619,-23.61],[-46.634,-23.619],[-46.653,-23.619],[-46.667,-23.607],[-46.671,-23.587],[-46.665,-23.567],[-46.658,-23.558]]]}},{"type":"Feature","properties":{"nome":"LAPA","name":"LAPA"},"geometry":{"type":"Polygon","coordinates":[[[-46.746,-23.495],[-46.727,-23.489],[-46.711,-23.492],[-46.699,-23.503],[-46.692,-23.519],[-46.692,-23.539],[-46.701,-23.554],[-46.717,-23.56],[-46.735,-23.557],[-46.747,-23.543],[-46.751,-23.524],[-46.748,-23.506],[-46.746,-23.495]]]}},{"type":"Feature","properties":{"nome":"PINHEIROS","name":"PINHEIROS"},"geometry":{"type":"Polygon","coordinates":[[[-46.722,-23.537],[-46.703,-23.532],[-46.689,-23.537],[-46.679,-23.551],[-46.677,-23.571],[-46.684,-23.59],[-46.699,-23.599],[-46.717,-23.598],[-46.73,-23.585],[-46.733,-23.565],[-46.726,-23.547],[-46.722,-23.537]]]}},{"type":"Feature","properties":{"nome":"BUTANTA","name":"BUTANTA"},"geometry":{"type":"Polygon","coordinates":[[[-46.762,-23.535],[-46.743,-23.53],[-46.729,-23.535],[-46.718,-23.549],[-46.716,-23.569],[-46.724,-23.589],[-46.739,-23.599],[-46.758,-23.597],[-46.771,-23.582],[-46.772,-23.561],[-46.766,-23.544],[-46.762,-23.535]]]}},{"type":"Feature","properties":{"nome":"SANTO AMARO","name":"SANTO AMARO"},"geometry":{"type":"Polygon","coordinates":[[[-46.734,-23.605],[-46.715,-23.6],[-46.7,-23.605],[-46.69,-23.619],[-46.688,-23.64],[-46.695,-23.659],[-46.712,-23.667],[-46.73,-23.663],[-46.741,-23.648],[-46.741,-23.628],[-46.737,-23.613],[-46.734,-23.605]]]}},{"type":"Feature","properties":{"nome":"JABAQUARA","name":"JABAQUARA"},"geometry":{"type":"Polygon","coordinates":[[[-46.669,-23.633],[-46.65,-23.628],[-46.636,-23.634],[-46.628,-23.648],[-46.628,-23.669],[-46.638,-23.683],[-46.655,-23.688],[-46.672,-23.682],[-46.681,-23.667],[-46.679,-23.648],[-46.673,-23.636],[-46.669,-23.633]]]}},{"type":"Feature","properties":{"nome":"CIDADE ADEMAR","name":"CIDADE ADEMAR"},"geometry":{"type":"Polygon","coordinates":[[[-46.689,-23.664],[-46.669,-23.659],[-46.653,-23.665],[-46.644,-23.679],[-46.645,-23.7],[-46.656,-23.714],[-46.675,-23.717],[-46.692,-23.709],[-46.699,-23.693],[-46.696,-23.675],[-46.691,-23.665],[-46.689,-23.664]]]}},{"type":"Feature","properties":{"nome":"CAMPO LIMPO","name":"CAMPO LIMPO"},"geometry":{"type":"Polygon","coordinates":[[[-46.76,-23.621],[-46.741,-23.615],[-46.726,-23.62],[-46.717,-23.634],[-46.717,-23.655],[-46.727,-23.669],[-46.746,-23.673],[-46.763,-23.666],[-46.771,-23.65],[-46.768,-23.632],[-46.762,-23.622],[-46.76,-23.621]]]}},{"type":"Feature","properties":{"nome":"M BOI MIRIM","name":"M BOI MIRIM"},"geometry":{"type":"Polygon","coordinates":[[[-46.778,-23.671],[-46.758,-23.666],[-46.743,-23.672],[-46.735,-23.688],[-46.737,-23.71],[-46.75,-23.723],[-46.769,-23.725],[-46.784,-23.715],[-46.789,-23.696],[-46.783,-23.677],[-46.778,-23.671]]]}},{"type":"Feature","properties":{"nome":"SOCORRO","name":"SOCORRO"},"geometry":{"type":"Polygon","coordinates":[[[-46.706,-23.7],[-46.686,-23.695],[-46.67,-23.702],[-46.664,-23.719],[-46.668,-23.739],[-46.683,-23.749],[-46.701,-23.748],[-46.714,-23.736],[-46.714,-23.717],[-46.708,-23.704],[-46.706,-23.7]]]}},{"type":"Feature","properties":{"nome":"PARELHEIROS","name":"PARELHEIROS"},"geometry":{"type":"Polygon","coordinates":[[[-46.796,-23.741],[-46.76,-23.731],[-46.727,-23.736],[-46.7,-23.75],[-46.681,-23.772],[-46.669,-23.8],[-46.667,-23.832],[-46.678,-23.858],[-46.703,-23.874],[-46.734,-23.878],[-46.764,-23.866],[-46.792,-23.843],[-46.81,-23.813],[-46.815,-23.779],[-46.806,-23.754],[-46.796,-23.741]]]}}]};

async function ensureGeoJson() {
  if (STATE.geoJson) return STATE.geoJson;

  
  function fetchWithTimeout(url, ms) {
    return Promise.race([
      fetch(url).then(r => r.ok ? r.json() : Promise.reject()),
      new Promise((_, rej) => setTimeout(rej, ms))
    ]);
  }

  const sources = [
    'https://cdn.jsdelivr.net/gh/codigourbano/subprefeituras-sp@master/data/subprefeituras-sp.geojson',
    'https://cdn.jsdelivr.net/gh/codigourbano/subprefeituras-sp@master/subprefeituras.geojson',
    'https://rawcdn.githack.com/codigourbano/subprefeituras-sp/master/data/subprefeituras-sp.geojson',
  ];

  for (const url of sources) {
    try {
      const data = await fetchWithTimeout(url, 5000);
      if (data?.features?.length > 5) {
        STATE.geoJson = data;
        return STATE.geoJson;
      }
    } catch(e) {}
  }

  STATE.geoJson = SP_GEOJSON_FALLBACK;
  return STATE.geoJson;
}



function normSub(s) {
  return safeStr(s).toUpperCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
const SUB_ALIASES = {
  'SOCORRO': 'SOCORRO',
  'CAPELA DO SOCORRO': 'SOCORRO',
  'ITAIM BIBI': 'PINHEIROS',
  'VILA MARIA': 'VILA MARIA-VILA GUILHERME',
  'VILA GUILHERME': 'VILA MARIA-VILA GUILHERME',
  'VILA MARIANA': 'VILA MARIANA',
  'ARICANDUVA': 'ARICANDUVA-FORMOSA-CARRAO',
  'ARICANDUVA FORMOSA CARRAO': 'ARICANDUVA-FORMOSA-CARRAO',
  'ARICANDUVA-FORMOSA-CAR': 'ARICANDUVA-FORMOSA-CARRAO',
  'ARICANDUVA-FORMOSA-C': 'ARICANDUVA-FORMOSA-CARRAO',
  'ARICANDUVA-FORMOSA-CARRAO': 'ARICANDUVA-FORMOSA-CARRAO',
  'FORMOSA-CARRÃO': 'ARICANDUVA-FORMOSA-CARRAO',
  'ERMELINO': 'ERMELINO MATARAZZO',
  'JACANA': 'JACANA-TREMEMBE',
  'JACANA TREMEMBE': 'JACANA-TREMEMBE',
  'TREMEMBE': 'JACANA-TREMEMBE',
  'PIRITUBA': 'PIRITUBA-JARAGUA',
  'JARAGUA': 'PIRITUBA-JARAGUA',
  'PIRITUBA-JARAGUA': 'PIRITUBA-JARAGUA',
  'PIRITUBA-JAR': 'PIRITUBA-JARAGUA',
  'FREGUESIA': 'FREGUESIA-BRASILANDIA',
  'BRASILANDIA': 'FREGUESIA-BRASILANDIA',
  'FREGUESIA BRASILANDIA': 'FREGUESIA-BRASILANDIA',
  'CASA VERDE': 'CASA VERDE-CACHOEIRINHA',
  'CACHOEIRINHA': 'CASA VERDE-CACHOEIRINHA',
  'CASA VERDE CACHOEIRINHA': 'CASA VERDE-CACHOEIRINHA',
  'CASA VERDE-CACHOEIRINA': 'CASA VERDE-CACHOEIRINHA',
  'CASA VERDE-CACH': 'CASA VERDE-CACHOEIRINHA',
  'SANTANA': 'SANTANA-TUCURUVI',
  'TUCURUVI': 'SANTANA-TUCURUVI',
  'SANTANA-TUCURUVI': 'SANTANA-TUCURUVI',
  'SANTANA TUCURUVI': 'SANTANA-TUCURUVI',
  'M BOI MIRIM': 'M BOI MIRIM',
  'MBO MIRIM': 'M BOI MIRIM',
  'MBOI MIRIM': 'M BOI MIRIM',
  'SAO MATEUS': 'SAO MATEUS',
  'SÃO MATEUS': 'SAO MATEUS',
  'SAO MIGUEL': 'SAO MIGUEL',
  'SÃO MIGUEL': 'SAO MIGUEL',
  'CIDADE TIRADENTES': 'CIDADE TIRADENTES',
  'CIDADE ADEMAR': 'CIDADE ADEMAR',
  'CAMPO LIMPO': 'CAMPO LIMPO',
  'VILA PRUDENTE': 'VILA PRUDENTE',
  'SAPOPEMBA': 'SAPOPEMBA',
  'PENHA': 'PENHA',
  'IPIRANGA': 'IPIRANGA',
  'MOOCA': 'MOOCA',
  'JABAQUARA': 'JABAQUARA',
  'LAPA': 'LAPA',
  'PINHEIROS': 'PINHEIROS',
  'BUTANTA': 'BUTANTA',
  'BUTANTÃ': 'BUTANTA',
  'PARELHEIROS': 'PARELHEIROS',
  'ITAQUERA': 'ITAQUERA',
  'GUAIANASES': 'GUAIANASES',
  'PERUS': 'PERUS',
};

function resolveSubName(s) {
  const n = normSub(s);
  if (SUB_ALIASES[n]) return normSub(SUB_ALIASES[n]);
  for (const [k, v] of Object.entries(SUB_ALIASES)) {
    if (n.startsWith(normSub(k)) || normSub(k).startsWith(n)) return normSub(v);
  }
  return n;
}




Chart.defaults.font.family = "'Plus Jakarta Sans', sans-serif";
Chart.defaults.font.size   = 11;
Chart.defaults.color       = '#6b7fa8';
Chart.defaults.plugins.tooltip.backgroundColor = '#002060';
Chart.defaults.plugins.tooltip.titleColor      = '#93c5fd';
Chart.defaults.plugins.tooltip.bodyColor       = '#dbeafe';
Chart.defaults.plugins.tooltip.borderColor     = 'rgba(96,165,250,.25)';
Chart.defaults.plugins.tooltip.borderWidth     = 1;
Chart.defaults.plugins.tooltip.cornerRadius    = 8;
Chart.defaults.plugins.tooltip.padding         = 10;
Chart.defaults.plugins.tooltip.titleFont       = { family:"'Space Grotesk'", size:11, weight:'600' };
Chart.defaults.plugins.tooltip.bodyFont        = { family:"'Space Grotesk'", size:11 };
Chart.defaults.animation.duration              = 900;
Chart.defaults.animation.easing               = 'easeOutQuart';
(function() {
  let _zoomTimer = null;
  let _lastW = window.innerWidth;

  function maybeRerender() {
    clearTimeout(_zoomTimer);
    _zoomTimer = setTimeout(() => {
      if (typeof showDash === 'function') {
        const prevDur = Chart.defaults.animation.duration;
        Chart.defaults.animation.duration = 0;
        showDash(STATE.currentDash);
        requestAnimationFrame(() => {
          Chart.defaults.animation.duration = prevDur;
        });
      }
    }, 150);
  }

  window.addEventListener('resize', maybeRerender);
})();

function destroyChart(id) {
  if (STATE.charts[id]) { try { STATE.charts[id].destroy(); } catch(e){} delete STATE.charts[id]; }
}





function makeBarChart(canvasId, labels, data, opts = {}) {
  destroyChart(canvasId);
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;

  const barPalettes = [
    ['#1e3a8a','#2563eb','#7ec8f8'],
    ['#0E5480','#2E86E8','#7DBFF5'],
    ['#5A2FB0','#7C6FCD','#B5AEF0'],
    ['#B05000','#F0A500','#F8CC60'],
    ['#A02040','#E05580','#F598B8'],
    ['#0e4f8a','#1a7fd4','#70b8f0'],
    ['#185085','#3498DB','#85C8F0'],
    ['#442080','#9B59B6','#D4A8E8'],
    ['#8A4000','#E67E22','#F5BC80'],
    ['#8B0030','#C0392B','#E88880'],
  ];
  const glowColors = [
    'rgba(37,99,235,.4)','rgba(46,134,232,.4)','rgba(124,111,205,.4)',
    'rgba(240,165,0,.4)', 'rgba(224,85,128,.4)','rgba(37,99,235,.4)',
    'rgba(52,152,219,.4)','rgba(155,89,182,.4)','rgba(230,126,34,.4)',
    'rgba(192,57,43,.4)',
  ];

  const solidColors = data.map((_, i) =>
    opts.colors ? opts.colors[i % opts.colors.length] : barPalettes[i % barPalettes.length][1]
  );

  let gradientsCreated = false;

  const richBarPlugin = {
    id: 'richBar_' + canvasId,

    afterLayout(chart) {
      if (gradientsCreated) return;
      gradientsCreated = true;
      const c = chart.ctx;
      const { left, right, top, bottom, width, height } = chart.chartArea;
      const isH = chart.options.indexAxis === 'y';

      chart.data.datasets[0].backgroundColor = data.map((_, i) => {
        if (opts.colors) return opts.colors[i % opts.colors.length];
        const [c1, c2, c3] = barPalettes[i % barPalettes.length];
        const g = isH
          ? c.createLinearGradient(left, 0, right, 0)
          : c.createLinearGradient(0, bottom, 0, top);
        g.addColorStop(0,   c1);
        g.addColorStop(0.6, c2);
        g.addColorStop(1,   c3);
        return g;
      });
      chart.data.datasets[0].hoverBackgroundColor = chart.data.datasets[0].backgroundColor;
      chart.update('none');
    },

    beforeDatasetsDraw(chart) {
      const c = chart.ctx;
      const isH = chart.options.indexAxis === 'y';
      chart.data.datasets.forEach((ds, di) => {
        const meta = chart.getDatasetMeta(di);
        if (meta.hidden) return;
        meta.data.forEach((bar, i) => {
          c.save();
          const gi = opts.colors ? 0 : i % glowColors.length;
          c.shadowColor   = opts.colors ? 'rgba(37,99,235,.3)' : glowColors[gi];
          c.shadowBlur    = 12;
          c.shadowOffsetX = isH ? 3 : 0;
          c.shadowOffsetY = isH ? 0 : -4;
          bar.draw(c);
          c.restore();
        });
      });
    },

    afterDatasetsDraw(chart) {
      const c = chart.ctx;
      const isH = chart.options.indexAxis === 'y';
      c.save();
      c.font = "700 10.5px 'Space Mono', monospace";
      c.textBaseline = 'middle';
      chart.data.datasets.forEach((ds, di) => {
        const meta = chart.getDatasetMeta(di);
        if (meta.hidden) return;
        meta.data.forEach((bar, i) => {
          const val = ds.data[i];
          if (!val || val <= 0) return;
          const label = fmtNum(val);
          const tw = c.measureText(label).width;
          if (isH) {
            const inside = bar.width > tw + 20;
            c.fillStyle = inside ? 'rgba(255,255,255,.97)' : (opts.colors ? '#1A3A30' : barPalettes[i % barPalettes.length][0]);
            c.textAlign  = inside ? 'right' : 'left';
            c.fillText(label, inside ? bar.x - 9 : bar.x + 9, bar.y);
          } else {
            c.fillStyle = '#1A3A30';
            c.textAlign  = 'center';
            c.fillText(label, bar.x, bar.y - 8);
          }
        });
      });
      c.restore();
    }
  };

  STATE.charts[canvasId] = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: solidColors,
        hoverBackgroundColor: solidColors,
        borderRadius: opts.horizontal
          ? { topRight: 8, bottomRight: 8, topLeft: 0, bottomLeft: 0 }
          : { topLeft: 8, topRight: 8, bottomLeft: 0, bottomRight: 0 },
        borderSkipped: false,
        borderWidth: 0,
        barPercentage: 0.70,
        categoryPercentage: 0.88,
      }]
    },
    options: {
      indexAxis: opts.horizontal ? 'y' : 'x',
      responsive: true,
      maintainAspectRatio: false,
      layout: {
        padding: {
          top:   opts.horizontal ? 0  : 28,
          right: opts.horizontal ? 88 : 12,
          left:  4,
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: c2 => '  ' + fmtNum(c2.parsed[opts.horizontal ? 'x' : 'y']) + (opts.unit ? ' ' + opts.unit : '')
          }
        }
      },
      scales: {
        x: {
          grid: { color: opts.horizontal ? 'rgba(29,78,216,.06)' : 'transparent', drawBorder: false },
          border: { display: false },
          ticks: { font: { size: 10, weight: '600', family: "'Space Mono'" }, color: '#6b7fa8', maxRotation: opts.horizontal ? 0 : 30, autoSkip: true, maxTicksLimit: opts.horizontal ? 6 : 10 }
        },
        y: {
          grid: { color: opts.horizontal ? 'transparent' : 'rgba(29,78,216,.06)', drawBorder: false },
          border: { display: false },
          ticks: { font: { size: 10.5, weight: '600', family: "'Space Grotesk'" }, color: '#3d5080' }
        }
      },
      animation: { duration: 1000, easing: 'easeOutQuart' }
    },
    plugins: [richBarPlugin]
  }, 50);
}




function makeDonutChart(canvasId, labels, data, opts = {}) {
  destroyChart(canvasId);
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const total = data.reduce((a,b)=>a+b,0);
  const palette = opts.colors || MULTI;

  const centerPlugin = {
    id: 'ctr_' + canvasId,
    afterDraw(chart) {
      const { ctx: c, chartArea:{left,right,top,bottom} } = chart;
      const cx=(left+right)/2, cy=(top+bottom)/2;
      c.save();
      const rad = c.createRadialGradient(cx,cy,0,cx,cy,42);
      rad.addColorStop(0,'rgba(37,99,235,.12)');
      rad.addColorStop(1,'rgba(37,99,235,0)');
      c.beginPath(); c.arc(cx,cy,42,0,Math.PI*2);
      c.fillStyle=rad; c.fill();

      c.font = "800 21px 'Space Grotesk', sans-serif";
      c.fillStyle = '#0f172a';
      c.textAlign='center'; c.textBaseline='middle';
      c.fillText(fmtNum(total), cx, cy - 8);

      c.font = "700 8.5px 'Space Mono', monospace";
      c.fillStyle = '#5a6f96';
      c.letterSpacing = '0.1em';
      c.fillText((opts.centerLabel||'TOTAL').toUpperCase(), cx, cy + 12);
      c.restore();
    }
  };

  STATE.charts[canvasId] = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: palette.slice(0,data.length),
        hoverBackgroundColor: palette.slice(0,data.length).map(c => c + 'EE'),
        borderWidth: 3,
        borderColor: '#FFFFFF',
        hoverBorderWidth: 0,
        hoverOffset: 14,
        spacing: 2,
      }]
    },
    options: {
      responsive:true, maintainAspectRatio:false, cutout:'63%',
      plugins: {
        legend:{display:false},
        tooltip:{
          callbacks:{
            title: items => items[0].label,
            label: c2 => `  ${fmtNum(c2.parsed)} unidades`,
            afterLabel: c2 => `  ${total?((c2.parsed/total)*100).toFixed(1):'0'}% do total`,
          }
        }
      },
      animation:{
        animateRotate:true,
        animateScale:false,
        duration:1300,
        easing:'easeOutBack',
      }
    },
    plugins:[centerPlugin]
  }, 50);
}



function makeStackedBarChart(canvasId, labels, datasets, opts={}) {
  destroyChart(canvasId);
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  STATE.charts[canvasId] = new Chart(canvas, {
    type:'bar', data:{labels,datasets},
    options:{
      responsive:true, maintainAspectRatio:false,
      plugins:{legend:{display:true,labels:{font:{size:10,weight:'500'},color:'#2A3D35',boxWidth:10,boxHeight:10,padding:14,usePointStyle:true,pointStyle:'circle'}},tooltip:{mode:'index',intersect:false}},
      scales:{
        x:{stacked:true,grid:{display:false},border:{display:false},ticks:{font:{size:10},color:'#5a6f96'}},
        y:{stacked:true,grid:{color:'rgba(29,78,216,.06)'},border:{display:false},ticks:{font:{size:10},color:'#5a6f96'}}
      }
    }
  }, 50);
}


function makeAreaChart(canvasId, labels, datasets, opts={}) {
  destroyChart(canvasId);
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const baseColors = ['#2563eb','#1d4ed8','#7C6FCD','#E8A020','#D85A30'];
  const styled = datasets.map((ds,i) => {
    const c = ds.color||baseColors[i%baseColors.length];
    const g = ctx.createLinearGradient(0,0,0,canvas.offsetHeight||240);
    g.addColorStop(0,c+'44'); g.addColorStop(0.6,c+'18'); g.addColorStop(1,c+'00');
    return { ...ds, borderColor:c, backgroundColor:g, borderWidth:2.5, fill:true, tension:0.42,
      pointBackgroundColor:c, pointBorderColor:'#fff', pointBorderWidth:2,
      pointRadius:ds.data.length>18?2.5:4, pointHoverRadius:7, pointHoverBackgroundColor:c };
  }, 50);
  STATE.charts[canvasId] = new Chart(canvas, {
    type:'line', data:{labels,datasets:styled},
    options:{
      responsive:true, maintainAspectRatio:false,
      interaction:{mode:'index',intersect:false},
      plugins:{
        legend:{display:datasets.length>1,labels:{font:{size:10,weight:'500'},color:'#2A3D35',boxWidth:10,boxHeight:10,padding:14,usePointStyle:true,pointStyle:'circle'}},
        tooltip:{callbacks:{label:ctx2=>`  ${ctx2.dataset.label||''}: ${fmtNum(ctx2.parsed.y)}`}}
      },
      scales:{
        x:{grid:{display:false},border:{display:false},ticks:{font:{size:10},color:'#5a6f96',maxRotation:30,autoSkip:true,maxTicksLimit:14}},
        y:{grid:{color:'rgba(29,78,216,.06)'},border:{display:false},ticks:{font:{size:10},color:'#5a6f96'},beginAtZero:true}
      },
      animation:{duration:1000,easing:'easeOutQuart'}
    }
  }, 50);
}



const HBAR_THEMES = {
  teal: [
    { g: 'linear-gradient(90deg,#003087,#2563eb,#60a5fa)', glow: 'rgba(37,99,235,.40)' },
    { g: 'linear-gradient(90deg,#1a3d7c,#3b82f6,#7ec8f8)', glow: 'rgba(37,99,235,.35)' },
    { g: 'linear-gradient(90deg,#1e3a8a,#2563eb,#7ec8f8)', glow: 'rgba(37,99,235,.32)' },
    { g: 'linear-gradient(90deg,#003087,#1d4ed8,#60a5fa)', glow: 'rgba(37,99,235,.38)' },
    { g: 'linear-gradient(90deg,#1a3d7c,#2563eb,#93c5fd)', glow: 'rgba(37,99,235,.30)' },
    { g: 'linear-gradient(90deg,#003087,#1d4ed8,#60a5fa)', glow: 'rgba(37,99,235,.35)' },
    { g: 'linear-gradient(90deg,#1e3a8a,#3b82f6,#93c5fd)', glow: 'rgba(37,99,235,.33)' },
    { g: 'linear-gradient(90deg,#1a3d7c,#2563eb,#7ec8f8)', glow: 'rgba(37,99,235,.36)' },
    { g: 'linear-gradient(90deg,#003087,#2563eb,#93c5fd)', glow: 'rgba(37,99,235,.30)' },
    { g: 'linear-gradient(90deg,#003087,#2563eb,#bfdbfe)', glow: 'rgba(37,99,235,.35)' },
  ],
  fech: [
    { g: 'linear-gradient(90deg,#0A3A6E,#1A6EC0,#4A9EE8)', glow: 'rgba(26,110,192,.40)' },
    { g: 'linear-gradient(90deg,#0C3F7A,#2278CC,#5AAAEA)', glow: 'rgba(34,120,204,.36)' },
    { g: 'linear-gradient(90deg,#0E3D72,#1E74C6,#52A6EA)', glow: 'rgba(30,116,198,.38)' },
    { g: 'linear-gradient(90deg,#0A3868,#1868B8,#489AE5)', glow: 'rgba(24,104,184,.35)' },
    { g: 'linear-gradient(90deg,#0C4080,#2080D0,#5CAEF0)', glow: 'rgba(32,128,208,.40)' },
    { g: 'linear-gradient(90deg,#0A3A70,#1A72C4,#4EA2E8)', glow: 'rgba(26,114,196,.36)' },
    { g: 'linear-gradient(90deg,#0D3C76,#1C76C8,#54A8EC)', glow: 'rgba(28,118,200,.37)' },
    { g: 'linear-gradient(90deg,#0A3668,#167CBD,#4C96E3)', glow: 'rgba(22,124,189,.35)' },
    { g: 'linear-gradient(90deg,#0B3D74,#1B70C2,#50A4E9)', glow: 'rgba(27,112,194,.38)' },
    { g: 'linear-gradient(90deg,#0E4280,#2282D2,#5EB0F2)', glow: 'rgba(34,130,210,.36)' },
  ],
  abert: [
    { g: 'linear-gradient(90deg,#7A1020,#C8303A,#E87060)', glow: 'rgba(200,48,58,.40)'   },
    { g: 'linear-gradient(90deg,#801520,#CC3030,#EA7255)', glow: 'rgba(204,48,48,.36)'   },
    { g: 'linear-gradient(90deg,#781018,#C42830,#E86A58)', glow: 'rgba(196,40,48,.38)'   },
    { g: 'linear-gradient(90deg,#7C1222,#CA3035,#EB7060)', glow: 'rgba(202,48,53,.35)'   },
    { g: 'linear-gradient(90deg,#7E1020,#C62C2C,#E96855)', glow: 'rgba(198,44,44,.40)'   },
    { g: 'linear-gradient(90deg,#7A1218,#C83032,#EA6E5A)', glow: 'rgba(200,48,50,.36)'   },
    { g: 'linear-gradient(90deg,#7C1020,#CC3038,#EC7260)', glow: 'rgba(204,48,56,.37)'   },
    { g: 'linear-gradient(90deg,#781418,#C42E30,#E86C58)', glow: 'rgba(196,46,48,.35)'   },
    { g: 'linear-gradient(90deg,#7E1020,#CA3030,#EB6E56)', glow: 'rgba(202,48,48,.38)'   },
    { g: 'linear-gradient(90deg,#801222,#CE3235,#EC7262)', glow: 'rgba(206,50,53,.36)'   },
  ],
  ent: [
    { g: 'linear-gradient(90deg,#3A1880,#6A48C8,#A882E8)', glow: 'rgba(106,72,200,.40)'  },
    { g: 'linear-gradient(90deg,#3C1A84,#6E4CCC,#AC88EC)', glow: 'rgba(110,76,204,.36)'  },
    { g: 'linear-gradient(90deg,#3A1880,#6848C6,#A680E8)', glow: 'rgba(104,72,198,.38)'  },
    { g: 'linear-gradient(90deg,#3C1882,#6A4ACA,#AA84EA)', glow: 'rgba(106,74,202,.35)'  },
    { g: 'linear-gradient(90deg,#381680,#6648C8,#A882E8)', glow: 'rgba(102,72,200,.40)'  },
    { g: 'linear-gradient(90deg,#3A1882,#6C4ACE,#AE88EC)', glow: 'rgba(108,74,206,.36)'  },
    { g: 'linear-gradient(90deg,#381880,#6848C8,#A880E6)', glow: 'rgba(104,72,200,.37)'  },
    { g: 'linear-gradient(90deg,#3C1884,#6E4CCC,#AC86EA)', glow: 'rgba(110,76,204,.35)'  },
    { g: 'linear-gradient(90deg,#3A1880,#6A48C8,#AA84E8)', glow: 'rgba(106,72,200,.38)'  },
    { g: 'linear-gradient(90deg,#3C1A80,#6C4CCA,#AE88EC)', glow: 'rgba(108,76,202,.36)'  },
  ],
  gov: [
    { g: 'linear-gradient(90deg,#7A4800,#D48800,#F0C040)', glow: 'rgba(212,136,0,.40)'   },
    { g: 'linear-gradient(90deg,#7C4A00,#D68C00,#F2C444)', glow: 'rgba(214,140,0,.36)'   },
    { g: 'linear-gradient(90deg,#784600,#D28400,#EEC03C)', glow: 'rgba(210,132,0,.38)'   },
    { g: 'linear-gradient(90deg,#7C4800,#D68800,#F0BE40)', glow: 'rgba(214,136,0,.35)'   },
    { g: 'linear-gradient(90deg,#7A4600,#D48600,#F0C040)', glow: 'rgba(212,134,0,.40)'   },
    { g: 'linear-gradient(90deg,#784800,#D28A00,#EEC23E)', glow: 'rgba(210,138,0,.36)'   },
    { g: 'linear-gradient(90deg,#7C4800,#D68C00,#F2C242)', glow: 'rgba(214,140,0,.37)'   },
    { g: 'linear-gradient(90deg,#7A4600,#D48600,#EEC03C)', glow: 'rgba(212,134,0,.35)'   },
    { g: 'linear-gradient(90deg,#7C4800,#D68800,#F0BF40)', glow: 'rgba(214,136,0,.38)'   },
    { g: 'linear-gradient(90deg,#7A4A00,#D48E00,#F2C444)', glow: 'rgba(212,142,0,.36)'   },
  ],
  multi: null, 
};
HBAR_THEMES.fechada   = HBAR_THEMES.fech;
HBAR_THEMES.aberta    = HBAR_THEMES.abert;
HBAR_THEMES.entidades = HBAR_THEMES.ent;
HBAR_THEMES.governo   = HBAR_THEMES.gov;


function renderHBar(containerId, data, maxVal, theme = 'teal') {
  const el = document.getElementById(containerId);
  if (!el) return;
  const mx = maxVal || Math.max(...data.map(d => d.val), 1);

  const multiPalette = [
    { g: 'linear-gradient(90deg,#1e3a8a,#2563eb,#7ec8f8)', glow: 'rgba(37,99,235,.35)' },
    { g: 'linear-gradient(90deg,#0E5480,#2E86E8,#7DBFF5)', glow: 'rgba(46,134,232,.35)' },
    { g: 'linear-gradient(90deg,#5A2FB0,#7C6FCD,#B5AEF0)', glow: 'rgba(124,111,205,.35)' },
    { g: 'linear-gradient(90deg,#B05000,#F0A500,#F8CC60)', glow: 'rgba(240,165,0,.35)'   },
    { g: 'linear-gradient(90deg,#A02040,#E05580,#F598B8)', glow: 'rgba(224,85,128,.35)'  },
    { g: 'linear-gradient(90deg,#003087,#2563eb,#60a5fa)', glow: 'rgba(37,99,235,.35)'  },
    { g: 'linear-gradient(90deg,#185085,#3498DB,#85C8F0)', glow: 'rgba(52,152,219,.35)'  },
    { g: 'linear-gradient(90deg,#442080,#9B59B6,#D4A8E8)', glow: 'rgba(155,89,182,.35)'  },
    { g: 'linear-gradient(90deg,#8A4000,#E67E22,#F5BC80)', glow: 'rgba(230,126,34,.35)'  },
    { g: 'linear-gradient(90deg,#8B0030,#C0392B,#E88880)', glow: 'rgba(192,57,43,.35)'   },
  ];

  const activePalette = theme && HBAR_THEMES[theme] ? HBAR_THEMES[theme] : null;

  el.innerHTML = data.map((d, i) => {
    const pct = Math.max((d.val / mx) * 100, 0);
    const pctStr = pct.toFixed(2);

    let grad, glow;
    if (d.color && d.color !== 'var(--accent)' && !d.color.startsWith('linear')) {
      grad = `linear-gradient(90deg, ${d.color}EE, ${d.color}BB, ${d.color}77)`;
      glow = `${d.color}55`;
    } else if (d.color && d.color.startsWith('linear')) {
      grad = d.color;
      glow = 'rgba(37,99,235,.3)';
    } else if (activePalette) {
      const p = activePalette[i % activePalette.length];
      grad = p.g;
      glow = p.glow;
    } else {
      const p = multiPalette[i % multiPalette.length];
      grad = p.g;
      glow = p.glow;
    }

    const showInside = pct > 18;

    return `
    <div class="hrow" data-label="${String(d.label).replace(/"/g,'&quot;')}" data-val="${d.val}" style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
      <div style="
        font-size:11px;color:var(--text-2);
        width:154px;flex-shrink:0;text-align:right;
        overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
        font-weight:600;letter-spacing:-.01em;
        font-family:var(--font2);
      " title="${d.label}">${d.label}</div>

      <div style="
        flex:1;height:28px;
        background:rgba(29,78,216,.07);
        border-radius:999px;overflow:hidden;position:relative;
      ">
        <div style="
          position:absolute;inset:0;
          width:${pctStr}%;
          background:${grad};
          border-radius:999px;
          transition:width 1.1s cubic-bezier(.34,1.2,.64,1);
          min-width:${d.val > 0 ? '6px' : '0'};
          box-shadow:0 3px 14px ${glow};
          display:flex;align-items:center;
          ${showInside ? 'justify-content:flex-end;padding-right:11px;' : ''}
        ">
          ${showInside ? `
          <span style="
            font-family:var(--mono);font-size:10.5px;font-weight:700;
            color:rgba(255,255,255,.97);white-space:nowrap;
            text-shadow:0 1px 5px rgba(0,0,0,.35);letter-spacing:-.01em;
          ">${fmtNum(d.val)}</span>` : ''}
        </div>

        ${!showInside && d.val > 0 ? `
        <span style="
          position:absolute;left:calc(${pctStr}% + 9px);
          top:50%;transform:translateY(-50%);
          font-family:var(--mono);font-size:10.5px;
          color:var(--text-1);font-weight:700;white-space:nowrap;
        ">${fmtNum(d.val)}</span>` : ''}
      </div>
    </div>`;
  }).join('');
}




function renderDonutLegend(containerId, labels, data, colors) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const total = data.reduce((a,b)=>a+b,0);
  el.innerHTML = labels.map((l,i) => `
    <div class="donut-legend-item">
      <div style="width:12px;height:12px;border-radius:3px;flex-shrink:0;background:${colors[i]}"></div>
      <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500" title="${l}">${l}</span>
      <span style="font-family:var(--mono);font-size:10.5px;color:var(--text-1);font-weight:600">${fmtNum(data[i])}</span>
      <span style="font-size:10px;color:var(--text-3);margin-left:5px;min-width:38px;text-align:right">${total?((data[i]/total)*100).toFixed(1):0}%</span>
    </div>`).join('');
}






function makeAreaChart(canvasId, labels, datasets, opts = {}) {
  destroyChart(canvasId);
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;
  const ctx = canvas.getContext('2d');

  const styled = datasets.map((ds, i) => {
    const baseColors = ['#2563eb','#1d4ed8','#7C6FCD','#E8A020','#D85A30'];
    const c = ds.color || baseColors[i % baseColors.length];
    const grad = ctx.createLinearGradient(0, 0, 0, canvas.offsetHeight || 240);
    grad.addColorStop(0, c + '55');
    grad.addColorStop(1, c + '00');
    return {
      ...ds,
      borderColor: c,
      backgroundColor: grad,
      borderWidth: 2.5,
      fill: true,
      tension: 0.4,
      pointBackgroundColor: c,
      pointBorderColor: '#fff',
      pointBorderWidth: 2,
      pointRadius: 4,
      pointHoverRadius: 6,
      pointHoverBackgroundColor: c,
    };
  }, 50);

  STATE.charts[canvasId] = new Chart(canvas, {
    type: 'line',
    data: { labels, datasets: styled },
    options: {
      responsive: true, maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: datasets.length > 1,
          labels: { font:{size:10}, color:'#2A3D35', boxWidth:10, boxHeight:10, padding:14, usePointStyle:true, pointStyle:'circle' }
        },
        tooltip: { callbacks: { label: ctx => `  ${ctx.dataset.label||''}: ${fmtNum(ctx.parsed.y)}` } }
      },
      scales: {
        x: { grid:{display:false}, border:{display:false}, ticks:{font:{size:10},color:'#5a6f96'} },
        y: { grid:{display: opts.noGrid ? false : true, color:'rgba(29,78,216,.06)'}, border:{display:false}, ticks:{font:{size:10},color:'#5a6f96'}, beginAtZero:true }
      },
      animation: { duration:1000, easing:'easeOutQuart' }
    }
  }, 50);
}


function renderWaffle(containerId, value, total, color1 = '#2563eb', color2 = '#dbeafe') {
  const el = document.getElementById(containerId);
  if (!el) return;
  const cols = 10, rows = 10, cells = cols * rows;
  const filled = Math.round((value / (total || 1)) * cells);
  const size = 20, gap = 3;
  const svgW = cols * (size + gap) - gap;
  const svgH = rows * (size + gap) - gap;

  let squares = '';
  for (let i = 0; i < cells; i++) {
    const col = i % cols, row = Math.floor(i / cols);
    const x = col * (size + gap), y = row * (size + gap);
    const isFilled = i < filled;
    squares += `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="2"
      fill="${isFilled ? color1 : color2}"
      opacity="${isFilled ? 1 : 0.5}"
      style="transition:fill .4s ${i*8}ms"/>`;
  }

  const pct = total ? ((value / total) * 100).toFixed(1) : '0';
  el.innerHTML = `
    <div style="display:flex;align-items:center;justify-content:center;gap:24px;flex-wrap:wrap">
      <svg width="${svgW}" height="${svgH}" viewBox="0 0 ${svgW} ${svgH}">${squares}</svg>
      <div style="text-align:center">
        <div style="font-size:48px;font-weight:800;color:${color1};line-height:1;font-variant-numeric:tabular-nums;letter-spacing:-.03em">${pct}%</div>
        <div style="font-size:13px;color:var(--text-3);margin-top:8px;font-weight:500">${fmtNum(value)} de ${fmtNum(total)}</div>
      </div>
    </div>`;
}


function renderBulletList(containerId, items) {
  const el = document.getElementById(containerId);
  if (!el) return;

  const gradients = [
    'linear-gradient(90deg,#0B5E47,#2563eb,#60a5fa)',
    'linear-gradient(90deg,#C07000,#F0A500,#F5CC60)',
    'linear-gradient(90deg,#1B6FAA,#2E86E8,#6EB5F5)',
    'linear-gradient(90deg,#5A38B0,#7C6FCD,#B0A5F0)',
    'linear-gradient(90deg,#B02050,#E05580,#F596B5)',
  ];

  el.innerHTML = items.map((item, i) => {
    const pct = Math.min((item.value / (item.max || 1)) * 100, 100);
    const grad = item.color
      ? `linear-gradient(90deg,${item.color}dd,${item.color}88)`
      : gradients[i % gradients.length];

    const shadowColors = ['rgba(37,99,235,.45)','rgba(240,165,0,.45)','rgba(46,134,232,.45)','rgba(124,111,205,.45)','rgba(224,85,128,.45)'];
    const shadow = shadowColors[i % shadowColors.length];

    return `
    <div style="margin-bottom:18px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <span style="font-size:12px;color:var(--text-2);font-weight:700;letter-spacing:-.01em">${item.label}</span>
        <span style="font-family:var(--mono);font-size:11px;color:var(--text-1);font-weight:700">${fmtNum(item.value)}</span>
      </div>
      <div style="position:relative;height:36px;background:rgba(29,78,216,.07);border-radius:999px;overflow:hidden">
        <div style="
          position:absolute;inset:0;
          width:${pct.toFixed(1)}%;
          background:${grad};
          border-radius:999px;
          transition:width 1.1s cubic-bezier(.34,1.2,.64,1);
          min-width:${item.value>0?'52px':'0'};
          display:flex;align-items:center;padding-left:14px;
          box-shadow:${shadow};
        ">
          <span style="
            font-family:var(--mono);font-size:12px;font-weight:700;
            color:rgba(255,255,255,.95);white-space:nowrap;
            text-shadow:0 1px 4px rgba(0,0,0,.25);
            letter-spacing:.01em;
          ">${pct.toFixed(0)}%</span>
        </div>
      </div>
    </div>`;
  }).join('');
}




function renderTreemap(containerId, data, opts = {}) {
  renderRanking(containerId, data, opts);
}

function renderRanking(containerId, data, opts = {}) {
  const el = document.getElementById(containerId);
  if (!el) return;
  if (!data || !data.length) {
    el.innerHTML = '<div style="color:var(--text-3);font-size:12px;padding:16px;text-align:center">Sem dados disponíveis</div>';
    return;
  }

  const sorted = [...data].sort((a,b) => b.val - a.val);
  const maxVal = sorted[0].val;
  const total  = sorted.reduce((s,d) => s+d.val, 0);

  const n = sorted.length || 1;
  const tealScale = (t) => {
    const r = Math.round(30  + (147-30)  * t);
    const g = Math.round(58  + (197-58)  * t);
    const b = Math.round(138 + (253-138) * t);
    return `rgb(${r},${g},${b})`;
  };

  el.innerHTML = sorted.map((d, i) => {
    const t    = n > 1 ? i / (n - 1) : 0;
    const clr  = tealScale(t);
    const dark = tealScale(Math.max(0, t - 0.18));
    const pct   = maxVal > 0 ? ((d.val / maxVal) * 100).toFixed(1) : '0';
    const share = total  > 0 ? ((d.val / total)  * 100).toFixed(1) : '0';
    const shortLabel = d.label.length > 32 ? d.label.slice(0,30)+'…' : d.label;

    return `
    <div style="display:flex;align-items:center;gap:10px;padding:7px 10px;margin-bottom:2px;border-radius:10px;transition:background .15s" onmouseenter="this.style.background='rgba(29,78,216,.04)'" onmouseleave="this.style.background='transparent'">
      <div style="width:22px;height:22px;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:10px;font-family:var(--mono);font-weight:700;color:${clr};background:${clr}22;border-radius:6px;">${i+1}</div>
      <div style="flex:1;min-width:0">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px">
          <span style="font-size:11.5px;font-weight:600;color:var(--text-1);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--font2);letter-spacing:-.01em" title="${d.label}">${shortLabel}</span>
          <div style="display:flex;align-items:center;gap:8px;flex-shrink:0;margin-left:10px">
            <span style="font-family:var(--mono);font-size:11.5px;font-weight:700;color:${dark}">${fmtNum(d.val)}</span>
            <span style="font-size:9.5px;color:var(--text-3);font-weight:600;min-width:34px;text-align:right">${share}%</span>
          </div>
        </div>
        <div style="height:8px;background:rgba(29,78,216,.08);border-radius:999px;overflow:hidden">
          <div style="height:100%;width:${pct}%;background:linear-gradient(90deg,${dark},${clr});border-radius:999px;box-shadow:0 2px 6px ${clr}50;transition:width 1.1s cubic-bezier(.34,1.2,.64,1)"></div>
        </div>
      </div>
    </div>`;
  }).join('');
}



function makeBarChartSquare(canvasId, labels, data, opts = {}) {
  destroyChart(canvasId);
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;

  const n = data.length || 1;
  const tealSeq = data.map((_, i) => {
    const t = n > 1 ? i / (n - 1) : 0;
    const r = Math.round(30  + (147-30)  * t);
    const g = Math.round(58  + (197-58)  * t);
    const b = Math.round(138 + (253-138) * t);
    return `rgb(${r},${g},${b})`;
  });
  const colors = opts.colors || tealSeq;

  const squareLabelPlugin = {
    id: 'squareLabel_' + canvasId,
    afterDatasetsDraw(chart) {
      const c = chart.ctx;
      const isH = chart.options.indexAxis === 'y';
      c.save();
      c.font = "700 10px 'Space Mono', monospace";
      c.textBaseline = 'middle';
      chart.data.datasets.forEach((ds, di) => {
        const meta = chart.getDatasetMeta(di);
        if (meta.hidden) return;
        meta.data.forEach((bar, i) => {
          const val = ds.data[i];
          if (!val || val <= 0) return;
          const label = fmtNum(val);
          const tw = c.measureText(label).width;
          if (isH) {
            const inside = bar.width > tw + 20;
            c.fillStyle = inside ? 'rgba(255,255,255,.95)' : '#1A3A30';
            c.textAlign  = inside ? 'right' : 'left';
            c.fillText(label, inside ? bar.x - 8 : bar.x + 8, bar.y);
          } else {
            c.fillStyle = '#1A3A30';
            c.textAlign  = 'center';
            c.fillText(label, bar.x, bar.y - 7);
          }
        });
      });
      c.restore();
    }
  };

  STATE.charts[canvasId] = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: colors,
        hoverBackgroundColor: colors.map(c => c + 'cc'),
        borderRadius: 0,
        borderSkipped: false,
        borderWidth: 0,
        barPercentage: opts.horizontal ? 0.62 : 0.68,
        categoryPercentage: 0.92,
      }]
    },
    options: {
      indexAxis: opts.horizontal ? 'y' : 'x',
      responsive: true,
      maintainAspectRatio: false,
      layout: {
        padding: {
          top:   opts.horizontal ? 0  : 26,
          right: opts.horizontal ? 80 : 10,
          left:  4,
        }
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#001A3D',
          borderColor: 'rgba(37,99,235,.25)',
          borderWidth: 1,
          padding: 10,
          callbacks: {
            label: ctx => '  ' + fmtNum(ctx.parsed[opts.horizontal ? 'x' : 'y']) + (opts.unit ? ' ' + opts.unit : '')
          }
        }
      },
      scales: {
        x: {
          grid: {
            color: opts.horizontal ? 'rgba(29,78,216,.10)' : 'transparent',
            drawBorder: false,
            lineWidth: 1,
          },
          border: { display: false, dash: [4, 3] },
          ticks: {
            font: { size: 10, weight: '600', family: "'Space Mono'" },
            color: '#6b7fa8',
            maxRotation: opts.horizontal ? 0 : 30,
            autoSkip: true,
            maxTicksLimit: opts.horizontal ? 5 : 8,
          }
        },
        y: {
          grid: {
            color: opts.horizontal ? 'transparent' : 'rgba(29,78,216,.10)',
            drawBorder: false,
          },
          border: { display: false },
          ticks: {
            font: { size: 10.5, weight: '600', family: "'Space Grotesk'" },
            color: '#3d5080',
          }
        }
      },
      animation: { duration: 900, easing: 'easeOutQuart' }
    },
    plugins: [squareLabelPlugin]
  });
}


function renderSparkline(containerId, values, color = '#2563eb') {
  const el = document.getElementById(containerId);
  if (!el || !values.length) return;
  const W = 80, H = 28;
  const max = Math.max(...values, 1), min = 0;
  const pts = values.map((v, i) => {
    const x = (i / (values.length - 1 || 1)) * W;
    const y = H - ((v - min) / (max - min)) * H;
    return `${x},${y}`;
  }).join(' ');
  el.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="${W}" cy="${H - ((values[values.length-1]-min)/(max-min))*H}" r="2.5" fill="${color}"/>
  </svg>`;
}


function renderSegBar(containerId, segments) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const total = segments.reduce((s, d) => s + d.val, 0);
  el.innerHTML = `
    <div style="display:flex;height:28px;border-radius:6px;overflow:hidden;gap:1px">
      ${segments.filter(s=>s.val>0).map(s => `
        <div style="flex:${s.val};background:${s.color};position:relative;transition:flex .8s ease;cursor:default;min-width:2px"
          title="${s.label}: ${fmtNum(s.val)} (${total?((s.val/total)*100).toFixed(1):0}%)">
        </div>`).join('')}
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px">
      ${segments.filter(s=>s.val>0).map(s => `
        <div style="display:flex;align-items:center;gap:5px;font-size:10.5px;color:var(--text-2)">
          <div style="width:8px;height:8px;border-radius:2px;background:${s.color};flex-shrink:0"></div>
          <span>${s.label}</span>
          <span style="font-family:var(--mono);font-weight:500;color:var(--text-1)">${fmtNum(s.val)}</span>
          <span style="color:var(--text-3)">${total?((s.val/total)*100).toFixed(1):0}%</span>
        </div>`).join('')}
    </div>`;
}



function parseMatrixTimeSeries(rows, maxYear = 2026) {
  if (!rows.length) return { months: [], bySubpref: new Map(), totals: [] };
  const sampleRow = rows[0];
  const keys = Object.keys(sampleRow);
  const monthKeys = keys.slice(3);
  const bySubpref = new Map();
  rows.forEach(r => {
    const sub = safeStr(r[keys[0]] || r[keys[1]] || '');
    if (!sub || sub.toLowerCase() === 'subprefeitura') return;
    const vals = monthKeys.map(k => safeNum(r[k]));
    bySubpref.set(sub, vals);
  }, 50);

  const allMonths = monthKeys.map(k => {
    if (!k) return { label:'', year:9999, hasData:false, idx:0 };
    let d;
    if (k instanceof Date) d = k;
    else if (typeof k === 'object' && k !== null && k.getFullYear) d = k;
    else { const parsed = new Date(k); d = isNaN(parsed) ? null : parsed; }
    const label = d ? d.toLocaleDateString('pt-BR',{month:'short',year:'2-digit'}) : String(k);
    const year  = d ? d.getFullYear() : parseInt(String(k).slice(-2)) + 2000;
    return { label, year };
  }, 50);

  const rawTotals = allMonths.map((_, mi) => {
    let t = 0;
    for (const vals of bySubpref.values()) t += vals[mi] || 0;
    return t;
  }, 50);

  let lastNonZero = -1;
  const filtered = allMonths.map((m, i) => ({ ...m, total: rawTotals[i], i }))
    .filter(m => m.year >= 2025 && m.year <= maxYear);

  for (let i = filtered.length - 1; i >= 0; i--) {
    if (filtered[i].total > 0) { lastNonZero = i; break; }
  }
  const cutoff = lastNonZero >= 0 ? Math.min(lastNonZero + 2, filtered.length) : filtered.length;
  const trimmed = filtered.slice(0, cutoff);

  const months = trimmed.map(m => m.label);
  const totals = trimmed.map(m => m.total);

  const filteredBySubpref = new Map();
  for (const [sub, vals] of bySubpref.entries()) {
    filteredBySubpref.set(sub, trimmed.map(m => vals[m.i] || 0));
  }

  return { months, bySubpref: filteredBySubpref, totals };
}



function computeDash1Data() {
  const subMap = new Map();
  STATE.m8.forEach(r => {
    if (r.Subprefeitura) subMap.set(r.Subprefeitura, safeNum(r.Total));
  });

  const totalUH = [...subMap.values()].reduce((a,b)=>a+b,0);
  const subSorted = [...subMap.entries()].filter(([k])=>k).sort((a,b)=>b[1]-a[1]).slice(0,28);
  const agrupMap = new Map(), regMap = new Map(), anoMap = new Map();

  STATE.provUH.forEach(r => {
    const estagio = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    if (!estagio.includes('E00') && !estagio.includes('00 -')) return;
    const ano = safeNum(r['ANO DA ENTREGA']);
    if (ano < 2025) return; 
    const reg = safeStr(r['REGIONAL (5)']);
    const agr = safeStr(r['AGRUPAMENTO']);
    const his = safeNum(r['N° HIS']);
    if (agr) agrupMap.set(agr, (agrupMap.get(agr)||0) + his);
    if (reg) regMap.set(reg.trim(), (regMap.get(reg.trim())||0) + his);
    if (ano <= 2028) anoMap.set(ano, (anoMap.get(ano)||0) + his);
  });

  STATE.provCC.forEach(r => {
    const sub = safeStr(r['SUBPREFEITURA']);
    if (sub === 'NÃO SE APLICA') return;
    const anoRaw = r['ANO DE EMISSÃO DA CARTA'];
    const ano = typeof anoRaw === 'number' ? Math.round(anoRaw) : safeNum(anoRaw);
    if (ano < 2025) return; 
    const reg = safeStr(r['REGIONAL (5)']);
    const agr = safeStr(r['AGRUPAMENTO']);
    const his = safeNum(r['N° HIS']);
    if (agr) agrupMap.set(agr, (agrupMap.get(agr)||0) + his);
    if (reg) regMap.set(reg.trim(), (regMap.get(reg.trim())||0) + his);
    if (ano <= 2028) anoMap.set(ano, (anoMap.get(ano)||0) + his);
  });

  const agrupSorted = [...agrupMap.entries()].filter(([k])=>k).sort((a,b)=>b[1]-a[1]).slice(0,10);
  const anoSorted   = [...anoMap.entries()].filter(([k])=>k>=2021&&k<=2028).sort((a,b)=>a[0]-b[0]);
  const REGS = ['NORTE','SUL','LESTE','OESTE','CENTRO'];
  let regData;
  if (STATE.m8Regiao && STATE.m8Regiao.length > 0) {
    regData = REGS.map(r => {
      const found = STATE.m8Regiao.find(x => normSub(x.Regiao).includes(r));
      return found ? safeNum(found.Total) : 0;
    });
  } else {
    regData = REGS.map(r => { let t=0; for(const[k,v]of regMap.entries()){if(normSub(k).includes(r))t+=v;} return t; });
  }
  const totalM8 = STATE.m8.length > 0
    ? STATE.m8.reduce((s,r) => s + safeNum(r.Total), 0)
    : [...subMap.values()].reduce((a,b)=>a+b,0);

  return { totalM8, totalUH: totalM8, subSorted, agrupSorted, anoSorted, regData, subMap };
}

function renderDash1(el) {
  const d = computeDash1Data();
  const totalM8      = d.totalM8;
  const totalUH_prov = STATE.uhEntregues.reduce((s,r) => s + safeNum(r.Total), 0);
  const totalCC_emit = STATE.ccEmitidas.reduce((s,r)  => s + safeNum(r.Total), 0);
  const REG_COLORS = ['#2563eb','#1d4ed8','#7C6FCD','#E8A020','#D85A30'];
  const REGS = ['NORTE','SUL','LESTE','OESTE','CENTRO'];

  const ts = parseMatrixTimeSeries(STATE.uhEntregues.concat(STATE.ccEmitidas));

  el.innerHTML = `
  <div class="section-header">
    <span class="section-num">1</span>
    <span class="section-title">UHs entregues + Cartas de Crédito emitidas</span>
    <span class="section-period">2025–2028</span>
  </div>

  <div class="kpi-row">
    <div class="kpi-card featured">
      <div class="kpi-label">Total UHs + CCs</div>
      <div class="kpi-value">${fmtNum(totalM8)}</div>
      <div class="kpi-sub">UHs entregues e cartas emitidas</div>
    </div>
    ${kpiCard('UHs Provisão entregues', fmtNum(totalUH_prov), 'accent', 'Unidades habitacionais entregues')}
    ${kpiCard('CCs emitidas', fmtNum(totalCC_emit), 'blue', 'Cartas de crédito emitidas no período')}
    ${kpiCard('Subprefeituras atendidas', String(STATE.m8.length || 32), 'amber')}
  </div>

  <div class="card" style="margin-bottom:16px">
    <div class="card-header">
      <div><div class="card-title"> Composição | UHs entregues vs CCs emitidas</div></div>
    </div>
    <div class="card-body">
      <div id="segbar-1"></div>
    </div>
  </div>

  <div class="card" style="margin-bottom:16px">
    <div class="card-header"><div><div class="card-title">Evolução por ano | UHs entregues + CCs emitidas</div><div class="card-sub">Jan/2025 até o mês atual</div></div></div>
    <div class="card-body"><div class="chart-wrap" style="height:200px"><canvas id="chart-ts-1"></canvas></div></div>
  </div>

  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Distribuição geográfica</div><div class="card-sub">Volume de UHs e CCs por subprefeitura</div></div></div>
      <div class="card-body">
        <div id="map-wrap-1" class="map-div"></div>
      </div>
    </div>
    <div class="hbar-col">
      <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Por subprefeitura</div><div class="card-sub">Ranking decrescente</div></div></div>
        <div class="card-body no-top" id="hbar-sub-1" style="padding-top:10px"></div>
      </div>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom:16px;align-items:stretch">
    <div class="card" style="display:flex;flex-direction:column">
      <div class="card-header"><div><div class="card-title">Por Modalidade de Atendimento Habitacional</div><div class="card-sub">Volume de UHs + CCs</div></div></div>
      <div class="card-body no-top" id="chart-agrup-1" style="padding-top:10px;flex:1"></div>
    </div>
    <div class="card" style="display:flex;flex-direction:column">
      <div class="card-header"><div><div class="card-title">Por Região</div></div></div>
      <div class="card-body" style="display:flex;align-items:center;justify-content:center;flex:1">
        <div style="display:grid;grid-template-columns:200px 1fr;gap:20px;align-items:center;width:100%">
          <div class="chart-wrap" style="height:200px"><canvas id="chart-reg-1"></canvas></div>
          <div class="donut-legend" id="legend-reg-1"></div>
        </div>
      </div>
    </div>
  </div>`;

  setTimeout(() => {
    renderSegBar('segbar-1', [
      { label: 'UHs Provisão entregues', val: totalUH_prov, color: '#0c2461' },
      { label: 'CCs emitidas', val: totalCC_emit, color: '#1e88e5' },
    ]);

    {
      const uhM = STATE.m8Monthly;
      const allHeaders = (uhM.headers && uhM.headers.length) ? uhM.headers : [];
      if (allHeaders.length) {
        const now = new Date();
        const currentYM = now.getFullYear() + '-' + String(now.getMonth()+1).padStart(2,'0');
        const validIdx = allHeaders.map((h,i) => h >= '2025-01' && h <= currentYM ? i : -1).filter(i => i >= 0);
        const headers = validIdx.map(i => allHeaders[i]);

        const totals = new Array(headers.length).fill(0);
        (uhM.rows || []).forEach(r => validIdx.forEach((origI, newI) => { totals[newI] += (r.vals[origI] || 0); }));

        const fmtM = h => { try { const d = new Date(h+'-02'); return isNaN(d)?h:d.toLocaleString('pt-BR',{month:'short',year:'2-digit'}); } catch(e){return h;} };
        const labels = headers.map(fmtM);
        if (totals.some(v=>v>0)) makeAreaChart('chart-ts-1', labels, [{ label:'UHs + CCs', data:totals, color:'#2563eb' }], {noGrid:true});
      }
    }

    const cs = d3.scaleSequential().domain([0,Math.max(...d.subSorted.map(([,v])=>v),1)]).interpolator(d3.interpolateRgb('#bfdbfe','#1a3d7c'));
    renderMap('map-wrap-1', d.subMap, cs);
    renderHBar('hbar-sub-1', d.subSorted.map(([k,v])=>({label:k,val:v})), null, 'teal');
    renderRanking('chart-agrup-1', d.agrupSorted.map(([k,v])=>({label:k,val:v})));
    makeDonutChart('chart-reg-1', REGS, d.regData, {colors:REG_COLORS, centerLabel:'REGIÕES'});
    renderDonutLegend('legend-reg-1', REGS, d.regData, REG_COLORS);
  }, 50);
}



function renderDash1_1(el) {
  const subMap = new Map();
  STATE.uhEntregues.forEach(r => {
    if (r.Subprefeitura) subMap.set(r.Subprefeitura, safeNum(r.Total));
  });
  const rows = STATE.provUH.filter(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    const ano = safeNum(r['ANO DA ENTREGA']);
    return (e.includes('E00') || e.includes('00 -')) && ano >= 2025;
  });

  const anoMap = new Map(), agrupMap = new Map(), regMap = new Map();
  rows.forEach(r => {
    const reg = safeStr(r['REGIONAL (5)']),
          agr = safeStr(r['AGRUPAMENTO']), ano = safeNum(r['ANO DA ENTREGA']),
          his = safeNum(r['N° HIS']);
    if (ano>=2025) anoMap.set(ano, (anoMap.get(ano)||0)+his);
    if (agr) agrupMap.set(agr, (agrupMap.get(agr)||0)+his);
    if (reg) regMap.set(reg.trim(), (regMap.get(reg.trim())||0)+his);
  }, 50);

  const total = STATE.uhEntregues.reduce((s,r) => s + safeNum(r.Total), 0);
  const subSorted = [...subMap.entries()].filter(([k])=>k).sort((a,b)=>b[1]-a[1]).slice(0,20);
  const agrupSorted = [...agrupMap.entries()].filter(([k])=>k).sort((a,b)=>b[1]-a[1]).slice(0,8);
  const anoSorted = [...anoMap.entries()].filter(([k])=>k&&k>=2025&&k<=2028).sort((a,b)=>a[0]-b[0]);
  const REGS = ['NORTE','SUL','LESTE','OESTE','CENTRO'];
  const REG_COLORS = ['#2563eb','#378ADD','#7F77DD','#EF9F27','#D85A30'];
  let regData;
  if (STATE.uhEntreguesRegiao && STATE.uhEntreguesRegiao.length > 0) {
    regData = REGS.map(r => {
      const found = STATE.uhEntreguesRegiao.find(x => normSub(x.Regiao).includes(r));
      return found ? safeNum(found.Total) : 0;
    });
  } else {
    regData = REGS.map(r => { let t=0; for(const[k,v]of regMap.entries()){if(normSub(k).includes(r))t+=v;} return t; });
  }

  el.innerHTML = `
  <div class="section-header">
    <span class="section-num">1.1</span>
    <span class="section-title">Unidades habitacionais entregues</span>
    <span class="section-period">2025–2028</span>
  </div>
  <div class="kpi-row">
    <div class="kpi-card"><div class="kpi-label">Total UHs entregues</div><div class="kpi-value accent">${fmtNum(total)}</div><div class="kpi-sub">Total UHS</div></div>
    <div class="kpi-card"><div class="kpi-label">Subprefeituras</div><div class="kpi-value">${STATE.uhEntregues.length || 32}</div></div>
    <div class="kpi-card"><div class="kpi-label">Agrupamentos</div><div class="kpi-value blue">${agrupSorted.length}</div></div>
  </div>
  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Mapa de calor</div></div></div>
      <div class="card-body"><div id="map-wrap-1-1" class="map-div"></div></div>
    </div>
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Por subprefeitura</div></div></div>
      <div class="card-body no-top" id="hbar-sub-1-1" style="padding-top:10px"></div>
    </div>
  </div>
  <div class="grid-2">
    <div class="card">
      <div class="card-header"><div><div class="card-title">Por ano de entrega</div></div></div>
      <div class="card-body"><div class="chart-wrap" style="height:180px"><canvas id="chart-ano-1-1"></canvas></div></div>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Modalidade de Atendimento Habitacional</div></div></div>
      <div class="card-body"><div class="chart-wrap" style="height:180px"><canvas id="chart-agrup-1-1"></canvas></div></div>
    </div>
  </div>
  <div class="card">
    <div class="card-header"><div><div class="card-title">Por Região</div></div></div>
    <div class="card-body">
      <div style="display:grid;grid-template-columns:160px 1fr;gap:16px;align-items:center">
        <div class="chart-wrap" style="height:160px"><canvas id="chart-reg-1-1"></canvas></div>
        <div class="donut-legend" id="legend-reg-1-1"></div>
      </div>
    </div>
  </div>`;

  setTimeout(() => {
    const cs = d3.scaleSequential().domain([0,Math.max(...subSorted.map(([,v])=>v))]).interpolator(d3.interpolateRgb('#bfdbfe','#1a3d7c'));
    renderMap('map-wrap-1-1', subMap, cs);
    renderHBar('hbar-sub-1-1', subSorted.map(([k,v])=>({label:k,val:v})), null, 'teal');
    makeBarChart('chart-ano-1-1', anoSorted.map(([k])=>String(k)), anoSorted.map(([,v])=>v), {colors:TEAL});
    makeBarChartSquare('chart-agrup-1-1', agrupSorted.map(([k])=>k.length>22?k.slice(0,20)+'…':k), agrupSorted.map(([,v])=>v), {horizontal:true});
    makeDonutChart('chart-reg-1-1', REGS, regData, {colors:REG_COLORS});
    renderDonutLegend('legend-reg-1-1', REGS, regData, REG_COLORS);
  }, 50);
}


function renderDash1_2(el) {
  const subMap = new Map();
  STATE.ccEmitidas.forEach(r => {
    if (r.Subprefeitura) subMap.set(r.Subprefeitura, safeNum(r.Total));
  });
  const totalCC = STATE.ccEmitidas.reduce((s,r) => s + safeNum(r.Total), 0);
  const respMap = new Map(), anoEmMap = new Map(), anoEntMap = new Map();
  STATE.provCC.forEach(r => {
    const resp    = safeStr(r['GESTOR RESPONSÁVEL']);
    const sub     = safeStr(r['SUBPREFEITURA']);
    const anoEmRaw  = r['ANO DE EMISSÃO DA CARTA'];
    const anoEntRaw = r['ANO DA ENTREGA'];
    const anoEm  = typeof anoEmRaw  === 'number' ? Math.round(anoEmRaw)  : safeNum(anoEmRaw);
    const anoEnt = typeof anoEntRaw === 'number' ? Math.round(anoEntRaw) : safeNum(anoEntRaw);
    const his = safeNum(r['N° HIS']);
    if (anoEm < 2025) return; 
    if (resp && sub !== 'NÃO SE APLICA') respMap.set(resp, (respMap.get(resp)||0)+his);
    if (anoEm  >= 2025 && anoEm  <= 2028) anoEmMap.set(anoEm,   (anoEmMap.get(anoEm)||0)+his);
    if (anoEnt >= 2025 && anoEnt <= 2028) anoEntMap.set(anoEnt, (anoEntMap.get(anoEnt)||0)+his);
  });

  const respSorted   = [...respMap.entries()].sort((a,b)=>b[1]-a[1]);
  const subSorted    = [...subMap.entries()].filter(([k])=>k).sort((a,b)=>b[1]-a[1]).slice(0,20);
  const anoEmSorted  = [...anoEmMap.entries()].filter(([k])=>k>=2025&&k<=2028).sort((a,b)=>a[0]-b[0]);
  const anoEntSorted = [...anoEntMap.entries()].filter(([k])=>k>=2025&&k<=2028).sort((a,b)=>a[0]-b[0]);
  const RESP_COLORS  = ['#0c2461','#1e6fc5','#38bdf8','#EF9F27','#D85A30'];

  el.innerHTML = `
  <div class="section-header">
    <span class="section-num">1.2</span>
    <span class="section-title">Cartas de Crédito emitidas/entregues por responsável</span>
    <span class="section-period">2025–2028</span>
  </div>
  <div class="kpi-row">
    <div class="kpi-card"><div class="kpi-label">Total CCs emitidas</div><div class="kpi-value accent">${fmtNum(totalCC)}</div></div>
    <div class="kpi-card"><div class="kpi-label">Responsáveis</div><div class="kpi-value">${respSorted.length}</div></div>
    <div class="kpi-card"><div class="kpi-label">Subprefeituras</div><div class="kpi-value blue">${STATE.ccEmitidas.length || 32}</div></div>
  </div>
  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Distribuição geográfica</div><div class="card-sub">Volume de cartas de crédito por subprefeitura</div></div></div>
      <div class="card-body"><div id="map-wrap-1-2" class="map-div"></div></div>
    </div>
    <div class="hbar-col">
      <div class="card">
        <div class="card-header"><div><div class="card-title">Por subprefeitura</div></div></div>
        <div class="card-body no-top" id="hbar-sub-1-2" style="padding-top:10px"></div>
      </div>
    </div>
  </div>
  <div class="grid-3" style="align-items:stretch">
    <div class="card">
      <div class="card-header"><div><div class="card-title">Por responsável</div></div></div>
      <div class="card-body">
        <div style="display:grid;grid-template-columns:130px 1fr;gap:12px;align-items:center">
          <div class="chart-wrap" style="height:130px"><canvas id="chart-resp-1-2"></canvas></div>
          <div class="donut-legend" id="legend-resp-1-2"></div>
        </div>
      </div>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Por ano de emissão</div></div></div>
      <div class="card-body"><div class="chart-wrap" style="height:160px"><canvas id="chart-anoem-1-2"></canvas></div></div>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Por ano de entrega</div></div></div>
      <div class="card-body"><div class="chart-wrap" style="height:160px"><canvas id="chart-anoent-1-2"></canvas></div></div>
    </div>
  </div>`;

  setTimeout(() => {
    const cs = d3.scaleSequential().domain([0,Math.max(...subSorted.map(([,v])=>v),1)]).interpolator(d3.interpolateRgb('#dbeafe','#1a3d7c'));
    renderMap('map-wrap-1-2', subMap, cs);
    renderHBar('hbar-sub-1-2', subSorted.map(([k,v])=>({label:k,val:v})), null, 'teal');
    makeDonutChart('chart-resp-1-2', respSorted.map(([k])=>k), respSorted.map(([,v])=>v), {colors:RESP_COLORS});
    renderDonutLegend('legend-resp-1-2', respSorted.map(([k])=>k), respSorted.map(([,v])=>v), RESP_COLORS.slice(0,respSorted.length));
    makeBarChart('chart-anoem-1-2',  anoEmSorted.map(([k])=>String(k)),  anoEmSorted.map(([,v])=>v),  {colors:TEAL});
    makeBarChart('chart-anoent-1-2', anoEntSorted.map(([k])=>String(k)), anoEntSorted.map(([,v])=>v), {colors:['#378ADD','#5CA8E8','#85C3F5']});
  }, 50);
}


function renderDash1_3a(el) {
  const fechMap = new Map(), abertMap = new Map(), dtsMap = new Map();
  STATE.provUH.forEach(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    const ano = safeNum(r['ANO DA ENTREGA']);
    if ((!e.includes('E00') && !e.includes('00 -')) || ano < 2025) return;
    const sub  = safeStr(r['SUBPREFEITURA']);
    const dts  = safeStr(r['DTS RESPONSÁVEL']);
    const fech = safeNum(safeField(r,'Nº UHS DEMANDA FECHADA') ?? 0);
    const abert= safeNum(safeField(r,'Nº UHS DEMANDA ABERTA')  ?? 0);
    if (sub) { fechMap.set(sub,(fechMap.get(sub)||0)+fech); abertMap.set(sub,(abertMap.get(sub)||0)+abert); }
    if (dts && fech) dtsMap.set(dts,(dtsMap.get(dts)||0)+fech);
  });
  STATE.provCC.forEach(r => {
    const anoRaw = r['ANO DE EMISSÃO DA CARTA'];
    const ano = typeof anoRaw === 'number' ? Math.round(anoRaw) : parseInt(String(anoRaw ?? '').trim(), 10);
    if (!ano || ano < 2025) return;
    const sub  = safeStr(r['SUBPREFEITURA']) || 'NÃO IDENTIFICADO';
    const abert = safeNum(safeField(r,'Nº UHS DEMANDA ABERTA') ?? 0);
    if (abert > 0) abertMap.set(sub,(abertMap.get(sub)||0)+abert);
  });

  const totalFech  = [...fechMap.values()].reduce((a,b)=>a+b,0);
  const totalAbert = [...abertMap.values()].reduce((a,b)=>a+b,0);
  const fechSorted  = [...fechMap.entries()].filter(([k,v])=>k&&v>0).sort((a,b)=>b[1]-a[1]).slice(0,15);
  const abertSorted = [...abertMap.entries()].filter(([k,v])=>k&&v>0).sort((a,b)=>b[1]-a[1]).slice(0,15);
  const dtsSorted   = [...dtsMap.entries()].filter(([k])=>k).sort((a,b)=>b[1]-a[1]);
  const DTS_COLORS  = ['#2563eb','#2E86E8','#7C6FCD','#F0A500','#E05A3A','#1a7fd4'];

  el.innerHTML = `
  ${sectionHeader('1.3a','UHs/CCs por tipo de demanda','Fechada × Aberta')}
  <div class="kpi-row">
    <div class="kpi-card">
      <div class="kpi-label">Demanda Fechada</div>
      <div class="kpi-value blue">${fmtNum(totalFech)}</div>
      <div class="kpi-sub">UHs com demanda identificada</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Demanda Aberta</div>
      <div class="kpi-value" style="color:#E05A3A">${fmtNum(totalAbert)}</div>
      <div class="kpi-sub">UHs sem demanda específica</div>
    </div>
  </div>

  <div class="sub-header" style="margin-top:8px"><span class="sub-pill pill-blue">Demanda Fechada</span></div>
  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Distribuição geográfica</div></div></div>
      <div class="card-body"><div id="map-fech" class="map-div"></div></div>
    </div>
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Por subprefeitura</div><div class="card-sub">Ranking maior para menor</div></div></div>
      <div class="card-body no-top" style="padding-top:10px" id="hbar-fech"></div>
    </div>
  </div>

  <div class="sub-header"><span class="sub-pill pill-coral">Demanda Aberta</span></div>
  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Distribuição geográfica</div></div></div>
      <div class="card-body"><div id="map-abert" class="map-div"></div></div>
    </div>
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Por subprefeitura</div><div class="card-sub">Ranking maior para menor</div></div></div>
      <div class="card-body no-top" style="padding-top:10px" id="hbar-abert"></div>
    </div>
  </div>

  ${dtsSorted.length ? `
  <div class="card" >
    <div class="card-header"><div><div class="card-title">Demanda Fechada por DTS responsável</div></div></div>
    <div class="card-body">
      <div style="display:grid;grid-template-columns:170px 1fr;gap:18px;align-items:center">
        <div class="chart-wrap" style="height:170px"><canvas id="chart-dts-1-3a"></canvas></div>
        <div class="donut-legend" id="legend-dts-1-3a"></div>
      </div>
    </div>
  </div>` : ''}`;

  setTimeout(() => {
    const csF = d3.scaleSequential().domain([0,Math.max(...fechSorted.map(([,v])=>v),1)]).interpolator(d3.interpolateRgb('#E6F1FB','#185FA5'));
    const csA = d3.scaleSequential().domain([0,Math.max(...abertSorted.map(([,v])=>v),1)]).interpolator(d3.interpolateRgb('#FAECE7','#993C1D'));
    renderMap('map-fech', fechMap, csF, {unit:'UHs Dem. Fechada'});
    renderMap('map-abert', abertMap, csA, {unit:'UHs Dem. Aberta'});
    renderHBar('hbar-fech',  fechSorted.map(([k,v])=>({label:k,val:v})), null, 'fech');
    renderHBar('hbar-abert', abertSorted.map(([k,v])=>({label:k,val:v})), null, 'abert');
    if (dtsSorted.length) {
      makeDonutChart('chart-dts-1-3a', dtsSorted.map(([k])=>k), dtsSorted.map(([,v])=>v), {colors:DTS_COLORS});
      renderDonutLegend('legend-dts-1-3a', dtsSorted.map(([k])=>k), dtsSorted.map(([,v])=>v), DTS_COLORS.slice(0,dtsSorted.length));
    }
  }, 50);
}


function renderDash1_3b(el) {
  const entMap = new Map(), govMap = new Map();
  STATE.provUH.forEach(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    const ano = safeNum(r['ANO DA ENTREGA']);
    if ((!e.includes('E00') && !e.includes('00 -')) || ano < 2025) return;
    const sub = safeStr(r['SUBPREFEITURA']);
    const ent = safeNum(safeField(r,'Nº UHS DEMANDA ENTIDADES') ?? 0);
    const gov = safeNum(safeField(r,'Nº UHS DEMANDA DO GOV. DO ESTADO') ?? 0);
    if (sub) { entMap.set(sub,(entMap.get(sub)||0)+ent); govMap.set(sub,(govMap.get(sub)||0)+gov); }
  });
  STATE.provCC.forEach(r => {
    const anoRaw = r['ANO DE EMISSÃO DA CARTA'];
    const ano = typeof anoRaw === 'number' ? Math.round(anoRaw) : parseInt(String(anoRaw ?? '').trim(), 10);
    if (!ano || ano < 2025) return;
    const sub = safeStr(r['SUBPREFEITURA']) || 'NÃO IDENTIFICADO';
    const gov = safeNum(safeField(r,'Nº UHS DEMANDA DO GOV. DO ESTADO') ?? 0);
    if (gov > 0) govMap.set(sub,(govMap.get(sub)||0)+gov);
  });
  const totalEnt = [...entMap.values()].reduce((a,b)=>a+b,0);
  const totalGov = [...govMap.values()].reduce((a,b)=>a+b,0);
  const entSorted = [...entMap.entries()].filter(([k,v])=>k&&v>0).sort((a,b)=>b[1]-a[1]).slice(0,15);
  const govSorted = [...govMap.entries()].filter(([k,v])=>k&&v>0).sort((a,b)=>b[1]-a[1]).slice(0,15);

  el.innerHTML = `
  ${sectionHeader('1.3b','UHs/CCs por tipo de demanda','Entidades × Gov. do Estado')}
  <div class="kpi-row">
    <div class="kpi-card">
      <div class="kpi-label">Demanda Entidades</div>
      <div class="kpi-value lilac">${fmtNum(totalEnt)}</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Demanda Gov. do Estado</div>
      <div class="kpi-value amber">${fmtNum(totalGov)}</div>
    </div>
  </div>

  <div class="sub-header" style="margin-top:8px"><span class="sub-pill pill-purple">Demanda Entidades</span></div>
  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Distribuição geográfica</div></div></div>
      <div class="card-body"><div id="map-ent" class="map-div"></div></div>
    </div>
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Por subprefeitura</div><div class="card-sub">Ranking maior para menor</div></div></div>
      <div class="card-body no-top" style="padding-top:10px" id="hbar-ent"></div>
    </div>
  </div>

  <div class="sub-header"><span class="sub-pill pill-amber">Demanda Gov. do Estado</span></div>
  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Distribuição geográfica</div></div></div>
      <div class="card-body"><div id="map-gov" class="map-div"></div></div>
    </div>
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Por subprefeitura</div><div class="card-sub">Ranking maior para menor</div></div></div>
      <div class="card-body no-top" style="padding-top:10px" id="hbar-gov"></div>
    </div>
  </div>`;

  setTimeout(() => {
    const csE = d3.scaleSequential().domain([0,Math.max(...entSorted.map(([,v])=>v),1)]).interpolator(d3.interpolateRgb('#EEEDFE','#3C3489'));
    const csG = d3.scaleSequential().domain([0,Math.max(...govSorted.map(([,v])=>v),1)]).interpolator(d3.interpolateRgb('#FAEEDA','#854F0B'));
    renderMap('map-ent', entMap, csE, {unit:'UHs Entidades'});
    renderMap('map-gov', govMap, csG, {unit:'UHs Gov. Estado'});
    renderHBar('hbar-ent', entSorted.map(([k,v])=>({label:k,val:v})), null, 'ent');
    renderHBar('hbar-gov', govSorted.map(([k,v])=>({label:k,val:v})), null, 'gov');
  }, 50);
}




function groupSum(rows, keyCol, valCol) {
  const map = new Map();
  rows.forEach(r => {
    const k = safeStr(r[keyCol]);
    const v = safeNum(r[valCol]);
    if (k) map.set(k, (map.get(k) || 0) + v);
  }, 50);
  return map;
}

function topEntries(map, n = 30) {
  return [...map.entries()].filter(([k]) => k).sort((a, b) => b[1] - a[1]).slice(0, n);
}

function filterRows(rows, col, val) {
  return rows.filter(r => safeStr(r[col]).includes(val));
}

function sortedYears(map) {
  return [...map.entries()].filter(([k]) => k && +k >= 2021 && +k <= 2028).sort((a, b) => a[0] - b[0]);
}

function sectionHeader(num, title, period = '') {
  return `<div class="section-header">
    <span class="section-num">${num}</span>
    <span class="section-title">${title}</span>
    ${period ? `<span class="section-period">${period}</span>` : ''}
  </div>`;
}

function kpiCard(label, value, cls = '', sub = '', featured = false) {
  return `<div class="kpi-card${featured?' featured':''}">
    <div class="kpi-label">${label}</div>
    <div class="kpi-value ${cls}">${value}</div>
    ${sub ? `<div class="kpi-sub">${sub}</div>` : ''}
  </div>`;
}

function mapHbarCard(mapId, hbarId, mapTitle = 'Distribuição geográfica', hbarTitle = 'Por subprefeitura') {
  return `<div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">${mapTitle}</div><div class="card-sub">Intensidade proporcional ao volume</div></div></div>
      <div class="card-body">
        <div id="${mapId}" class="map-div"></div>
      </div>
    </div>
    <div class="hbar-col">
      <div class="card">
        <div class="card-header"><div><div class="card-title">${hbarTitle}</div><div class="card-sub">Ranking decrescente</div></div></div>
        <div class="card-body no-top" id="${hbarId}" style="padding-top:10px"></div>
      </div>
    </div>
  </div>`;
}


async function renderMap(containerId, subMap, colorScale, opts = {}) {
  const el = document.getElementById(containerId);
  if (!el) return;

  const unit = opts.unit || 'UHs';

  el.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;min-height:200px"><div class="spinner"></div></div>`;

  let geo;
  try { geo = await ensureGeoJson(); } catch(e) { geo = SP_GEOJSON_FALLBACK; }

  const lookup = new Map();
  if (subMap instanceof Map) {
    subMap.forEach((v, k) => lookup.set(resolveSubName(k), v));
  } else if (subMap && typeof subMap === 'object') {
    Object.entries(subMap).forEach(([k, v]) => lookup.set(resolveSubName(k), v));
  }

  const w = el.clientWidth  || el.offsetWidth  || 340;
  const h = el.clientHeight || el.offsetHeight || 300;
  const svgW = Math.max(w, 200);
  const svgH = Math.max(h, 200);

  const projection = d3.geoMercator().fitSize([svgW, svgH], geo);
  const path = d3.geoPath().projection(projection);

  const tooltip = document.getElementById('map-tooltip');

  el.innerHTML = '';
  const svg = d3.select(el).append('svg')
    .attr('width', '100%')
    .attr('height', '100%')
    .attr('viewBox', `0 0 ${svgW} ${svgH}`)
    .attr('preserveAspectRatio', 'xMidYMid meet');

  window.__mapUnit = window.__mapUnit || {}; window.__mapUnit[containerId] = unit;
  svg.selectAll('path')
    .data(geo.features)
    .enter().append('path')
      .attr('class', 'sp-region')
      .attr('d', path)
      .attr('fill', d => {
        const nome = d.properties.nome || d.properties.name || '';
        const key  = resolveSubName(nome);
        const val  = lookup.get(key) || 0;
        return val > 0 ? colorScale(val) : '#dde6f5';
      })
      .on('mousemove', function(event, d) {
        if (!tooltip) return;
        const nome = d.properties.nome || d.properties.name || '';
        const key  = resolveSubName(nome);
        const val  = lookup.get(key) || 0;
        tooltip.style.display = 'block';
        tooltip.style.left    = (event.clientX + 14) + 'px';
        tooltip.style.top     = (event.clientY - 36) + 'px';
        tooltip.innerHTML     = `<strong>${nome}</strong>${fmtNum(val)} ${unit}`;
      })
      .on('mouseenter', function(event, d) {
        try { hbFromMap(containerId, d.properties.nome || d.properties.name || '', true); } catch(e) {}
      })
      .on('mouseleave', function(event, d) {
        if (tooltip) tooltip.style.display = 'none';
        try { hbFromMap(containerId, '', false); } catch(e) {}
      })
      .on('click', function(event, d) {
        const nome = d.properties.nome || d.properties.name || '';
        svg.selectAll('path').classed('sel', false);
        d3.select(this).classed('sel', true);
        if (tooltip) tooltip.style.display = 'none';
        openDrill(containerId, nome, lookup.get(resolveSubName(nome)) || 0, unit, d);
      });
}

function renderMapHbar(mapId, hbarId, subMap, color1 = '#bfdbfe', color2 = '#1a3d7c', barColor = null, unit = 'UHs', theme = 'teal') {
  const sorted = topEntries(subMap, 30);
  const mx = Math.max(...sorted.map(([, v]) => v), 1);
  const cs = d3.scaleSequential().domain([0, mx]).interpolator(d3.interpolateRgb(color1, color2));
  renderMap(mapId, subMap, cs, { unit });
  if (hbarId) {
    renderHBar(hbarId, sorted.map(([k, v]) => ({ label: k, val: v })), null, theme);
    const hb = document.getElementById(hbarId);
    if (hb) { hb.dataset.map = mapId; hb.dataset.unit = unit; hb.classList.add('hb-link'); }
    window.__hbOf = window.__hbOf || {}; window.__hbOf[mapId] = hbarId;
  }
}

function donutWithLegend(canvasId, legendId, labels, data, colors) {
  return `<div style="display:grid;grid-template-columns:160px 1fr;gap:16px;align-items:center">
    <div class="chart-wrap" style="height:160px"><canvas id="${canvasId}"></canvas></div>
    <div class="donut-legend" id="${legendId}"></div>
  </div>`;
}
function renderDonut(canvasId, legendId, labels, data, colors) {
  makeDonutChart(canvasId, labels, data, { colors });
  renderDonutLegend(legendId, labels, data, colors);
}


function renderDash2(el) {
  const rows = STATE.provUH.filter(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    return ['E01','E02','E03','E04'].includes(e.slice(0,3));
  });
  const total    = rows.reduce((s, r) => s + safeNum(r['N° HIS']) + safeNum(r['N° HMP e HMC']), 0);
  const totalHIS = rows.reduce((s, r) => s + safeNum(r['N° HIS']), 0);
  const totalHMP = rows.reduce((s, r) => s + safeNum(r['N° HMP e HMC']), 0);

  const subMap   = new Map();
  const agrupMap = new Map();
  const regMap   = new Map();
  const anoMap   = new Map();
  rows.forEach(r => {
    const t = safeNum(r['N° HIS']) + safeNum(r['N° HMP e HMC']);
    const sub = safeStr(r['SUBPREFEITURA']); if (sub) subMap.set(sub, (subMap.get(sub)||0)+t);
    const agr = safeStr(r['AGRUPAMENTO']); if (agr) agrupMap.set(agr, (agrupMap.get(agr)||0)+t);
    const reg = safeStr(r['REGIONAL (5)']); if (reg) regMap.set(reg, (regMap.get(reg)||0)+t);
    const ano = safeStr(r['ANO DA CONTRATAÇÃO']); if (ano) anoMap.set(ano, (anoMap.get(ano)||0)+t);
  });
  const estagMap = new Map();
  rows.forEach(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    const h = safeNum(r['N° HIS']);
    if (e) estagMap.set(e, (estagMap.get(e) || 0) + h);
  }, 50);

  const subSorted   = topEntries(subMap, 28);
  const agrupSorted = topEntries(agrupMap, 10);
  const anoSorted   = sortedYears(anoMap);
  const estagSorted = topEntries(estagMap, 8);
  const REGS = ['NORTE','SUL','LESTE','OESTE','CENTRO'];
  const REG_COLORS = ['#2563eb','#1d4ed8','#7C6FCD','#E8A020','#D85A30'];
  const regData = REGS.map(r => { let t=0; for(const[k,v]of regMap.entries()){if(normSub(k).includes(r))t+=v;} return t; });

  el.innerHTML = `
  ${sectionHeader('2', 'Unidades habitacionais com obras contratadas')}
  <div class="kpi-row">
    ${kpiCard('Total UHs + HMPs', fmtNum(total), '', '', true)}
    ${kpiCard('UHs (HIS)', fmtNum(totalHIS), 'accent', 'Habitação de Interesse Social')}
    ${kpiCard('HMPs e HMCs', fmtNum(totalHMP), 'blue', 'Habitação de Mercado Popular')}
    ${kpiCard('Subprefeituras', String(subSorted.filter(([,v])=>v>0).length), 'amber')}
  </div>

  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Distribuição geográfica</div><div class="card-sub">Volume de UHs por subprefeitura</div></div></div>
      <div class="card-body">
        <div id="map-2" class="map-div"></div>
      </div>
    </div>
    <div class="hbar-col">
      <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Por subprefeitura</div></div></div>
        <div class="card-body no-top" id="hbar-2" style="padding-top:10px"></div>
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">Composição HIS vs HMP</div></div></div>
        <div class="card-body"><div id="segbar-2"></div></div>
      </div>
    </div>
  </div>

  <div class="grid-2" style="margin-bottom:16px;align-items:stretch">
    <div class="card">
      <div class="card-header"><div><div class="card-title">Por Modalidade de Atendimento Habitacional</div><div class="card-sub">Volume de UHs</div></div></div>
      <div class="card-body no-top" id="treemap-agrup-2" style="padding-top:10px"></div>
    </div>
    <div style="display:flex;flex-direction:column;gap:14px">
      <div class="card" style="flex:1">
        <div class="card-header"><div><div class="card-title">Contratações por ano</div></div></div>
        <div class="card-body" style="display:flex;align-items:center"><div class="chart-wrap" style="height:180px;width:100%"><canvas id="chart-ano-2"></canvas></div></div>
      </div>
      <div class="card" style="flex:1">
        <div class="card-header"><div><div class="card-title">Por Região</div></div></div>
        <div class="card-body" style="display:flex;align-items:center;justify-content:center">
          <div style="display:grid;grid-template-columns:150px 1fr;gap:12px;align-items:center;width:100%">
            <div class="chart-wrap" style="height:180px"><canvas id="chart-reg-2"></canvas></div>
            <div class="donut-legend" id="legend-reg-2"></div>
          </div>
        </div>
      </div>
    </div>
  </div>
  <div class="card" style="margin-bottom:16px">
    <div class="card-header"><div><div class="card-title">UHs por estágio de desenvolvimento</div></div></div>
    <div class="card-body"><div class="chart-wrap" style="height:180px"><canvas id="chart-estagio-2"></canvas></div></div>
  </div>`;

  setTimeout(() => {
    renderSegBar('segbar-2', [
      { label:'HIS — Habitação de Interesse Social', val:totalHIS, color:'#0c2461' },
      { label:'HMP/HMC — Mercado Popular e Comercial', val:totalHMP, color:'#60a5fa' },
    ]);
    const cs2 = d3.scaleSequential().domain([0,Math.max(...topEntries(subMap).map(([,v])=>v),1)]).interpolator(d3.interpolateRgb('#bfdbfe','#1a3d7c'));
    renderMap('map-2', subMap, cs2);
    renderHBar('hbar-2', topEntries(subMap,28).map(([k,v])=>({label:k,val:v})), null, 'teal');
    renderRanking('treemap-agrup-2', agrupSorted.map(([k,v])=>({label:k,val:v})));
    makeBarChart('chart-ano-2', anoSorted.map(([k])=>String(k)), anoSorted.map(([,v])=>v), {colors:TEAL});
    makeBarChartSquare('chart-estagio-2', estagSorted.map(([k])=>k.replace(/^E\d+ - /,'')), estagSorted.map(([,v])=>v), {horizontal:true});
    renderDonut('chart-reg-2', 'legend-reg-2', REGS, regData, REG_COLORS);
  }, 50);
}




function renderDash3(el) {
  const rows = STATE.provUH.filter(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    return e.startsWith('E01') || e.startsWith('E03');
  });

  const total = rows.reduce((s, r) => s + safeNum(r['N° HIS']) + safeNum(r['N° HMP e HMC']), 0);
  const subMap     = groupSum(rows, 'SUBPREFEITURA', 'N° HIS');
  const agrupMap   = groupSum(rows, 'AGRUPAMENTO', 'N° HIS');
  const regMap     = groupSum(rows, 'REGIONAL (5)', 'N° HIS');
  const anoConcMap = groupSum(rows, 'ano da previsão de conclusão de obra', 'N° HIS');

  const subSorted   = topEntries(subMap, 28);
  const agrupSorted = topEntries(agrupMap, 10);
  const anoConcSorted = sortedYears(anoConcMap);
  const REGS = ['NORTE', 'SUL', 'LESTE', 'OESTE', 'CENTRO'];
  const REG_COLORS = ['#2563eb', '#378ADD', '#7F77DD', '#EF9F27', '#D85A30'];
  const regData = REGS.map(r => { let t = 0; for (const [k, v] of regMap.entries()) { if (normSub(k).includes(r)) t += v; } return t; });

  const totalHIS = rows.reduce((s, r) => s + safeNum(r['N° HIS']), 0);
  const totalHMP = rows.reduce((s, r) => s + safeNum(r['N° HMP e HMC']), 0);

  el.innerHTML = `
  ${sectionHeader('3', 'UHs contratadas | obras em andamento e concluídas')}
  <div class="kpi-row">
    ${kpiCard('Total UHs', fmtNum(total), 'accent')}
    ${kpiCard('HIS', fmtNum(totalHIS), '', 'Habitação de Interesse Social')}
    ${kpiCard('HMPs e HMCs', fmtNum(totalHMP), 'blue')}
    ${kpiCard('Subprefeituras', String(subSorted.filter(([, v]) => v > 0).length), 'amber')}
  </div>
  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Distribuição geográfica</div><div class="card-sub">Volume de UHs por subprefeitura</div></div></div>
      <div class="card-body">
        <div id="map-3" class="map-div"></div>
      </div>
    </div>
    <div class="hbar-col">
      <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Por subprefeitura</div></div></div>
        <div class="card-body no-top" id="hbar-3" style="padding-top:10px"></div>
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">Por previsão de conclusão</div><div class="card-sub">Conclusão | entrega das chaves</div></div></div>
        <div class="card-body"><div class="chart-wrap" style="height:150px"><canvas id="chart-conc-3"></canvas></div></div>
      </div>
    </div>
  </div>
  <div class="grid-2" style="margin-bottom:16px;align-items:stretch">
    <div class="card">
      <div class="card-header"><div><div class="card-title">Por Modalidade de Atendimento Habitacional</div></div></div>
      <div class="card-body no-top" id="chart-agrup-3" style="padding-top:10px"></div>
    </div>
    <div class="card" style="display:flex;flex-direction:column">
      <div class="card-header"><div><div class="card-title">Por Região</div></div></div>
      <div class="card-body" style="display:flex;flex:1;height:100%;align-items:center;justify-content:center">
        <div style="display:flex;align-items:center;justify-content:center;gap:28px;flex-wrap:wrap;width:100%">
          <div class="chart-wrap" style="height:220px;width:220px;flex-shrink:0"><canvas id="chart-reg-3"></canvas></div>
          <div class="donut-legend" id="legend-reg-3" style="min-width:160px;flex-shrink:0"></div>
        </div>
      </div>
    </div>
  </div>`;

  setTimeout(() => {
    const cs3 = d3.scaleSequential().domain([0,Math.max(...topEntries(subMap).map(([,v])=>v),1)]).interpolator(d3.interpolateRgb('#bfdbfe','#1a3d7c'));
    renderMap('map-3', subMap, cs3);
    renderHBar('hbar-3', topEntries(subMap,28).map(([k,v])=>({label:k,val:v})), null, 'teal');
    makeBarChart('chart-conc-3', anoConcSorted.map(([k]) => String(k)), anoConcSorted.map(([, v]) => v), { colors: TEAL });
    renderRanking('chart-agrup-3', agrupSorted.map(([k,v])=>({label:k,val:v})));
    renderDonut('chart-reg-3', 'legend-reg-3', REGS, regData, REG_COLORS);
  }, 50);
}


function renderDash3_1a(el) {
  const rows = STATE.provUH.filter(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    return e.includes('E03') || e.includes('03 -');
  }, 50);

  const entSubMap = new Map(), govSubMap = new Map();
  const entAnoMap = new Map(), govAnoMap = new Map();

  rows.forEach(r => {
    const sub = safeStr(r['SUBPREFEITURA']);
    const ano = safeNum(r['ano da previsão de conclusão de obra']);
    const ent = safeNum(safeField(r, 'Nº UHS DEMANDA ENTIDADES') ?? 0);
    const gov = safeNum(safeField(r, 'Nº UHS DEMANDA DO GOV. DO ESTADO') ?? 0);
    if (sub) { entSubMap.set(sub, (entSubMap.get(sub) || 0) + ent); govSubMap.set(sub, (govSubMap.get(sub) || 0) + gov); }
    if (ano) { entAnoMap.set(ano, (entAnoMap.get(ano) || 0) + ent); govAnoMap.set(ano, (govAnoMap.get(ano) || 0) + gov); }
  }, 50);

  const totalEnt = [...entSubMap.values()].reduce((a, b) => a + b, 0);
  const totalGov = [...govSubMap.values()].reduce((a, b) => a + b, 0);
  const entSorted = topEntries(entSubMap, 15);
  const govSorted = topEntries(govSubMap, 10);
  const entAno = sortedYears(entAnoMap);
  const govAno = sortedYears(govAnoMap);

  el.innerHTML = `
  ${sectionHeader('3.1a', 'Obras em andamento por tipo de demanda', 'Entidades × Gov. do Estado')}
  <div class="kpi-row">
    <div class="kpi-card">
      <div class="kpi-label">Demanda Entidades</div>
      <div class="kpi-value lilac">${fmtNum(totalEnt)}</div>
      <div class="kpi-sub">UHs em obras ativas</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Demanda Gov. Estado</div>
      <div class="kpi-value amber">${fmtNum(totalGov)}</div>
      <div class="kpi-sub">UHs em obras ativas</div>
    </div>
  </div>

  <div class="sub-header" style="margin-top:8px"><span class="sub-pill pill-purple">Demanda Entidades</span></div>
  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Distribuição geográfica</div></div></div>
      <div class="card-body"><div id="map-3-1a-ent" class="map-div"></div></div>
    </div>
    <div style="display:flex;flex-direction:column;gap:12px">
      <div class="card" style="flex:1">
        <div class="card-header"><div><div class="card-title">Por subprefeitura</div></div></div>
        <div class="card-body no-top" style="padding-top:10px" id="hbar-3-1a-ent"></div>
      </div>
      <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Por previsão de entrega</div></div></div>
        <div class="card-body"><div class="chart-wrap" style="height:120px"><canvas id="chart-ano-3-1a-ent"></canvas></div></div>
      </div>
    </div>
  </div>

  <div class="sub-header"><span class="sub-pill pill-amber">Demanda Gov. do Estado</span></div>
  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Distribuição geográfica</div></div></div>
      <div class="card-body"><div id="map-3-1a-gov" class="map-div"></div></div>
    </div>
    <div style="display:flex;flex-direction:column;gap:12px">
      <div class="card" style="flex:1">
        <div class="card-header"><div><div class="card-title">Por subprefeitura</div></div></div>
        <div class="card-body no-top" style="padding-top:10px" id="hbar-3-1a-gov"></div>
      </div>
      <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Por previsão de entrega</div></div></div>
        <div class="card-body"><div class="chart-wrap" style="height:120px"><canvas id="chart-ano-3-1a-gov"></canvas></div></div>
      </div>
    </div>
  </div>`;

  setTimeout(() => {
    const csE = d3.scaleSequential().domain([0, Math.max(...entSorted.map(([,v])=>v),1)]).interpolator(d3.interpolateRgb('#EEEDFE','#3C3489'));
    const csG = d3.scaleSequential().domain([0, Math.max(...govSorted.map(([,v])=>v),1)]).interpolator(d3.interpolateRgb('#FAEEDA','#854F0B'));
    renderMap('map-3-1a-ent', entSubMap, csE, { unit:'UHs Entidades' });
    renderMap('map-3-1a-gov', govSubMap, csG, { unit:'UHs Gov. Estado' });
    renderHBar('hbar-3-1a-ent', entSorted.filter(([,v])=>v>0).map(([k,v])=>({label:k,val:v})), null, 'entidades');
    renderHBar('hbar-3-1a-gov', govSorted.filter(([,v])=>v>0).map(([k,v])=>({label:k,val:v})), null, 'governo');
    makeBarChart('chart-ano-3-1a-ent', entAno.map(([k]) => String(k)), entAno.map(([, v]) => v), { colors: ['#7C6FCD','#9A90D9','#B8B0E5','#D6D2F1'] });
    makeBarChart('chart-ano-3-1a-gov', govAno.map(([k]) => String(k)), govAno.map(([, v]) => v), { colors: ['#E8A020','#F0B84A','#F5CB74','#FADD9E'] });
  }, 50);
}



function renderDash3_1b(el) {
  const rows = STATE.provUH.filter(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    return e.startsWith('E01') || e.startsWith('E03') || e.includes('01 -') || e.includes('03 -');
  }, 50);

  const fechSubMap = new Map(), abertSubMap = new Map(), dtsMap = new Map();
  const fechAnoMap = new Map(), abertAnoMap = new Map();

  rows.forEach(r => {
    const sub  = safeStr(r['SUBPREFEITURA']);
    const dts  = safeStr(r['DTS RESPONSÁVEL']);
    const ano  = safeNum(r['ano da previsão de conclusão de obra']);
    const fech  = safeNum(safeField(r, 'Nº UHS DEMANDA FECHADA') ?? 0);
    const abert = safeNum(safeField(r, 'Nº UHS DEMANDA ABERTA')  ?? 0);
    if (sub) { fechSubMap.set(sub, (fechSubMap.get(sub) || 0) + fech); abertSubMap.set(sub, (abertSubMap.get(sub) || 0) + abert); }
    if (dts && fech) dtsMap.set(dts, (dtsMap.get(dts) || 0) + fech);
    if (ano) { fechAnoMap.set(ano, (fechAnoMap.get(ano) || 0) + fech); abertAnoMap.set(ano, (abertAnoMap.get(ano) || 0) + abert); }
  }, 50);

  const totalFech  = [...fechSubMap.values()].reduce((a, b) => a + b, 0);
  const totalAbert = [...abertSubMap.values()].reduce((a, b) => a + b, 0);
  const dtsSorted  = topEntries(dtsMap, 8);
  const DTS_COLORS = ['#2563eb','#2E86E8','#7C6FCD','#F0A500','#E05A3A','#1a7fd4','#E05580','#E67E22'];
  const fechAno  = sortedYears(fechAnoMap);
  const abertAno = sortedYears(abertAnoMap);
  const fechSorted  = topEntries(fechSubMap,  15);
  const abertSorted = topEntries(abertSubMap, 15);

  el.innerHTML = `
  ${sectionHeader('3.1b', 'Obras em andamento por tipo de demanda', 'Fechada × Aberta')}
  <div class="kpi-row">
    <div class="kpi-card">
      <div class="kpi-label">Demanda Fechada</div>
      <div class="kpi-value blue">${fmtNum(totalFech)}</div>
      <div class="kpi-sub">Em obras ativas</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Demanda Aberta</div>
      <div class="kpi-value" style="color:#E05A3A">${fmtNum(totalAbert)}</div>
      <div class="kpi-sub">Em obras ativas</div>
    </div>
  </div>

  <div class="sub-header" style="margin-top:8px"><span class="sub-pill pill-blue">Demanda Fechada</span></div>
  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Distribuição geográfica</div></div></div>
      <div class="card-body"><div id="map-3-1b-fech" class="map-div"></div></div>
    </div>
    <div style="display:flex;flex-direction:column;gap:12px">
      <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Por subprefeitura</div></div></div>
        <div class="card-body no-top" style="padding-top:10px" id="hbar-3-1b-fech"></div>
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">Por previsão de entrega</div></div></div>
        <div class="card-body"><div class="chart-wrap" style="height:120px"><canvas id="chart-ano-3-1b-fech"></canvas></div></div>
      </div>
    </div>
  </div>

  <div class="sub-header"><span class="sub-pill pill-coral">Demanda Aberta</span></div>
  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Distribuição geográfica</div></div></div>
      <div class="card-body"><div id="map-3-1b-abert" class="map-div"></div></div>
    </div>
    <div style="display:flex;flex-direction:column;gap:12px">
      <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Por subprefeitura</div></div></div>
        <div class="card-body no-top" style="padding-top:10px" id="hbar-3-1b-abert"></div>
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">Por previsão de entrega</div></div></div>
        <div class="card-body"><div class="chart-wrap" style="height:120px"><canvas id="chart-ano-3-1b-abert"></canvas></div></div>
      </div>
    </div>
  </div>

  ${dtsSorted.length ? `
  <div class="card" >
    <div class="card-header"><div><div class="card-title">Demanda Fechada por DTS responsável</div></div></div>
    <div class="card-body">${donutWithLegend('chart-dts-3-1b','legend-dts-3-1b',dtsSorted.map(([k])=>k),dtsSorted.map(([,v])=>v),DTS_COLORS)}</div>
  </div>` : ''}`;

  setTimeout(() => {
    const csF = d3.scaleSequential().domain([0,Math.max(...fechSorted.map(([,v])=>v),1)]).interpolator(d3.interpolateRgb('#E6F1FB','#185FA5'));
    const csA = d3.scaleSequential().domain([0,Math.max(...abertSorted.map(([,v])=>v),1)]).interpolator(d3.interpolateRgb('#FAECE7','#993C1D'));
    renderMap('map-3-1b-fech',  fechSubMap,  csF, {unit:'UHs Dem. Fechada'});
    renderMap('map-3-1b-abert', abertSubMap, csA, {unit:'UHs Dem. Aberta'});
    renderHBar('hbar-3-1b-fech',  fechSorted.map(([k,v])=>({label:k,val:v})), null, 'fech');
    renderHBar('hbar-3-1b-abert', abertSorted.map(([k,v])=>({label:k,val:v})), null, 'abert');
    makeBarChart('chart-ano-3-1b-fech',  fechAno.map(([k])=>String(k)),  fechAno.map(([,v])=>v),  { colors: ['#1d4ed8','#5499DC','#7DB5E6','#A6D1F0'] });
    makeBarChart('chart-ano-3-1b-abert', abertAno.map(([k])=>String(k)), abertAno.map(([,v])=>v), { colors: ['#E05A3A','#E87A60','#F09A86','#F8BAAC'] });
    if (dtsSorted.length) renderDonut('chart-dts-3-1b','legend-dts-3-1b',dtsSorted.map(([k])=>k),dtsSorted.map(([,v])=>v),DTS_COLORS.slice(0,dtsSorted.length));
  }, 50);
}




function renderDash4(el) {
  const rows = STATE.provUH.filter(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    return e.includes('E04') || e.includes('04 -') || e.includes('E05') || e.includes('05 -') || e.includes('NÃO INICIADA');
  }, 50);

  const total    = rows.reduce((s, r) => s + safeNum(r['N° HIS']) + safeNum(r['N° HMP e HMC']), 0);
  const totalHIS = rows.reduce((s, r) => s + safeNum(r['N° HIS']), 0);
  const totalHMP = rows.reduce((s, r) => s + safeNum(r['N° HMP e HMC']), 0);
  const subMap   = groupSum(rows, 'SUBPREFEITURA', 'N° HIS');
  const agrupMap = groupSum(rows, 'AGRUPAMENTO', 'N° HIS');
  const regMap   = groupSum(rows, 'REGIONAL (5)', 'N° HIS');

  const subSorted   = topEntries(subMap, 28);
  const agrupSorted = topEntries(agrupMap, 10);
  const REGS = ['NORTE', 'SUL', 'LESTE', 'OESTE', 'CENTRO'];
  const REG_COLORS = ['#2563eb', '#378ADD', '#7F77DD', '#EF9F27', '#D85A30'];
  const regData = REGS.map(r => { let t = 0; for (const [k, v] of regMap.entries()) { if (normSub(k).includes(r)) t += v; } return t; });
  const hisPct = total ? ((totalHIS / total) * 100).toFixed(1) : '0';
  const hmpPct = total ? ((totalHMP / total) * 100).toFixed(1) : '0';

  el.innerHTML = `
  ${sectionHeader('4', 'UHs contratadas | obras a iniciar')}
  <div class="kpi-row">
    ${kpiCard('Total UHs', fmtNum(total), 'accent')}
    ${kpiCard('HIS', fmtNum(totalHIS), '', hisPct + '% do total')}
    ${kpiCard('HMPs e HMCs', fmtNum(totalHMP), 'blue', hmpPct + '% do total')}
    ${kpiCard('Subprefeituras', String(subSorted.filter(([, v]) => v > 0).length), 'amber')}
  </div>
  ${mapHbarCard('map-4', 'hbar-4')}
  <div class="grid-2">
    <div class="card">
      <div class="card-header"><div><div class="card-title">HIS vs HMPs e HMCs</div></div></div>
      <div class="card-body">${donutWithLegend('chart-his-4', 'legend-his-4', ['HIS', 'HMPs e HMCs'], [totalHIS, totalHMP], ['#0c2461', '#38bdf8'])}</div>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Por Região</div></div></div>
      <div class="card-body">${donutWithLegend('chart-reg-4', 'legend-reg-4', REGS, regData, REG_COLORS)}</div>
    </div>
  </div>
  <div class="card">
    <div class="card-header"><div><div class="card-title">Por Modalidade de Atendimento Habitacional</div></div></div>
    <div class="card-body"><div class="chart-wrap" style="height:220px"><canvas id="chart-agrup-4"></canvas></div></div>
  </div>`;

  setTimeout(() => {
    renderMapHbar('map-4', 'hbar-4', subMap);
    renderDonut('chart-his-4', 'legend-his-4', ['HIS', 'HMPs e HMCs'], [totalHIS, totalHMP], ['#0c2461', '#38bdf8']);
    renderDonut('chart-reg-4', 'legend-reg-4', REGS, regData, REG_COLORS);
    makeBarChart('chart-agrup-4', agrupSorted.map(([k]) => k.length > 24 ? k.slice(0, 22) + '…' : k), agrupSorted.map(([, v]) => v), { horizontal: true, colors: TEAL.concat(TEAL) });
  }, 50);
}


function renderDash5(el) {
  function parseMesAno(s) {
    if (!s) return [0,0];
    s = String(s).trim();
    if (!s || s==='Sem Previsão' || s==='nan' || s==='0' || s==='undefined' || s==='null') return [0,0];
    
    const matchShort = s.match(/^([A-Za-z]+)-(\d{2})$/);
    if (matchShort) {
      const monthStr = matchShort[1].toLowerCase();
      const yearShort = parseInt(matchShort[2]);
      const months = {
        'jan': 1, 'fev': 2, 'mar': 3, 'abr': 4, 'mai': 5, 'jun': 6,
        'jul': 7, 'ago': 8, 'set': 9, 'out': 10, 'nov': 11, 'dez': 12,

        'jan': 1, 'feb': 2, 'mar': 3, 'apr': 4, 'may': 5, 'jun': 6,
        'jul': 7, 'aug': 8, 'sep': 9, 'oct': 10, 'nov': 11, 'dec': 12,

        'january': 1, 'february': 2, 'march': 3, 'april': 4, 'may': 5, 'june': 6,
        'july': 7, 'august': 8, 'september': 9, 'october': 10, 'november': 11, 'december': 12,

        'janeiro': 1, 'fevereiro': 2, 'março': 3, 'abril': 4, 'maio': 5, 'junho': 6,
        'julho': 7, 'agosto': 8, 'setembro': 9, 'outubro': 10, 'novembro': 11, 'dezembro': 12
      };
      const month = months[monthStr];
      if (month) {
        const year = yearShort < 100 ? (yearShort >= 20 ? 2000 + yearShort : 2000 + yearShort) : yearShort;
        return [year, month];
      }
    }
    
    try {
      const d = new Date(s);
      if (isNaN(d.getTime())) return [0,0];
      return [d.getFullYear(), d.getMonth()+1];
    } catch(e) {
      return [0,0];
    }
  }
  console.log('=== DEBUG DASHBOARD 5 ===');
  console.log('Total STATE.provUH:', STATE.provUH.length);
  
  let debugE03Count = 0, debugDateCount = 0, debugDemandCount = 0;
  let ejemplosDebug = [];
  
  const rows = STATE.provUH.filter(r => {
    const e   = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    if (!e.startsWith('E03')) return false;
    debugE03Count++;
    
    const dataRaw = r['MÊS/ANO PREVISTO PARA CONCLUSÃO DA OBRA'];
    const [ano,mes] = parseMesAno(dataRaw);
    
    if (debugE03Count <= 10 && ejemplosDebug.length < 5) {
      ejemplosDebug.push({
        nome: safeStr(r['NOME']),
        dataRaw: dataRaw,
        ano: ano,
        mes: mes,
        fech: safeNum(r['Nº UHS DEMANDA FECHADA']||0),
        gov: safeNum(r['Nº UHS DEMANDA DO GOV. DO ESTADO']||0),
      });
    }
    
    if (ano !== 2026 || mes < 1 || mes > 10) return false;
    debugDateCount++;
    
    const fech = safeNum(r['Nº UHS DEMANDA FECHADA']||0);
    const gov  = safeNum(r['Nº UHS DEMANDA DO GOV. DO ESTADO']||0);
    
    const passa = (fech > 0 || gov > 0);
    if (passa) debugDemandCount++;
    return passa;
  });
  
  console.log(`E03: ${debugE03Count}, Com data 2026 (1-10): ${debugDateCount}, Com demanda: ${debugDemandCount}`);
  console.log('Primeiros 5 E03 analisados:');
  ejemplosDebug.forEach((ex, i) => {
    console.log(`  ${i+1}. ${ex.nome.substring(0,40)}`);
    console.log(`     Data: ${ex.dataRaw}, Parse: ano=${ex.ano} mes=${ex.mes}`);
    console.log(`     Fech: ${ex.fech}, Gov: ${ex.gov}, Passa: ${ex.fech > 0 || ex.gov > 0}`);
  });
  console.log('Rows finais:', rows.length);
  console.log('=== FIM DEBUG DASH5 ===');

  const totalFamiliasFech = STATE.provUH
    .filter(r => safeStr(r['ESTÁGIO ÚNICO']||'').startsWith('E03'))
    .reduce((s,r) => s + safeNum(r['Nº UHS DEMANDA FECHADA']||0), 0);

  const totalFech = rows.reduce((s, r) => s + safeNum(r['Nº UHS DEMANDA FECHADA'] || r['N° UHS DEMANDA FECHADA'] || 0), 0);
  const totalUH   = rows.reduce((s, r) => s + safeNum(r['N° HIS']), 0);
  const subMapFech = new Map(), subMapUH = new Map();

  rows.forEach(r => {
    const sub  = safeStr(r['SUBPREFEITURA']);
    const fech = safeNum(r['Nº UHS DEMANDA FECHADA'] || r['N° UHS DEMANDA FECHADA'] || 0);
    const his  = safeNum(r['N° HIS']);
    if (sub) { subMapFech.set(sub, (subMapFech.get(sub) || 0) + fech); subMapUH.set(sub, (subMapUH.get(sub) || 0) + his); }
  }, 50);

  el.innerHTML = `
  ${sectionHeader('5', 'Demanda fechada e próximas conclusões de obra', 'até outubro de 2026')}
  <div class="kpi-row">
    <div class="kpi-card featured"><div class="kpi-label">Famílias Demanda Fechada</div><div class="kpi-value">${fmtNum(totalFamiliasFech)}</div><div class="kpi-sub">Total de famílias cadastradas em demanda fechada</div></div>
    <div class="kpi-card featured"><div class="kpi-label">UHs Demanda Fechada</div><div class="kpi-value">${fmtNum(totalFech)}</div><div class="kpi-sub">UHs com demanda identificada · obras concluindo até out/2026</div></div>
    ${kpiCard('Total UHs (HIS)', fmtNum(totalUH), 'blue', 'Total UHs HIS das intervenções')}
    ${kpiCard('Intervenções', String(rows.length), 'amber')}
  </div>

  <div class="sub-header" style="margin-top:8px"><span class="sub-pill pill-blue">UHs Demanda Fechada</span></div>
  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Distribuição geográfica</div><div class="card-sub">Intensidade = UHs demanda fechada por subprefeitura</div></div></div>
      <div class="card-body"><div id="map-5-fam" class="map-div"></div></div>
    </div>
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Por subprefeitura</div><div class="card-sub">Ranking maior para menor</div></div></div>
      <div class="card-body no-top" id="hbar-5-fam" style="padding-top:10px"></div>
    </div>
  </div>

  <div class="sub-header"><span class="sub-pill pill-coral">Total UHs (HIS)</span></div>
  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Distribuição geográfica</div><div class="card-sub">Intensidade = total UHs HIS por subprefeitura</div></div></div>
      <div class="card-body"><div id="map-5-uh" class="map-div"></div></div>
    </div>
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Por subprefeitura</div><div class="card-sub">Ranking maior para menor</div></div></div>
      <div class="card-body no-top" id="hbar-5-uh" style="padding-top:10px"></div>
    </div>
  </div>`;

  setTimeout(() => {
    const fechSorted = [...subMapFech.entries()].filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).slice(0,28);
    const uhSorted   = [...subMapUH.entries()].filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).slice(0,28);
    const mxFech = Math.max(...fechSorted.map(([,v])=>v), 1);
    const mxUH   = Math.max(...uhSorted.map(([,v])=>v), 1);
    const csF = d3.scaleSequential().domain([0, mxFech]).interpolator(d3.interpolateRgb('#E6F1FB','#0C447C'));
    const csA = d3.scaleSequential().domain([0, mxUH]).interpolator(d3.interpolateRgb('#FAECE7','#993C1D'));
    renderMap('map-5-fam', subMapFech, csF, { unit:'UHs Dem. Fechada' });
    renderMap('map-5-uh',  subMapUH,   csA, { unit:'UHs HIS' });
    renderHBar('hbar-5-fam', fechSorted.map(([k,v])=>({label:k,val:v})), null, 'fechada');
    renderHBar('hbar-5-uh',  uhSorted.map(([k,v])=>({label:k,val:v})),   null, 'aberta');
  }, 50);
}


function renderDash6(el) {
  function parseMesAno(s) {
    if (!s) return [0,0];
    s = String(s).trim();
    if (!s || s==='Sem Previsão' || s==='nan' || s==='0' || s==='undefined' || s==='null') return [0,0];
    
    const matchShort = s.match(/^([A-Za-z]+)-(\d{2})$/);
    if (matchShort) {
      const monthStr = matchShort[1].toLowerCase();
      const yearShort = parseInt(matchShort[2]);
      const months = {
        'jan': 1, 'fev': 2, 'mar': 3, 'abr': 4, 'mai': 5, 'jun': 6,
        'jul': 7, 'ago': 8, 'set': 9, 'out': 10, 'nov': 11, 'dez': 12,

        'jan': 1, 'feb': 2, 'mar': 3, 'apr': 4, 'may': 5, 'jun': 6,
        'jul': 7, 'aug': 8, 'sep': 9, 'oct': 10, 'nov': 11, 'dec': 12,

        'january': 1, 'february': 2, 'march': 3, 'april': 4, 'may': 5, 'june': 6,
        'july': 7, 'august': 8, 'september': 9, 'october': 10, 'november': 11, 'december': 12,

        'janeiro': 1, 'fevereiro': 2, 'março': 3, 'abril': 4, 'maio': 5, 'junho': 6,
        'julho': 7, 'agosto': 8, 'setembro': 9, 'outubro': 10, 'novembro': 11, 'dezembro': 12
      };
      const month = months[monthStr];
      if (month) {
        const year = yearShort < 100 ? (yearShort >= 20 ? 2000 + yearShort : 2000 + yearShort) : yearShort;
        return [year, month];
      }
    }
    
    try {
      const d = new Date(s);
      if (isNaN(d.getTime())) return [0,0];
      return [d.getFullYear(), d.getMonth()+1];
    } catch(e) {
      return [0,0];
    }
  }
  const rows = STATE.provUH.filter(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    const isE01 = e.startsWith('E01'), isE03 = e.startsWith('E03');
    if (!isE01 && !isE03) return false;
    const [ano,mes] = parseMesAno(r['MÊS/ANO PREVISTO PARA CONCLUSÃO DA OBRA']);
    if (ano !== 2026 || mes < 1 || mes > 10) return false;

    const fech = safeNum(r['Nº UHS DEMANDA FECHADA']||0);
    const gov  = safeNum(r['Nº UHS DEMANDA DO GOV. DO ESTADO']||0);
    const abert= safeNum(r['Nº UHS DEMANDA ABERTA']||0);
    const ent  = safeNum(r['Nº UHS DEMANDA ENTIDADES']||0);
    return (fech > 0 || gov > 0 || abert > 0 || ent > 0);
  });
  
  console.log('=== DEBUG DASHBOARD 6 ===');
  console.log('Total rows filtradas:', rows.length);
  console.log('STATE.provUH.length:', STATE.provUH.length);
  if (rows.length > 0) {
    console.log('Primeira row:', rows[0]);
  }
  console.log('=== FIM DEBUG ===');

  const total = rows.reduce((s, r) => s + safeNum(r['N° HIS']), 0);
  const totalFech = rows.reduce((s, r) => s + safeNum(r['Nº UHS DEMANDA FECHADA'] || r['N° UHS DEMANDA FECHADA'] || 0), 0);

  const tableRows = rows.map(r => ({
    nome:      safeStr(r['NOME']),
    agrup:     safeStr(r['AGRUPAMENTO']),
    sub:       safeStr(r['SUBPREFEITURA']),
    his:       safeNum(r['N° HIS']),
    fech:      safeNum(r['Nº UHS DEMANDA FECHADA'] || r['N° UHS DEMANDA FECHADA'] || 0),
    abert:     safeNum(r['Nº UHS DEMANDA ABERTA']  || r['N° UHS DEMANDA ABERTA']  || 0),
    entid:     safeNum(r['Nº UHS DEMANDA ENTIDADES'] || r['N° UHS DEMANDA ENTIDADES'] || 0),
    gov:       safeNum(r['Nº UHS DEMANDA DO GOV. DO ESTADO'] || r['N° UHS DEMANDA DO GOV. DO ESTADO'] || 0),
    estagio:   safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || ''),
  })).filter(r => r.nome);

  el.innerHTML = `
  ${sectionHeader('6', 'Obras concluídas e a concluir', 'até outubro de 2026')}
  <div class="kpi-row">
    ${kpiCard('Total UHs', fmtNum(total), 'accent')}
    ${kpiCard('Demanda Fechada', fmtNum(totalFech), 'blue')}
    ${kpiCard('Intervenções', String(tableRows.length), 'amber')}
  </div>
  <div class="card">
    <div class="card-header" style="padding-bottom:12px">
      <div><div class="card-title">Lista de intervenções</div><div class="card-sub">Clique nos cabeçalhos para ordenar</div></div>
      <input id="search-6" type="text" placeholder="Buscar por nome, subprefeitura…"
        style="border:1px solid var(--border);border-radius:6px;padding:6px 10px;font-size:12px;font-family:var(--font);background:var(--bg);color:var(--text-1);width:240px;outline:none"
        oninput="filterTable6(this.value)">
    </div>
    <div style="overflow-x:auto">
      <table id="table-6" style="width:100%;border-collapse:collapse;font-size:12px">
        <thead>
          <tr style="background:var(--n100);text-align:left">
            <th onclick="sortTable6('nome')"  style="padding:8px 12px;color:var(--text-2);font-weight:600;cursor:pointer;white-space:nowrap">Nome ↕</th>
            <th onclick="sortTable6('agrup')" style="padding:8px 12px;color:var(--text-2);font-weight:600;cursor:pointer">Agrupamento ↕</th>
            <th onclick="sortTable6('sub')"   style="padding:8px 12px;color:var(--text-2);font-weight:600;cursor:pointer">Subprefeitura ↕</th>
            <th onclick="sortTable6('his')"   style="padding:8px 12px;color:var(--text-2);font-weight:600;cursor:pointer;text-align:right">Total UHs ↕</th>
            <th onclick="sortTable6('fech')"  style="padding:8px 12px;color:var(--text-2);font-weight:600;cursor:pointer;text-align:right">Dem. Fechada ↕</th>
            <th onclick="sortTable6('abert')" style="padding:8px 12px;color:var(--text-2);font-weight:600;cursor:pointer;text-align:right">Dem. Aberta ↕</th>
            <th onclick="sortTable6('entid')" style="padding:8px 12px;color:var(--text-2);font-weight:600;cursor:pointer;text-align:right">Entidades ↕</th>
            <th onclick="sortTable6('gov')"   style="padding:8px 12px;color:var(--text-2);font-weight:600;cursor:pointer;text-align:right">Gov. Estado ↕</th>
            <th style="padding:8px 12px;color:var(--text-2);font-weight:600">Estágio</th>
          </tr>
        </thead>
        <tbody id="tbody-6"></tbody>
        <tfoot id="tfoot-6"></tfoot>
      </table>
    </div>
  </div>`;

  window._t6 = { data: tableRows, filtered: tableRows, sortCol: 'his', sortAsc: false };
  renderTable6();

  window.filterTable6 = function(q) {
    const ql = q.toLowerCase();
    window._t6.filtered = ql ? window._t6.data.filter(r => r.nome.toLowerCase().includes(ql) || r.sub.toLowerCase().includes(ql) || r.agrup.toLowerCase().includes(ql)) : window._t6.data;
    renderTable6();
  };
  window.sortTable6 = function(col) {
    if (window._t6.sortCol === col) window._t6.sortAsc = !window._t6.sortAsc;
    else { window._t6.sortCol = col; window._t6.sortAsc = col === 'nome' || col === 'sub' || col === 'agrup'; }
    renderTable6();
  };

  function renderTable6() {
    const { filtered, sortCol, sortAsc } = window._t6;
    const sorted = [...filtered].sort((a, b) => {
      const av = a[sortCol], bv = b[sortCol];
      if (typeof av === 'number') return sortAsc ? av - bv : bv - av;
      return sortAsc ? String(av).localeCompare(String(bv), 'pt-BR') : String(bv).localeCompare(String(av), 'pt-BR');
    });
    const estagColor = e => e.includes('CONCLUÍDA') || e.includes('ENTREGUE') ? '#1a3d7c' : e.includes('ANDAMENTO') ? '#185FA5' : '#854F0B';
    const estagBg    = e => e.includes('CONCLUÍDA') || e.includes('ENTREGUE') ? '#dbeafe' : e.includes('ANDAMENTO') ? '#E6F1FB' : '#FAEEDA';
    const shortE     = e => e.replace(/^E\d+ - /, '');
    const tbody = document.getElementById('tbody-6');
    if (!tbody) return;
    tbody.innerHTML = sorted.map((r, i) => `
      <tr style="border-top:1px solid var(--border);${i % 2 ? 'background:var(--n50)' : ''}">
        <td style="padding:7px 12px;color:var(--text-1);max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${r.nome}">${r.nome}</td>
        <td style="padding:7px 12px;color:var(--text-2);font-size:11px;max-width:160px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${r.agrup}</td>
        <td style="padding:7px 12px;color:var(--text-2)">${r.sub}</td>
        <td style="padding:7px 12px;text-align:right;font-family:var(--mono);font-weight:500;color:var(--accent)">${fmtNum(r.his)}</td>
        <td style="padding:7px 12px;text-align:right;font-family:var(--mono)">${fmtNum(r.fech)}</td>
        <td style="padding:7px 12px;text-align:right;font-family:var(--mono)">${fmtNum(r.abert)}</td>
        <td style="padding:7px 12px;text-align:right;font-family:var(--mono)">${fmtNum(r.entid)}</td>
        <td style="padding:7px 12px;text-align:right;font-family:var(--mono)">${fmtNum(r.gov)}</td>
        <td style="padding:7px 12px"><span style="font-size:10px;padding:2px 7px;border-radius:20px;background:${estagBg(r.estagio)};color:${estagColor(r.estagio)};white-space:nowrap">${shortE(r.estagio)}</span></td>
      </tr>`).join('');

    const tfoot = document.getElementById('tfoot-6');
    if (tfoot) {
      const sumHis   = sorted.reduce((s,r) => s + r.his,   0);
      const sumFech  = sorted.reduce((s,r) => s + r.fech,  0);
      const sumAbert = sorted.reduce((s,r) => s + r.abert, 0);
      const sumEntid = sorted.reduce((s,r) => s + r.entid, 0);
      const sumGov   = sorted.reduce((s,r) => s + r.gov,   0);
      const label = sorted.length === window._t6.data.length
        ? `Total (${sorted.length})`
        : `Filtrado (${sorted.length} de ${window._t6.data.length})`;
      tfoot.innerHTML = `
        <tr style="background:var(--n100);font-weight:600">
          <td style="padding:8px 12px;color:var(--text-1)" colspan="3">${label}</td>
          <td style="padding:8px 12px;color:var(--accent);text-align:right;font-family:var(--mono)">${fmtNum(sumHis)}</td>
          <td style="padding:8px 12px;text-align:right;font-family:var(--mono)">${fmtNum(sumFech)}</td>
          <td style="padding:8px 12px;text-align:right;font-family:var(--mono)">${fmtNum(sumAbert)}</td>
          <td style="padding:8px 12px;text-align:right;font-family:var(--mono)">${fmtNum(sumEntid)}</td>
          <td style="padding:8px 12px;text-align:right;font-family:var(--mono)">${fmtNum(sumGov)}</td>
          <td></td>
        </tr>`;
    }
  }
}


function renderDash7(el) {
  const rows = STATE.urbConsolidada.filter(r => {
    const e  = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    const p  = e.slice(0,3);
    if (!['E01','E02','E03','E04'].includes(p)) return false;

    const m2 = safeNum(r['Área de intervenção concluída  (m2)'] || 0);
    return m2 > 0;
  });

  const nSub     = rows.length;
  const totalFam = rows.reduce((s, r) => s + safeNum(r['N° ESTIMADO DE CONSOLIDAÇÕES'] || 0), 0);
  const totalM2  = rows.reduce((s, r) => s + safeNum(r['Área de intervenção concluída  (m2)'] || 0), 0);

  const subMap = new Map(), agrupMap = new Map(), respMap = new Map();
  rows.forEach(r => {
    const sub = safeStr(r['SUBPREFEITURA']), agr = safeStr(r['AGRUPAMENTO']).trim(), resp = safeStr(r['RESPONSÁVEL ÓRGÃO']);
    if (sub)  subMap.set(sub,   (subMap.get(sub)||0)+1);
    if (agr)  agrupMap.set(agr, (agrupMap.get(agr)||0)+1);
    if (resp) respMap.set(resp, (respMap.get(resp)||0)+1);
  }, 50);

  const subSorted  = topEntries(subMap, 20);
  const agrupSorted = topEntries(agrupMap, 8);
  const respSorted = topEntries(respMap, 6);
  const RESP_COLORS = ['#0c2461','#1e6fc5','#38bdf8','#E8A020','#D85A30','#4A9E4A'];


  const tableRows = rows.map(r => ({
    nome: safeStr(r['NOME']), agrup: safeStr(r['AGRUPAMENTO']),
    sub: safeStr(r['SUBPREFEITURA']),
    fam: safeNum(r['N° ESTIMADO DE CONSOLIDAÇÕES']||0),
    m2:  safeNum(r['Área de intervenção concluída  (m2)']||r['ÁREA DE INTERVENÇÃO (m²)']||0),
  })).filter(r=>r.nome);

  el.innerHTML = `
  ${sectionHeader('7', 'Subperímetros de urbanização contabilizados na meta', '2025–2028')}

  <div class="kpi-row">
    <div class="kpi-card featured"><div class="kpi-label">Setores entregues</div><div class="kpi-value">${nSub}</div><div class="kpi-sub">concluídos</div></div>
    ${kpiCard('Famílias beneficiadas', fmtNum(totalFam), 'accent', 'N° estimado de consolidações (meta 2025–2028)')}
    ${totalM2 > 0 ? kpiCard('M² concluído', fmtNum(totalM2), 'amber', 'Área de intervenção concluída') : ''}
  </div>

  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Mapa por subprefeitura</div></div></div>
      <div class="card-body"><div id="map-7" class="map-div"></div></div>
    </div>
    <div class="hbar-col">
      <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Por subprefeitura</div></div></div>
        <div class="card-body no-top" id="hbar-7" style="padding-top:10px"></div>
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">Distribuição por Urbanização</div></div></div>
        <div class="card-body"><div id="treemap-7" style="width:100%"></div></div>
      </div>
    </div>
  </div>

  <div class="card" style="margin-bottom:16px">
    <div class="card-header"><div><div class="card-title">Por responsável</div></div></div>
    <div class="card-body">
      <div style="display:grid;grid-template-columns:200px 1fr;gap:40px;align-items:center;width:100%">
        <div class="chart-wrap" style="height:200px;flex-shrink:0"><canvas id="chart-resp-7"></canvas></div>
        <div class="donut-legend" id="legend-resp-7"></div>
      </div>
    </div>
  </div>

  <div class="card">
    <div class="card-header">
      <div><div class="card-title">Intervenções entregues detalhamento</div></div>
      <input type="search" placeholder="Filtrar por nome, subprefeitura ou agrupamento…"
        style="padding:6px 12px;border:1px solid var(--border);border-radius:8px;font-size:12px;font-family:var(--font);color:var(--text-1);background:var(--surface2);width:300px;outline:none"
        oninput="filterTable7(this.value)">
    </div>
    <div style="overflow-x:auto">
      <table style="width:100%;border-collapse:collapse;font-size:12px">
        <thead><tr style="background:var(--n100)">
          <th onclick="sortTable7('nome')"  style="padding:8px 12px;text-align:left;color:var(--text-2);font-weight:600;cursor:pointer">Nome ↕</th>
          <th onclick="sortTable7('agrup')" style="padding:8px 12px;text-align:left;color:var(--text-2);font-weight:600;cursor:pointer">Agrupamento ↕</th>
          <th onclick="sortTable7('sub')"   style="padding:8px 12px;text-align:left;color:var(--text-2);font-weight:600;cursor:pointer">Subprefeitura ↕</th>
          <th onclick="sortTable7('fam')"   style="padding:8px 12px;text-align:right;color:var(--text-2);font-weight:600;cursor:pointer">Famílias ↕</th>
          <th onclick="sortTable7('m2')"    style="padding:8px 12px;text-align:right;color:var(--text-2);font-weight:600;cursor:pointer">M² ↕</th>
        </tr></thead>
        <tbody id="tbody-7"></tbody>
        <tfoot id="tfoot-7"></tfoot>
      </table>
    </div>
  </div>`;

  setTimeout(() => {
    renderMapHbar('map-7', 'hbar-7', subMap, '#bfdbfe', '#1a3d7c', null, 'sub-perímetros', 'teal');
    renderTreemap('treemap-7', agrupSorted.map(([k,v],i)=>({label:k,val:v,color:TEAL[i%TEAL.length]})), {height:120});
    if (respSorted.length) renderDonut('chart-resp-7','legend-resp-7', respSorted.map(([k])=>k), respSorted.map(([,v])=>v), RESP_COLORS.slice(0,respSorted.length));

    window._t7 = { data: tableRows, filtered: tableRows, sortCol: 'nome', sortAsc: true };
    renderTable7();

    window.filterTable7 = function(q) {
      const ql = q.toLowerCase();
      window._t7.filtered = ql
        ? window._t7.data.filter(r => r.nome.toLowerCase().includes(ql) || r.sub.toLowerCase().includes(ql) || r.agrup.toLowerCase().includes(ql))
        : window._t7.data;
      renderTable7();
    };

    window.sortTable7 = function(col) {
      if (window._t7.sortCol === col) window._t7.sortAsc = !window._t7.sortAsc;
      else { window._t7.sortCol = col; window._t7.sortAsc = col === 'nome' || col === 'sub' || col === 'agrup'; }
      renderTable7();
    };

    function renderTable7() {
      const { filtered, sortCol, sortAsc } = window._t7;
      const sorted = [...filtered].sort((a, b) => {
        const av = a[sortCol], bv = b[sortCol];
        if (typeof av === 'number') return sortAsc ? av - bv : bv - av;
        return sortAsc ? String(av).localeCompare(String(bv), 'pt-BR') : String(bv).localeCompare(String(av), 'pt-BR');
      });
      const tbody = document.getElementById('tbody-7');
      if (!tbody) return;
      tbody.innerHTML = sorted.map((r, i) => `
        <tr style="border-top:1px solid var(--border);${i%2?'background:var(--n50)':''}">
          <td style="padding:7px 12px;color:var(--text-1);max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${r.nome}">${r.nome}</td>
          <td style="padding:7px 12px;color:var(--text-2);font-size:11px">${r.agrup}</td>
          <td style="padding:7px 12px;color:var(--text-2)">${r.sub}</td>
          <td style="padding:7px 12px;text-align:right;font-family:var(--mono)">${fmtNum(r.fam)}</td>
          <td style="padding:7px 12px;text-align:right;font-family:var(--mono)">${fmtNum(r.m2)}</td>
        </tr>`).join('');

      const tfoot = document.getElementById('tfoot-7');
      if (tfoot) {
        const sumFam = sorted.reduce((s,r) => s + r.fam, 0);
        const sumM2  = sorted.reduce((s,r) => s + r.m2,  0);
        const label  = sorted.length === window._t7.data.length
          ? `Total (${sorted.length})`
          : `Filtrado (${sorted.length} de ${window._t7.data.length})`;
        tfoot.innerHTML = `
          <tr style="background:var(--n100);font-weight:600">
            <td style="padding:8px 12px;color:var(--text-1)" colspan="3">${label}</td>
            <td style="padding:8px 12px;text-align:right;font-family:var(--mono)">${fmtNum(sumFam)}</td>
            <td style="padding:8px 12px;text-align:right;font-family:var(--mono)">${fmtNum(sumM2)}</td>
          </tr>`;
      }
    }
  }, 50);
}




function renderDash8(el) {
  const rows = STATE.urbConsolidada.filter(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    const p = e.slice(0,3);
    return ['E01','E02','E03','E04'].includes(p);
  });

  const nSub    = rows.length;
  const totalM2 = rows.reduce((s, r) => s + safeNum(r['ÁREA DE INTERVENÇÃO (m²)'] || 0), 0);
  const subMap   = new Map(), agrupMap = new Map(), respMap = new Map(), estagMap = new Map();

  rows.forEach(r => {
    const sub  = safeStr(r['SUBPREFEITURA']);
    const agr  = safeStr(r['AGRUPAMENTO']);
    const resp = safeStr(r['RESPONSÁVEL ÓRGÃO']);
    const est  = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    if (sub)  subMap.set(sub,         (subMap.get(sub)       || 0) + 1);
    if (agr)  agrupMap.set(agr.trim(), (agrupMap.get(agr.trim()) || 0) + 1);
    if (resp) respMap.set(resp,        (respMap.get(resp)        || 0) + 1);
    if (est)  estagMap.set(est,        (estagMap.get(est)        || 0) + 1);
  }, 50);

  const subSorted   = topEntries(subMap,   20);
  const agrupSorted = topEntries(agrupMap,  6);
  const estagSorted = topEntries(estagMap,  6);
  const respSorted  = topEntries(respMap,   6);
  const RESP_COLORS = ['#0c2461', '#1e6fc5', '#38bdf8', '#EF9F27', '#D85A30', '#639922'];

  el.innerHTML = `
  ${sectionHeader('8', 'Setores de urbanização contratados')}
  <div class="kpi-row">
    ${kpiCard('Sub-perímetros contratados', fmtNum(nSub), '', '', true)}
    ${kpiCard('M² contratados', fmtNum(totalM2) + ' m²', 'blue')}
    ${kpiCard('Subprefeituras', String(subSorted.filter(([, v]) => v > 0).length), 'amber')}
  </div>
  ${mapHbarCard('map-8', 'hbar-8', 'Mapa por subprefeitura', 'Por subprefeitura (sub-perímetros)')}
  <div class="grid-2" style="align-items:stretch">
    <div class="card">
      <div class="card-header"><div><div class="card-title">Por estágio</div></div></div>
      <div class="card-body"><div class="chart-wrap" style="height:220px"><canvas id="chart-estagio-8"></canvas></div></div>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Por Urbanização</div></div></div>
      <div class="card-body"><div class="chart-wrap" style="height:220px"><canvas id="chart-agrup-8"></canvas></div></div>
    </div>
  </div>
  <div class="card" >
    <div class="card-header"><div><div class="card-title">Por responsável</div></div></div>
    <div class="card-body">${donutWithLegend('chart-resp-8', 'legend-resp-8', respSorted.map(([k]) => k), respSorted.map(([, v]) => v), RESP_COLORS)}</div>
  </div>`;

  setTimeout(() => {
    renderMapHbar('map-8', 'hbar-8', subMap, '#dbeafe', '#1a3d7c', null, 'sub-perímetros', 'teal');
    makeBarChart('chart-estagio-8', estagSorted.map(([k]) => k.replace(/^E\d+ - /, '')), estagSorted.map(([, v]) => v), { horizontal: true, colors: TEAL });
    makeBarChart('chart-agrup-8',   agrupSorted.map(([k]) => k.length > 22 ? k.slice(0, 20) + '…' : k), agrupSorted.map(([, v]) => v), { horizontal: true, colors: agrupSorted.map((_, i) => MULTI[i % MULTI.length]) });
    if (respSorted.length) renderDonut('chart-resp-8', 'legend-resp-8', respSorted.map(([k]) => k), respSorted.map(([, v]) => v), RESP_COLORS.slice(0, respSorted.length));
  }, 50);
}


function renderDash9(el) {
  const rowsMeta = STATE.reformas.filter(r => {
    const m = safeStr(r['CONJUNTO A SER CONTABILIZADO PARA CONTAR META (dinâmica)'] || r['CONJUNTO A SER CONTABILIZADO PARA CONTAR META'] || '');
    return m.toUpperCase().includes('SIM');
  });
  const conjSet = new Map();
  rowsMeta.forEach(r => { const n = safeStr(r['NOME ÁREA (NOME DO CONJUNTO HABITACIONAL)']); if (n && !conjSet.has(n)) conjSet.set(n, r); });
  const rows = [...conjSet.values()];
  const total = rows.length;
  const totalUH = rows.reduce((s, r) => s + safeNum(r['Nº UHS DO CONJUNTO HABITACIONAL']), 0);

  const subMap   = new Map(), regMap = new Map(), respMap = new Map(), estagMap = new Map(), dtsMap = new Map();
  rows.forEach(r => {
    const sub  = safeStr(r['SUBPREFEITURA']);
    const reg  = safeStr(r['REGIONAL (5)']);
    const resp = safeStr(r['RESPONSÁVEL OBRA']);
    const est  = safeStr(r['ESTÁGIO DE DESENVOLVIMENTO DA OBRA']);
    const dts  = safeStr(r['REGIONAL TERRITORIAL (DTS)'] || r['DTS RESPONSÁVEL'] || '');
    const uh   = safeNum(r['Nº UHS DO CONJUNTO HABITACIONAL']);
    if (sub)  subMap.set(sub,   (subMap.get(sub)     || 0) + 1);
    if (reg)  regMap.set(reg.trim(), (regMap.get(reg.trim()) || 0) + 1);
    if (resp) respMap.set(resp, (respMap.get(resp)    || 0) + uh);
    if (est)  estagMap.set(est, (estagMap.get(est)    || 0) + 1);
    if (dts)  dtsMap.set(dts,  (dtsMap.get(dts)      || 0) + 1);
  }, 50);

  const subSorted   = topEntries(subMap,   20);
  const estagSorted = topEntries(estagMap,  6);
  const respSorted  = topEntries(respMap,   4);
  const dtsSorted   = topEntries(dtsMap,    8);
  const REGS = ['NORTE', 'SUL', 'LESTE', 'OESTE', 'CENTRO'];
  const REG_COLORS = ['#2563eb', '#378ADD', '#7F77DD', '#EF9F27', '#D85A30'];
  const regData = REGS.map(r => { let t = 0; for (const [k, v] of regMap.entries()) { if (normSub(k).includes(r)) t += v; } return t; });
  const RESP_COLORS = ['#0c2461', '#1e6fc5', '#38bdf8', '#EF9F27'];

  el.innerHTML = `
  ${sectionHeader('9', 'Reformas de conjuntos habitacionais', 'concluídas, contratadas e a contratar')}
  <div class="kpi-row">
    ${kpiCard('Total de conjuntos', fmtNum(total), 'accent')}
    ${kpiCard('UHs beneficiadas', fmtNum(totalUH), 'blue', 'Total do conjunto habitacional')}
    ${kpiCard('Subprefeituras', String(subSorted.filter(([, v]) => v > 0).length), 'amber')}
  </div>
  ${mapHbarCard('map-9', 'hbar-9', 'Mapa por subprefeitura', 'Por subprefeitura (conjuntos)')}
  <div class="grid-2" style="align-items:stretch">
    <div class="card">
      <div class="card-header"><div><div class="card-title">Por estágio</div></div></div>
      <div class="card-body"><div class="chart-wrap" style="height:220px"><canvas id="chart-estagio-9"></canvas></div></div>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Por Região</div></div></div>
      <div class="card-body">${donutWithLegend('chart-reg-9', 'legend-reg-9', REGS, regData, REG_COLORS)}</div>
    </div>
  </div>
  <div class="grid-2" style="align-items:stretch">
    <div class="card">
      <div class="card-header"><div><div class="card-title">UHs beneficiadas por responsável</div></div></div>
      <div class="card-body">${donutWithLegend('chart-resp-9', 'legend-resp-9', respSorted.map(([k]) => k), respSorted.map(([, v]) => v), RESP_COLORS)}</div>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Conjuntos por DTS responsável</div></div></div>
      <div class="card-body"><div class="chart-wrap" style="height:180px"><canvas id="chart-dts-9"></canvas></div></div>
    </div>
  </div>`;

  setTimeout(() => {
    renderMapHbar('map-9', 'hbar-9', subMap, '#dbeafe', '#1a3d7c', null, 'conjuntos', 'teal');
    makeBarChart('chart-estagio-9', estagSorted.map(([k]) => k.replace(/^E\d+ - /, '').substring(0,30)), estagSorted.map(([, v]) => v), { horizontal: true, colors: TEAL });
    renderDonut('chart-reg-9', 'legend-reg-9', REGS, regData, REG_COLORS);
    if (respSorted.length) renderDonut('chart-resp-9', 'legend-resp-9', respSorted.map(([k]) => k), respSorted.map(([, v]) => v), RESP_COLORS.slice(0, respSorted.length));
    makeBarChart('chart-dts-9', dtsSorted.map(([k]) => k), dtsSorted.map(([, v]) => v), { horizontal: true, colors: TEAL.concat(TEAL) });
  }, 50);
}


function renderDash10(el) {
  const rowsMeta = STATE.reformas.filter(r => {
    const e = safeStr(r['ESTÁGIO DE DESENVOLVIMENTO DA OBRA']);
    const m = safeStr(r['CONJUNTO A SER CONTABILIZADO PARA CONTAR META (dinâmica)'] || r['CONJUNTO A SER CONTABILIZADO PARA CONTAR META'] || '');
    return (e.includes('E01') || e.includes('01 -') || e.includes('CONCLUÍDA')) && m.toUpperCase().includes('SIM');
  });
  const conjSet = new Map();
  rowsMeta.forEach(r => { const n = safeStr(r['NOME ÁREA (NOME DO CONJUNTO HABITACIONAL)']); if (n && !conjSet.has(n)) conjSet.set(n, r); });
  const rows   = [...conjSet.values()];
  const total   = rows.length;
  const totalUH = rows.reduce((s, r) => s + safeNum(r['Nº UHS DO CONJUNTO HABITACIONAL']), 0);
  const subMap  = new Map(), regMap = new Map(), respMap = new Map(), respUHMap = new Map();

  rows.forEach(r => {
    const sub  = safeStr(r['SUBPREFEITURA']);
    const reg  = safeStr(r['REGIONAL (5)']);
    const resp = safeStr(r['RESPONSÁVEL OBRA']);
    const uh   = safeNum(r['Nº UHS DO CONJUNTO HABITACIONAL']);
    if (sub)  subMap.set(sub,     (subMap.get(sub)      || 0) + 1);
    if (reg)  regMap.set(reg.trim(), (regMap.get(reg.trim()) || 0) + 1);
    if (resp) { respMap.set(resp, (respMap.get(resp)     || 0) + 1); respUHMap.set(resp, (respUHMap.get(resp) || 0) + uh); }
  }, 50);

  const subSorted  = topEntries(subMap,  20);
  const respSorted = topEntries(respMap,  4);
  const REGS = ['NORTE', 'SUL', 'LESTE', 'OESTE', 'CENTRO'];
  const REG_COLORS = ['#2563eb', '#378ADD', '#7F77DD', '#EF9F27', '#D85A30'];
  const regData = REGS.map(r => { let t = 0; for (const [k, v] of regMap.entries()) { if (normSub(k).includes(r)) t += v; } return t; });
  const RESP_COLORS = ['#0c2461', '#1e6fc5', '#38bdf8', '#EF9F27'];

  el.innerHTML = `
  ${sectionHeader('10', 'Reformas de conjuntos habitacionais concluídas')}
  <div class="kpi-row">
    ${kpiCard('Conjuntos Concluídos', fmtNum(total), '', '', true)}
    ${kpiCard('UHs beneficiadas', fmtNum(totalUH), 'blue', 'Relativas ao contrato')}
    ${kpiCard('Subprefeituras', String(subSorted.filter(([, v]) => v > 0).length), 'amber')}
  </div>
  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Mapa por subprefeitura</div><div class="card-sub">Intensidade proporcional ao volume</div></div></div>
      <div class="card-body">
        <div id="map-10" class="map-div"></div>
      </div>
    </div>
    <div class="hbar-col" style="display:flex;flex-direction:column">
      <div class="card" style="flex:1;display:flex;flex-direction:column">
        <div class="card-header"><div><div class="card-title">Por subprefeitura (conjuntos)</div><div class="card-sub">Ranking decrescente</div></div></div>
        <div class="card-body no-top" id="hbar-10" style="padding-top:10px;flex:1;overflow-y:auto;min-height:320px"></div>
      </div>
    </div>
  </div>
  <div class="grid-3" style="align-items:stretch">
    <div class="card">
      <div class="card-header"><div><div class="card-title">Nº de conjuntos por responsável</div></div></div>
      <div class="card-body">
        <div style="display:grid;grid-template-columns:120px 1fr;gap:12px;align-items:center">
          <div class="chart-wrap" style="height:120px"><canvas id="chart-resp-conj-10"></canvas></div>
          <div class="donut-legend" id="legend-resp-conj-10"></div>
        </div>
      </div>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">UHs beneficiadas por responsável</div></div></div>
      <div class="card-body">
        <div style="display:grid;grid-template-columns:120px 1fr;gap:12px;align-items:center">
          <div class="chart-wrap" style="height:120px"><canvas id="chart-resp-uh-10"></canvas></div>
          <div class="donut-legend" id="legend-resp-uh-10"></div>
        </div>
      </div>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Por Região</div></div></div>
      <div class="card-body">${donutWithLegend('chart-reg-10', 'legend-reg-10', REGS, regData, REG_COLORS)}</div>
    </div>
  </div>`;

  setTimeout(() => {
    renderMapHbar('map-10', 'hbar-10', subMap, '#dbeafe', '#1a3d7c', null, 'conjuntos', 'teal');
    const respUHSorted10 = [...respUHMap.entries()].filter(([k]) => k).sort((a,b) => b[1]-a[1]);
    makeDonutChart('chart-resp-conj-10', respSorted.map(([k]) => k), respSorted.map(([,v]) => v), { colors: RESP_COLORS });
    renderDonutLegend('legend-resp-conj-10', respSorted.map(([k]) => k), respSorted.map(([,v]) => v), RESP_COLORS.slice(0, respSorted.length));
    makeDonutChart('chart-resp-uh-10', respUHSorted10.map(([k]) => k), respUHSorted10.map(([,v]) => v), { colors: RESP_COLORS });
    renderDonutLegend('legend-resp-uh-10', respUHSorted10.map(([k]) => k), respUHSorted10.map(([,v]) => v), RESP_COLORS.slice(0, respUHSorted10.length));
    renderDonut('chart-reg-10', 'legend-reg-10', REGS, regData, REG_COLORS);
  }, 50);
}


function renderDash11(el) {
  const rowsMeta = STATE.reformas.filter(r => {
    const e = safeStr(r['ESTÁGIO DE DESENVOLVIMENTO DA OBRA']);
    const m = safeStr(r['CONJUNTO A SER CONTABILIZADO PARA CONTAR META (dinâmica)'] || r['CONJUNTO A SER CONTABILIZADO PARA CONTAR META'] || '');
    return (e.includes('E03') || e.includes('03 -') || e.includes('ANDAMENTO')) && m.toUpperCase().includes('SIM');
  });
  const conjSet = new Map();
  rowsMeta.forEach(r => { const n = safeStr(r['NOME ÁREA (NOME DO CONJUNTO HABITACIONAL)']); if (n && !conjSet.has(n)) conjSet.set(n, r); });
  const rows   = [...conjSet.values()];
  const total   = rows.length;
  const totalUH = rows.reduce((s, r) => s + safeNum(r['Nº UHS DO CONJUNTO HABITACIONAL']), 0);
  const subMap  = new Map(), regMap = new Map(), respMap = new Map(), respUHMap = new Map(), dtsMap = new Map();

  rows.forEach(r => {
    const sub  = safeStr(r['SUBPREFEITURA']);
    const reg  = safeStr(r['REGIONAL (5)']);
    const resp = safeStr(r['RESPONSÁVEL OBRA']);
    const dts  = safeStr(r['REGIONAL TERRITORIAL (DTS)'] || r['DTS RESPONSÁVEL'] || '');
    const uh   = safeNum(r['Nº UHS DO CONJUNTO HABITACIONAL']);
    if (sub)  subMap.set(sub,       (subMap.get(sub)         || 0) + 1);
    if (reg)  regMap.set(reg.trim(), (regMap.get(reg.trim())  || 0) + 1);
    if (resp) { respMap.set(resp,   (respMap.get(resp)        || 0) + 1); respUHMap.set(resp, (respUHMap.get(resp) || 0) + uh); }
    if (dts)  dtsMap.set(dts,       (dtsMap.get(dts)         || 0) + 1);
  }, 50);

  const subSorted  = topEntries(subMap, 20);
  const dtsSorted  = topEntries(dtsMap,  8);
  const respUHArr  = [...respUHMap.entries()].filter(([k]) => k).sort((a,b) => b[1]-a[1]);
  const REGS = ['NORTE', 'SUL', 'LESTE', 'OESTE', 'CENTRO'];
  const REG_COLORS = ['#2563eb', '#378ADD', '#7F77DD', '#EF9F27', '#D85A30'];
  const regData = REGS.map(r => { let t = 0; for (const [k, v] of regMap.entries()) { if (normSub(k).includes(r)) t += v; } return t; });
  const RESP_COLORS = ['#0c2461', '#1e6fc5', '#38bdf8', '#EF9F27'];

  el.innerHTML = `
  ${sectionHeader('11', 'Reformas de conjuntos habitacionais contratadas')}
  <div class="kpi-row">
    ${kpiCard('Conjuntos em andamento', fmtNum(total), '', '', true)}
    ${kpiCard('UHs beneficiadas', fmtNum(totalUH), 'blue', 'Relativas ao contrato')}
    ${kpiCard('Subprefeituras', String(subSorted.filter(([, v]) => v > 0).length), 'amber')}
  </div>
  ${mapHbarCard('map-11', 'hbar-11', 'Mapa por subprefeitura', 'Por subprefeitura (conjuntos)')}
  <div class="grid-2">
    <div class="card">
      <div class="card-header"><div><div class="card-title">UHs beneficiadas por responsável</div></div></div>
      <div class="card-body"><div class="chart-wrap" style="height:180px"><canvas id="chart-resp-11"></canvas></div></div>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Por Região</div></div></div>
      <div class="card-body">${donutWithLegend('chart-reg-11', 'legend-reg-11', REGS, regData, REG_COLORS)}</div>
    </div>
  </div>
  <div class="card">
    <div class="card-header"><div><div class="card-title">Conjuntos por DTS responsável</div></div></div>
    <div class="card-body"><div class="chart-wrap" style="height:180px"><canvas id="chart-dts-11"></canvas></div></div>
  </div>`;

  setTimeout(() => {
    renderMapHbar('map-11', 'hbar-11', subMap, '#dbeafe', '#1a3d7c', null, 'conjuntos', 'teal');
    makeBarChart('chart-resp-11', respUHArr.map(([k]) => k), respUHArr.map(([, v]) => v), { colors: RESP_COLORS });
    renderDonut('chart-reg-11', 'legend-reg-11', REGS, regData, REG_COLORS);
    makeBarChart('chart-dts-11', dtsSorted.map(([k]) => k), dtsSorted.map(([, v]) => v), { horizontal: true, colors: TEAL.concat(TEAL) });
  }, 50);
}


function renderDash12(el) {
  const rows = STATE.melhorias;
  const nPoligonais    = rows.length;
  const totalHIS       = rows.reduce((s, r) => s + safeNum(r['N° HIS']), 0);
  const totalFinal     = rows.reduce((s, r) => s + safeNum(r['UHs FINALIZADAS']), 0);
  const totalAndamento = rows.reduce((s, r) => s + safeNum(r['UHs EM ANDAMENTO']), 0);
  const totalSaldo     = rows.reduce((s, r) => s + safeNum(r['SALDO DE UHs ']), 0);

  const estagPolMap = new Map(), estagUHMap = new Map();
  const subFinalMap = new Map(), subAndMap  = new Map();

  rows.forEach(r => {
    const est = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || r['ESTÁGIO DE DESENVOLVIMENTO DA OBRA'] || '');
    const sub = safeStr(r['SUBPREFEITURA']);
    const his = safeNum(r['N° HIS']);
    const fin = safeNum(r['UHs FINALIZADAS']);
    const and = safeNum(r['UHs EM ANDAMENTO']);
    if (est) { estagPolMap.set(est, (estagPolMap.get(est)||0)+1); estagUHMap.set(est,(estagUHMap.get(est)||0)+his); }
    if (sub && fin) subFinalMap.set(sub,(subFinalMap.get(sub)||0)+fin);
    if (sub && and) subAndMap.set(sub,(subAndMap.get(sub)||0)+and);
  }, 50);

  const estagPolSorted = topEntries(estagPolMap, 6);
  const estagUHSorted  = topEntries(estagUHMap,  6);
  const subFinalSorted = topEntries(subFinalMap, 15);
  const subAndSorted   = topEntries(subAndMap,   10);
  const subTotalMap    = groupSum(rows, 'SUBPREFEITURA', 'N° HIS');

  const pctFinal = totalHIS ? ((totalFinal / totalHIS) * 100).toFixed(1) : '0';

  el.innerHTML = `
  ${sectionHeader('12', 'Melhorias habitacionais | Pode Entrar Melhorias')}
  <div class="kpi-row">
    ${kpiCard('Polígonais', fmtNum(nPoligonais), '', '', true)}
    ${kpiCard('Total UHs (HIS)', fmtNum(totalHIS), 'blue')}
    ${kpiCard('UHs finalizadas', fmtNum(totalFinal), 'accent', pctFinal + '% do total')}
    ${kpiCard('UHs em andamento', fmtNum(totalAndamento), 'amber')}
    ${kpiCard('Saldo a executar', fmtNum(totalSaldo), '', 'UHs restantes')}
  </div>

  <div class="grid-2" style="margin-bottom:16px;align-items:stretch">
    <div class="card">
      <div class="card-header"><div><div class="card-title">Execução geral das melhorias</div><div class="card-sub">UHs finalizadas vs total contratado</div></div></div>
      <div class="card-body" style="display:flex;align-items:center;justify-content:center;flex:1"><div id="waffle-12" style="display:flex;justify-content:center;align-items:center;width:100%"></div></div>
    </div>
    <div class="card">
      <div class="card-header"><div><div class="card-title">Status das UHs</div></div></div>
      <div class="card-body">
        <div id="segbar-12" style="margin-bottom:16px"></div>
        <div id="bullet-12"></div>
      </div>
    </div>
  </div>

  <div class="map-hbar-layout">
    <div class="card map-card">
      <div class="card-header"><div><div class="card-title">Mapa por subprefeitura</div></div></div>
      <div class="card-body"><div id="map-12" class="map-div"></div></div>
    </div>
    <div class="hbar-col">
      <div class="card">
        <div class="card-header"><div><div class="card-title">Distribuição por estágio</div><div class="card-sub">Volume de UHs</div></div></div>
        <div class="card-body"><div id="treemap-12" style="width:100%"></div></div>
      </div>
      <div class="card">
        <div class="card-header"><div><div class="card-title">Por estágio</div></div></div>
        <div class="card-body"><div class="chart-wrap" style="height:130px"><canvas id="chart-estagio-pol-12"></canvas></div></div>
      </div>
    </div>
  </div>

  <div class="grid-2" style="align-items:stretch">
    <div class="card" style="display:flex;flex-direction:column">
      <div class="card-header"><div><div class="card-title">UHs finalizadas por subprefeitura</div></div></div>
      <div class="card-body no-top" id="hbar-final-12" style="padding-top:10px;flex:1"></div>
    </div>
    <div class="card" style="display:flex;flex-direction:column">
      <div class="card-header"><div><div class="card-title">UHs em andamento por subprefeitura</div></div></div>
      <div class="card-body" style="flex:1"><div class="chart-wrap" style="height:220px"><canvas id="chart-and-12"></canvas></div></div>
    </div>
  </div>`;

  setTimeout(() => {
    renderWaffle('waffle-12', totalFinal, totalHIS, '#2563eb', '#bfdbfe');

    renderSegBar('segbar-12', [
      { label:'Finalizadas', val:totalFinal, color:'#2563eb' },
      { label:'Em andamento', val:totalAndamento, color:'#E8A020' },
      { label:'Saldo', val:totalSaldo, color:'#bfdbfe' },
    ]);

    const maxBullet = Math.max(totalFinal, totalAndamento, totalSaldo, 1);
    renderBulletList('bullet-12', [
      { label:'Finalizadas', value:totalFinal, max:totalHIS, color:'#2563eb' },
      { label:'Em andamento', value:totalAndamento, max:totalHIS, color:'#E8A020' },
      { label:'Saldo a executar', value:totalSaldo, max:totalHIS, color:'#93c5fd' },
    ]);

    const cs12 = d3.scaleSequential().domain([0,Math.max(...topEntries(subTotalMap).map(([,v])=>v),1)]).interpolator(d3.interpolateRgb('#bfdbfe','#1a3d7c'));
    renderMap('map-12', subTotalMap, cs12, {unit:'UHs (HIS)'});

    const BLUE_GRAD = ['#0c2461','#1565c0','#1e6fc5','#2196f3','#60a5fa','#bfdbfe'];
    renderTreemap('treemap-12', estagUHSorted.map(([k,v],i)=>({ label:k.replace(/^E\d+ - /,''), val:v, color:BLUE_GRAD[i%BLUE_GRAD.length] })), {height:140});

    makeBarChart('chart-estagio-pol-12', estagPolSorted.map(([k])=>k.replace(/^E\d+ - /,'')), estagPolSorted.map(([,v])=>v), {horizontal:true, colors:['#0c2461','#1565c0','#1e6fc5','#2196f3','#60a5fa','#bfdbfe']});

    renderHBar('hbar-final-12', subFinalSorted.map(([k,v])=>({label:k,val:v})), null, 'teal');
    makeBarChart('chart-and-12', subAndSorted.map(([k])=>k), subAndSorted.map(([,v])=>v), { horizontal:true, colors: TEAL.concat(TEAL) });
  }, 50);
}






function renderDash13(el) {
  const e00All = STATE.provUH.filter(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    return e.includes('E00') || e.includes('00 -');
  });
  const uhE00Total = e00All.reduce((s, r) => s + safeNum(r['N° HIS']), 0);
  const ccHist = STATE.provCC.filter(r => {
    const ano = typeof r['ANO DE EMISSÃO DA CARTA'] === 'number'
      ? Math.round(r['ANO DE EMISSÃO DA CARTA'])
      : safeNum(r['ANO DE EMISSÃO DA CARTA']);
    return ano >= 2021 && ano <= 2028;
  });
  const ccHistTotal = ccHist.reduce((s, r) => s + safeNum(r['N° HIS']), 0);

  
  const total2021_2026 = uhE00Total + ccHistTotal;
  const total2025_2026 = STATE.m8.reduce((s, r) => s + safeNum(r.Total), 0);
  const e03 = STATE.provUH.filter(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    return e.includes('E03') || e.includes('03 -');
  });
  const uhConstrucaoHIS = e03.reduce((s, r) => s + safeNum(r['N° HIS']), 0);
  const uhConstrucaoHMP = e03.reduce((s, r) => s + safeNum(r['N° HMP e HMC']), 0);
  const uhConstrucaoTotal = uhConstrucaoHIS + uhConstrucaoHMP;
  const anoEntregaMap = new Map();
  e00All.forEach(r => {
    const ano = safeNum(r['ANO DA ENTREGA']);
    if (ano >= 2021 && ano <= 2028) anoEntregaMap.set(ano, (anoEntregaMap.get(ano) || 0) + safeNum(r['N° HIS']));
  });
  STATE.provCC.forEach(r => {
    const ano = typeof r['ANO DE EMISSÃO DA CARTA'] === 'number'
      ? Math.round(r['ANO DE EMISSÃO DA CARTA'])
      : safeNum(r['ANO DE EMISSÃO DA CARTA']);
    if (ano >= 2021 && ano <= 2028) anoEntregaMap.set(ano, (anoEntregaMap.get(ano) || 0) + safeNum(r['N° HIS']));
  });
  const anoEntregaSorted = [...anoEntregaMap.entries()].sort((a, b) => a[0] - b[0]);
  const fam2021 = STATE.urbConsolidada.reduce((s, r) => s + safeNum(r['Famílias beneficiadas 2021'] || 0), 0);
  const fam2022 = STATE.urbConsolidada.reduce((s, r) => s + safeNum(r['Famílias beneficiadas 2022'] || 0), 0);
  const fam2023 = STATE.urbConsolidada.reduce((s, r) => s + safeNum(r['Famílias beneficiadas 2023'] || 0), 0);
  const fam2024 = STATE.urbConsolidada.reduce((s, r) => s + safeNum(r['Famílias beneficiadas 2024'] || 0), 0);
  const fam2025 = STATE.urbConsolidada.reduce((s, r) => s + safeNum(r['Famílias beneficiadas de jan/2025 até o momento'] || 0), 0);
  const fam2021_2024 = fam2021 + fam2022 + fam2023 + fam2024;
  const obrasAndamento = STATE.urbConsolidada.filter(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    return e.includes('E03') || e.includes('03 -');
  }).length;
  const obrasConcluidas2526 = STATE.urbConsolidada.filter(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    const ano = safeNum(r['ano da entrega']);
    return (e.includes('E01') || e.includes('E09') || e.includes('01 -') || e.includes('09 -'))
      && ano >= 2025 && ano <= 2026;
  }).length;
  const obrasConcluidas = STATE.urbConsolidada.filter(r => {
    const e = safeStr(r['ESTÁGIO ÚNICO'] || r['ESTÁGIO DINÂMICA'] || '');
    return e.includes('E01') || e.includes('E09') || e.includes('01 -') || e.includes('09 -');
  }).length;
  const inv2025 = STATE.urbConsolidada.reduce((s, r) => s + safeNum(r['Valor executado 2025 (PN)'] || 0), 0);
  const inv2026 = STATE.urbConsolidada.reduce((s, r) => s + safeNum(r['Valor executado 2026 (PN)'] || 0), 0);
  const invTotal = inv2025 + inv2026;

  
  const famAnos   = ['2021', '2022', '2023', '2024', '2025'];
  const famVals   = [fam2021, fam2022, fam2023, fam2024, fam2025];

  el.innerHTML = `
  ${sectionHeader('13', 'Balanço da Gestão', '2025–2028')}

  <div class="sub-header" style="margin-top:8px">
    <span class="sub-pill" style="background:#dbeafe;color:#1a3d7c;border:1px solid rgba(29,78,216,.2)">Provisão Habitacional</span>
  </div>

  <div class="kpi-row" style="margin-bottom:16px">
    <div class="kpi-card featured">
      <div class="kpi-label">UHs + CCs entregues/emitidas</div>
      <div class="kpi-value">${fmtNum(total2021_2026)}</div>
      <div class="kpi-sub">Total 2021–2026</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">UHs + CCs 2025/2026</div>
      <div class="kpi-value accent">${fmtNum(total2025_2026)}</div>
      <div class="kpi-sub">Entregas e emissões do mandato</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">UHs em construção</div>
      <div class="kpi-value blue">${fmtNum(uhConstrucaoTotal)}</div>
      <div class="kpi-sub">HIS ${fmtNum(uhConstrucaoHIS)} · HMP ${fmtNum(uhConstrucaoHMP)} </div>
    </div>
  </div>

  <div class="card" style="margin-bottom:16px">
    <div class="card-header"><div><div class="card-title">UHs entregues + CCs emitidas por ano</div><div class="card-sub">2021–2026 acumulado</div></div></div>
    <div class="card-body"><div class="chart-wrap" style="height:180px"><canvas id="chart-13-prov-ano"></canvas></div></div>
  </div>

  <div class="sub-header" style="margin-top:8px">
    <span class="sub-pill" style="background:#EBF3FD;color:#185FA5;border:1px solid rgba(24,95,165,.2)">Programa de Urbanização de Favelas</span>
  </div>

  <div class="kpi-row" style="margin-bottom:16px">
    <div class="kpi-card featured">
      <div class="kpi-label">Famílias beneficiadas 2021–2024</div>
      <div class="kpi-value">${fmtNum(fam2021_2024)}</div>
      <div class="kpi-sub">Acumulado até 2024</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Famílias beneficiadas 2025</div>
      <div class="kpi-value accent">${fmtNum(fam2025)}</div>
      <div class="kpi-sub">Jan/2025 até o momento</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Famílias beneficiadas 2026</div>
      <div class="kpi-value">0</div>
      <div class="kpi-sub">Sem registros no período</div>
    </div>
  </div>

  <div class="kpi-row" style="margin-bottom:16px">
    <div class="kpi-card">
      <div class="kpi-label">Obras em andamento</div>
      <div class="kpi-value blue">${obrasAndamento}</div>
      <div class="kpi-sub">Em andamento</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Obras concluídas 2025/2026</div>
      <div class="kpi-value accent">${obrasConcluidas2526}</div>
      <div class="kpi-sub">obras entregues em 25/26</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Total obras concluídas</div>
      <div class="kpi-value">${obrasConcluidas}</div>
      <div class="kpi-sub">todos os períodos</div>
    </div>
    ${invTotal > 0 ? `
    <div class="kpi-card">
      <div class="kpi-label">Investimento URB 2025/2026</div>
      <div class="kpi-value amber">R$ ${(invTotal/1e6).toFixed(0)}M</div>
      <div class="kpi-sub">2025: R$${(inv2025/1e6).toFixed(0)}M · 2026: R$${(inv2026/1e6).toFixed(0)}M</div>
    </div>` : ''}
  </div>

  <div class="card" style="margin-bottom:16px">
    <div class="card-header"><div><div class="card-title">Famílias beneficiadas por ano</div><div class="card-sub">Urbanização de favelas</div></div></div>
    <div class="card-body"><div class="chart-wrap" style="height:180px"><canvas id="chart-13-urb-fam"></canvas></div></div>
  </div>`;

  setTimeout(() => {
    if (anoEntregaSorted.length) {
      makeBarChart(
        'chart-13-prov-ano',
        anoEntregaSorted.map(([k]) => String(k)),
        anoEntregaSorted.map(([, v]) => v),
        { colors: ['#2563eb'] }
      );
    }
    if (famVals.some(v => v > 0)) {
      makeBarChart(
        'chart-13-urb-fam',
        famAnos,
        famVals,
        { colors: ['#1d4ed8'] }
      );
    }
  }, 50);
}



showDash('1');


(function connectSSE() {
  const es = new EventSource('/prog/events');

  es.addEventListener('nova_planilha', e => {
    const data = JSON.parse(e.data);
    console.log('Nova planilha disponível:', data.ts);
    setUploadStatus('ok', '↻ ' + data.msg);
    loadPlanilhaFromServer();
  });

  es.addEventListener('ping', () => {});

  es.onerror = () => {
    es.close();
    fetch('/prog/status', { credentials: 'same-origin' })
      .then(r => {
        if (r.status === 401 || r.redirected) {
          window.location.href = '/login';
        } else {
          setTimeout(connectSSE, 3000);
        }
      })
      .catch(() => setTimeout(connectSSE, 3000));
  };
})();


(function checkOnLoad() {
  loadPlanilhaFromServer();
})();


/* ===================== DRILL-DOWN: quais empreendimentos compõem o número ===================== */
function buildCoords(wb){
  const m={};
  sheetToObjects(wb,'BANCO_MAE').forEach(r=>{
    const id=safeStr(r['ID ÚNICO']); const la=parseFloat(String(r['COORD. Y']).replace(',','.')), lo=parseFloat(String(r['COORD. X']).replace(',','.'));
    if(id && isFinite(la) && isFinite(lo)) m[id]=[la,lo];
  });
  return m;
}
function coordOf(r){
  const c=safeStr(r['COORDENADAS']);
  if(c.includes(';')){const [a,b]=c.split(';').map(x=>parseFloat(x.replace(',','.'))); if(isFinite(a)&&isFinite(b)) return [a,b];}
  const id=safeStr(r['ID ÚNICO']);
  return (STATE.coords&&STATE.coords[id])||null;
}
const _E=r=>safeStr(r['ESTÁGIO ÚNICO']||r['ESTÁGIO DINÂMICA']||r['ESTÁGIO DE DESENVOLVIMENTO DA OBRA']||'');
const _isE=(r,...p)=>p.includes(_E(r).slice(0,3));
const _entreg=r=>{const e=_E(r);return (e.includes('E00')||e.includes('00 -'))&&safeNum(r['ANO DA ENTREGA'])>=2025;};
const _ccEmit=r=>safeNum(String(r['ANO DE EMISSÃO DA CARTA']).slice(0,4))>=2025;
const _his=r=>safeNum(r['N° HIS']);
const _col=c=>r=>safeNum(safeField(r,c)??0);
const _MES={jan:1,fev:2,feb:2,mar:3,abr:4,apr:4,mai:5,may:5,jun:6,jul:7,ago:8,aug:8,set:9,sep:9,out:10,oct:10,nov:11,dez:12,dec:12};
const _mp=r=>{const v=r['MÊS/ANO PREVISTO PARA CONCLUSÃO DA OBRA'];if(v instanceof Date)return[v.getFullYear(),v.getMonth()+1];const m=String(v||'').trim();let a=m.match(/^(\d{1,2})\/(\d{4})$/);if(a)return[+a[2],+a[1]];a=m.match(/^(\d{4})-(\d{2})/);if(a)return[+a[1],+a[2]];a=m.match(/^([A-Za-zçÇ]{3})[a-z]*[-\/ ](\d{2,4})$/);if(a&&_MES[a[1].toLowerCase()]){const y=+a[2];return[y<100?2000+y:y,_MES[a[1].toLowerCase()]];}return[0,0];};
const _meta=r=>safeStr(r['CONJUNTO A SER CONTABILIZADO PARA CONTAR META (dinâmica)']||'').toUpperCase().includes('SIM');
const _uniq=rows=>{const s=new Map();rows.forEach(r=>{const n=safeStr(r['NOME ÁREA (NOME DO CONJUNTO HABITACIONAL)']);if(n&&!s.has(n))s.set(n,r);});return[...s.values()];};
const _SRC=()=>({provUH:STATE.provUH,provCC:STATE.provCC,urb:STATE.urbConsolidada,mel:STATE.melhorias,ref:STATE.reformas});
// Cada mapa -> de onde vêm as linhas, o filtro e a métrica (espelha a regra usada pelo painel)
const DRILL_SPECS={
  'map-wrap-1':  {t:'UHs entregues + CCs emitidas',parts:[{s:'provUH',f:_entreg,v:_his,k:'UH'},{s:'provCC',f:_ccEmit,v:_his,k:'CC'}]},
  'map-wrap-1-1':{t:'UHs entregues',parts:[{s:'provUH',f:_entreg,v:_his}]},
  'map-wrap-1-2':{t:'Cartas de crédito emitidas',parts:[{s:'provCC',f:_ccEmit,v:_his}]},
  'map-fech':    {t:'UHs entregues · demanda fechada',parts:[{s:'provUH',f:_entreg,v:_col('Nº UHS DEMANDA FECHADA')}]},
  'map-abert':   {t:'UHs entregues + CCs · demanda aberta',parts:[{s:'provUH',f:_entreg,v:_col('Nº UHS DEMANDA ABERTA'),k:'UH'},{s:'provCC',f:_ccEmit,v:_col('Nº UHS DEMANDA ABERTA'),k:'CC'}]},
  'map-ent':     {t:'UHs entregues · demanda entidades',parts:[{s:'provUH',f:_entreg,v:_col('Nº UHS DEMANDA ENTIDADES')}]},
  'map-gov':     {t:'UHs entregues + CCs · gov. do estado',parts:[{s:'provUH',f:_entreg,v:_col('Nº UHS DEMANDA DO GOV. DO ESTADO'),k:'UH'},{s:'provCC',f:_ccEmit,v:_col('Nº UHS DEMANDA DO GOV. DO ESTADO'),k:'CC'}]},
  'map-2':       {t:'Obras contratadas',parts:[{s:'provUH',f:r=>_isE(r,'E01','E02','E03','E04'),v:r=>_his(r)+safeNum(r['N° HMP e HMC'])}]},
  'map-3':       {t:'Obras em andamento e concluídas',parts:[{s:'provUH',f:r=>_isE(r,'E01','E03'),v:_his}]},
  'map-3-1a-ent':{t:'Em andamento · entidades',parts:[{s:'provUH',f:r=>_isE(r,'E03'),v:_col('Nº UHS DEMANDA ENTIDADES')}]},
  'map-3-1a-gov':{t:'Em andamento · gov. do estado',parts:[{s:'provUH',f:r=>_isE(r,'E03'),v:_col('Nº UHS DEMANDA DO GOV. DO ESTADO')}]},
  'map-3-1b-fech':{t:'Em andamento · demanda fechada',parts:[{s:'provUH',f:r=>_isE(r,'E01','E03'),v:_col('Nº UHS DEMANDA FECHADA')}]},
  'map-3-1b-abert':{t:'Em andamento · demanda aberta',parts:[{s:'provUH',f:r=>_isE(r,'E01','E03'),v:_col('Nº UHS DEMANDA ABERTA')}]},
  'map-4':       {t:'Obras a iniciar',parts:[{s:'provUH',f:r=>{const e=_E(r);return e.includes('E04')||e.includes('E05')||e.includes('NÃO INICIADA');},v:_his}]},
  'map-5-fam':   {t:'Conclusões até out/2026 · demanda fechada',parts:[{s:'provUH',f:r=>{if(!_isE(r,'E01','E03'))return false;const[a,m]=_mp(r);return a===2026&&m>=1&&m<=10;},v:_col('Nº UHS DEMANDA FECHADA')}]},
  'map-5-uh':    {t:'Conclusões até out/2026 · UHs HIS',parts:[{s:'provUH',f:r=>{if(!_isE(r,'E01','E03'))return false;const[a,m]=_mp(r);return a===2026&&m>=1&&m<=10;},v:_his}]},
  'map-7':       {t:'Setores de urbanização entregues',unitLbl:'setor',parts:[{s:'urb',f:r=>_isE(r,'E01','E02','E03','E04')&&safeNum(r['Área de intervenção concluída  (m2)'])>0,v:()=>1}]},
  'map-8':       {t:'Setores de urbanização contratados',unitLbl:'setor',parts:[{s:'urb',f:r=>_isE(r,'E01','E02','E03','E04'),v:()=>1}]},
  'map-9':       {t:'Reformas de conjuntos',unitLbl:'conjunto',parts:[{s:'ref',f:_meta,v:()=>1,uniq:1}]},
  'map-10':      {t:'Reformas concluídas',unitLbl:'conjunto',parts:[{s:'ref',f:r=>{const e=_E(r);return (e.includes('E01')||e.includes('CONCLUÍDA'))&&_meta(r);},v:()=>1,uniq:1}]},
  'map-11':      {t:'Reformas contratadas',unitLbl:'conjunto',parts:[{s:'ref',f:r=>{const e=_E(r);return (e.includes('E03')||e.includes('ANDAMENTO'))&&_meta(r);},v:()=>1,uniq:1}]},
  'map-12':      {t:'Pode Entrar Melhorias',parts:[{s:'mel',f:()=>true,v:_his}]},
};
const _esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function drillItems(spec,subKey){
  const S=_SRC(),out=[];
  spec.parts.forEach(p=>{
    let rows=(S[p.s]||[]).filter(r=>resolveSubName(r['SUBPREFEITURA'])===subKey && p.f(r));
    if(p.uniq) rows=_uniq(rows);
    rows.forEach(r=>{
      const v=p.v(r); if(!v&&p.v!==_his&&!spec.unitLbl) return;
      const nome=safeStr(r['NOME']||r['NOME ÁREA (NOME DO CONJUNTO HABITACIONAL)']||r['NOME ÁREA']||r['NOME INTERVENÇÃO']||r['ID ENTREGA']||r['ID ÚNICO']);
      out.push({nome,tipo:p.k||'',cod:_E(r).slice(0,3),agr:safeStr(r['AGRUPAMENTO']||r['MODALIDADE']),est:_E(r).replace(/^E\d+\s*-\s*/,''),
        data:safeStr(r['MÊS/ANO DE ENTREGA']||r['MÊS/ANO DE EMISSÃO']||r['MÊS/ANO PREVISTO PARA CONCLUSÃO DA OBRA']||r['MÊS/ ANO DE CONCLUSÃO DA OBRA\u00a0']||r['MÊS/ANO PREVISTO PARA CONCLUSÃO DA OBRA']),
        end:safeStr(r['ENDEREÇO']),id:safeStr(r['ID ENTREGA']||r['ID ÚNICO']),v,c:coordOf(r)});
    });
  });
  return out.sort((a,b)=>b.v-a.v);
}
var _dPinned=false,_dEntered=false,_dTimer=null;
function closeDrill(force){
  if(_dPinned&&!force)return;
  clearTimeout(_dTimer);_dEntered=false;
  const dr=document.getElementById('drill'); if(!dr)return;
  dr.classList.remove('open');
  document.querySelectorAll('.sp-region.sel').forEach(e=>e.classList.remove('sel'));
}
function toggleDrillPin(){_dPinned=!_dPinned;document.getElementById('drill-pin').classList.toggle('on',_dPinned);document.getElementById('drill-pin').textContent=_dPinned?'Fixado':'Fixar';}
(function(){
  const d=document.getElementById('drill');
  d.addEventListener('mouseenter',()=>{_dEntered=true;clearTimeout(_dTimer);});
  d.addEventListener('mouseleave',()=>{if(!_dEntered||_dPinned)return;clearTimeout(_dTimer);_dTimer=setTimeout(()=>closeDrill(),500);});
  document.addEventListener('click',e=>{
    if(!d.classList.contains('open')||_dPinned)return;
    if(d.contains(e.target)||(e.target.closest&&e.target.closest('.sp-region')))return;
    closeDrill();
  });
})();
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeDrill();});
function openDrill(mapId,nome,mapVal,unit,feat){
  const spec=DRILL_SPECS[mapId]||{t:'Empreendimentos',parts:[{s:'provUH',f:()=>true,v:_his}]};
  const key=resolveSubName(nome), items=drillItems(spec,key), tot=items.reduce((s,i)=>s+i.v,0);
  const ul=spec.unitLbl||unit||'UHs', withC=items.filter(i=>i.c).length;
  document.getElementById('drill-t').textContent=nome;
  document.getElementById('drill-s').textContent=spec.t;
  const diff=Math.round(tot)!==Math.round(mapVal);
  document.getElementById('drill-k').innerHTML=`<span><b>${fmtNum(mapVal)}</b> ${_esc(ul)} no mapa</span><span>· <b>${items.length}</b> empreendimento(s)</span>`
    +(diff?`<span class="warn" title="A regra de contagem do painel é diferente da lista">lista soma ${fmtNum(tot)}</span>`:'')
    +`<button onclick="drillCSV()">Baixar CSV</button>`;
  const showTipo=items.some(i=>i.tipo);
  document.getElementById('drill-l').innerHTML=items.length?`<table><thead><tr><th class="so" data-k="nome">Empreendimento</th><th class="so" data-k="est">Estágio</th><th class="so" data-k="data">Data</th><th class="so" data-k="v" style="text-align:right">${_esc(ul)}</th></tr></thead><tbody>`
    +items.map((i,ix)=>`<tr class="it" data-i="${ix}"><td class="n">${_esc(i.nome)}${showTipo?` <small>${i.tipo==='CC'?'Carta de crédito':'Unidade habitacional'}</small>`:''}<small>${_esc(i.agr)}${i.end?' · '+_esc(i.end):''}</small>${i.c?'':'<span class="nopt">sem coordenadas'+(i.end?' · <a href="https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(i.end+', São Paulo')+'" target="_blank" rel="noopener">buscar endereço</a>':'')+'</span>'}</td><td>${_esc(i.est)}</td><td>${_esc(i.data)}</td><td class="v">${fmtNum(i.v)}</td></tr>`).join('')+'</tbody></table>'
    :'<div style="padding:24px;color:#64748b;font-size:13px">Nenhum empreendimento desta subprefeitura entra neste recorte.</div>';
  window._drillItems=items;window._drillName=nome;
  _dEntered=false;clearTimeout(_dTimer);
  const q=document.getElementById('drill-q');if(q)q.value='';
  document.getElementById('drill').classList.add('open');
  drawDrillMap(items,feat);
  bindDrillSort(items);
  document.querySelectorAll('#drill-l tr.it').forEach(tr=>{
    tr.onclick=()=>{const i=items[+tr.dataset.i];if(i.c&&_dm){_dm.flyTo(i.c,17,{duration:.6});i._m&&i._m.openPopup();}};
    tr.onmouseenter=()=>{const i=items[+tr.dataset.i];i._m&&i._m.setStyle({weight:3,color:'#f59e0b'});};
    tr.onmouseleave=()=>{const i=items[+tr.dataset.i];i._m&&i._m.setStyle({weight:1,color:'#fff'});};
  });
}
var _dm=null,_dData=null,_dBase=null,_dRef=null,_dBi=2,_dColorBy='tipo',_dStageCol={},_dSort={k:'v',d:-1},_dErr=0,_dOk=0,_dLabels=false,_dWide=false;
var DSAT='https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
var DREF='https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}';
var DBASES=[
  {n:'Ruas',u:'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',o:{maxZoom:19,attribution:'© OpenStreetMap'}},
  {n:'Satélite',u:DSAT,o:{maxZoom:18,attribution:'Esri'}},
  {n:'Híbrido',u:DSAT,o:{maxZoom:18,attribution:'Esri'},ref:DREF},
  {n:'Só contorno',u:null}
];
function drillMsg(t){const m=document.getElementById('drill-msg');m.textContent=t||'';m.style.display=t?'block':'none';}
function setDrillBase(i,auto){
  if(!_dm)return;
  if(_dBase){_dm.removeLayer(_dBase);_dBase=null;}
  if(_dRef){_dm.removeLayer(_dRef);_dRef=null;}
  _dBi=i;_dErr=0;_dOk=0;drillMsg('');
  const b=DBASES[i];
  document.getElementById('drill-map').style.background=b.u?'#e8eef8':'#f4f7fc';
  if(b.u){
    _dBase=L.tileLayer(b.u,b.o).addTo(_dm);
    if(b.ref)_dRef=L.tileLayer(b.ref,{maxZoom:18}).addTo(_dm);
    _dBase.on('tileload',()=>{_dOk++;});
    _dBase.on('tileerror',()=>{
      _dErr++;
      if(_dErr>=3&&_dOk===0&&_dBi===i){
        drillMsg('Fundo "'+b.n+'" não carregou (rede bloqueada?). Tentando outro…');
        setDrillBase(i<1?i+1:DBASES.length-1,true);
      }
    });
  } else if(auto){drillMsg('Nenhum fundo de mapa carregou. Mostrando só o contorno e os pontos.');}
  document.querySelectorAll('#drill-bm button').forEach((x,k)=>x.classList.toggle('on',k===i));
}
var _DPAL=['#16a34a','#2563eb','#f59e0b','#9333ea','#e11d48','#0891b2','#64748b'];
function _ym(t){const m=String(t||'').trim();let a=m.match(/^(\d{1,2})\/(\d{4})$/);if(a)return +a[2]*100+ +a[1];a=m.match(/^([A-Za-zç]{3})[a-z]*[-\/ ](\d{2,4})$/);if(a&&_MES[a[1].toLowerCase()]){const y=+a[2];return(y<100?2000+y:y)*100+_MES[a[1].toLowerCase()];}a=m.match(/^(\d{4})-(\d{2})/);return a?+a[1]*100+ +a[2]:0;}
function _dcolor(i){return _dColorBy==='estagio'?(_dStageCol[i.est]||'#64748b'):(i.tipo==='CC'?'#e05a3a':'#2563eb');}
function drillLegend(){
  const lg=document.getElementById('drill-lg');if(!lg)return;
  if(_dColorBy!=='estagio'){lg.style.display='none';return;}
  const its=window._drillItems||[],cnt={};its.forEach(i=>{cnt[i.est]=(cnt[i.est]||0)+1;});
  lg.innerHTML=Object.keys(_dStageCol).map(k=>'<div><i style="background:'+_dStageCol[k]+'"></i>'+_esc(k||'—')+' <b>'+(cnt[k]||0)+'</b></div>').join('');
  lg.style.display=Object.keys(_dStageCol).length?'block':'none';
}
function recolorDrill(){(window._drillItems||[]).forEach(i=>{if(i._m)i._m.setStyle({fillColor:_dcolor(i)});});drillLegend();}
function bindDrillSort(items){
  document.querySelectorAll('#drill-l th.so').forEach(th=>{
    th.classList.toggle('on',th.dataset.k===_dSort.k);th.dataset.a=_dSort.d>0?' ▲':' ▼';
    th.onclick=()=>{
      const k=th.dataset.k;_dSort=_dSort.k===k?{k:k,d:-_dSort.d}:{k:k,d:(k==='v'?-1:1)};
      const key=i=>k==='data'?_ym(i.data):(k==='v'?i.v:String(i[k]||'').toLowerCase());
      const ord=items.map((it,ix)=>ix).sort((a,b)=>{const x=key(items[a]),y=key(items[b]);return(x<y?-1:x>y?1:0)*_dSort.d;});
      const tb=document.querySelector('#drill-l tbody');
      ord.forEach(ix=>{const tr=tb.querySelector('tr[data-i="'+ix+'"]');if(tr)tb.appendChild(tr);});
      document.querySelectorAll('#drill-l th.so').forEach(h=>{h.classList.toggle('on',h===th);h.dataset.a=_dSort.d>0?' ▲':' ▼';});
    };
  });
}
function drillFit(){
  if(!_dm)return;
  _dm.invalidateSize();
  const b=_dData.getBounds();
  if(b.isValid())_dm.fitBounds(b.pad(.1),{animate:false});else _dm.setView([-23.55,-46.63],10);
}
function applyDrillLabels(){
  (window._drillItems||[]).forEach(i=>{
    if(!i._m)return;
    i._m.unbindTooltip();
    i._m.bindTooltip(_esc(i.nome)+' · '+fmtNum(i.v),{permanent:_dLabels,direction:'right',offset:[8,0],className:'dtip',sticky:!_dLabels});
  });
}
function drillFilter(q){
  q=(q||'').toLowerCase().trim();
  (window._drillItems||[]).forEach((i,ix)=>{
    const ok=!q||(i.nome+' '+i.agr+' '+i.end+' '+i.est).toLowerCase().includes(q);
    const tr=document.querySelector('#drill-l tr[data-i="'+ix+'"]');if(tr)tr.style.display=ok?'':'none';
    if(i._m&&_dData){if(ok)_dData.addLayer(i._m);else _dData.removeLayer(i._m);}
  });
  drillFit();
}
function ensureDrillMap(){
  if(_dm)return true;
  if(typeof L==='undefined')return false;
  _dm=L.map('drill-map',{zoomControl:true});
  L.control.scale({imperial:false,position:'bottomleft'}).addTo(_dm);
  _dData=L.featureGroup().addTo(_dm);
  document.getElementById('drill-bm').innerHTML=DBASES.map((b,k)=>'<button type="button" data-k="'+k+'">'+b.n+'</button>').join('');
  document.querySelectorAll('#drill-bm button').forEach(x=>x.onclick=()=>setDrillBase(+x.dataset.k,false));
  document.getElementById('drill-ct').innerHTML='<button type="button" id="dc-wide">Expandir</button><button type="button" id="dc-lbl">Rótulos</button><button type="button" id="dc-fit">Enquadrar</button><button type="button" id="dc-col">Cor: tipo</button>';
  document.getElementById('dc-wide').onclick=function(){
    _dWide=!_dWide;document.getElementById('drill').classList.toggle('wide',_dWide);
    this.textContent=_dWide?'Recolher':'Expandir';this.classList.toggle('on',_dWide);
    [60,250,500].forEach(t=>setTimeout(drillFit,t));
  };
  document.getElementById('dc-lbl').onclick=function(){_dLabels=!_dLabels;this.classList.toggle('on',_dLabels);applyDrillLabels();};
  document.getElementById('dc-fit').onclick=drillFit;
  document.getElementById('dc-col').onclick=function(){_dColorBy=_dColorBy==='tipo'?'estagio':'tipo';this.textContent=_dColorBy==='tipo'?'Cor: tipo':'Cor: estágio';this.classList.toggle('on',_dColorBy==='estagio');recolorDrill();};
  setDrillBase(_dBi,false);
  return true;
}
function drawDrillMap(items,feat){
  if(!ensureDrillMap()){document.getElementById('drill-map').innerHTML='<div class="nopin">Biblioteca de mapa (Leaflet) não carregou. A lista continua funcionando.</div>';return;}
  _dData.clearLayers();
  try{if(feat)L.geoJSON(feat,{style:{color:'#38bdf8',weight:2.5,fillColor:'#2563eb',fillOpacity:.05,dashArray:'5'},interactive:false}).addTo(_dData);}catch(e){}
  const mx=Math.max(...items.map(i=>i.v),1);
  _dStageCol={};[...new Map(items.slice().sort((a,b)=>String(a.cod).localeCompare(String(b.cod))).map(i=>[i.est,i])).keys()].forEach((k,n)=>{_dStageCol[k]=_DPAL[n%_DPAL.length];});
  items.forEach(i=>{
    i._m=null;
    if(!i.c)return;
    const ll=i.c[0]+','+i.c[1];
    const m=L.circleMarker(i.c,{radius:6+14*Math.sqrt(i.v/mx),color:'#fff',weight:1.5,fillColor:_dcolor(i),fillOpacity:.85}).addTo(_dData);
    m.bindPopup('<b>'+_esc(i.nome)+'</b><br>'+fmtNum(i.v)+' · '+_esc(i.est)+(i.data?' · '+_esc(i.data):'')+'<br><small>'+_esc(i.end)+'</small>'
      +'<div class="pa"><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query='+ll+'">Google Maps</a>'
      +'<a target="_blank" rel="noopener" href="https://www.google.com/maps/@?api=1&map_action=pano&viewpoint='+ll+'">Street View</a>'
      +'<a target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination='+ll+'">Como chegar</a></div>');
    m.on('click',()=>{const tr=document.querySelector('#drill-l tr[data-i="'+items.indexOf(i)+'"]');if(tr){document.querySelectorAll('#drill-l tr.hl').forEach(x=>x.classList.remove('hl'));tr.classList.add('hl');tr.scrollIntoView({block:'center',behavior:'smooth'});}});
    const rowOf=()=>document.querySelector('#drill-l tr[data-i="'+items.indexOf(i)+'"]');
    m.on('mouseover',()=>{const r=rowOf();if(r)r.classList.add('hv');m.setStyle({weight:3,color:'#f59e0b'});});
    m.on('mouseout',()=>{const r=rowOf();if(r)r.classList.remove('hv');m.setStyle({weight:1.5,color:'#fff'});});
    i._m=m;
  });
  window._drillItems=items;
  drillLegend();
  applyDrillLabels();
  drillFit();setTimeout(drillFit,120);setTimeout(drillFit,320);
}
function drillCSV(){
  const it=window._drillItems||[];
  const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  const csv='\ufeff'+['Empreendimento;Tipo;Agrupamento;Estágio;Data;Endereço;Valor;Latitude;Longitude;ID'].concat(it.map(i=>[i.nome,i.tipo,i.agr,i.est,i.data,i.end,i.v,i.c?i.c[0]:'',i.c?i.c[1]:'',i.id].map(q).join(';'))).join('\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));a.download='empreendimentos_'+(window._drillName||'').replace(/\s+/g,'_')+'.csv';a.click();
}


/* ===== Data da última atualização da planilha (e não a data de hoje) ===== */
function _fmtDT(d,short){
  return d.toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',year:short?'2-digit':'numeric',hour:'2-digit',minute:'2-digit'}).replace(',','');
}
function setDataRef(wb){
  let d=null,fonte='';
  try{const m=wb&&wb.Props&&wb.Props.ModifiedDate;if(m){const x=new Date(m);if(!isNaN(x)){d=x;fonte='planilha';}}}catch(e){}
  if(!d&&window._srvLastMod){const x=new Date(window._srvLastMod);if(!isNaN(x)){d=x;fonte='servidor';}}
  const badge=document.getElementById('ref-text'),tm=document.getElementById('sb-time');
  const carregada=new Date().toLocaleTimeString('pt-BR',{timeZone:'America/Sao_Paulo',hour:'2-digit',minute:'2-digit'});
  if(d){
    STATE.lastUpdate=d;STATE.lastUpdateLabel='Dados de '+_fmtDT(d,true);
    if(badge){badge.textContent='Atualizado em '+_fmtDT(d,false);
      badge.title=(fonte==='planilha'?'Última vez que a planilha foi salva':'Última modificação do arquivo no servidor')+' · carregada neste navegador às '+carregada;}
  } else {
    STATE.lastUpdate=null;STATE.lastUpdateLabel='Data da planilha indisponível';
    if(badge){badge.textContent='Data de atualização indisponível';badge.title='O arquivo não informa quando foi salvo';}
  }
  if(tm){tm.textContent=STATE.lastUpdateLabel;tm.title=badge?badge.title:'';}
}
/* ===================== SIDEBAR 3 ===================== */
function updateSidebarStats(){}
function sbLS(k,v){try{if(v===undefined)return JSON.parse(localStorage.getItem(k));localStorage.setItem(k,JSON.stringify(v));}catch(e){return null;}}
var SB_ICO={
  search:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="7" cy="7" r="4.6"/><path d="M10.5 10.5L14 14"/></svg>',
  chev:'<svg class="sb-chev" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4.5l3 3 3-3"/></svg>',
  star:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M8 1.8l1.9 4 4.3.5-3.2 3 .9 4.3L8 11.3 4.1 13.6 5 9.3 1.8 6.3l4.3-.5z"/></svg>',
  panel:'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9.5 3.5L5 8l4.5 4.5M13 3.5L8.5 8 13 12.5"/></svg>'
};
function sbMini(on,noResize){
  document.body.classList.toggle('sb-mini',!!on);sbLS('prog_sb_mini',!!on);
  const b=document.getElementById('sb-mini');if(b)b.title=on?'Expandir menu (Ctrl+B)':'Recolher menu (Ctrl+B)';
  if(!noResize)setTimeout(()=>window.dispatchEvent(new Event('resize')),300);
}
function sbOpenGroup(g,only){
  if(!g)return;g.classList.remove('collapsed');
  if(only)document.querySelectorAll('#sidebar .sidebar-nav .nav-group:not(.fav)').forEach(o=>{if(o!==g)o.classList.add('collapsed');});
}
function sbSync(id){
  const it=document.querySelector('#sidebar .nav-group:not(.fav) .nav-item[data-dash="'+id+'"]');if(!it)return;
  const g=it.closest('.nav-group');
  if(!g.closest('.sb-foot')&&g.classList.contains('collapsed'))sbOpenGroup(g,true);
  if(it.scrollIntoView)it.scrollIntoView({block:'nearest',behavior:'smooth'});
}
function initSidebar(){
  const sb=document.getElementById('sidebar'),nav=sb&&sb.querySelector('.sidebar-nav');
  if(!sb||!nav||sb.dataset.v3)return;sb.dataset.v3='1';
  const norm=t=>String(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  // rodapé: Balanço + data dos dados + recolher
  const foot=document.createElement('div');foot.className='sb-foot';
  const bal=nav.querySelector('.nav-item[data-dash="13"]'),bg=bal&&bal.closest('.nav-group');
  if(bg){bg.dataset.name=bg.querySelector('.nav-group-label').textContent.trim();foot.appendChild(bg);}
  foot.insertAdjacentHTML('beforeend','<div class="sb-meta"><span id="sb-time">'+_esc(STATE.lastUpdateLabel||'Aguardando dados…')+'</span><button id="sb-mini" type="button">'+SB_ICO.panel+'</button></div>');
  sb.appendChild(foot);
  // itens
  sb.querySelectorAll('.nav-item').forEach(it=>{
    const num=it.querySelector('.nav-num'),code=num?num.textContent.trim():it.dataset.dash,txt=it.textContent.replace(num?num.textContent:'','').trim();
    it.dataset.title=txt;it.removeAttribute('title');
    it.innerHTML='<span class="sb-code">'+_esc(code)+'</span><span class="sb-t">'+_esc(txt)+'</span><span class="sb-star">'+SB_ICO.star+'</span>';
  });
  // grupos em acordeão
  const groups=[...nav.querySelectorAll('.nav-group')];
  groups.forEach(g=>{
    const lb=g.querySelector('.nav-group-label');g.dataset.name=lb.textContent.trim();
    const items=[...g.querySelectorAll('.nav-item')];
    const body=document.createElement('div');body.className='sb-body';const inner=document.createElement('div');inner.className='sb-inner';
    items.forEach(i=>inner.appendChild(i));body.appendChild(inner);g.appendChild(body);
    lb.innerHTML='<span class="sb-lt">'+_esc(g.dataset.name)+'</span>'+SB_ICO.chev;
    lb.onclick=()=>{if(g.closest('.sb-foot'))return;if(g.classList.contains('collapsed'))sbOpenGroup(g,true);else g.classList.add('collapsed');sbLS('prog_sb3_open',g.dataset.name);};
  });
  const cur=nav.querySelector('.nav-item.active'),last=sbLS('prog_sb3_open');
  groups.forEach(g=>{if(g.closest('.sb-foot'))return;const keep=cur?g.contains(cur):(last?g.dataset.name===last:g===groups[0]);g.classList.toggle('collapsed',!keep);});
  // destaque que desliza
  const glide=document.createElement('div');glide.className='sb-glide';nav.insertBefore(glide,nav.firstChild);
  const moveGlide=it=>{if(!it||document.body.classList.contains('sb-mini')&&false){return;}glide.style.opacity=1;glide.style.height=it.offsetHeight+'px';glide.style.transform='translateY('+(it.getBoundingClientRect().top-nav.getBoundingClientRect().top+nav.scrollTop)+'px)';};
  nav.addEventListener('mouseover',e=>{const it=e.target.closest('.nav-item');if(it&&nav.contains(it))moveGlide(it);});
  nav.addEventListener('mouseleave',()=>{glide.style.opacity=0;});
  nav.addEventListener('scroll',()=>{glide.style.opacity=0;});
  // cartão com o título completo
  const peek=document.createElement('div');peek.id='sb-peek';document.body.appendChild(peek);let pt=null;
  const hidePeek=()=>{clearTimeout(pt);peek.classList.remove('on');};
  sb.addEventListener('mouseover',e=>{
    const it=e.target.closest('.nav-item');if(!it||!sb.contains(it))return;
    clearTimeout(pt);
    pt=setTimeout(()=>{
      const t=(typeof DASH_TITLES!=='undefined'&&DASH_TITLES[it.dataset.dash])||it.dataset.title;
      const g=it.closest('.nav-group'),gn=g&&!g.classList.contains('fav')?g.dataset.name:'Favoritos';
      peek.innerHTML='<small>'+_esc(it.querySelector('.sb-code').textContent+' · '+gn)+'</small><b>'+_esc(t)+'</b>';
      const r=it.getBoundingClientRect(),sr=sb.getBoundingClientRect();
      peek.style.left=(sr.right+10)+'px';
      peek.style.top=Math.max(8,Math.min(innerHeight-peek.offsetHeight-8,r.top+r.height/2-peek.offsetHeight/2))+'px';
      peek.classList.add('on');
    },document.body.classList.contains('sb-mini')?120:420);
  });
  sb.addEventListener('mouseleave',hidePeek);
  sb.addEventListener('click',hidePeek,true);
  // busca
  const box=document.createElement('div');box.className='sb-search';
  box.innerHTML=SB_ICO.search+'<input id="sb-q" type="search" autocomplete="off" placeholder="Buscar painel"><kbd>/</kbd>';
  sb.insertBefore(box,nav);
  const empty=document.createElement('div');empty.className='sb-empty';empty.textContent='Nenhum painel encontrado.';nav.appendChild(empty);
  const q=box.querySelector('input');let vis=[],kb=-1;
  const mark=i=>{nav.querySelectorAll('.nav-item.kbd').forEach(x=>x.classList.remove('kbd'));kb=i;if(vis[i]){vis[i].classList.add('kbd');if(vis[i].scrollIntoView)vis[i].scrollIntoView({block:'nearest'});}};
  const filter=()=>{
    const t=norm(q.value).trim();nav.classList.toggle('searching',!!t);vis=[];
    sb.querySelectorAll('.nav-group:not(.fav) .nav-item').forEach(it=>{
      const ok=!t||norm(it.dataset.title+' '+it.dataset.dash+' '+((typeof DASH_TITLES!=='undefined'&&DASH_TITLES[it.dataset.dash])||'')+' '+it.closest('.nav-group').dataset.name).includes(t);
      it.style.display=ok?'':'none';if(ok)vis.push(it);
    });
    groups.forEach(g=>{if(g.closest('.sb-foot'))return;g.style.display=[...g.querySelectorAll('.nav-item')].some(i=>i.style.display!=='none')?'':'none';});
    empty.style.display=vis.length?'none':'block';mark(t&&vis.length?0:-1);
  };
  q.addEventListener('input',filter);
  q.addEventListener('keydown',e=>{
    if(e.key==='ArrowDown'){e.preventDefault();if(vis.length)mark((kb+1)%vis.length);}
    else if(e.key==='ArrowUp'){e.preventDefault();if(vis.length)mark((kb-1+vis.length)%vis.length);}
    else if(e.key==='Enter'){if(vis[kb]){vis[kb].click();q.value='';filter();q.blur();}}
    else if(e.key==='Escape'){q.value='';filter();q.blur();}
  });
  // atalhos: / busca · Ctrl+B recolhe · [ ] painel anterior/próximo
  document.addEventListener('keydown',e=>{
    const typing=/INPUT|TEXTAREA|SELECT/.test((document.activeElement||{}).tagName||'');
    if(e.key==='/'&&!typing){e.preventDefault();sbMini(false);q.focus();q.select();}
    else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='b'){e.preventDefault();sbMini(!document.body.classList.contains('sb-mini'));}
    else if((e.key==='['||e.key===']')&&!typing&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
      const all=[...nav.querySelectorAll('.nav-group:not(.fav) .nav-item')].concat([...sb.querySelectorAll('.sb-foot .nav-item')]);
      const k=all.findIndex(i=>i.dataset.dash===STATE.currentDash),n=all[k+(e.key===']'?1:-1)];
      if(n)showDash(n.dataset.dash);
    }
  });
  // favoritos
  const favs=()=>sbLS('prog_sb_fav')||[];
  const renderFav=()=>{
    const old=nav.querySelector('.nav-group.fav');if(old)old.remove();
    const f=favs();
    sb.querySelectorAll('.nav-group:not(.fav) .sb-star').forEach(s=>{const on=f.includes(s.closest('.nav-item').dataset.dash);s.classList.toggle('on',on);s.title=on?'Remover dos favoritos':'Fixar nos favoritos';});
    if(!f.length)return;
    const g=document.createElement('div');g.className='nav-group fav';g.dataset.name='Favoritos';
    g.innerHTML='<div class="nav-group-label"><span class="sb-lt">Favoritos</span></div><div class="sb-body"><div class="sb-inner"></div></div>';
    const inn=g.querySelector('.sb-inner');
    f.forEach(id=>{const src=nav.querySelector('.nav-group:not(.fav) .nav-item[data-dash="'+id+'"]');if(src){const c=src.cloneNode(true);c.classList.remove('kbd');c.style.display='';inn.appendChild(c);}});
    nav.insertBefore(g,glide.nextSibling);
    g.querySelectorAll('.nav-item').forEach(el=>el.classList.toggle('active',el.dataset.dash===STATE.currentDash));
  };
  sb.addEventListener('click',e=>{
    const st=e.target.closest&&e.target.closest('.sb-star');if(!st)return;
    e.stopPropagation();e.preventDefault();
    const id=st.closest('.nav-item').dataset.dash,f=favs(),i=f.indexOf(id);
    if(i>=0)f.splice(i,1);else f.push(id);
    sbLS('prog_sb_fav',f);renderFav();
  },true);
  renderFav();
  document.getElementById('sb-mini').onclick=()=>sbMini(!document.body.classList.contains('sb-mini'));
  const bw=sb.querySelector('.brasao-wrap');if(bw)bw.onclick=()=>{if(document.body.classList.contains('sb-mini'))sbMini(false);};
  sbMini(!!sbLS('prog_sb_mini'),true);
}
var _sbShowDash=showDash;
showDash=function(){const r=_sbShowDash.apply(this,arguments);try{sbSync(arguments[0]);}catch(e){}return r;};
initSidebar();

/* ===================== GRÁFICO "POR SUBPREFEITURA": interação ===================== */
var _hbCur=null;
function _hbTipEl(){let t=document.getElementById('hb-tip');if(!t){t=document.createElement('div');t.id='hb-tip';document.body.appendChild(t);}return t;}
function hbMapOf(box){
  if(box.dataset.map)return box.dataset.map;
  const lay=box.closest('.map-hbar-layout'),m=lay&&lay.querySelector('[id^="map-"]');return m?m.id:'';
}
function hbMapRegion(mapId,label){
  const key=resolveSubName(label);let hit=null;
  document.querySelectorAll('#'+mapId+' path.sp-region').forEach(p=>{const d=d3.select(p).datum(),n=d&&d.properties&&(d.properties.nome||d.properties.name)||'';if(!hit&&resolveSubName(n)===key)hit=p;});
  return hit;
}
function hbMapHL(mapId,label,on){
  const svg=document.querySelector('#'+mapId+' svg');if(!svg)return;
  svg.classList.remove('has-hl');svg.querySelectorAll('path.sp-region.hl').forEach(p=>p.classList.remove('hl'));
  if(on){const p=hbMapRegion(mapId,label);if(p){svg.classList.add('has-hl');p.classList.add('hl');d3.select(p).raise();}}
}
function hbRowHL(box,label,on){
  box.classList.toggle('hb-hover',!!on);box.querySelectorAll('.hrow.on').forEach(r=>r.classList.remove('on'));
  if(!on)return null;
  const k=resolveSubName(label),r=[...box.querySelectorAll('.hrow')].find(x=>x.dataset.label===label||resolveSubName(x.dataset.label)===k);
  if(r)r.classList.add('on');return r;
}
function hbFromMap(mapId,nome,on){
  const lay=(document.getElementById(mapId)||document.body).closest('.map-hbar-layout'),r=lay&&lay.querySelector('.hrow');
  if(r)hbRowHL(r.parentElement,nome,on);
}
function hbInfo(row){
  const box=row.parentElement,rows=[...box.querySelectorAll('.hrow')],tot=rows.reduce((a,r)=>a+(+r.dataset.val||0),0),v=+row.dataset.val||0;
  return {label:row.dataset.label,v:v,pct:tot?v/tot*100:0,rank:rows.indexOf(row)+1,n:rows.length,unit:(window.__mapUnit||{})[hbMapOf(box)]||box.dataset.unit||'',map:hbMapOf(box)};
}
function hbShow(row,ev){
  const i=hbInfo(row),t=_hbTipEl();
  t.innerHTML='<b>'+_esc(i.label)+'</b><span>'+fmtNum(i.v)+' '+_esc(i.unit)+'</span><span>'+i.pct.toFixed(1).replace('.',',')+'% do total · '+i.rank+'º de '+i.n+'</span>'+(i.map?'<em>Clique para ver os empreendimentos</em>':'');
  t.classList.add('on');hbMove(ev);
}
function hbMove(ev){
  const t=_hbTipEl();let x=ev.clientX+16,y=ev.clientY+16;
  if(x+t.offsetWidth>innerWidth-8)x=ev.clientX-t.offsetWidth-16;
  if(y+t.offsetHeight>innerHeight-8)y=ev.clientY-t.offsetHeight-16;
  t.style.left=x+'px';t.style.top=y+'px';
}
function hbClear(){
  const t=document.getElementById('hb-tip');if(t)t.classList.remove('on');
  if(_hbCur){const box=_hbCur.parentElement;hbRowHL(box,'',false);const m=hbMapOf(box);if(m)hbMapHL(m,'',false);}
  _hbCur=null;
}
document.addEventListener('mouseover',e=>{
  const row=e.target.closest&&e.target.closest('.hrow');if(!row||row===_hbCur)return;
  if(_hbCur)hbClear();
  _hbCur=row;const box=row.parentElement;hbRowHL(box,row.dataset.label,true);
  const mm=hbMapOf(box);if(mm)hbMapHL(mm,row.dataset.label,true);
  hbShow(row,e);
});
document.addEventListener('mousemove',e=>{if(_hbCur)hbMove(e);});
document.addEventListener('mouseout',e=>{
  if(!_hbCur)return;const to=e.relatedTarget;
  if(to&&to.closest&&to.closest('.hrow')===_hbCur)return;hbClear();
});
document.addEventListener('click',e=>{
  const row=e.target.closest&&e.target.closest('.hrow');if(!row)return;
  const box=row.parentElement,mapId=hbMapOf(box);if(!mapId)return;
  const i=hbInfo(row),p=hbMapRegion(mapId,i.label);
  document.querySelectorAll('#'+mapId+' .sp-region.sel').forEach(x=>x.classList.remove('sel'));
  if(p)p.classList.add('sel');
  hbClear();
  openDrill(mapId,i.label,i.v,i.unit,p?d3.select(p).datum():null);
});

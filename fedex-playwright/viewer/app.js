const $ = (id) => document.getElementById(id);
const ACCOUNT_NAMES = {
  U1: "Eurice",
  U2: "Raul Aguilar – Ceogarrafas Jalisco",
  U3: "Raul Aguilar – Envíopacco",
};

let data = null;       // {columns, rows}
let visible = new Set();
let filteredRows = [];

function keyForAccount(acc){ return `fedex_visible_cols_${acc}`; }

function setEmpty(msg){
  const el = $("empty");
  if (!msg) { el.style.display = "none"; el.textContent = ""; return; }
  el.style.display = "block";
  el.textContent = msg;
}

function saveCols(acc){
  localStorage.setItem(keyForAccount(acc), JSON.stringify([...visible]));
}
function loadCols(acc, allCols){
  const raw = localStorage.getItem(keyForAccount(acc));
  if (!raw) return null;
  try {
    const arr = JSON.parse(raw);
    const set = new Set(arr.filter(c => allCols.includes(c)));
    return set.size ? set : null;
  } catch { return null; }
}

function renderColumns(acc) {
  const box = $("columns");
  box.innerHTML = "";

  data.columns.forEach(col => {
    const wrap = document.createElement("div");
    wrap.className = "col-item";

    const left = document.createElement("div");
    left.className = "col-left";

    const name = document.createElement("div");
    name.className = "col-name";
    name.title = col;
    name.textContent = col;

    const toggle = document.createElement("div");
    toggle.className = "toggle" + (visible.has(col) ? " on" : "");
    toggle.title = visible.has(col) ? "Visible" : "Oculta";

    toggle.addEventListener("click", () => {
      const on = visible.has(col);
      if (on) visible.delete(col);
      else visible.add(col);

      toggle.className = "toggle" + (visible.has(col) ? " on" : "");
      saveCols(acc);
      renderTable();
    });

    left.appendChild(name);
    wrap.appendChild(left);
    wrap.appendChild(toggle);
    box.appendChild(wrap);
  });
}

function normalize(v){
  if (v === null || v === undefined) return "";
  return String(v).toLowerCase();
}

function applySearch(){
  const q = normalize($("search").value).trim();
  if (!q) { filteredRows = data.rows; return; }

  filteredRows = data.rows.filter(r => {
    for (const c of data.columns) {
      if (normalize(r[c]).includes(q)) return true;
    }
    return false;
  });
}

function renderTable(){
  if (!data) return;

  applySearch();
  const cols = data.columns.filter(c => visible.has(c));

const acc = $("account").value.toUpperCase();
const label = ACCOUNT_NAMES[acc] ?? acc;
$("meta").textContent = `${label} • ${filteredRows.length} filas • ${cols.length}/${data.columns.length} columnas`;

  if (!cols.length) {
    setEmpty("No hay columnas seleccionadas. Activa al menos una columna.");
    $("thead").innerHTML = "";
    $("tbody").innerHTML = "";
    return;
  }
  setEmpty("");

  // Header
  const trh = document.createElement("tr");
  cols.forEach(c => {
    const th = document.createElement("th");
    th.textContent = c;
    trh.appendChild(th);
  });
  $("thead").innerHTML = "";
  $("thead").appendChild(trh);

  // Body (limit simple por rendimiento)
  const limit = 1500;
  const rowsToRender = filteredRows.slice(0, limit);

  const tb = $("tbody");
  tb.innerHTML = "";
  rowsToRender.forEach(r => {
    const tr = document.createElement("tr");
    cols.forEach(c => {
      const td = document.createElement("td");
      td.textContent = r[c] ?? "";
      tr.appendChild(td);
    });
    tb.appendChild(tr);
  });

  if (filteredRows.length > limit) {
    const tr = document.createElement("tr");
    const td = document.createElement("td");
    td.colSpan = cols.length;
    td.textContent = `Mostrando ${limit} de ${filteredRows.length} filas (por rendimiento).`;
    tr.appendChild(td);
    tb.appendChild(tr);
  }
}

function toCSV(rows, cols){
  const esc = (v) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };
  const header = cols.map(esc).join(",");
  const lines = rows.map(r => cols.map(c => esc(r[c])).join(","));
  return [header, ...lines].join("\n");
}

function download(name, content){
  const blob = new Blob([content], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function loadLatest(){
  const acc = $("account").value.toUpperCase();
  const label = ACCOUNT_NAMES[acc] ?? acc;

  setEmpty(`Actualizando ${label}...`);
  $("load").disabled = true;

  const runRes = await fetch("/api/run", {
    method:"POST",
    headers:{ "Content-Type":"application/json" },
    body: JSON.stringify({ account: acc })
  });

  const runJson = await runRes.json().catch(() => ({}));
  if (!runRes.ok || !runJson.ok) {
    $("load").disabled = false;
    setEmpty(`No pude actualizar ${label}: ${runJson.error || ""}`);
    alert(`No pude actualizar ${label}\n\n${runJson.error || ""}`);
    return;
  }

  const res = await fetch(`/api/latest?account=${encodeURIComponent(acc)}`);
  if (!res.ok) {
    $("load").disabled = false;
    setEmpty(`Pipeline OK, pero no encontré JSON para ${label}`);
    alert(`Pipeline OK, pero no encontré JSON para ${label}`);
    return;
  }

  data = await res.json();

  const saved = loadCols(acc, data.columns);
  visible = saved ?? new Set(data.columns);

  renderColumns(acc);
  renderTable();

  $("load").disabled = false;
  setEmpty("");
}

$("load").addEventListener("click", loadLatest);
$("search").addEventListener("input", renderTable);

$("all").addEventListener("click", () => {
  if (!data) return;
  visible = new Set(data.columns);
  saveCols($("account").value.toUpperCase());
  renderTable();
  renderColumns($("account").value.toUpperCase());
});

$("none").addEventListener("click", () => {
  if (!data) return;
  visible = new Set();
  saveCols($("account").value.toUpperCase());
  renderTable();
  renderColumns($("account").value.toUpperCase());
});

$("exportCsv").addEventListener("click", () => {
  if (!data) return;
  const acc = $("account").value.toUpperCase();
  const cols = data.columns.filter(c => visible.has(c));
  const csv = toCSV(filteredRows, cols);
  download(`fedex_${acc}_vista.csv`, csv);
});

loadLatest();
import * as XLSX from "xlsx";

const C_NM_THZ = 299792.458; // kecepatan cahaya (nm.THz): wavelength = C / frekuensi

export const DEFAULT_CONFIG = {
  total: 80,
  freq1: 196.05,
  spacing: 50,
  col: "Source Channel",
};

// Fixed grid : C\74\1558.17\192.400
const FIXED = /^[A-Za-z]?\\(\d+)\\/;
// Flex grid  : C\192.400000THz+-50.0GHz
const FLEX = /^[A-Za-z]?\\(\d+(?:\.\d+)?)THz\+-(\d+(?:\.\d+)?)GHz$/;

export const uniq = (arr, key) => [...new Set(arr.map((x) => x[key]))].join(", ");

function parseSheetRows(rows, col) {
  const headerIdx = rows.slice(0, 30).findIndex((r) => r && r.includes(col));
  if (headerIdx < 0) return [];
  const header = rows[headerIdx];
  const colIdx = header.indexOf(col);
  const at = (name) => header.indexOf(name);

  const out = [];
  for (const r of rows.slice(headerIdx + 1)) {
    const raw = r[colIdx];
    if (raw == null) continue;
    out.push({
      raw: String(raw).trim(),
      name: r[at("Name")] ?? "",
      source: r[at("Source")] ?? "",
      sink: r[at("Sink")] ?? "",
    });
  }
  return out;
}

export async function readWorkbookFile(file, col) {
  const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
  let rows = [];
  for (const sheetName of wb.SheetNames) {
    const sheetRows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], {
      header: 1,
      defval: null,
    });
    rows = rows.concat(parseSheetRows(sheetRows, col));
  }
  return rows.map((r) => ({ ...r, file: file.name }));
}

export function buildPlan({ total, freq1, spacing }) {
  const plan = [];
  for (let n = 1; n <= total; n++) {
    const f = +(freq1 - ((n - 1) * spacing) / 1000).toFixed(3);
    plan.push({ n, f, w: +(C_NM_THZ / f).toFixed(2) });
  }
  return plan;
}

export function analyze(entries, plan) {
  const use = {};
  const unmapped = [];
  const add = (n, entry, type) => {
    (use[n] = use[n] || []).push({ ...entry, type });
  };

  for (const e of entries) {
    const flex = FLEX.exec(e.raw);
    if (flex) {
      const center = +flex[1];
      const half = +flex[2] / 1000;
      const hit = plan.filter(
        (p) => p.f >= center - half - 0.001 && p.f <= center + half + 0.001
      );
      if (!hit.length) unmapped.push({ ...e, ce: center, hw: +flex[2] });
      else hit.forEach((p) => add(p.n, e, "Flex Grid"));
      continue;
    }
    const fixed = FIXED.exec(e.raw);
    if (fixed && +fixed[1] > 0) add(+fixed[1], e, "Fixed");
  }

  const idle = plan.filter((p) => !use[p.n]).map((p) => p.n);
  const idleSet = new Set(idle);
  const byN = Object.fromEntries(plan.map((p) => [p.n, p]));

  // Slot Flex 100G: dua channel idle berurutan, center = titik tengah frekuensinya
  const slots = idle
    .filter((n) => idleSet.has(n + 1))
    .map((n) => {
      const ce = +((byN[n].f + byN[n + 1].f) / 2).toFixed(4);
      return {
        pair: `${n} - ${n + 1}`,
        a: n,
        b: n + 1,
        ce,
        w: +(C_NM_THZ / ce).toFixed(2),
        rng: `${(ce - 0.05).toFixed(3)} - ${(ce + 0.05).toFixed(3)}`,
      };
    });

  return { use, idle, slots, unmapped };
}

export function exportReport(plan, res) {
  const wb = XLSX.utils.book_new();

  const mapping = [
    ["Channel", "Wavelength (nm)", "Frequency (THz)", "Status", "Match Type",
     "Name", "Source", "Sink", "Raw Value", "Source File"],
  ];
  plan.forEach((p) => {
    const u = res.use[p.n];
    mapping.push(
      u
        ? [p.n, p.w, p.f, "USED", u[0].type, u[0].name, u[0].source, u[0].sink,
           uniq(u, "raw"), uniq(u, "file")]
        : [p.n, p.w, p.f, "IDLE", "", "", "", "", "", ""]
    );
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(mapping), "Lambda Mapping");

  const summary = [
    ["Keterangan", "Nilai"],
    ["Total Channel", plan.length],
    ["Terpakai (USED)", plan.length - res.idle.length],
    ["Kosong (IDLE)", res.idle.length],
    ["Channel Idle", res.idle.join(", ")],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), "Ringkasan");

  const flex = [
    ["Pasangan Channel 50G", "Channel A", "Channel B", "Center (THz)", "Center (nm)", "Slot Range (THz)"],
    ...res.slots.map((s) => [s.pair, s.a, s.b, s.ce, s.w, s.rng]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(flex), "Flex Grid 100G");

  if (res.unmapped.length) {
    const um = [
      ["Raw Value", "Center (THz)", "Half Width (GHz)", "Name", "Source", "Sink", "Source File"],
      ...res.unmapped.map((u) => [u.raw, u.ce, u.hw, u.name, u.source, u.sink, u.file]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(um), "Flex Tidak Termapping");
  }

  XLSX.writeFile(wb, "Lambda_Mapping.xlsx");
}

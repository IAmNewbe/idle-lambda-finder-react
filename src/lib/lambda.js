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

    // Slot Flex 150G: tiga channel idle berurutan, center = channel tengah (+-75 GHz)
  const slots150 = idle
    .filter((n) => idleSet.has(n + 1) && idleSet.has(n + 2))
    .map((n) => {
      const ce = byN[n + 1].f;
      return {
        triple: `${n} - ${n + 1} - ${n + 2}`,
        a: n,
        b: n + 1,
        c: n + 2,
        ce,
        w: +(C_NM_THZ / ce).toFixed(2),
        rng: `${(ce - 0.075).toFixed(3)} - ${(ce + 0.075).toFixed(3)}`,
      };
    });

  return { use, idle, slots, slots150, unmapped };
}

export function exportReport(plan, res, t) {
  const { h, s: sm, sheets } = t;
  const wb = XLSX.utils.book_new();

  const mapping = [
    [h.channel, h.wavelength, h.frequency, h.status, h.matchType,
     h.name, h.source, h.sink, h.rawValue, h.sourceFile],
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
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(mapping), sheets.mapping);

  const summary = [
    [h.desc, h.value],
    [sm.total, plan.length],
    [sm.used, plan.length - res.idle.length],
    [sm.idle, res.idle.length],
    [sm.idleList, res.idle.join(", ")],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary), sheets.summary);

  const flex100 = [
    [h.pair, h.chA, h.chB, h.centerThz, h.centerNm, h.slotRange],
    ...res.slots.map((x) => [x.pair, x.a, x.b, x.ce, x.w, x.rng]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(flex100), sheets.flex100);

  const flex150 = [
    [h.triple, h.chA, h.chB, h.chC, h.centerThz, h.centerNm, h.slotRange],
    ...res.slots150.map((x) => [x.triple, x.a, x.b, x.c, x.ce, x.w, x.rng]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(flex150), sheets.flex150);

  if (res.unmapped.length) {
    const um = [
      [h.rawValue, h.centerThz, h.halfWidth, h.name, h.source, h.sink, h.sourceFile],
      ...res.unmapped.map((u) => [u.raw, u.ce, u.hw, u.name, u.source, u.sink, u.file]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(um), sheets.unmapped);
  }

  XLSX.writeFile(wb, "Lambda_Mapping.xlsx");
}

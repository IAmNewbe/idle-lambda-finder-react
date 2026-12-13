import { useMemo, useRef, useState } from "react";
import { useLocalStorage } from "./hooks/useLocalStorage.js";
import {
  DEFAULT_CONFIG,
  analyze,
  buildPlan,
  exportReport,
  readWorkbookFile,
  uniq,
} from "./lib/lambda.js";

function Table({ headers, children }) {
  return (
    <table>
      <thead>
        <tr>{headers.map((h) => <th key={h}>{h}</th>)}</tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

export default function App() {
  const [cfg, setCfg] = useLocalStorage("ilf_cfg", DEFAULT_CONFIG);
  const [entries, setEntries] = useLocalStorage("ilf_entries", []);
  const [tab, setTab] = useState("map");
  const [msg, setMsg] = useState("");
  const fileRef = useRef(null);

  const plan = useMemo(() => buildPlan(cfg), [cfg]);
  const res = useMemo(() => analyze(entries, plan), [entries, plan]);
  const files = [...new Set(entries.map((e) => e.file))];
  const used = plan.length - res.idle.length;

  async function onFiles(ev) {
    const list = [...ev.target.files];
    if (!list.length) return;
    let next = entries.slice();
    let ok = 0;
    const bad = [];
    for (const f of list) {
      try {
        const rows = await readWorkbookFile(f, cfg.col);
        if (!rows.length) {
          bad.push(`${f.name} (kolom "${cfg.col}" tidak ditemukan)`);
          continue;
        }
        next = next.filter((e) => e.file !== f.name).concat(rows);
        ok++;
      } catch {
        bad.push(`${f.name} (gagal dibaca)`);
      }
    }
    setEntries(next);
    ev.target.value = "";
    setMsg(`${ok} file dibaca.` + (bad.length ? ` Gagal: ${bad.join("; ")}` : ""));
  }

  const setNum = (key) => (ev) => setCfg({ ...cfg, [key]: +ev.target.value });
  const tabBtn = (id, label) => (
    <button className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
      {label}
    </button>
  );

  return (
    <div className="w">
      <h1>Idle Lambda Finder</h1>
      <p className="s">
        Unggah export Manage WDM Trail (.xlsx). Semua diproses di browser dan
        disimpan di localStorage perangkat ini.
      </p>

      <div className="c">
        <div className="r">
          <label>Total channel
            <input type="number" value={cfg.total} onChange={setNum("total")} />
          </label>
          <label>Frekuensi channel 1 (THz)
            <input type="number" step="0.001" value={cfg.freq1} onChange={setNum("freq1")} />
          </label>
          <label>Spacing (GHz)
            <input type="number" value={cfg.spacing} onChange={setNum("spacing")} />
          </label>
          <label>Nama kolom channel
            <input type="text" value={cfg.col} onChange={(e) => setCfg({ ...cfg, col: e.target.value })} />
          </label>
        </div>

        <div className="r" style={{ marginTop: 12 }}>
          <button onClick={() => fileRef.current.click()}>Unggah file xlsx</button>
          <input ref={fileRef} type="file" accept=".xlsx,.xls" multiple hidden onChange={onFiles} />
          <button className="g" disabled={!entries.length}
            onClick={() => { exportReport(plan, res); setMsg("File Lambda_Mapping.xlsx diunduh."); }}>
            Ekspor ke Excel
          </button>
          <button className="g" disabled={!entries.length}
            onClick={() => { setEntries([]); setMsg("Data dihapus."); }}>
            Hapus data
          </button>
          <button className="g"
            onClick={() => { setCfg(DEFAULT_CONFIG); setMsg("Pengaturan dikembalikan."); }}>
            Reset pengaturan
          </button>
        </div>

        <div className="msg m">
          {msg}
          {files.length > 0 && <div>File tersimpan: {files.join(", ")}</div>}
        </div>
      </div>

      {!entries.length ? (
        <div className="c m">
          Belum ada data. Unggah satu atau beberapa file export Manage WDM Trail.
        </div>
      ) : (
        <>
          <div className="k">
            <div>Total<b>{plan.length}</b></div>
            <div>USED<b>{used}</b></div>
            <div>IDLE<b>{res.idle.length}</b></div>
            <div>Slot Flex 100G<b>{res.slots.length}</b></div>
          </div>

          <div className="tabs">
            {tabBtn("map", "Lambda Mapping")}
            {tabBtn("sum", "Ringkasan")}
            {tabBtn("flex", "Flex Grid 100G")}
            {res.unmapped.length > 0 && tabBtn("unm", "Flex Tidak Termapping")}
          </div>

          <div className="c sc">
            {tab === "map" && (
              <Table headers={["Channel", "Wavelength (nm)", "Frequency (THz)", "Status",
                               "Match Type", "Name", "Source", "Sink", "Source File"]}>
                {plan.map((p) => {
                  const u = res.use[p.n];
                  const cls = !u ? "i" : u[0].type === "Flex Grid" ? "f" : "u";
                  return (
                    <tr key={p.n} className={cls}>
                      <td>{p.n}</td><td>{p.w}</td><td>{p.f}</td>
                      <td>{u ? "USED" : "IDLE"}</td>
                      <td>{u ? u[0].type : ""}</td>
                      <td>{u ? u[0].name : ""}</td>
                      <td>{u ? u[0].source : ""}</td>
                      <td>{u ? u[0].sink : ""}</td>
                      <td>{u ? uniq(u, "file") : ""}</td>
                    </tr>
                  );
                })}
              </Table>
            )}

            {tab === "sum" && (
              <div>
                <p>Persentase idle: <b>{((res.idle.length / plan.length) * 100).toFixed(1)}%</b></p>
                <p>Channel idle:</p>
                {res.idle.map((n) => <span className="chip" key={n}>{n}</span>)}
              </div>
            )}

            {tab === "flex" &&
              (res.slots.length ? (
                <Table headers={["Pasangan 50G", "Channel A", "Channel B",
                                 "Center (THz)", "Center (nm)", "Slot Range (THz)"]}>
                  {res.slots.map((s) => (
                    <tr key={s.pair} className="b">
                      <td>{s.pair}</td><td>{s.a}</td><td>{s.b}</td>
                      <td>{s.ce}</td><td>{s.w}</td><td>{s.rng}</td>
                    </tr>
                  ))}
                </Table>
              ) : (
                <p>Tidak ada pasangan channel idle yang berurutan.</p>
              ))}

            {tab === "unm" && (
              <Table headers={["Raw Value", "Center (THz)", "Half Width (GHz)",
                               "Name", "Source", "Sink", "Source File"]}>
                {res.unmapped.map((u, i) => (
                  <tr key={i}>
                    <td>{u.raw}</td><td>{u.ce}</td><td>{u.hw}</td>
                    <td>{u.name}</td><td>{u.source}</td><td>{u.sink}</td><td>{u.file}</td>
                  </tr>
                ))}
              </Table>
            )}
          </div>
        </>
      )}
      <p className="s">
        Indonesia Rep Office - ICT Consulting & System Integration <br></br>
        Made with ❤️ by Ahmad Ahlul Hikam
      </p>
    </div>
  );
}

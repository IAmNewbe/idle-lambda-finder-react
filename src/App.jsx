import { useMemo, useRef, useState } from "react";
import { useLocalStorage } from "./hooks/useLocalStorage.js";
import { I18N } from "./i18n.js";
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
  const [lang, setLang] = useLocalStorage("ilf_lang", "id");
  const [cfg, setCfg] = useLocalStorage("ilf_cfg", DEFAULT_CONFIG);
  const [entries, setEntries] = useLocalStorage("ilf_entries", []);
  const [tab, setTab] = useState("map");
  const [msg, setMsg] = useState("");
  const fileRef = useRef(null);

  const t = I18N[lang] || I18N.id;
  const h = t.h;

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
          bad.push(t.colNotFound(f.name, cfg.col));
          continue;
        }
        next = next.filter((e) => e.file !== f.name).concat(rows);
        ok++;
      } catch {
        bad.push(t.unreadable(f.name));
      }
    }
    setEntries(next);
    ev.target.value = "";
    setMsg(t.read(ok, bad));
  }

  const setNum = (key) => (ev) => setCfg({ ...cfg, [key]: +ev.target.value });
  const tabBtn = (id, label) => (
    <button className={tab === id ? "on" : ""} onClick={() => setTab(id)}>
      {label}
    </button>
  );

  return (
    <div className="w">
      <div className="r" style={{ justifyContent: "space-between" }}>
        <h1>{t.title}</h1>
        <div className="r">
          <span className="m">{t.langLabel}</span>
          <button className={lang === "id" ? "" : "g"} onClick={() => setLang("id")}>ID</button>
          <button className={lang === "en" ? "" : "g"} onClick={() => setLang("en")}>EN</button>
        </div>
      </div>
      <p className="s">{t.subtitle}</p>

      <div className="c">
        <div className="r">
          <label>{t.totalChannel}
            <input type="number" value={cfg.total} onChange={setNum("total")} />
          </label>
          <label>{t.freq1}
            <input type="number" step="0.001" value={cfg.freq1} onChange={setNum("freq1")} />
          </label>
          <label>{t.spacing}
            <input type="number" value={cfg.spacing} onChange={setNum("spacing")} />
          </label>
          <label>{t.colName}
            <input type="text" value={cfg.col} onChange={(e) => setCfg({ ...cfg, col: e.target.value })} />
          </label>
        </div>

        <div className="r" style={{ marginTop: 12 }}>
          <button onClick={() => fileRef.current.click()}>{t.upload}</button>
          <input ref={fileRef} type="file" accept=".xlsx,.xls" multiple hidden onChange={onFiles} />
          <button className="g" disabled={!entries.length}
            onClick={() => { exportReport(plan, res, t); setMsg(t.downloaded); }}>
            {t.exportXlsx}
          </button>
          <button className="g" disabled={!entries.length}
            onClick={() => { setEntries([]); setMsg(t.cleared); }}>
            {t.clearData}
          </button>
          <button className="g"
            onClick={() => { setCfg(DEFAULT_CONFIG); setMsg(t.cfgReset); }}>
            {t.resetCfg}
          </button>
        </div>

        <div className="msg m">
          {msg}
          {files.length > 0 && <div>{t.filesSaved}: {files.join(", ")}</div>}
        </div>
      </div>

      {!entries.length ? (
        <div className="c m">{t.noData}</div>
      ) : (
        <>
          <div className="k">
            <div>{t.kpiTotal}<b>{plan.length}</b></div>
            <div>USED<b>{used}</b></div>
            <div>IDLE<b>{res.idle.length}</b></div>
            <div>{t.kpiSlot100}<b>{res.slots.length}</b></div>
            <div>{t.kpiSlot150}<b>{res.slots150.length}</b></div>
          </div>

          <div className="tabs">
            {tabBtn("map", t.tabMap)}
            {tabBtn("sum", t.tabSum)}
            {tabBtn("flex", t.tabFlex100)}
            {tabBtn("flex150", t.tabFlex150)}
            {res.unmapped.length > 0 && tabBtn("unm", t.tabUnm)}
          </div>

          <div className="c sc">
            {tab === "map" && (
              <Table headers={[h.channel, h.wavelength, h.frequency, h.status,
                               h.matchType, h.name, h.source, h.sink, h.sourceFile]}>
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
                <p>{t.idlePct}: <b>{((res.idle.length / plan.length) * 100).toFixed(1)}%</b></p>
                <p>{t.idleList}:</p>
                {res.idle.map((n) => <span className="chip" key={n}>{n}</span>)}
              </div>
            )}

            {tab === "flex" && (
              <>
                <p className="m">{t.note100}</p>
                {res.slots.length ? (
                  <Table headers={[h.pair, h.chA, h.chB, h.centerThz, h.centerNm, h.slotRange]}>
                    {res.slots.map((s) => (
                      <tr key={s.pair} className="b">
                        <td>{s.pair}</td><td>{s.a}</td><td>{s.b}</td>
                        <td>{s.ce}</td><td>{s.w}</td><td>{s.rng}</td>
                      </tr>
                    ))}
                  </Table>
                ) : (
                  <p>{t.noSlot100}</p>
                )}
              </>
            )}

            {tab === "flex150" && (
              <>
                <p className="m">{t.note150}</p>
                {res.slots150.length ? (
                  <Table headers={[h.triple, h.chA, h.chB, h.chC, h.centerThz, h.centerNm, h.slotRange]}>
                    {res.slots150.map((s) => (
                      <tr key={s.triple} className="b">
                        <td>{s.triple}</td><td>{s.a}</td><td>{s.b}</td><td>{s.c}</td>
                        <td>{s.ce}</td><td>{s.w}</td><td>{s.rng}</td>
                      </tr>
                    ))}
                  </Table>
                ) : (
                  <p>{t.noSlot150}</p>
                )}
              </>
            )}

            {tab === "unm" && (
              <Table headers={[h.rawValue, h.centerThz, h.halfWidth,
                               h.name, h.source, h.sink, h.sourceFile]}>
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
    </div>
  );
}
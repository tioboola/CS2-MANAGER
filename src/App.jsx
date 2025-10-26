import { useEffect, useMemo, useRef, useState } from "react";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  Legend
} from "recharts";

/**
 * CS2 Portfolio — versão simplificada conforme pedido
 *  - Formulário com: Nome, Compra (obrigatório), Venda (opcional) e Desgaste (float, opcional)
 *  - Sem imagem, sem pré-visualização, sem URL de oferta
 *  - Taxa (%) por item ajustável diretamente NA TABELA (e também no formulário ao criar/editar)
 *  - Múltiplas carteiras, CSV, gráficos, localStorage
 */

const STORAGE_KEY = "cs2_portfolio_v2";
const brl = (v) =>
  new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(
    isNaN(v) || v === "" || v === null ? 0 : Number(v)
  );
const pct = (v) => `${(v ?? 0).toFixed(2)}%`;
const parseDec = (s) => {
  if (typeof s === "number") return s;
  if (!s) return 0;
  return Number(String(s).replace(/\./g, "").replace(",", "."));
};
const wearTier = (f) => {
  const x = Number(f);
  if (isNaN(x)) return { code: "-", label: "-", color: "text-gray-400" };
  if (x < 0.07) return { code: "FN", label: "Factory New", color: "text-emerald-300" };
  if (x < 0.15) return { code: "MW", label: "Minimal Wear", color: "text-lime-300" };
  if (x < 0.38) return { code: "FT", label: "Field-Tested", color: "text-yellow-300" };
  if (x < 0.45) return { code: "WW", label: "Well-Worn", color: "text-orange-300" };
  return { code: "BS", label: "Battle-Scarred", color: "text-red-300" };
};
const guessCategory = (name = "") => {
  const n = name.toLowerCase();
  if (n.includes("glove") || n.includes("luva")) return "Gloves";
  if (n.includes("knife") || n.includes("bayonet") || n.includes("karambit")) return "Knives";
  if (n.includes("awp")) return "AWP";
  if (n.includes("ak-47")) return "AK-47";
  if (n.includes("m4a1") || n.includes("m4a4")) return "M4";
  if (n.includes("glock")) return "Glock";
  if (n.includes("usp")) return "USP-S";
  return "Others";
};
const CHART_COLORS = ["#60A5FA", "#34D399", "#FBBF24", "#F87171", "#A78BFA", "#F472B6", "#22D3EE", "#FB7185"];

export default function App() {
  // carteiras
  const [wallets, setWallets] = useState(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [{ id: crypto.randomUUID(), name: "Carteira 1", items: [] }];
      const parsed = JSON.parse(raw);
      return parsed.wallets ?? [{ id: crypto.randomUUID(), name: "Carteira 1", items: [] }];
    } catch {
      return [{ id: crypto.randomUUID(), name: "Carteira 1", items: [] }];
    }
  });
  const [walletId, setWalletId] = useState(() => wallets[0]?.id);
  useEffect(() => {
    if (!wallets.find(w => w.id === walletId) && wallets[0]) setWalletId(wallets[0].id);
  }, [wallets, walletId]);
  const current = wallets.find(w => w.id === walletId) ?? { id: "-", name: "-", items: [] };

  // filtros
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("date_desc");
  const fileRef = useRef(null);
  const [editing, setEditing] = useState(null);

  // formulário simplificado
  const [form, setForm] = useState({
    name: "",
    buy: "",
    sell: "", // opcional
    feePct: "13", // padrão; pode mudar depois na tabela
    wear: "",
    notes: ""
  });

  // persistência
  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ wallets }));
  }, [wallets]);

  // filtrados
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = (current.items ?? []).filter((i) => i.name.toLowerCase().includes(q));
    list = [...list].sort((a, b) => {
      if (sort === "date_desc") return b.createdAt - a.createdAt;
      if (sort === "pl_desc") return (b.pnl ?? 0) - (a.pnl ?? 0);
      if (sort === "name_asc") return a.name.localeCompare(b.name);
      return 0;
    });
    return list;
  }, [current.items, query, sort]);

  // resumo
  const summary = useMemo(() => {
    const invested = filtered.reduce((s, i) => s + (i.buy || 0), 0);
    const gross = filtered.reduce((s, i) => s + (i.sell || 0), 0);
    const fees = filtered.reduce((s, i) => s + (i.feeValue || 0), 0);
    const pnl = gross - fees - invested;
    const roi = invested > 0 ? (pnl / invested) * 100 : 0;
    return { invested, gross, fees, pnl, roi };
  }, [filtered]);

  // equity
  const equityData = useMemo(() => {
    const points = {};
    for (const i of filtered) {
      const d = new Date(i.createdAt);
      const key = new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();
      points[key] = (points[key] || 0) + (i.pnl || 0);
    }
    let total = 0;
    return Object.keys(points).sort().map(k => { total += points[k]; return { date: new Date(k).toLocaleDateString("pt-BR"), equity: total }; });
  }, [filtered]);

  // alocação
  const allocData = useMemo(() => {
    const bucket = new Map();
    for (const i of filtered) {
      const k = guessCategory(i.name);
      bucket.set(k, (bucket.get(k) || 0) + (i.sell || 0));
    }
    return Array.from(bucket).map(([name, value]) => ({ name, value }));
  }, [filtered]);

  // helpers de atualização
  const updateCurrent = (updater) => {
    setWallets(prev => prev.map(w => w.id === current.id ? { ...w, items: updater(w.items ?? []) } : w));
  };

  // criar/editar item com venda opcional
  const onSave = () => {
    const name = form.name.trim();
    const buy = parseDec(form.buy);
    const sell = parseDec(form.sell); // pode ser 0
    const feePct = parseDec(form.feePct);
    const wear = form.wear === "" ? null : Number(String(form.wear).replace(",", "."));
    const notes = form.notes.trim();

    if (!name || buy <= 0) return; // venda NÃO é obrigatória

    const feeValue = sell > 0 ? (sell * feePct) / 100 : 0;
    const pnl = sell > 0 ? sell - feeValue - buy : 0;
    const roi = sell > 0 && buy > 0 ? (pnl / buy) * 100 : 0;

    const rec = {
      id: editing ?? crypto.randomUUID(),
      name, buy, sell, feePct, feeValue, pnl, roi,
      wear, notes,
      createdAt: editing ? (current.items.find(x => x.id === editing)?.createdAt ?? Date.now()) : Date.now(),
    };

    updateCurrent(items => editing ? items.map(x => x.id === editing ? rec : x) : [rec, ...items]);
    setEditing(null);
    setForm(f => ({ ...f, name: "", buy: "", sell: "", wear: "", notes: "" }));
  };

  const onEdit = (id) => {
    const i = current.items.find(x => x.id === id);
    if (!i) return;
    setEditing(id);
    setForm({
      name: i.name,
      buy: String(i.buy).replace(".", ","),
      sell: i.sell ? String(i.sell).replace(".", ",") : "",
      feePct: String(i.feePct ?? 13),
      wear: i.wear ?? "",
      notes: i.notes || "",
    });
  };

  const onRemove = (id) => updateCurrent(items => items.filter(x => x.id !== id));

  // alterar taxa inline
  const updateFeePct = (id, feePct) => {
    updateCurrent(items => items.map(it => {
      if (it.id !== id) return it;
      const sell = it.sell || 0;
      const feeValue = sell > 0 ? (sell * feePct) / 100 : 0;
      const pnl = sell > 0 ? sell - feeValue - it.buy : 0;
      const roi = sell > 0 && it.buy > 0 ? (pnl / it.buy) * 100 : 0;
      return { ...it, feePct, feeValue, pnl, roi };
    }));
  };

  // CSV
  const toCSV = (arr) => {
    const header = ["name","buy","sell","feePct","wear","notes","createdAt"].join(",");
    const rows = arr.map(i => [
      JSON.stringify(i.name ?? ""),
      i.buy ?? "",
      i.sell ?? "",
      i.feePct ?? "",
      i.wear ?? "",
      JSON.stringify(i.notes ?? ""),
      i.createdAt ?? "",
    ].join(","));
    return [header, ...rows].join("\n");
  };
  const downloadCSV = () => {
    const csv = toCSV(current.items ?? []);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${current.name.replace(/\s+/g,"_")}.csv`; a.click();
    URL.revokeObjectURL(url);
  };
  const parseCSV = (text) => {
    const [headerLine, ...lines] = text.split(/\r?\n/).filter(Boolean);
    const headers = headerLine.split(",").map(h => h.trim());
    const idx = (k) => headers.indexOf(k);
    return lines.map(line => {
      const cells = [];
      let cur = "", inQ = false;
      for (let c of line) {
        if (c === '"') { inQ = !inQ; continue; }
        if (c === ',' && !inQ) { cells.push(cur); cur = ""; } else { cur += c; }
      }
      cells.push(cur);
      const val = (k) => cells[idx(k)] ?? "";
      const buy = parseDec(val("buy"));
      const sell = parseDec(val("sell"));
      const feePct = parseDec(val("feePct"));
      const feeValue = sell > 0 ? (sell * feePct) / 100 : 0;
      const pnl = sell > 0 ? sell - feeValue - buy : 0;
      const roi = sell > 0 && buy > 0 ? (pnl / buy) * 100 : 0;
      return {
        id: crypto.randomUUID(),
        name: JSON.parse(val("name") || '""'),
        buy,
        sell,
        feePct,
        feeValue,
        pnl,
        roi,
        wear: val("wear") === "" ? null : Number(val("wear")),
        notes: JSON.parse(val("notes") || '""'),
        createdAt: Number(val("createdAt")) || Date.now(),
      };
    });
  };
  const onImportCSV = async (file) => {
    const text = await file.text();
    const rows = parseCSV(text);
    updateCurrent(items => [...rows, ...items]);
  };

  // UI
  return (
    <div className="min-h-screen bg-[#0b0d10] text-gray-100">
      {/* Header */}
      <header className="sticky top-0 z-20 backdrop-blur bg-black/40 border-b border-white/5">
        <div className="max-w-7xl mx-auto px-4 py-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div>
            <h1 className="text-xl md:text-2xl font-bold">Portfólio CS2</h1>
            <div className="text-sm text-white/60">Múltiplas carteiras • CSV • Gráficos • localStorage</div>
          </div>
          <div className="flex flex-wrap gap-2 items-center">
            <div className="flex flex-wrap gap-2">
              {wallets.map(w => (
                <button key={w.id} onClick={() => setWalletId(w.id)} className={`px-3 py-1 rounded-xl border ${w.id===walletId?"bg-emerald-600 text-white border-emerald-500/50":"bg-white/5 border-white/10"}`}>{w.name}</button>
              ))}
              <button onClick={() => setWallets(p=>[...p,{id:crypto.randomUUID(),name:`Carteira ${p.length+1}`,items:[]}])} className="px-3 py-1 rounded-xl bg-emerald-600/80 hover:bg-emerald-600">+ Carteira</button>
            </div>
            <button onClick={() => { const n = prompt("Novo nome da carteira:", current.name); if(n) setWallets(p=>p.map(w=>w.id===current.id?{...w,name:n}:w)); }} className="px-3 py-1 rounded-xl bg-white/10">Renomear</button>
            <button onClick={() => { if (wallets.length<=1) return alert("Precisa de ao menos 1 carteira."); if(confirm("Excluir carteira atual?")) setWallets(p=>p.filter(w=>w.id!==current.id)); }} className="px-3 py-1 rounded-xl bg-red-600/80 hover:bg-red-600">Excluir</button>
          </div>
        </div>
      </header>

      {/* KPIs */}
      <section className="max-w-7xl mx-auto px-4 mt-6 grid grid-cols-2 md:grid-cols-5 gap-3">
        <Kpi title="Investido" value={brl(summary.invested)} />
        <Kpi title="Vendas" value={brl(summary.gross)} />
        <Kpi title="Taxas" value={brl(summary.fees)} subtle />
        <Kpi title="Lucro" value={brl(summary.pnl)} positive={summary.pnl >= 0} />
        <Kpi title="ROI" value={pct(summary.roi)} positive={summary.roi >= 0} />
      </section>

      {/* Gráficos */}
      <section className="max-w-7xl mx-auto px-4 mt-6 grid md:grid-cols-3 gap-4">
        <div className="col-span-2 bg-white/5 border border-white/10 rounded-2xl p-4">
          <div className="text-sm text-white/60 mb-2">Patrimônio Líquido (PnL acumulado)</div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={equityData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                <XAxis dataKey="date" stroke="#94a3b8" tickLine={false} axisLine={{ stroke: "#1f2937" }} />
                <YAxis stroke="#94a3b8" tickLine={false} axisLine={{ stroke: "#1f2937" }} />
                <Tooltip contentStyle={{ background: "#111827", border: "1px solid #1f2937" }} />
                <Line type="monotone" dataKey="equity" stroke="#34D399" strokeWidth={2} dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>
        <div className="bg-white/5 border border-white/10 rounded-2xl p-4">
          <div className="text-sm text-white/60 mb-2">Alocação por categoria</div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={allocData} dataKey="value" nameKey="name" outerRadius={90}>
                  {allocData.map((_, i) => (
                    <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Legend />
                <Tooltip contentStyle={{ background: "#111827", border: "1px solid #1f2937" }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Barra de ações */}
      <section className="max-w-7xl mx-auto px-4 mt-6 flex flex-wrap gap-2 items-center">
        <input className="inp w-56" placeholder="Buscar pele…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className="inp" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="date_desc">Mais recentes</option>
          <option value="pl_desc">Maior lucro</option>
          <option value="name_asc">Nome (A→Z)</option>
        </select>
        <button className="btn-ghost" onClick={downloadCSV}>Exportar CSV</button>
        <input ref={fileRef} className="hidden" type="file" accept=".csv,text/csv" onChange={(e)=> e.target.files?.[0] && onImportCSV(e.target.files[0])} />
        <button className="btn-ghost" onClick={()=>fileRef.current?.click()}>Importar CSV</button>
      </section>

      {/* Formulário simplificado */}
      <section className="max-w-7xl mx-auto px-4 mt-4 grid md:grid-cols-1 gap-4">
        <div className="bg-white/5 border border-white/10 rounded-2xl p-4">
          <h2 className="font-semibold mb-3">{editing ? "Editar" : "Novo"} registro</h2>
          <div className="grid md:grid-cols-2 gap-3">
            <input className="inp" placeholder="Nome da pele" value={form.name} onChange={(e)=>setForm({...form, name:e.target.value})} />
            <input className="inp" placeholder="Compra (R$)" inputMode="decimal" value={form.buy} onChange={(e)=>setForm({...form, buy:e.target.value})} />
            <input className="inp" placeholder="Venda (R$) — opcional" inputMode="decimal" value={form.sell} onChange={(e)=>setForm({...form, sell:e.target.value})} />
            <div className="flex items-center gap-2">
              <input className="inp w-28" placeholder="% taxa" inputMode="decimal" value={form.feePct} onChange={(e)=>setForm({...form, feePct:e.target.value})} />
              <span className="text-xs text-white/60">TAXA</span>
            </div>
            <div className="flex items-center gap-2">
              <input className="inp w-28" placeholder="Desgaste (0-1)" inputMode="decimal" value={form.wear} onChange={(e)=>setForm({...form, wear:e.target.value})} />
              <WearBadge wear={form.wear} />
            </div>
            <textarea className="inp md:col-span-2" rows={2} placeholder="Notas (opcional)" value={form.notes} onChange={(e)=>setForm({...form, notes:e.target.value})} />
          </div>
          <div className="mt-3 flex gap-2">
            <button onClick={onSave} className="btn-primary">{editing ? "Salvar edição" : "Adicionar"}</button>
            {editing && <button className="btn-ghost" onClick={()=>{ setEditing(null); setForm(f=>({...f, name:"", buy:"", sell:"", wear:"", notes:"" })); }}>Cancelar</button>}
          </div>
        </div>
      </section>

      {/* Tabela */}
      <section className="max-w-7xl mx-auto px-4 mt-6 mb-16">
        <div className="overflow-x-auto bg-white/5 border border-white/10 rounded-2xl">
          <table className="w-full text-sm">
            <thead className="text-white/60">
              <tr>
                <Th>Data</Th>
                <Th>Pele</Th>
                <Th>Compra</Th>
                <Th>Venda</Th>
                <Th>Taxa %</Th>
                <Th>Taxa R$</Th>
                <Th>Lucro</Th>
                <Th>ROI</Th>
                <Th>Desgaste</Th>
                <Th>Ações</Th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={10} className="text-center py-10 text-white/50">Nenhum registro. Adicione acima 👆</td>
                </tr>
              )}
              {filtered.map((i) => (
                <tr key={i.id} className="border-t border-white/5">
                  <Td>{new Date(i.createdAt).toLocaleDateString("pt-BR")}</Td>
                  <Td className="font-medium">{i.name}</Td>
                  <Td>{brl(i.buy)}</Td>
                  <Td>{i.sell ? brl(i.sell) : "-"}</Td>
                  <Td>
                    <input
                      className="inp w-20 text-right"
                      type="number"
                      min={0}
                      max={100}
                      step={0.1}
                      value={i.feePct ?? 0}
                      onChange={(e)=> updateFeePct(i.id, Number(e.target.value) || 0)}
                      title="Taxa (%) deste item"
                    />
                  </Td>
                  <Td>{brl(i.feeValue || 0)}</Td>
                  <Td className={i.pnl >= 0 ? "text-emerald-400 font-semibold" : "text-red-400 font-semibold"}>{brl(i.pnl || 0)}</Td>
                  <Td className={(i.roi ?? 0) >= 0 ? "text-emerald-300" : "text-red-300"}>{(i.roi ?? 0).toFixed(2)}%</Td>
                  <Td>
                    {i.wear == null ? "-" : (
                      <span className="inline-flex items-center gap-1">
                        {Number(i.wear).toFixed(5)} <WearBadge wear={i.wear} small />
                      </span>
                    )}
                  </Td>
                  <Td>
                    <div className="flex gap-2">
                      <button className="btn-ghost" onClick={() => onEdit(i.id)}>Editar</button>
                      <button className="btn-danger" onClick={() => onRemove(i.id)}>Remover</button>
                    </div>
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <footer className="text-center text-xs text-white/50 pb-8">Dados salvos somente neste navegador. Venda é opcional e pode ser adicionada/alterada depois; a taxa pode ser ajustada por item na tabela.</footer>

      <style>{`
        .btn-primary{background:#2563eb; padding:.5rem 1rem; border-radius:.75rem; font-weight:600}
        .btn-primary:hover{background:#1d4ed8}
        .btn-ghost{background:#111827; padding:.5rem 1rem; border-radius:.75rem}
        .btn-ghost:hover{background:#0b1220}
        .btn-danger{background:#dc2626; padding:.5rem .75rem; border-radius:.75rem}
        .btn-danger:hover{background:#b91c1c}
        .inp{background:rgba(255,255,255,.05); border:1px solid rgba(255,255,255,.08); border-radius:.75rem; padding:.5rem .75rem}
      `}</style>
    </div>
  );
}

function Kpi({ title, value, positive, subtle }) {
  const border = subtle ? "border-white/10" : positive ? "border-emerald-500/30" : "border-white/10";
  const color = subtle ? "text-white" : positive ? "text-emerald-300" : "text-white";
  return (
    <div className={`bg-white/5 border ${border} rounded-2xl p-4`}>
      <div className="text-xs tracking-wide uppercase text-white/60">{title}</div>
      <div className={`text-xl md:text-2xl font-semibold ${color}`}>{value}</div>
    </div>
  );
}
function WearBadge({ wear, small }) {
  const w = wearTier(wear);
  return (
    <span className={`inline-flex items-center gap-1 px-2 ${small ? "py-0.5 text-[10px]" : "py-1 text-xs"} rounded-lg border ${
      w.color.includes("red") ? "border-red-500/40 text-red-300" : w.color.includes("orange") ? "border-orange-500/40 text-orange-300" : w.color.includes("yellow") ? "border-yellow-500/40 text-yellow-300" : "border-emerald-500/40 text-emerald-300"
    }`} title={w.label}>
      {w.code}
    </span>
  );
}
function Th({ children }) { return <th className="px-3 py-2 text-left font-medium whitespace-nowrap">{children}</th>; }
function Td({ children }) { return <td className="px-3 py-2 whitespace-nowrap">{children}</td>; }

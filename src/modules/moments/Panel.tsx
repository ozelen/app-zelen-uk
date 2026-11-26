import { useCallback, useEffect, useRef, useState } from "react";

type Edits = Record<string, number> & { crop?: number[] };
type Photo = { hash: string; scene: string; edits: Edits; notes: string; category: string; title: string; stock: Record<string, string> };
type Counts = { developed: number; sanity: number; queue: number; categories: Record<string, number> };
type Tool = { label: string; min: number; max: number; step: number };
type Box = [number, number, number, number];

const api = (path: string, init?: RequestInit) => fetch(`/api/modules/moments/m/${path}`, init);
const post = (path: string, body: unknown) => api(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
const PAGE = 24;

// Photos developed from RAW on the Mac: pick one, then crop, rotate, tune, or tell the AI what to fix.
export default function MomentsPanel() {
	const [photos, setPhotos] = useState<Photo[]>([]);
	const [tools, setTools] = useState<Record<string, Tool>>({});
	const [open, setOpen] = useState<Photo>();
	const [values, setValues] = useState<Record<string, number>>({});
	const [box, setBox] = useState<Box>();
	const [prompt, setPrompt] = useState("");
	const [busy, setBusy] = useState("");
	const [msg, setMsg] = useState("");
	const [v, setV] = useState(0); // image cache-buster, bumped after every edit
	const start = useRef<[number, number]>(undefined);
	const [cat, setCat] = useState("");
	const [total, setTotal] = useState(0);
	const [counts, setCounts] = useState<Counts>();
	const [picked, setPicked] = useState<Set<string>>(new Set());
	const seq = useRef(0); // only the latest request may land (a filter change cancels older pages)
	const loading = useRef(false);
	const sentinel = useRef<HTMLDivElement>(null);

	const load = useCallback((offset: number, category: string) => {
		const id = ++seq.current;
		loading.current = true;
		api(`api/developed?offset=${offset}&limit=${PAGE}&category=${encodeURIComponent(category)}`)
			.then(async (r) => {
				const body = await r.json().catch(() => ({}));
				if (id !== seq.current) return;
				loading.current = false;
				if (!r.ok) return setMsg(body.error ?? `Moments: ${r.status}`);
				setPhotos((all) => (offset ? [...all, ...body.photos] : body.photos));
				setTools(body.tools);
				setTotal(body.total);
				setCounts(body.counts);
			})
			.catch(() => { loading.current = false; setMsg("Moments: offline"); });
	}, []);
	useEffect(() => load(0, cat), [load, cat]);
	// Next page when the end of the grid comes near the viewport.
	useEffect(() => {
		const el = sentinel.current;
		if (!el || photos.length >= total) return;
		const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && !loading.current) load(photos.length, cat); }, { rootMargin: "400px" });
		io.observe(el);
		return () => io.disconnect();
	}, [photos.length, total, cat, load, open]);

	const pick = (h: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(h)) n.add(h); return n; });
	const merge = (list: Photo[]) => setPhotos((all) => all.map((x) => list.find((p) => p.hash === x.hash) ?? x));
	const stock = async (action: string) => {
		setBusy(action);
		const r = await post("api/stock", { hashes: [...picked], action });
		setBusy("");
		if (!r?.ok) return setMsg(`Could not update (${r?.status ?? "offline"}).`);
		const body = await r.json();
		merge(body.photos);
		setCounts(body.counts);
		setPicked(new Set());
	};
	const reviewPicked = async () => {
		const list = [...picked];
		for (const [i, hash] of list.entries()) {
			setBusy(`Reviewing ${i + 1} of ${list.length}…`);
			const r = await post("api/edit", { hash, action: "review" });
			if (r?.ok) merge([await r.json()]);
		}
		setBusy("");
		setPicked(new Set());
		setV((n) => n + 1);
	};

	const show = (p: Photo) => {
		setOpen(p);
		setValues(Object.fromEntries(Object.keys(tools).map((k) => [k, p.edits[k] ?? 0])));
		setBox(undefined);
		setMsg(p.notes);
	};
	const act = async (action: string) => {
		if (!open) return;
		setBusy(action);
		const r = await post("api/edit", { hash: open.hash, action, ...values, crop: box?.map((n) => n.toFixed(4)).join(",") ?? "", prompt });
		setBusy("");
		if (!r?.ok) return setMsg((await r?.json().catch(() => null))?.error ?? `Edit failed (${r?.status ?? "offline"}).`);
		const p: Photo = await r.json();
		merge([p]);
		show(p);
		setPrompt("");
		setV((n) => n + 1);
	};

	// Crop: drag a box on the photo (pointer events, so it works with a finger too).
	const at = (e: React.PointerEvent): [number, number] => {
		const r = e.currentTarget.getBoundingClientRect();
		return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
	};
	const down = (e: React.PointerEvent) => { start.current = at(e); e.currentTarget.setPointerCapture(e.pointerId); };
	const move = (e: React.PointerEvent) => {
		if (!start.current) return;
		const [x, y] = at(e), [sx, sy] = start.current;
		setBox([Math.min(sx, x), Math.min(sy, y), Math.max(sx, x), Math.max(sy, y)]);
	};

	if (!open)
		return (
			<section className="card">
				<h2>Developed photos</h2>
				{counts && <p className="muted small">{counts.developed} developed · {counts.queue} waiting in the stock queue · {counts.sanity} waiting for the sanity check</p>}
				{msg && <p className="muted">{msg}</p>}
				{counts && (
					<p style={{ display: "flex", flexWrap: "wrap", gap: "4px 12px" }}>
						{[["", `All (${counts.developed})`], ...Object.entries(counts.categories).map(([c, n]) => [c, `${c} (${n})`])].map(([c, label]) => (
							<button key={c} className="link" aria-pressed={cat === c} style={{ fontWeight: cat === c ? 700 : 400 }} onClick={() => { setCat(c); setPicked(new Set()); }}>{label}</button>
						))}
					</p>
				)}
				<p className="row">
					<span className="muted small">{picked.size ? `${picked.size} selected` : `${photos.length} of ${total} shown`}</span>
					<span style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "flex-end" }}>
						{busy && <span className="muted small">{busy}</span>}
						{picked.size > 0 && !busy && <>
							<button className="link" onClick={() => stock("approved")}>Approve for stock</button>
							<button className="link" onClick={() => stock("rejected")}>Reject</button>
							<button className="link" onClick={reviewPicked}>AI review</button>
							<button className="link" onClick={() => setPicked(new Set())}>Clear</button>
						</>}
						{!busy && <button className="link" onClick={() => setPicked(new Set(photos.map((p) => p.hash)))}>Select shown</button>}
					</span>
				</p>
				<div className="grid">
					{photos.map((p) => (
						<div key={p.hash} style={{ position: "relative" }}>
							<button className="link" onClick={() => show(p)} style={{ display: "block", width: "100%" }}>
								<img src={`/api/modules/moments/m/e/${p.hash}?v=${v}`} loading="lazy" alt={p.title || p.scene} style={{ width: "100%", aspectRatio: "3 / 2", objectFit: "cover", borderRadius: 10, display: "block", outline: picked.has(p.hash) ? "3px solid var(--accent)" : "none" }} />
							</button>
							<input type="checkbox" aria-label={`Select ${p.title || p.hash}`} checked={picked.has(p.hash)} onChange={() => pick(p.hash)} style={{ position: "absolute", top: 8, left: 8, width: 22, height: 22 }} />
							<p className="muted small">{p.category} · {Object.entries(p.stock).map(([s, st]) => `${s}: ${st}`).join(" · ") || "not judged"}</p>
						</div>
					))}
				</div>
				<div ref={sentinel} />
			</section>
		);

	return (
		<section className="card form">
			<p className="row"><button className="link" onClick={() => { setOpen(undefined); setMsg(""); }}>← All photos</button><span className="muted">{open.scene}{open.edits.crop ? " · cropped" : ""}</span></p>
			<div style={{ position: "relative", touchAction: "none", cursor: "crosshair" }} onPointerDown={down} onPointerMove={move} onPointerUp={() => { start.current = undefined; }}>
				<img src={`/api/modules/moments/m/e/${open.hash}?v=${v}`} alt="" draggable={false} style={{ width: "100%", display: "block", borderRadius: 10, userSelect: "none" }} />
				{box && <div style={{ position: "absolute", pointerEvents: "none", border: "2px solid var(--accent)", left: `${box[0] * 100}%`, top: `${box[1] * 100}%`, width: `${(box[2] - box[0]) * 100}%`, height: `${(box[3] - box[1]) * 100}%` }} />}
			</div>
			<p className="muted small">{msg || "Drag on the photo to mark a crop, then Apply."}</p>
			{Object.entries(tools).map(([k, t]) => (
				<label key={k}>{t.label}: {values[k] ?? 0}
					<input type="range" min={t.min} max={t.max} step={t.step} value={values[k] ?? 0} onChange={(e) => setValues((s) => ({ ...s, [k]: Number(e.target.value) }))} style={{ padding: 0 }} />
				</label>
			))}
			<p className="row">
				<button disabled={!!busy} onClick={() => act("save")}>{busy === "save" ? "Developing…" : "Apply"}</button>
				<button className="link" disabled={!!busy} onClick={() => act("uncrop")}>Remove crop</button>
				<button className="link" disabled={!!busy} onClick={() => act("reset")}>Reset all</button>
			</p>
			<label>Tell the AI what to fix
				<textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. level the horizon, less contrast, crop out the crane" />
			</label>
			<p className="row">
				<button disabled={!!busy || !prompt.trim()} onClick={() => act("ai")}>{busy === "ai" ? "Asking…" : "Ask AI"}</button>
				<button className="link" disabled={!!busy} onClick={() => act("review")}>{busy === "review" ? "Reviewing…" : "AI review (2 rounds)"}</button>
			</p>
			<p className="muted small">AI changes these settings only; pixels are never generated.</p>
		</section>
	);
}

import { useCallback, useEffect, useRef, useState } from "react";

type Edits = Record<string, number> & { crop?: number[] };
type Photo = { hash: string; scene: string; edits: Edits; notes: string };
type Tool = { label: string; min: number; max: number; step: number };
type Box = [number, number, number, number];

const api = (path: string, init?: RequestInit) => fetch(`/api/modules/moments/m/${path}`, init);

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

	const load = useCallback(() => {
		api("api/developed")
			.then(async (r) => {
				const body = await r.json().catch(() => ({}));
				if (!r.ok) return setMsg(body.error ?? `Moments: ${r.status}`);
				setPhotos(body.photos);
				setTools(body.tools);
			})
			.catch(() => setMsg("Moments: offline"));
	}, []);
	useEffect(load, [load]);

	const show = (p: Photo) => {
		setOpen(p);
		setValues(Object.fromEntries(Object.keys(tools).map((k) => [k, p.edits[k] ?? 0])));
		setBox(undefined);
		setMsg(p.notes);
	};
	const act = async (action: string) => {
		if (!open) return;
		setBusy(action);
		const r = await api("api/edit", {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ hash: open.hash, action, ...values, crop: box?.map((n) => n.toFixed(4)).join(",") ?? "", prompt }),
		}).catch(() => null);
		setBusy("");
		if (!r?.ok) return setMsg((await r?.json().catch(() => null))?.error ?? `Edit failed (${r?.status ?? "offline"}).`);
		const p: Photo = await r.json();
		setPhotos((all) => all.map((x) => (x.hash === p.hash ? p : x)));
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
				{msg && <p className="muted">{msg}</p>}
				<div className="grid">
					{photos.map((p) => (
						<button key={p.hash} className="link" onClick={() => show(p)}>
							<img src={`/api/modules/moments/m/e/${p.hash}?v=${v}`} loading="lazy" alt={p.scene} style={{ width: "100%", borderRadius: 10, display: "block" }} />
						</button>
					))}
				</div>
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

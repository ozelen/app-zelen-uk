import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
	Alert, Box, Button, ButtonBase, Chip, Dialog, DialogActions, DialogContent, DialogTitle, LinearProgress, ListItemIcon, Menu, MenuItem,
	Paper, Slider, Stack, Tab, Tabs, TextField, ThemeProvider, Typography, createTheme, useMediaQuery,
} from "@mui/material";
import ArrowBack from "@mui/icons-material/ArrowBack";
import AutoFixHigh from "@mui/icons-material/AutoFixHigh";
import Block from "@mui/icons-material/Block";
import Brush from "@mui/icons-material/Brush";
import CheckCircle from "@mui/icons-material/CheckCircle";
import Close from "@mui/icons-material/Close";
import CloudUpload from "@mui/icons-material/CloudUpload";
import Collections from "@mui/icons-material/Collections";
import RadioButtonUnchecked from "@mui/icons-material/RadioButtonUnchecked";
import ThumbUp from "@mui/icons-material/ThumbUp";

type Edits = Record<string, number> & { crop?: number[] };
type Photo = { hash: string; scene: string; edits: Edits; notes: string; category: string; title: string; retouch: string; albums: string[]; stock: Record<string, string> };
type Counts = { developed: number; sanity: number; queue: number; retouch: number; applications: Record<string, number>; sendable: Record<string, number>; albums: Record<string, number>; categories: Record<string, number> };
type Application = { hash: string; title: string; developed: boolean; apps: Record<string, { state: string; feedback: string }> };
type Tool = { label: string; min: number; max: number; step: number };
type BoxRect = [number, number, number, number];
type Ask = { title: string; label: string; required?: boolean; confirm?: string; run: (text: string) => void };

const base = "/api/modules/moments/m/";
const api = (path: string, init?: RequestInit) => fetch(base + path, init);
const post = (path: string, body: unknown) => api(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
const PAGE = 24;

// Where a photo stands with one agency, in the order things happen.
const STATES: Record<string, { color: "default" | "warning" | "info" | "primary" | "success" | "error"; help: string }> = {
	"to review": { color: "warning", help: "waiting for your approval" },
	ready: { color: "info", help: "approved by you, not uploaded yet" },
	sent: { color: "primary", help: "uploaded, waiting for the agency" },
	accepted: { color: "success", help: "the agency took it" },
	rejected: { color: "error", help: "the agency turned it down" },
	declined: { color: "default", help: "you decided not to submit it" },
	no: { color: "default", help: "not eligible for this agency" },
};
const StateChip = ({ state, label }: { state: string; label?: string }) => (
	<Chip size="small" variant={state === "no" || state === "declined" ? "outlined" : "filled"} color={STATES[state]?.color ?? "default"} label={label ?? state} />
);

// Photos developed from RAW on the Mac: browse, select many, edit one, and follow each photo through the stock agencies.
export default function MomentsPanel() {
	const dark = useMediaQuery("(prefers-color-scheme: dark)");
	const theme = useMemo(() => createTheme({
		palette: { mode: dark ? "dark" : "light", primary: { main: dark ? "#3ccf91" : "#0b6e4f" }, background: { paper: dark ? "#1b1e21" : "#fff" } },
		shape: { borderRadius: 10 },
		typography: { fontFamily: "inherit", button: { textTransform: "none" } },
	}), [dark]);

	const [photos, setPhotos] = useState<Photo[]>([]);
	const [tools, setTools] = useState<Record<string, Tool>>({});
	const [open, setOpen] = useState<Photo>();
	const [values, setValues] = useState<Record<string, number>>({});
	const [box, setBox] = useState<BoxRect>();
	const [prompt, setPrompt] = useState("");
	const [busy, setBusy] = useState("");
	const [msg, setMsg] = useState("");
	const [v, setV] = useState(0); // image cache-buster, bumped after every edit
	const start = useRef<[number, number]>(undefined);
	const [filter, setFilter] = useState(""); // a query fragment: "", "category=…", "album=…" or "retouch=1"
	const [total, setTotal] = useState(0);
	const [counts, setCounts] = useState<Counts>();
	const [picked, setPicked] = useState<Set<string>>(); // undefined = not selecting
	const [apps, setApps] = useState<Application[]>(); // set = the applications view is open
	const [appState, setAppState] = useState("");
	const [menuAt, setMenuAt] = useState<HTMLElement | null>(null);
	const [ask, setAsk] = useState<Ask>();
	const [answer, setAnswer] = useState("");
	const [sending, setSending] = useState<{ running: boolean; last: string }>(); // the upload job on the Mac
	const seq = useRef(0); // only the latest request may land (a filter change cancels older pages)
	const loading = useRef(false);
	const sentinel = useRef<HTMLDivElement>(null);

	const load = useCallback((offset: number, query: string) => {
		const id = ++seq.current;
		loading.current = true;
		api(`api/developed?offset=${offset}&limit=${PAGE}&${query}`)
			.then(async (r) => {
				const body = await r.json().catch(() => ({}));
				if (id !== seq.current) return;
				loading.current = false;
				if (!r.ok) return setMsg(body.error ?? `Moments: ${r.status}`);
				setMsg("");
				setPhotos((all) => (offset ? [...all, ...body.photos] : body.photos));
				setTools(body.tools);
				setTotal(body.total);
				setCounts(body.counts);
			})
			.catch(() => { loading.current = false; setMsg("The Mac is not reachable."); });
	}, []);
	useEffect(() => load(0, filter), [load, filter]);
	// Next page when the end of the grid comes near the viewport.
	useEffect(() => {
		const el = sentinel.current;
		if (!el || photos.length >= total) return;
		const io = new IntersectionObserver(([e]) => { if (e.isIntersecting && !loading.current) load(photos.length, filter); }, { rootMargin: "400px" });
		io.observe(el);
		return () => io.disconnect();
	}, [photos.length, total, filter, load, open, apps]);

	const pick = (h: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(h)) n.add(h); return n; });
	const merge = (list: Photo[]) => setPhotos((all) => all.map((x) => list.find((p) => p.hash === x.hash) ?? x));
	const question = (a: Ask) => { setMenuAt(null); setAnswer(""); setAsk(a); };

	// One action on everything selected.
	const bulk = async (action: string, text = "") => {
		setMenuAt(null);
		setBusy("Saving…");
		const r = await post("api/bulk", { hashes: [...(picked ?? [])], action, text });
		setBusy("");
		if (!r?.ok) return setMsg(`Could not save (${r?.status ?? "the Mac is not reachable"}).`);
		const body = await r.json();
		merge(body.photos);
		setCounts(body.counts);
		setPicked(undefined);
	};
	const reviewPicked = async () => {
		setMenuAt(null);
		const list = [...(picked ?? [])];
		for (const [i, hash] of list.entries()) {
			setBusy(`AI review ${i + 1} of ${list.length}…`);
			const r = await post("api/edit", { hash, action: "review" });
			if (r?.ok) merge([await r.json()]);
		}
		setBusy("");
		setPicked(undefined);
		setV((n) => n + 1);
	};

	const landed = async (r: Response | null) => {
		setBusy("");
		if (!r?.ok) return setMsg(`Could not reach the Mac (${r?.status ?? "offline"}). Nothing was changed.`);
		const body = await r.json();
		setMsg("");
		setApps(body.photos);
		setCounts(body.counts);
		setSending(body.send);
	};
	const send = async (service: string) => {
		const r = await post("api/send", { services: [service] });
		if (!r?.ok) return setMsg(`Could not start the upload (${r?.status ?? "the Mac is not reachable"}).`);
		setSending((await r.json()).send);
	};
	// While an upload runs, refresh the list every few seconds so photos flip to "sent" as they arrive.
	useEffect(() => {
		if (!sending?.running || !apps) return;
		const t = setTimeout(() => api("api/applications").catch(() => null).then(landed), 4000);
		return () => clearTimeout(t);
	}, [sending, apps]);
	const openApps = () => { setPicked(undefined); setOpen(undefined); setApps([]); setBusy("Loading…"); api("api/applications").catch(() => null).then(landed); };
	const mark = (hash: string, service: string, status: string, text = "") => { setBusy("Saving…"); post("api/agency", { hash, service, status, text }).then(landed); };

	const show = (p: Photo) => {
		setOpen(p);
		setValues(Object.fromEntries(Object.keys(tools).map((k) => [k, p.edits[k] ?? 0])));
		setBox(undefined);
		setMsg(p.notes);
		setPrompt(p.retouch && p.retouch !== "yes" ? p.retouch : ""); // the retouch remark becomes the instruction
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

	const filterChip = (key: string, label: string, on: boolean, click: () => void) => (
		<Chip key={key} label={label} clickable color={on ? "primary" : "default"} variant={on ? "filled" : "outlined"} aria-pressed={on} onClick={click} />
	);
	const view = open ? "edit" : apps ? "apps" : "photos";

	const editor = open && (
		<Stack spacing={2}>
			<Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
				<Button startIcon={<ArrowBack />} onClick={() => { setOpen(undefined); setMsg(""); }}>All photos</Button>
				<Typography variant="body2" color="text.secondary">{open.scene}{open.edits.crop ? " · cropped" : ""}</Typography>
			</Stack>
			<Box sx={{ position: "relative", touchAction: "none", cursor: "crosshair" }} onPointerDown={down} onPointerMove={move} onPointerUp={() => { start.current = undefined; }}>
				<img src={`${base}e/${open.hash}?v=${v}`} alt={open.title} draggable={false} style={{ width: "100%", display: "block", borderRadius: 10, userSelect: "none" }} />
				{box && <Box sx={{ position: "absolute", pointerEvents: "none", border: 2, borderColor: "primary.main", left: `${box[0] * 100}%`, top: `${box[1] * 100}%`, width: `${(box[2] - box[0]) * 100}%`, height: `${(box[3] - box[1]) * 100}%` }} />}
			</Box>
			<Typography variant="body2" color="text.secondary">{msg || "Drag on the photo to mark a crop, then Apply."}</Typography>
			<Box>
				{Object.entries(tools).map(([k, t]) => (
					<Box key={k}>
						<Typography variant="body2" id={`tool-${k}`}>{t.label}: {values[k] ?? 0}</Typography>
						<Slider size="small" aria-labelledby={`tool-${k}`} min={t.min} max={t.max} step={t.step} value={values[k] ?? 0} onChange={(_, n) => setValues((s) => ({ ...s, [k]: n as number }))} />
					</Box>
				))}
			</Box>
			<Stack direction="row" spacing={1} sx={{ flexWrap: "wrap" }}>
				<Button variant="contained" disabled={!!busy} onClick={() => act("save")}>{busy === "save" ? "Developing…" : "Apply"}</Button>
				<Button disabled={!!busy} onClick={() => act("uncrop")}>Remove crop</Button>
				<Button disabled={!!busy} onClick={() => act("reset")}>Reset all</Button>
			</Stack>
			<TextField label="Tell the AI what to fix" multiline minRows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. level the horizon, less contrast, crop out the crane" />
			<Stack direction="row" spacing={1} sx={{ flexWrap: "wrap" }}>
				<Button variant="contained" startIcon={<AutoFixHigh />} disabled={!!busy || !prompt.trim()} onClick={() => act("ai")}>{busy === "ai" ? "Asking…" : "Ask AI"}</Button>
				<Button disabled={!!busy} onClick={() => act("review")}>{busy === "review" ? "Reviewing…" : "AI review (2 rounds)"}</Button>
			</Stack>
			<Typography variant="caption" color="text.secondary">AI changes these settings only; pixels are never generated.</Typography>
		</Stack>
	);

	const applications = apps && (
		<Stack spacing={2}>
			<Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
				{filterChip("", "All", !appState, () => setAppState(""))}
				{Object.entries(counts?.applications ?? {}).map(([s, n]) => filterChip(s, `${s} (${n})`, appState === s, () => setAppState(s)))}
			</Stack>
			<Typography variant="caption" color="text.secondary">
				{Object.entries(STATES).filter(([s]) => s !== "no" && s !== "declined").map(([s, x]) => `${s}: ${x.help}`).join(" · ")}. Agencies have no API for results, so you record their answer here.
			</Typography>
			<Stack direction="row" sx={{ flexWrap: "wrap", gap: 1, alignItems: "center" }}>
				{Object.entries(counts?.sendable ?? {}).map(([service, n]) => (
					<Button key={service} variant="contained" startIcon={<CloudUpload />} disabled={!!sending?.running} sx={{ textTransform: "capitalize" }}
						onClick={() => question({ title: `Send ${n} photos to ${service}?`, label: "", confirm: "Send", run: () => send(service),
							})}>
						Send {n} to {service}
					</Button>
				))}
				{sending?.last && <Typography variant="caption" color="text.secondary" sx={{ width: "100%" }}>{sending.running ? "Uploading" : "Last upload"}: {sending.last}</Typography>}
			</Stack>
			{sending?.running && <LinearProgress />}
			{apps.filter((a) => !appState || Object.values(a.apps).some((x) => x.state === appState)).map((a) => (
				<Paper key={a.hash} variant="outlined" sx={{ p: 1.5, display: "flex", gap: 1.5 }}>
					<img src={`${base}${a.developed ? "e" : "t"}/${a.hash}?v=${v}`} loading="lazy" alt="" style={{ width: 96, height: 64, objectFit: "cover", borderRadius: 8, flexShrink: 0 }} />
					<Stack spacing={1} sx={{ minWidth: 0, flex: 1 }}>
						<Typography variant="subtitle2">{a.title}{!a.developed && <Typography component="span" variant="caption" color="text.secondary"> · not developed yet</Typography>}</Typography>
						{Object.entries(a.apps).map(([service, x]) => (
							<Stack key={service} direction="row" sx={{ alignItems: "center", flexWrap: "wrap", gap: 1 }}>
								<Typography variant="body2" sx={{ width: 96, textTransform: "capitalize" }}>{service}</Typography>
								<StateChip state={x.state} />
								{x.state === "ready" && <Button size="small" variant="outlined" disabled={!!busy} onClick={() => mark(a.hash, service, "sent")}>Mark as sent</Button>}
								{x.state === "sent" && <>
									<Button size="small" variant="outlined" color="success" disabled={!!busy} onClick={() => mark(a.hash, service, "accepted")}>Agency accepted</Button>
									<Button size="small" variant="outlined" color="error" disabled={!!busy} onClick={() => question({ title: `${service} rejected it`, label: "Their reason, in their words", run: (t) => mark(a.hash, service, "rejected", t) })}>Agency rejected</Button>
									<Button size="small" disabled={!!busy} onClick={() => mark(a.hash, service, "ready")}>Not sent</Button>
								</>}
								{(x.state === "accepted" || x.state === "rejected") && <Button size="small" disabled={!!busy} onClick={() => mark(a.hash, service, "sent")}>Undo</Button>}
								{x.state === "rejected" && x.feedback && <Typography variant="caption" color="text.secondary" sx={{ width: "100%" }}>“{x.feedback}”</Typography>}
							</Stack>
						))}
					</Stack>
				</Paper>
			))}
		</Stack>
	);

	const grid = counts && (
		<Stack spacing={2} sx={{ pb: picked ? 9 : 0 }}>
			<Typography variant="caption" color="text.secondary">{counts.queue} waiting in the stock queue · {counts.sanity} waiting for the sanity check</Typography>
			<Stack direction="row" sx={{ flexWrap: "wrap", gap: 1 }}>
				{[["", `All (${counts.developed})`], ...Object.entries(counts.categories).map(([c, n]) => [`category=${encodeURIComponent(c)}`, `${c} (${n})`]),
					...Object.entries(counts.albums).map(([a, n]) => [`album=${encodeURIComponent(a)}`, `Album: ${a} (${n})`]),
					...(counts.retouch ? [["retouch=1", `Retouch (${counts.retouch})`]] : [])].map(([q, label]) =>
					filterChip(q, label, filter === q, () => { setFilter(q); setPicked(undefined); }))}
			</Stack>
			<Stack direction="row" sx={{ justifyContent: "space-between", alignItems: "center" }}>
				<Typography variant="body2" color="text.secondary">{photos.length} of {total} shown</Typography>
				{picked
					? <Button startIcon={<Close />} onClick={() => setPicked(undefined)}>Cancel</Button>
					: <Button variant="outlined" onClick={() => setPicked(new Set())}>Select</Button>}
			</Stack>
			<Box sx={{ display: "grid", gridTemplateColumns: { xs: "1fr 1fr", md: "1fr 1fr 1fr" }, gap: 1.5 }}>
				{photos.map((p) => {
					const on = picked?.has(p.hash);
					return (
						<Box key={p.hash} sx={{ minWidth: 0 }}>
							<ButtonBase aria-pressed={picked ? !!on : undefined} aria-label={p.title} onClick={() => (picked ? pick(p.hash) : show(p))} sx={{ display: "block", width: "100%", position: "relative", borderRadius: 2.5, overflow: "hidden" }}>
								<img src={`${base}e/${p.hash}?v=${v}`} loading="lazy" alt="" style={{ width: "100%", aspectRatio: "3 / 2", objectFit: "cover", display: "block", opacity: picked && !on ? 0.7 : 1 }} />
								{picked && (on
									? <CheckCircle color="primary" sx={{ position: "absolute", right: 8, bottom: 8, bgcolor: "#fff", borderRadius: "50%" }} />
									: <RadioButtonUnchecked sx={{ position: "absolute", right: 8, bottom: 8, color: "#fff" }} />)}
							</ButtonBase>
							<Stack direction="row" sx={{ flexWrap: "wrap", gap: 0.5, mt: 0.5, alignItems: "center" }}>
								<Typography variant="caption" color="text.secondary">{p.category}</Typography>
								{p.retouch && <Chip size="small" color="warning" icon={<Brush />} label="retouch" />}
								{p.albums.map((a) => <Chip key={a} size="small" variant="outlined" icon={<Collections />} label={a} />)}
								{Object.entries(p.stock).filter(([, st]) => st !== "no").map(([s, st]) => <StateChip key={s} state={st} label={`${s}: ${st}`} />)}
							</Stack>
						</Box>
					);
				})}
			</Box>
			<div ref={sentinel} />
			{picked && (
				<Paper elevation={8} square sx={{ position: "fixed", left: 0, right: 0, bottom: "calc(44px + env(safe-area-inset-bottom))", px: 2, py: 1, zIndex: 5, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
					<Typography>{busy || `${picked.size} selected`}</Typography>
					<Stack direction="row" spacing={1}>
						<Button onClick={() => setPicked(new Set(photos.map((p) => p.hash)))}>Select all</Button>
						<Button variant="contained" disabled={!picked.size || !!busy} aria-haspopup="menu" onClick={(e) => setMenuAt(e.currentTarget)}>Actions</Button>
					</Stack>
					<Menu anchorEl={menuAt} open={!!menuAt} onClose={() => setMenuAt(null)} anchorOrigin={{ vertical: "top", horizontal: "right" }} transformOrigin={{ vertical: "bottom", horizontal: "right" }}>
						<MenuItem onClick={() => bulk("approved")}><ListItemIcon><ThumbUp fontSize="small" /></ListItemIcon>Approve for stock</MenuItem>
						<MenuItem onClick={() => question({ title: "Add to album", label: "Album name", required: true, run: (t) => bulk("album", t) })}><ListItemIcon><Collections fontSize="small" /></ListItemIcon>Add to album…</MenuItem>
						<MenuItem onClick={() => question({ title: "Return for retouch", label: "What should be fixed? (optional)", run: (t) => bulk("retouch", t) })}><ListItemIcon><Brush fontSize="small" /></ListItemIcon>Return for retouch…</MenuItem>
						<MenuItem onClick={reviewPicked}><ListItemIcon><AutoFixHigh fontSize="small" /></ListItemIcon>AI review</MenuItem>
						<MenuItem onClick={() => bulk("rejected")}><ListItemIcon><Block fontSize="small" /></ListItemIcon>Don't submit to stock</MenuItem>
					</Menu>
				</Paper>
			)}
		</Stack>
	);

	return (
		<ThemeProvider theme={theme}>
			<Paper variant="outlined" sx={{ p: 2, my: 2, borderRadius: 3.5 }}>
				{view !== "edit" && counts && (
					<Tabs value={view} onChange={(_, t) => (t === "apps" ? openApps() : setApps(undefined))} sx={{ mb: 2 }}>
						<Tab value="photos" label={`Photos (${counts.developed})`} />
						<Tab value="apps" label={`Stock applications (${Object.values(counts.applications).reduce((a, b) => a + b, 0)})`} />
					</Tabs>
				)}
				{busy && view !== "edit" && <LinearProgress sx={{ mb: 2 }} />}
				{msg && view !== "edit" && <Alert severity="warning" sx={{ mb: 2 }}>{msg}</Alert>}
				{view === "edit" ? editor : view === "apps" ? applications : grid}
			</Paper>
			<Dialog open={!!ask} onClose={() => setAsk(undefined)} fullWidth maxWidth="xs">
				<form onSubmit={(e) => { e.preventDefault(); ask?.run(answer.trim()); setAsk(undefined); }}>
					<DialogTitle>{ask?.title}</DialogTitle>
					<DialogContent>
						{ask?.confirm
							? <Typography variant="body2">This uploads the developed files from the Mac to the agency with your saved login. It cannot be undone from here.</Typography>
							: <TextField autoFocus fullWidth margin="dense" label={ask?.label} value={answer} onChange={(e) => setAnswer(e.target.value)} />}
					</DialogContent>
					<DialogActions>
						<Button onClick={() => setAsk(undefined)}>Cancel</Button>
						<Button type="submit" variant="contained" disabled={!!ask?.required && !answer.trim()}>{ask?.confirm ?? "Save"}</Button>
					</DialogActions>
				</form>
			</Dialog>
		</ThemeProvider>
	);
}

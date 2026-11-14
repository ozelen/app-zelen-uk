import { lazy, Suspense, useCallback, useEffect, useState } from "react";

const Scanner = lazy(() => import("./Scanner"));

type Macros = { calories: number; proteins: number; fats: number; carbs: number };
type Ingredient = Macros & { id: number; name: string; barcode: string };
type Item = Macros & { ingredient_id: number; name: string; grams: number };
type Rec = Partial<Macros> & { id: number; meal_name: string | null; meal: { id: number; name: string } | null; items: Item[]; quantity_grams: number | null; timestamp: string };
type Planned = Macros & { id: number; name: string; eaten: boolean; items: { ingredient: string; grams: number }[] };
type Today = { targets: Macros | null; eaten: Macros; meals: Planned[] };
type Draft = { ingredient: Ingredient; grams: string };

const KEYS = [["calories", "kcal"], ["proteins", "protein"], ["fats", "fat"], ["carbs", "carbs"]] as const;
const api = (path: string, init?: RequestInit) => fetch(`/api/modules/fitness/fit/${path}`, init);
const post = (path: string, body: unknown, method = "POST") => api(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const n = (v: number | undefined | null) => Math.round(v ?? 0);
const per = (i: Macros, grams: number): Macros => ({ calories: (i.calories * grams) / 100, proteins: (i.proteins * grams) / 100, fats: (i.fats * grams) / 100, carbs: (i.carbs * grams) / 100 });
const sum = (rows: Macros[]): Macros => rows.reduce((t, r) => ({ calories: t.calories + r.calories, proteins: t.proteins + r.proteins, fats: t.fats + r.fats, carbs: t.carbs + r.carbs }), { calories: 0, proteins: 0, fats: 0, carbs: 0 });
const line = (m: Partial<Macros>) => `${n(m.calories)} kcal · P ${n(m.proteins)} · F ${n(m.fats)} · C ${n(m.carbs)}`;

// Calories: scan products into your ingredients, compose a meal in grams, see the meal and the day against the plan.
export default function FitnessPanel() {
	const [today, setToday] = useState<Today>();
	const [records, setRecords] = useState<Rec[]>([]);
	const [mine, setMine] = useState<Ingredient[]>([]);
	const [scanning, setScanning] = useState(false);
	const [code, setCode] = useState("");
	const [manual, setManual] = useState<{ barcode: string; name: string; calories: string; proteins: string; fats: string; carbs: string }>();
	const [query, setQuery] = useState("");
	const [found, setFound] = useState<Ingredient[]>([]);
	const [draft, setDraft] = useState<Draft[]>([]);
	const [mealName, setMealName] = useState("");
	const [msg, setMsg] = useState("");

	const load = useCallback(() => {
		api("plan/today/").then(async (r) => (r.ok ? setToday(await r.json()) : setMsg(`FitHub: ${r.status}`)));
		api("nutrition/records/today/").then(async (r) => r.ok && setRecords(await r.json()));
		api("nutrition/ingredients/personal/").then(async (r) => r.ok && setMine(await r.json()));
	}, []);
	useEffect(load, [load]);

	const lookup = useCallback(async (barcode: string) => {
		setScanning(false);
		setCode("");
		const r = await post("nutrition/ingredients/from_barcode/", { barcode });
		const body = await r.json().catch(() => ({}));
		if (r.ok) {
			setMsg(`${r.status === 201 ? "Added" : "Already in your products"}: ${body.name}, ${n(body.calories)} kcal per 100 g.`);
			return load();
		}
		if (r.status === 404 || r.status === 422) {
			setMsg(r.status === 404 ? `Barcode ${barcode} is not in Open Food Facts. Enter the label values.` : `${body.name} has no nutrition facts. Enter the label values.`);
			return setManual({ barcode: body.barcode ?? barcode, name: body.name ?? "", calories: "", proteins: "", fats: "", carbs: "" });
		}
		setMsg(body.detail ?? `Lookup failed (${r.status}).`);
	}, [load]);

	const saveManual = async (e: React.FormEvent) => {
		e.preventDefault();
		if (!manual) return;
		const r = await post("nutrition/ingredients/", { ...manual, calories: +manual.calories, proteins: +manual.proteins || 0, fats: +manual.fats || 0, carbs: +manual.carbs || 0 });
		if (!r.ok) return setMsg(`Could not save (${r.status}).`);
		setManual(undefined);
		setMsg(`Added: ${manual.name}.`);
		load();
	};

	const search = async (q: string) => {
		setQuery(q);
		if (q.trim().length < 2) return setFound([]);
		const r = await api(`nutrition/ingredients/search/?q=${encodeURIComponent(q)}`);
		setFound(r.ok ? await r.json() : []);
	};
	const add = (ingredient: Ingredient) => setDraft((d) => (d.some((x) => x.ingredient.id === ingredient.id) ? d : [...d, { ingredient, grams: "" }]));
	const totals = sum(draft.map((d) => per(d.ingredient, +d.grams || 0)));
	const ready = draft.length > 0 && draft.every((d) => +d.grams > 0);

	const logMeal = async () => {
		const r = await post("nutrition/records/", { meal_name: mealName.trim() || "Meal", items: draft.map((d) => ({ ingredient_id: d.ingredient.id, grams: +d.grams })) });
		if (!r.ok) return setMsg(`Could not log the meal (${r.status}).`);
		setDraft([]);
		setMealName("");
		setMsg("Meal logged.");
		load();
	};
	const again = (rec: Rec) => {
		setMealName(rec.meal_name ?? "");
		setDraft(rec.items.map((i) => ({ ingredient: { id: i.ingredient_id, name: i.name, barcode: "", ...per(i, 10000 / i.grams) }, grams: String(i.grams) })));
	};
	const remove = async (rec: Rec) => {
		if (!confirm(`Delete "${rec.meal_name ?? rec.meal?.name}" from today?`)) return;
		await api(`nutrition/records/${rec.id}/`, { method: "DELETE" });
		load();
	};
	const eatPlanned = async (m: Planned) => {
		await post("nutrition/records/", { meal_id: m.id });
		load();
	};

	return (
		<>
			<section className="card">
				<h2>Today</h2>
				{KEYS.map(([k, label]) => {
					const eaten = today?.eaten[k] ?? 0;
					const target = today?.targets?.[k];
					return (
						<div key={k} className="meter">
							<span>{label}</span>
							<span className="bar"><i style={{ width: `${target ? Math.min(100, (eaten / target) * 100) : 0}%` }} className={target && eaten > target ? "over" : ""} /></span>
							<span><strong>{n(eaten)}</strong>{target ? <span className="muted"> / {n(target)}</span> : null}</span>
						</div>
					);
				})}
				{today && !today.targets && <p className="muted">No plan targets yet; totals only.</p>}
			</section>

			<section className="card form">
				<h2>Add a product</h2>
				{scanning ? (
					<Suspense fallback={<p className="muted">Starting camera…</p>}><Scanner onCode={lookup} onClose={() => setScanning(false)} /></Suspense>
				) : (
					<button type="button" onClick={() => setScanning(true)}>Scan barcode</button>
				)}
				<form className="row" onSubmit={(e) => { e.preventDefault(); if (code.trim()) lookup(code.trim()); }}>
					<input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" placeholder="or type the barcode" aria-label="Barcode" />
					<button type="submit" disabled={!code.trim()}>Look up</button>
				</form>
				{msg && <p className="muted">{msg}</p>}
				{manual && (
					<form onSubmit={saveManual}>
						<label>Name<input value={manual.name} onChange={(e) => setManual({ ...manual, name: e.target.value })} required /></label>
						<div className="grid4">
							{(["calories", "proteins", "fats", "carbs"] as const).map((k) => (
								<label key={k}>{k === "calories" ? "kcal" : k}<input value={manual[k]} onChange={(e) => setManual({ ...manual, [k]: e.target.value })} inputMode="decimal" required={k === "calories"} /></label>
							))}
						</div>
						<p className="muted">Per 100 g, from the label. Barcode {manual.barcode}.</p>
						<button type="submit">Save product</button> <button type="button" className="link" onClick={() => setManual(undefined)}>Cancel</button>
					</form>
				)}
			</section>

			<section className="card form">
				<h2>New meal</h2>
				<input value={query} onChange={(e) => search(e.target.value)} placeholder="Find an ingredient" aria-label="Find an ingredient" />
				{(query.trim().length >= 2 ? found : mine).map((i) => (
					<p key={i.id} className="row rowline">
						<span>{i.name}<br /><span className="muted">{line(i)} per 100 g</span></span>
						<button type="button" className="link" onClick={() => add(i)}>Add</button>
					</p>
				))}
				{query.trim().length < 2 && mine.length === 0 && <p className="muted">Scan a product to start your list.</p>}
				{draft.length > 0 && (
					<>
						<h2 className="sub">In this meal</h2>
						{draft.map((d, idx) => (
							<p key={d.ingredient.id} className="row rowline">
								<span>{d.ingredient.name}<br /><span className="muted">{+d.grams > 0 ? line(per(d.ingredient, +d.grams)) : "enter grams"}</span></span>
								<span className="row">
									<input className="grams" value={d.grams} onChange={(e) => setDraft(draft.map((x, j) => (j === idx ? { ...x, grams: e.target.value } : x)))} inputMode="decimal" placeholder="g" aria-label={`Grams of ${d.ingredient.name}`} />
									<button type="button" className="link" onClick={() => setDraft(draft.filter((_, j) => j !== idx))}>✕</button>
								</span>
							</p>
						))}
						<p><strong>{line(totals)}</strong></p>
						<input value={mealName} onChange={(e) => setMealName(e.target.value)} placeholder="Meal name, e.g. Breakfast" aria-label="Meal name" />
						<button type="button" onClick={logMeal} disabled={!ready}>Log meal</button>
					</>
				)}
			</section>

			<section className="card">
				<h2>Eaten today</h2>
				{records.length === 0 && <p className="muted">Nothing logged yet.</p>}
				{records.map((r) => {
					const planned = today?.meals.find((m) => m.id === r.meal?.id);
					return (
						<div key={r.id} className="rowline">
							<p className="row">
								<span>{r.meal_name ?? r.meal?.name}<br /><span className="muted">{line(r.items.length ? r : planned ?? r)}{r.quantity_grams ? ` · ${n(r.quantity_grams)} g` : ""}</span></span>
								<span>{r.items.length > 0 && <button type="button" className="link" onClick={() => again(r)}>Again</button>} <button type="button" className="link" onClick={() => remove(r)}>Delete</button></span>
							</p>
							{r.items.length > 0 && <p className="muted small">{r.items.map((i) => `${i.name} ${n(i.grams)} g`).join(" · ")}</p>}
						</div>
					);
				})}
			</section>

			{today && today.meals.length > 0 && (
				<section className="card">
					<h2>Planned today</h2>
					{today.meals.map((m) => (
						<p key={m.id} className="row rowline">
							<span className={m.eaten ? "muted" : ""}>{m.name}{m.eaten && " ✓"}<br /><span className="muted">{line(m)}</span></span>
							{!m.eaten && <button type="button" className="link" onClick={() => eatPlanned(m)}>Eaten</button>}
						</p>
					))}
				</section>
			)}
		</>
	);
}

import { Hono } from "hono";
import { tool } from "ai";
import { z } from "zod";
import { backendFetch, backendJson } from "../../worker/backend";
import type { ModuleTools } from "../server";

type Ctx = { Bindings: Env; Variables: { me: { email: string; id: string } } };
type Macros = { calories: number; proteins: number; fats: number; carbs: number };
type Today = { date: string; targets: (Macros & { warning?: string | null }) | null; eaten: Macros; meals: unknown[] };

const fit = (env: Env) => ({ base: env.FIT_URL, aud: "fit" });
// What the Fitness page may reach in FitHub. FitHub scopes every row to the token's user.
const ALLOWED = /^(nutrition\/(ingredients|records)|facts\/products|plan\/today)(\/|$)/;

// Mounted at /api/modules/fitness: /fit/<path> is FitHub's /api/<path>, called as the signed-in user.
export const routes = new Hono<Ctx>().all("/fit/*", async (c) => {
	const path = c.req.path.split("/fit/")[1] ?? "";
	if (!ALLOWED.test(path)) return c.notFound();
	const method = c.req.method;
	const r = await backendFetch(c.env, fit(c.env), c.get("me").email, `/api/${path}${new URL(c.req.url).search}`, {
		method,
		body: method === "GET" || method === "HEAD" ? undefined : await c.req.raw.arrayBuffer(),
		headers: { "content-type": c.req.header("content-type") ?? "application/json" },
	});
	return new Response(r.body, { status: r.status, headers: { "content-type": r.headers.get("content-type") ?? "application/json" } });
});

export async function dashboard(env: Env, email: string) {
	const { eaten, targets } = await backendJson<Today>(env, fit(env), email, "/api/plan/today/");
	return { eaten, targets };
}

export const tools: ModuleTools = ({ env, userId }) => ({
	fit_today: tool({
		description: "Today's nutrition from FitHub: targets, eaten totals, planned meals with their ingredients, supplements, activities",
		inputSchema: z.object({}),
		execute: () => backendJson<Today>(env, fit(env), userId, "/api/plan/today/"),
	}),
	fit_meals_today: tool({
		description: "Meals logged today in FitHub with their ingredients in grams and nutrients",
		inputSchema: z.object({}),
		execute: () => backendJson<unknown[]>(env, fit(env), userId, "/api/nutrition/records/today/"),
	}),
});

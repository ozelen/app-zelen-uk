import { Hono } from "hono";

type Ctx = { Bindings: Env; Variables: { me: { email: string; id: string } } };

// What the Moments page may reach on the Mac's review server.
const ALLOWED = /^(api\/(developed|applications|edit|bulk|agency|send|photo\/[0-9a-f]{40})|[et]\/[0-9a-f]{40})$/;

// Mounted at /api/modules/moments: /m/<path> is the review server on the Mac, behind a Cloudflare Tunnel.
// Access service token at the edge, the server's own key behind it (it refuses tunnel traffic without one).
export const routes = new Hono<Ctx>().all("/m/*", async (c) => {
	const path = c.req.path.split("/moments/m/")[1] ?? "";
	if (!ALLOWED.test(path)) return c.notFound();
	const method = c.req.method;
	const r = await fetch(new URL(`/${path}${new URL(c.req.url).search}`, c.env.MOMENTS_URL), {
		method,
		body: method === "GET" || method === "HEAD" ? undefined : await c.req.raw.arrayBuffer(),
		headers: {
			"CF-Access-Client-Id": c.env.FIN_ACCESS_CLIENT_ID,
			"CF-Access-Client-Secret": c.env.FIN_ACCESS_CLIENT_SECRET,
			authorization: `Bearer ${c.env.MOMENTS_KEY}`,
			"content-type": c.req.header("content-type") ?? "application/json",
		},
	}).catch(() => null);
	// The pipeline only runs while the Mac is awake.
	if (!r || r.status >= 520) return c.json({ error: "The Mac is not reachable. Is it awake?" }, 502);
	return new Response(r.body, { status: r.status, headers: { "content-type": r.headers.get("content-type") ?? "application/json", "cache-control": "no-store" } });
});

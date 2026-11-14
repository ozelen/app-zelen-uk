import { signUserToken } from "./tokens";

export type Backend = { base: string; aud: string };

// Call a Django backend as the user: Access service token at the edge, a Worker-minted user token behind it.
export async function backendFetch(env: Env, b: Backend, email: string, path: string, init: RequestInit = {}, params: Record<string, string | number | undefined> = {}) {
	const url = new URL(path, b.base);
	for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
	const headers = new Headers(init.headers);
	// One Access service token covers every backend; the FIN_ prefix is historical.
	headers.set("CF-Access-Client-Id", env.FIN_ACCESS_CLIENT_ID);
	headers.set("CF-Access-Client-Secret", env.FIN_ACCESS_CLIENT_SECRET);
	headers.set("authorization", `Bearer ${await signUserToken(env, email, b.aud)}`);
	return fetch(url, { ...init, headers });
}

export async function backendJson<T>(env: Env, b: Backend, email: string, path: string, params: Record<string, string | number | undefined> = {}, init: RequestInit = {}): Promise<T> {
	const r = await backendFetch(env, b, email, path, init, params);
	if (!r.ok) throw new Error(`${b.aud} ${path}: ${r.status} ${(await r.text()).slice(0, 200)}`);
	return r.status === 204 ? (undefined as T) : r.json<T>();
}

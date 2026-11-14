import { backendFetch, backendJson } from "../../worker/backend";

type Params = Record<string, string | number | undefined>;
const fin = (env: Env) => ({ base: env.FIN_URL, aud: "fin" });

export const finFetch = (env: Env, email: string, path: string, init: RequestInit = {}, params: Params = {}) => backendFetch(env, fin(env), email, path, init, params);
export const finJson = <T>(env: Env, email: string, path: string, params: Params = {}, init: RequestInit = {}) => backendJson<T>(env, fin(env), email, path, params, init);

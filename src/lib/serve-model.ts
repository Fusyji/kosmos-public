// Sirve los pesos del clasificador local del asistente desde R2 (`/modelos/<ruta>`, mismo origen que la app:
// sin CORS, sin tercero y con la versión fijada por los archivos subidos). Lo llama worker.ts antes de OpenNext.
// Son pesos públicos (el repositorio de Hugging Face lo es), así que la ruta no exige sesión.

type R2Object = { size: number; httpEtag: string; writeHttpMetadata(headers: Headers): void };
type R2ObjectBody = R2Object & { body: ReadableStream };
export type ModelBucket = { get(key: string): Promise<R2ObjectBody | null>; head(key: string): Promise<R2Object | null> };

export const MODEL_PREFIX = "/modelos/";

const NOT_FOUND = () => new Response("No encontrado", { status: 404 });

export async function serveModel(request: Request, bucket: ModelBucket | undefined): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response("Método no permitido", { status: 405, headers: { allow: "GET, HEAD" } });
  if (!bucket) return NOT_FOUND();
  let key: string;
  try {
    key = decodeURIComponent(new URL(request.url).pathname.slice(MODEL_PREFIX.length));
  } catch {
    return NOT_FOUND();
  }
  if (!key || key.split("/").some((p) => p === ".." || p === "")) return NOT_FOUND();

  const obj = request.method === "HEAD" ? await bucket.head(key) : await bucket.get(key);
  if (!obj) return NOT_FOUND();
  const headers = new Headers();
  obj.writeHttpMetadata(headers);
  headers.set("etag", obj.httpEtag);
  headers.set("content-length", String(obj.size)); // el navegador la usa para el porcentaje de descarga
  headers.set("cache-control", "public, max-age=31536000, immutable"); // los archivos no cambian: otra versión = otra ruta
  headers.set("x-content-type-options", "nosniff");
  return new Response(request.method === "HEAD" ? null : (obj as R2ObjectBody).body, { headers });
}

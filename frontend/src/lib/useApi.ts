import { useCallback, useEffect, useState } from "react";
import { api, apiUrl } from "./api";

const CACHE = "fithub-v1-api";

function mensaje(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "No se pudo cargar la información.";
}

async function guardarEnCache<T>(url: string, datos: T): Promise<void> {
  try {
    if (typeof caches === "undefined") return;
    const cache = await caches.open(CACHE);
    await cache.put(url, new Response(JSON.stringify(datos), { headers: { "Content-Type": "application/json" } }));
  } catch {
    /* caché no disponible: seguimos con datos en memoria */
  }
}

async function leerDeCache<T>(url: string): Promise<T | null> {
  try {
    if (typeof caches === "undefined") return null;
    const cache = await caches.open(CACHE);
    const respuesta = await cache.match(url);
    if (!respuesta) return null;
    return (await respuesta.json()) as T;
  } catch {
    return null;
  }
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const activar = () => setOnline(true);
    const desactivar = () => setOnline(false);
    window.addEventListener("online", activar);
    window.addEventListener("offline", desactivar);
    return () => {
      window.removeEventListener("online", activar);
      window.removeEventListener("offline", desactivar);
    };
  }, []);
  return online;
}

/** GET a la API con respaldo offline usando Cache Storage. */
export function useApi<T = any>(path: string | null, refreshKey = "") {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(path));
  const [error, setError] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);

  const load = useCallback(async () => {
    if (!path) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const datos = await api.get<T>(path);
      setData(datos);
      setFromCache(false);
      setError(null);
      void guardarEnCache(apiUrl(path), datos);
    } catch (e) {
      const guardados = await leerDeCache<T>(apiUrl(path));
      if (guardados !== null) {
        setData(guardados);
        setFromCache(true);
        setError(null);
      } else {
        setData(null);
        setFromCache(false);
        setError(mensaje(e));
      }
    } finally {
      setLoading(false);
    }
  }, [path, refreshKey]);

  useEffect(() => {
    void load();
  }, [load]);

  return { data, loading, error, fromCache, reload: load, setData };
}

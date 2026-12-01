import { useEffect, useState } from "react";
import Login from "./components/Login";
import Shell from "./components/Shell";
import {
  EVENTO_SESION_EXPIRADA, clearSession, getSession, saveSession, type Sesion,
} from "./lib/session";
import { ep } from "./lib/api";
import { useApi, useOnline } from "./lib/useApi";

export default function App() {
  const [sesion, setSesion] = useState<Sesion>(() => getSession());
  const [tick, setTick] = useState(0);
  const online = useOnline();
  const { data: health } = useApi<any>(ep.health, String(tick));

  useEffect(() => {
    const temporizador = window.setInterval(() => setTick((t) => t + 1), 30000);
    return () => window.clearInterval(temporizador);
  }, []);

  useEffect(() => {
    const expirar = () => {
      clearSession();
      setSesion({ role: null, socioId: null, token: null, usuario: null });
    };
    window.addEventListener(EVENTO_SESION_EXPIRADA, expirar);
    return () => window.removeEventListener(EVENTO_SESION_EXPIRADA, expirar);
  }, []);

  const entrar = (nueva: Sesion) => {
    saveSession(nueva);
    setSesion(nueva);
  };

  const salir = () => {
    clearSession();
    setSesion({ role: null, socioId: null, token: null, usuario: null });
  };

  const cambiarSocio = (id: number) => {
    const nueva: Sesion = { ...sesion, socioId: id };
    saveSession(nueva);
    setSesion(nueva);
  };

  if (!sesion.role) return <Login onLogin={entrar} health={health} online={online} />;

  return (
    <Shell
      session={sesion}
      health={health}
      online={online}
      setSocioId={cambiarSocio}
      onLogout={salir}
    />
  );
}

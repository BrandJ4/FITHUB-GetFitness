import { useState, type FormEvent } from "react";
import { ApiError, API_URL, api, ep } from "../lib/api";
import type { Sesion, Usuario } from "../lib/session";
import Icon from "./Icon";
import { Badge, Button, Field } from "./ui";

function Logo({ dark = false }: { dark?: boolean }) {
  return <div className={`logo ${dark ? "logo-dark" : ""}`}>F</div>;
}

interface LoginRespuesta {
  token: string;
  usuario: Usuario;
  expira_en_horas: number;
}

const CUENTAS_DEMO = [
  { label: "Administrador", email: "admin@fithub.pe" },
  { label: "Recepción", email: "recepcion@fithub.pe" },
  { label: "Entrenador", email: "entrenador@fithub.pe" },
  { label: "Socio", email: "70007919" },
];

export default function Login({
  onLogin, health, online,
}: { onLogin: (sesion: Sesion) => void; health: any; online: boolean }) {
  const [identificador, setIdentificador] = useState("admin@fithub.pe");
  const [password, setPassword] = useState("123456");
  const [error, setError] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [verPassword, setVerPassword] = useState(false);

  const dbOk = Boolean(health?.base_de_datos?.ok);
  const chainOk = Boolean(health?.fitchain?.valido);
  const estadoConexion = !online
    ? "Sin conexión"
    : !health
      ? "API no disponible"
      : dbOk
        ? "Base de datos OK"
        : "Base de datos no disponible";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!identificador.trim() || !password) {
      setError("Ingresa tu correo (o DNI) y tu contraseña.");
      return;
    }
    if (!online) {
      setError("Sin conexión con la API: no se puede validar la sesión.");
      return;
    }
    setError("");
    setEnviando(true);
    try {
      const datos = await api.post<LoginRespuesta>(ep.login, {
        email: identificador.trim(),
        password,
      });
      onLogin({
        role: datos.usuario.rol,
        socioId: datos.usuario.id_socio,
        token: datos.token,
        usuario: datos.usuario,
      });
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("Correo/DNI o contraseña incorrectos.");
      } else if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("No se pudo conectar con la API. Verifica que FastAPI esté activo.");
      }
    } finally {
      setEnviando(false);
    }
  };

  return (
    <main className="login-page">
      <div className="login-visual">
        <div className="login-brand"><Logo /><span>GET FITNESS GYM</span></div>
        <div className="visual-copy">
          <Badge tone="green">FitHub PWA · Conexión real con FastAPI</Badge>
          <h1>Todo tu gimnasio.<br />En un solo lugar.</h1>
          <p>Socios, membresías, rutinas, predicciones de abandono y FitChain Ledger conectados para un seguimiento verdaderamente personal.</p>
          <div className="visual-proof">
            <div className="avatar-stack"><span>AD</span><span>RC</span><span>EN</span></div>
            <p><strong>Información centralizada</strong><br />para todo el equipo de GET FITNESS GYM</p>
          </div>
        </div>
        <div className="visual-lines" />
      </div>
      <div className="login-panel">
        <form className="login-form" onSubmit={submit}>
          <div className="mobile-brand"><Logo dark /><span>FitHub</span></div>
          <div className="login-heading">
            <span className="eyebrow">BIENVENIDO A FITHUB</span>
            <h2>Inicia sesión</h2>
            <p>Accede con tu correo o DNI y tu contraseña personal.</p>
          </div>
          <div className="pill-row">
            <span className="api-pill">API: {API_URL}</span>
            <Badge tone={!online || !health ? "red" : dbOk ? "green" : "amber"}>
              {estadoConexion}
            </Badge>
            <Badge tone={chainOk ? "green" : "amber"}>FitChain {chainOk ? "íntegra" : "pendiente"}</Badge>
          </div>

          <Field label="Correo o DNI" hint="Si eres socio también puedes usar tu DNI de 8 dígitos.">
            <input
              type="text"
              autoComplete="username"
              value={identificador}
              onChange={(e) => setIdentificador(e.target.value)}
              placeholder="admin@fithub.pe o 40123456"
              required
            />
          </Field>
          <Field label="Contraseña">
            <div className="password-field">
              <input
                type={verPassword ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Tu contraseña"
                required
              />
              <button
                type="button"
                className="password-toggle"
                aria-label={verPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                onClick={() => setVerPassword((v) => !v)}
              >
                <Icon name={verPassword ? "eyeOff" : "eye"} size={17} />
              </button>
            </div>
          </Field>

          {error && <p className="message red">{error}</p>}

          <Button type="submit" icon="arrow" loading={enviando} disabled={!online}>
            Ingresar a mi espacio
          </Button>

          <div className="demo-role">
            <div>
              <strong>Cuentas de prueba</strong>
              <small>Contraseña 123456. Cada rol ve únicamente su espacio.</small>
            </div>
            <div className="role-grid">
              {CUENTAS_DEMO.map((cuenta) => (
                <button
                  type="button"
                  key={cuenta.email}
                  onClick={() => {
                    setIdentificador(cuenta.email);
                    setPassword("123456");
                    setError("");
                  }}
                >
                  {cuenta.label}
                </button>
              ))}
            </div>
          </div>

          <p className="privacy">
            {online ? "Sesión firmada por la API · " : "Modo offline · "}
            No compartas tu contraseña con otras personas.
          </p>
        </form>
      </div>
    </main>
  );
}

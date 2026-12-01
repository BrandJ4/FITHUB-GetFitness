/**
 * Código visual determinista derivado del ID del socio.
 * NO es una credencial: solo identifica visualmente al socio en pantalla.
 */
export default function Qr({ valor, size = 86 }: { valor: string | number; size?: number }) {
  const texto = String(valor);
  let h = 2166136261;
  for (let i = 0; i < texto.length; i++) {
    h ^= texto.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const n = 11;
  const finder = (x: number, y: number, ox: number, oy: number) =>
    x >= ox && x < ox + 3 && y >= oy && y < oy + 3 && (x === ox || x === ox + 2 || y === oy || y === oy + 2 || (x === ox + 1 && y === oy + 1));
  const celdas: boolean[] = [];
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      h ^= h << 13;
      h ^= h >>> 17;
      h ^= h << 5;
      const aleatorio = (h >>> 0) % 100 > 48;
      celdas.push(
        finder(x, y, 0, 0) || finder(x, y, n - 3, 0) || finder(x, y, 0, n - 3) || aleatorio,
      );
    }
  }
  return (
    <div className="qr-grid" style={{ width: size, height: size }} aria-label={`Código visual del socio ${texto}`}>
      {celdas.map((on, i) => <i key={i} className={on ? "on" : "off"} />)}
    </div>
  );
}

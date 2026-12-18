// Factura de un ingreso: adjuntar el archivo (PDF o foto) y leer el PDF para completar el ingreso solo.
//
// · Guardar: el archivo queda en Firestore, partido en pedazos (`ingresos_archivos/{id}` + `partes/{n}`), así no hace
//   falta activar otro servicio. Las fotos se achican antes de subir. Máximo 8 MB.
// · Leer: solo PDF con texto (las facturas electrónicas lo son). De ahí saca N° de factura, fecha, proveedor y las líneas
//   de productos: cada línea con un código que esté en el catálogo (código de barras o SKU) se toma con su cantidad.
//   Las líneas que no se reconocen se muestran para cargarlas a mano. Una foto o un PDF escaneado no se pueden leer.
(function () {
  'use strict';
  const PARTE = 700 * 1024;        // caracteres base64 por documento (Firestore admite ~1 MB por documento)
  const MAX_BYTES = 8 * 1024 * 1024;
  const PDFJS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
  const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

  // ── Archivo ──
  function aBase64(buf) {
    const b = new Uint8Array(buf); let s = '';
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
    return btoa(s);
  }
  function deBase64(t) {
    const s = atob(t), b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    return b;
  }
  // Las fotos se achican (lado mayor 1800 px, JPEG) para que pesen poco y se lean bien
  async function prepararArchivo(file) {
    if (!file) throw new Error('No hay archivo');
    if (/^image\//.test(file.type) && file.type !== 'image/gif') {
      try {
        const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = URL.createObjectURL(file); });
        const k = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(img.src);
        const blob = await new Promise(ok => c.toBlob(ok, 'image/jpeg', 0.82));
        if (blob && blob.size < file.size) return { buf: await blob.arrayBuffer(), tipo: 'image/jpeg', nombre: file.name.replace(/\.[^.]+$/, '') + '.jpg' };
      } catch (e) { /* si no se puede achicar, va como vino */ }
    }
    return { buf: await file.arrayBuffer(), tipo: file.type || 'application/octet-stream', nombre: file.name || 'factura' };
  }
  async function subir(fb, archId, ingresoId, file, quien) {
    const { buf, tipo, nombre } = await prepararArchivo(file);
    if (buf.byteLength > MAX_BYTES) throw new Error('El archivo pesa más de 8 MB');
    const b64 = aBase64(buf), partes = Math.ceil(b64.length / PARTE) || 1;
    const { db, doc, setDoc } = fb;
    for (let i = 0; i < partes; i++) await setDoc(doc(db, 'ingresos_archivos', archId, 'partes', String(i)), { d: b64.slice(i * PARTE, (i + 1) * PARTE) });
    const meta = { ingresoId, nombre, tipo, tam: buf.byteLength, partes, subido: new Date().toISOString(), subidoPor: quien || '' };
    await setDoc(doc(db, 'ingresos_archivos', archId), meta); // al final: si está, está completo
    return { id: archId, nombre, tipo, tam: buf.byteLength };
  }
  async function bajar(fb, archId) {
    const { db, doc, getDoc } = fb;
    const m = await getDoc(doc(db, 'ingresos_archivos', archId));
    if (!m.exists()) throw new Error('No se encontró el archivo');
    const meta = m.data(), pedazos = [];
    for (let i = 0; i < meta.partes; i++) {
      const p = await getDoc(doc(db, 'ingresos_archivos', archId, 'partes', String(i)));
      if (!p.exists()) throw new Error('El archivo está incompleto');
      pedazos.push(p.data().d);
    }
    return new Blob([deBase64(pedazos.join(''))], { type: meta.tipo || 'application/octet-stream' });
  }
  // Se abre la pestaña ya (si no, el celular la bloquea) y se completa cuando baja el archivo
  async function ver(fb, archId) {
    const w = window.open('', '_blank');
    if (w) w.document.write('<p style="font-family:sans-serif;padding:20px;">Abriendo la factura…</p>');
    try {
      const blob = await bajar(fb, archId), url = URL.createObjectURL(blob);
      if (w) w.location.href = url; else location.href = url;
      setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
    } catch (e) { if (w) w.close(); throw e; }
  }
  async function borrar(fb, archId) {
    const { db, doc, getDoc, deleteDoc } = fb;
    const m = await getDoc(doc(db, 'ingresos_archivos', archId)); if (!m.exists()) return;
    const n = m.data().partes || 0;
    await deleteDoc(doc(db, 'ingresos_archivos', archId));
    for (let i = 0; i < n; i++) await deleteDoc(doc(db, 'ingresos_archivos', archId, 'partes', String(i)));
  }

  // ── Leer el PDF ──
  let pdfjsP = null;
  function cargarPdfjs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!pdfjsP) pdfjsP = new Promise((ok, mal) => {
      const s = document.createElement('script'); s.src = PDFJS;
      s.onload = () => { try { window.pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER; ok(window.pdfjsLib); } catch (e) { mal(e); } };
      s.onerror = () => { pdfjsP = null; mal(new Error('No se pudo cargar el lector de PDF (¿sin internet?)')); };
      document.head.appendChild(s);
    });
    return pdfjsP;
  }
  // Texto del PDF en renglones (se arman por la altura de cada texto en la hoja)
  async function renglonesPdf(file) {
    const pdfjs = await cargarPdfjs();
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const out = [];
    for (let p = 1; p <= Math.min(pdf.numPages, 15); p++) {
      const tc = await (await pdf.getPage(p)).getTextContent();
      const filas = [];
      for (const it of tc.items) {
        const s = String(it.str || ''); if (!s.trim()) continue;
        const y = it.transform[5], x = it.transform[4];
        let f = filas.find(r => Math.abs(r.y - y) < 3);
        if (!f) { f = { y, partes: [] }; filas.push(f); }
        f.partes.push({ x, s });
      }
      filas.sort((a, b) => b.y - a.y);
      for (const f of filas) out.push(f.partes.sort((a, b) => a.x - b.x).map(q => q.s.trim()).join('  '));
    }
    return out;
  }

  // Interpreta los renglones. `buscar(codigo)` devuelve {nombre, talle, key, sku} si el código está en el catálogo.
  function analizar(renglones, buscar, proveedoresConocidos) {
    const texto = renglones.join('\n');
    const r = { factura: '', fecha: '', proveedor: '', cuit: '', items: [], sinReconocer: [], esTexto: texto.replace(/\s/g, '').length > 40 };
    // N° de factura: "Punto de Venta: 00003  Comp. Nro: 00012345" (factura electrónica) o "0003-00012345"
    let m = /Punto\s+de\s+Venta:?\s*(\d{1,5})[\s\S]{0,40}?Comp\.?\s*Nro:?\s*(\d{1,8})/i.exec(texto);
    if (m) r.factura = m[1].padStart(4, '0').slice(-5) + '-' + m[2].padStart(8, '0');
    else if ((m = /\b(\d{4,5})\s*-\s*(\d{8})\b/.exec(texto))) r.factura = m[1] + '-' + m[2];
    // Fecha de emisión (o la primera fecha)
    m = /Fecha\s+de\s+Emisi[oó]n:?\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/i.exec(texto) || /\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/.exec(texto);
    if (m) r.fecha = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    // Proveedor: primero uno de la lista que aparezca en la factura; si no, la primera "Razón Social" (la del que emite)
    const tn = texto.toLowerCase();
    const conocido = (proveedoresConocidos || []).filter(p => p && p.length >= 3).sort((a, b) => b.length - a.length).find(p => tn.includes(p.toLowerCase()));
    if (conocido) r.proveedor = conocido;
    else if ((m = /Raz[oó]n\s+Social:?\s*([^\n]+?)(?:\s{2,}|\n|Fecha|Domicilio|CUIT|$)/i.exec(texto))) r.proveedor = m[1].trim();
    if ((m = /CUIT:?\s*(\d{2}-?\d{8}-?\d)/i.exec(texto))) r.cuit = m[1];
    // Productos: renglones con un código del catálogo. La cantidad es el primer número del renglón que no sea el código
    // (en las facturas electrónicas viene como "2,00").
    const porKey = new Map();
    for (const linea of renglones) {
      const tokens = linea.split(/\s+/).map(t => t.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '')).filter(Boolean);
      let prod = null, cod = '';
      for (const t of tokens) {
        if (t.length < 5) continue;
        const p = buscar(t) || buscar(t.toUpperCase());
        if (p) { prod = p; cod = t; break; }
      }
      if (!prod) {
        // un renglón que parece de producto (tiene cantidad y precio) pero sin código conocido
        if (/\b\d{1,4}[,.]00\b/.test(linea) && /\$|\d{1,3}(\.\d{3})*,\d{2}/.test(linea) && !/\b(sub)?total\b|\biva\b|percep|\bimporte\b|\bneto\b|\bbonif/i.test(linea)) r.sinReconocer.push(linea.trim());
        continue;
      }
      const resto = linea.replace(cod, ' ');
      let cant = 0;
      const dec = /(?:^|\s)(\d{1,4})[,.]0{2,3}(?=\s|$)/.exec(resto);
      if (dec) cant = parseInt(dec[1], 10);
      else { const ent = /(?:^|\s)(\d{1,3})(?=\s|$)/.exec(resto); if (ent) cant = parseInt(ent[1], 10); }
      if (!(cant > 0)) cant = 1;
      const prev = porKey.get(prod.key);
      if (prev) prev.cantidad += cant; else porKey.set(prod.key, { ...prod, cantidad: cant, codigo: cod });
    }
    // Agrupado por producto (nombre), con sus talles
    const grupos = new Map();
    for (const v of porKey.values()) {
      if (!grupos.has(v.nombre)) grupos.set(v.nombre, { nombre: v.nombre, talles: [] });
      grupos.get(v.nombre).talles.push({ talle: v.talle || '(sin talle)', key: v.key, sku: v.sku || '', esperado: v.cantidad });
    }
    r.items = [...grupos.values()];
    return r;
  }

  async function leer(file, buscar, proveedores) {
    if (!file) throw new Error('No hay archivo');
    const esPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
    if (!esPdf) return { noSePuede: 'Las fotos no se pueden leer: queda adjunta, y los productos se cargan a mano.' };
    const renglones = await renglonesPdf(file);
    const r = analizar(renglones, buscar, proveedores);
    if (!r.esTexto) return { noSePuede: 'Este PDF es una imagen escaneada y no se puede leer: queda adjunto, y los productos se cargan a mano.' };
    return r;
  }

  window.FacturaIngreso = { subir, ver, bajar, borrar, leer, analizar, _test: { aBase64, deBase64 } };
})();

// Factura de un ingreso: adjuntar el archivo (PDF o foto) y leer el PDF para completar el ingreso solo.
//
// · Guardar: el archivo queda en Firestore, partido en pedazos (`ingresos_archivos/{id}` + `partes/{n}`), así no hace
//   falta activar otro servicio. Las fotos se achican antes de subir. Máximo 8 MB.
// · Leer: solo PDF con texto (las facturas electrónicas lo son). De ahí saca N° de factura, fecha, proveedor y las líneas
//   de productos: el código del proveedor se busca dentro de los SKU del catálogo y se elige la variante por color y talle.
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

  // ── Interpretar la factura ──
  // Cada proveedor arma sus códigos a su manera, pero el SKU del catálogo es casi siempre
  // MARCA (3 letras) + código del proveedor + talle:  ARE + 001430545 → ARE1430545,
  // JOM + TSPINW2641OM + talle US, HKA + 1162012 + RRCK + 6M (06.5), VLA + 26B0900 + NEG + 35.
  // Entonces se busca el código del renglón dentro de los SKU del catálogo (sin las 3 letras de la marca)
  // y después se elige la variante por color y talle.
  const sinAc = t => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const T_EU_US = { 39: '6', 40: '7', 40.5: '7M', 41: '8', 42: '8M', 42.5: '9', 43: '9M', 43.5: '10', 44: '10M', 44.5: '11', 45: '11M', 46: '12', 47: '13' };
  const normTalle = t => sinAc(t).toUpperCase().replace(/\s+/g, '').replace(/^0+(?=\d)/, '').replace(/[.,]5$/, 'M').replace(/(EU|ARG|AR|US)$/, '');
  let _mc = null, _mcDe = null;
  function crearMatcher(cat) {
    if (_mc && _mcDe === cat) return _mc;
    const vistos = new Map(), byCode = new Map(), cores = [];
    for (const [k, e] of Object.entries(cat || {})) {
      if (!e || !e.name || !e.canonical) continue;
      let ent = vistos.get(e.canonical);
      if (!ent) { ent = { nombre: String(e.name).trim(), talle: e.talle || '', key: e.canonical, sku: e.sku || '', n: sinAc(e.name).toUpperCase().trim() }; vistos.set(e.canonical, ent); }
      byCode.set(String(k).toUpperCase(), ent);
      if (e.sku) byCode.set(String(e.sku).toUpperCase(), ent);
      if (e.barcode) byCode.set(String(e.barcode).toUpperCase(), ent);
    }
    // Un SKU puede figurar dos veces (con el código de barras y con el SKU): vale el que usa la app al escanear el SKU
    const porSku = new Map();
    for (const ent of vistos.values()) {
      const s = String(ent.sku || '').toUpperCase(); if (!s || porSku.has(s)) continue;
      const dueño = cat[ent.sku] && vistos.get(cat[ent.sku].canonical);
      porSku.set(s, dueño || ent);
    }
    for (const [s, ent] of porSku) if (/^[A-Z]{3}/.test(s) && /\d/.test(s.slice(3))) cores.push([s.slice(3), ent]);
    cores.sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
    const coreExacto = new Map(); for (const [c, ent] of cores) if (!coreExacto.has(c)) coreExacto.set(c, ent);
    function conPrefijo(p) {
      let lo = 0, hi = cores.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (cores[m][0] < p) lo = m + 1; else hi = m; }
      const out = [];
      for (let i = lo; i < cores.length && cores[i][0].startsWith(p) && out.length < 400; i++) out.push(cores[i][1]);
      return out;
    }
    // Estilo Hoka (núcleo "1171928BCKT10M"): índice por color+talle, para encontrar SKUs cargados con un dígito de más/menos/distinto
    const porColorTalle = new Map();
    for (const [c, ent] of cores) {
      const mm = /^(\d{5,8})([A-Z]{2,6})(\d{1,2}M?)$/.exec(c); if (!mm) continue;
      const k = mm[2] + '|' + mm[3]; if (!porColorTalle.has(k)) porColorTalle.set(k, []);
      porColorTalle.get(k).push([mm[1], ent]);
    }
    _mc = { byCode, coreExacto, conPrefijo, porColorTalle }; _mcDe = cat;
    return _mc;
  }
  const PRECIO = /\d[\d.,]*[.,]\s?\d{2}(?!\d)/;
  function cantidadDe(l) {
    let m = /^\s*(\d{1,4})(?:\s*[.,]\s*0{1,2})?\s+(?:UN\b|[A-Z])/i.exec(l); if (m) return +m[1];   // "8 UN …", "3.00 BOTIN …"
    m = /\*\s*\*\s*\*\s*(\d{1,4})\s*[.,]\s*0{2}/.exec(l); if (m) return +m[1];                       // Hoka: "*** 3.00"
    m = /(?:^|\s)(\d{1,4})[,.]0{2,3}(?=\s|$)/.exec(l); if (m) return +m[1];
    return 0;
  }
  function talleDe(l) {
    const L = sinAc(l).toUpperCase();
    let m = /(\d{2}(?:\s*[.,]\s*5)?)\s*(EU|ARG|AR)\b/.exec(L); if (m) return { t: m[1].replace(/\s/g, ''), eu: m[2] === 'EU' };
    m = /\b(XXXL|XXL|XL|XS|XXS|S|M|L)\s+\d{1,3}[.,]\d{2}\b/.exec(L); if (m) return { t: m[1] };
    return null;
  }
  // Elige la variante del grupo por color (palabras del renglón en el nombre) y talle
  function elegir(grupo, linea, talle, talleFijo) {
    const pal = sinAc(linea).toUpperCase().split(/[^A-Z]+/).filter(w => w.length >= 3);
    let mejor = -1, cand = [];
    const porNombre = new Map(); grupo.forEach(e => { const k = e.n; if (!porNombre.has(k)) porNombre.set(k, []); porNombre.get(k).push(e); });
    for (const [nombre, es] of porNombre) {
      const n = es[0].n, sk = es[0].sku.toUpperCase();
      const p = pal.reduce((a, w) => a + (n.includes(w) ? 1 : 0) + (sk.includes(w) ? 1 : (w.length >= 4 && sk.includes(w.slice(0, 3)) ? 0.5 : 0)), 0);
      if (p > mejor) { mejor = p; cand = es; } else if (p === mejor) cand = cand.concat(es);
    }
    const nombres = [...new Set(cand.map(e => e.n))].map(n => cand.find(e => e.n === n).nombre);
    if (nombres.length > 1) return null; // no se sabe cuál de los colores
    if (cand.length > 1 && new Set(cand.map(e => normTalle(e.talle))).size === 1 && !talleFijo && !talle) return { e: cand[0] };
    if (talleFijo) { const e = cand.find(x => normTalle(x.talle) === normTalle(talleFijo)); if (e) return { e }; }
    if (!talle) return cand.length === 1 ? { e: cand[0] } : { nombre: nombres[0] };
    let e = cand.find(x => normTalle(x.talle) === normTalle(talle.t));
    if (e) return { e };
    const num = parseFloat(String(talle.t).replace(',', '.'));
    if (num >= 30 && cand.every(x => !x.talle || parseFloat(x.talle) < 20) && T_EU_US[num]) {
      e = cand.find(x => normTalle(x.talle) === T_EU_US[num]);
      if (e) return { e, convertido: `EU ${talle.t}` };
    }
    return { nombre: nombres[0], talle: talle.t + (talle.eu ? ' EU' : '') };
  }
  // ¿Difieren en un solo dígito (uno de más, de menos o cambiado)?
  function casiIgual(a, b) {
    if (a === b) return true;
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
    if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1);
    return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  }
  function reconocer(linea, mc) {
    const L = sinAc(linea).toUpperCase().replace(/^\s*\d{2}\s*\/\s*\d\s*-\s*\d{4,}\s+/, ''); // sin el "24/1-049107" de adelante (no es código de producto)
    // Hoka y similares: "1162012-RRCK-06.5" (a veces con espacios en el medio)
    const h = /(\d{6,7})\s*-\s*([A-Z]{2,6})\s*-\s*(\d{1,2})(?:\s*[.,]\s*(5))?/.exec(L);
    if (h) {
      const talle = h[3].replace(/^0+(?=\d)/, '') + (h[4] ? 'M' : '');
      const e = mc.coreExacto.get(h[1] + h[2] + talle);
      if (e) return { e, codigo: h[1] + '-' + h[2] };
      const g = mc.conPrefijo(h[1] + h[2]);
      if (g.length) { const r = elegir(g, linea, null, talle); if (r) return { ...r, codigo: h[1] + '-' + h[2], talle: r.e ? null : talle }; }
      // En el catálogo el SKU puede estar cargado con un dígito mal (ej. HKA116677DMVB en vez de 1176677): mismo color y talle, modelo casi igual
      const parecidos = (mc.porColorTalle.get(h[2] + '|' + talle) || []).filter(([mod]) => casiIgual(mod, h[1]));
      if (parecidos.length === 1) return { e: parecidos[0][1], codigo: h[1] + '-' + h[2], aviso: `en el catálogo el SKU es ${parecidos[0][1].sku}` };
      return null; // el código de la factura es claro: no se adivina con otros números del renglón
    }
    const tokens = L.split(/[\s/]+/).map(t => t.replace(/[^A-Z0-9]/g, '')).filter(t => t.length >= 5 && /\d/.test(t) && !/^\d{9,}$/.test(t) || /^\d{8,14}$/.test(t));
    let mejor = null;
    for (const t of tokens) {
      const t0 = t.replace(/^0+/, '');
      const ex = mc.byCode.get(t) || mc.byCode.get(t0) || mc.coreExacto.get(t) || mc.coreExacto.get(t0);
      if (ex) return { e: ex, codigo: t };
      for (const base of new Set([t, t0])) {
        if (base.length < 5) continue;
        for (let k = base.length; k >= Math.max(5, base.length - 4); k--) {
          const g = mc.conPrefijo(base.slice(0, k));
          if (g.length) { if (!mejor || k > mejor.k) mejor = { k, g, codigo: base.slice(0, k) }; break; }
        }
      }
    }
    if (!mejor) return null;
    const r = elegir(mejor.g, linea, talleDe(linea));
    return r ? { ...r, codigo: mejor.codigo } : null;
  }

  // Producto que todavía no está en el catálogo (se da de alta en Odoo después): se arma con lo que dice la factura
  const TIT = w => w.length <= 3 && /\d/.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase();
  function productoNuevo(linea) {
    let L = sinAc(linea).toUpperCase().replace(/\s+/g, ' ').trim();
    L = L.replace(/^\d{2}\s*\/\s*\d\s*-\s*\d{4,}\s+/, '');                                   // Hoka: "24/1-049107 "
    L = L.replace(/^\d{1,4}(?:\s*[.,]\s*0{1,2})?\s+(?:UN\s+)?/, '');                // "8 UN ", "3.00 "
    const corte = /\s(?:\*\s*\*\s*\*|\d[\d.]*,\d{2}|\d+\.\d{2}|\d{3,}\.)(?:\s|$)/.exec(L);   // primer precio/cantidad
    let d = (corte ? L.slice(0, corte.index) : L).trim();
    let codigo = '', talle = '', eu = false, color = '';
    const h = /^([MW])?\s*(.*?)\s*-?\s*(\d{6,7})\s*-\s*([A-Z]{2,6})\s*-\s*(\d{1,2})(?:\s*[.,]\s*(5))?$/.exec(d);
    if (h) {
      codigo = h[3] + '-' + h[4]; talle = h[5].replace(/^0+(?=\d)/, '') + (h[6] ? 'M' : '');
      d = [h[1] === 'M' ? 'Hombre' : h[1] === 'W' ? 'Mujer' : '', h[2]].filter(Boolean).join(' ');
      color = h[4];
    } else {
      let m = /\s(\d{2}(?:\.5)?)\s*(EU|ARG|AR)\b/.exec(' ' + d);
      if (m) { talle = m[1]; eu = m[2] === 'EU'; d = (' ' + d).replace(m[0], ' ').trim(); }
      else if ((m = /\s(XXXL|XXL|XL|XS|XXS|S|M|L)$/.exec(d))) { talle = m[1]; d = d.slice(0, m.index).trim(); }
      const toks = d.split(' ');
      const i = toks.findIndex(t => /\d/.test(t) && /^[A-Z0-9]{6,}$/.test(t) && !/^20\d{2}$/.test(t));
      if (i >= 0) {
        codigo = toks[i]; toks.splice(i, 1); d = toks.join(' ');
        // el código suele terminar con el talle ("TPOLW2615C37", "006442886XL"): se le saca
        // talle suelto antes del código ("FRUTILLA 30 23B0002")
        if (!talle && i > 0 && /^(1[6-9]|[2-4]\d)$/.test(toks[i - 1]) && i > 1 && /^[A-Z]{3,}$/.test(toks[i - 2])) { talle = toks[i - 1]; toks.splice(i - 1, 1); d = toks.join(' '); }
        if (talle) { const tt = talle.replace('.', ''); if (codigo.endsWith(tt) && codigo.length > tt.length + 4) codigo = codigo.slice(0, -tt.length); }
      }
      d = d.replace(/^ZAP\.?\s/, 'ZAPATILLA ').replace(/^ANT\.?\s/, 'ANTIPARRA ').replace(/^ACC\.?\s/, '');
    }
    d = d.replace(/\//g, ' ').replace(/\s+/g, ' ').trim();
    if (!d || d.length < 3) return null;
    return { nombre: d.split(' ').map(TIT).join(' ') + (color ? ' ' + color : ''), codigo, talle: talle ? talle + (eu ? ' EU' : '') : '' };
  }

  // Interpreta los renglones. `cat` es el catálogo de la app ({código: {name, sku, talle, canonical, barcode}}).
  function analizar(renglones, cat, proveedoresConocidos) {
    const texto = renglones.join('\n');
    const r = { factura: '', fecha: '', proveedor: '', cuit: '', items: [], nuevos: [], sinReconocer: [], aRevisar: 0, esTexto: texto.replace(/\s/g, '').length > 40 };
    // N° de factura: "Nº: 0020-00030891", "A00015-00028686", "Punto de Venta: 00003 Comp. Nro: 00012345"
    let m = /Punto\s+de\s+Venta:?\s*(\d{1,5})[\s\S]{0,40}?Comp\.?\s*Nro:?\s*(\d{1,8})/i.exec(texto);
    if (m) r.factura = m[1].padStart(5, '0') + '-' + m[2].padStart(8, '0');
    else if ((m = /(?:^|[^\d])(\d{4,5})\s*-\s*(\d{8})(?!\d)/.exec(texto))) r.factura = m[1] + '-' + m[2];
    // Fecha de emisión ("Fecha: 03/12/2026", "24 / 02 / 2026")
    m = /Fecha(?:\s+de\s+Emisi[oó]n)?\s*:?\s*(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(20\d{2})/i.exec(texto) || /(\d{1,2})\s*\/\s*(\d{1,2})\s*\/\s*(20\d{2})/.exec(texto);
    if (m) r.fecha = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
    // Proveedor: uno de la lista que aparezca; si no, la "Razón Social" o la primera "… S.A."/"S.R.L." de arriba (que no sea el cliente)
    const tn = sinAc(texto).toLowerCase();
    const conocido = (proveedoresConocidos || []).filter(p => p && p.length >= 3).sort((a, b) => b.length - a.length).find(p => tn.includes(sinAc(p).toLowerCase()));
    if (conocido) r.proveedor = conocido;
    else if ((m = /Raz[oó]n\s+Social:?\s*([^\n]+?)(?:\s{2,}|\n|Fecha|Domicilio|CUIT|$)/i.exec(texto)) && !/harris|todo tenis/i.test(m[1])) r.proveedor = m[1].trim();
    else {
      let mejorP = '';
      for (const l of renglones.slice(0, 15)) {
        const k = /([A-Z0-9][A-Z0-9 &.'-]{1,50}?\bS\s?\.?\s?(?:A|R\s?\.?\s?L)\s?\.?)(?=\s|$)/.exec(l);
        if (k && !/HARRIS|TODO TENIS/i.test(k[1]) && k[1].length > mejorP.length) mejorP = k[1];
      }
      if (mejorP) r.proveedor = mejorP.replace(/\s+/g, ' ').replace(/\bS\. A\./, 'S.A.').trim();
    }
    if ((m = /C\.?\s*U\.?\s*I\s*\.?\s*T\.?\s*:?\s*(\d{2}\s*-?\s*\d{8}\s*-?\s*\d)/i.exec(sinAc(texto)))) r.cuit = m[1].replace(/\s/g, '');
    // Productos
    const mc = crearMatcher(cat);
    const porKey = new Map(), porNombre = new Map();
    let pendiente = null; // renglón con cantidad y precio cuyo código vino en el renglón de abajo (pasa en algunas facturas)
    const sumar = (rec, cant, linea) => {
      if (rec.e) {
        const prev = porKey.get(rec.e.key);
        if (prev) prev.cantidad += cant; else porKey.set(rec.e.key, { ...rec.e, cantidad: cant, convertido: rec.convertido || '', aviso: rec.aviso || '' });
      } else {
        // se reconoció el producto pero no el talle (o el color): queda para elegir a mano
        const k = rec.nombre + '|' + (rec.talle || '?');
        const prev = porNombre.get(k);
        if (prev) prev.cantidad += cant; else porNombre.set(k, { nombre: rec.nombre, talle: rec.talle || '?', key: null, sku: '', cantidad: cant, linea });
      }
    };
    for (const linea of renglones) {
      const tienePrecio = PRECIO.test(linea), cant = cantidadDe(linea);
      if (tienePrecio && cant > 0 && !/\b(sub)?total\b|\biva\b|percep|\bimporte\b|\bneto\b|\bbonif|cotizaci|descuento|\bvto\b|\bc\.?a\.?e\b/i.test(sinAc(linea))) {
        if (pendiente) { r.sinReconocer.push(pendiente.linea.trim()); pendiente = null; }
        const rec = reconocer(linea, mc);
        if (rec) sumar(rec, cant, linea); else pendiente = { linea, cant, vueltas: 0 };
      } else if (pendiente) {
        const rec = !tienePrecio && reconocer(linea, mc);
        if (rec) { sumar(rec, pendiente.cant, pendiente.linea + ' ' + linea); pendiente = null; }
        else if (++pendiente.vueltas > 2) { r.sinReconocer.push(pendiente.linea.trim()); pendiente = null; }
      }
    }
    if (pendiente) r.sinReconocer.push(pendiente.linea.trim());
    // Agrupado por producto (nombre), con sus talles
    // Agrupado por artículo (SKU sin el talle), no solo por nombre: en algunos catálogos varios colores tienen el mismo nombre
    const baseSku = v => { const s = String(v.sku || '').toUpperCase(), t = String(v.talle || '').toUpperCase().replace(/\s/g, ''); return t && s.endsWith(t) ? s.slice(0, -t.length) : s; };
    const grupos = new Map();
    const agregar = (v, revisar) => {
      // sin talle reconocido: va con el artículo del mismo nombre que ya se armó
      const k = v.key ? v.nombre + '|' + baseSku(v) : ([...grupos.keys()].find(g => g.split('|')[0] === v.nombre) || v.nombre);
      if (!grupos.has(k)) grupos.set(k, { nombre: v.nombre, base: v.key ? baseSku(v) : '', talles: [] });
      grupos.get(k).talles.push({ talle: v.talle || '(sin talle)', key: v.key, sku: v.sku || '', esperado: v.cantidad, ...(revisar ? { revisar } : {}) });
      if (revisar) r.aRevisar++;
    };
    for (const v of porKey.values()) agregar(v, [v.convertido ? `talle pasado de ${v.convertido}` : '', v.aviso].filter(Boolean).join('; '));
    for (const v of porNombre.values()) agregar(v, 'no se reconoció el talle/color');
    r.items = [...grupos.values()];
    // si dos artículos distintos se llaman igual, se les agrega el código para distinguirlos
    const cuenta = {}; r.items.forEach(it => { if (it.base) cuenta[it.nombre] = (cuenta[it.nombre] || 0) + 1; });
    r.items.forEach(it => { if (cuenta[it.nombre] > 1 && it.base) it.nombre += ` (${it.base})`; delete it.base; });
    // Lo que no está en el catálogo: producto nuevo (agrupado por modelo, con sus talles)
    const nuevos = new Map(), quedan = [];
    for (const l of r.sinReconocer) {
      const pn = productoNuevo(l), cant = cantidadDe(l);
      if (!pn || !cant) { quedan.push(l); continue; }
      const k = pn.nombre + '|' + pn.codigo;
      if (!nuevos.has(k)) nuevos.set(k, { nombre: pn.nombre, codigo: pn.codigo, talles: [] });
      const g = nuevos.get(k), t = pn.talle || '(sin talle)', ya = g.talles.find(x => x.talle === t);
      if (ya) ya.esperado += cant; else g.talles.push({ talle: t, esperado: cant });
    }
    r.nuevos = [...nuevos.values()];
    r.sinReconocer = quedan;
    return r;
  }

  async function leer(file, cat, proveedores) {
    if (!file) throw new Error('No hay archivo');
    const esPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
    if (!esPdf) return { noSePuede: 'Las fotos no se pueden leer: queda adjunta, y los productos se cargan a mano.' };
    const renglones = await renglonesPdf(file);
    const r = analizar(renglones, cat, proveedores);
    if (!r.esTexto) return { noSePuede: 'Este PDF es una imagen escaneada y no se puede leer: queda adjunto, y los productos se cargan a mano.' };
    return r;
  }

  window.FacturaIngreso = { subir, ver, bajar, borrar, leer, analizar, _test: { aBase64, deBase64, renglonesPdf } };
})();

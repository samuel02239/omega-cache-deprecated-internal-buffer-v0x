/* ==========================================================================
   Comité de Jóvenes · núcleo compartido
   - Sistema de años (corte de año): cada año guarda sus datos aparte.
   - Firebase por módulo, fechas sin errores de zona horaria, moneda COP.
   - Encabezado, menú, notificaciones, ventanas de confirmación y exportación.
   ========================================================================== */
(function () {
    'use strict';

    const App = (window.App = {});

    /* ------------------------------------------------------------------
       CONSTANTES
       ------------------------------------------------------------------ */
    // Primer año del sistema. Sus datos viven en las rutas originales de
    // Firebase (payments, transactions, activities, cumpleanios), así que
    // todo lo registrado en 2026 sigue intacto y funcionando.
    App.BASE_YEAR = 2026;
    App.MESES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio',
        'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    App.MESES_CORTOS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
        'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];

    const PAGES = [
        { key: 'inicio', href: 'index.html', icon: 'fa-house', label: 'Inicio' },
        { key: 'calendario', href: 'calendario.html', icon: 'fa-calendar-days', label: 'Calendario' },
        { key: 'campamento', href: 'contabilidad.html', icon: 'fa-campground', label: 'Campamento' },
        { key: 'abonos', href: 'abonocampamento.html', icon: 'fa-hand-holding-dollar', label: 'Abonos' },
        { key: 'finanzas', href: 'Contabilidadyfina.html', icon: 'fa-scale-balanced', label: 'Finanzas' },
        { key: 'cumpleanos', href: encodeURI('cumpleaños.html'), icon: 'fa-cake-candles', label: 'Cumpleaños' }
    ];
    App.PAGES = PAGES;

    const LS_YEAR = 'cj_anio';
    const LS_THEME = 'cj_tema';
    const LS_USER = 'cj_usuario';

    /* ------------------------------------------------------------------
       UTILIDADES BÁSICAS
       ------------------------------------------------------------------ */
    App.esc = function (value) {
        if (value === null || value === undefined) return '';
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    };

    App.uid = function () {
        return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
    };

    App.num = function (v) {
        const n = typeof v === 'number' ? v : parseFloat(v);
        return isFinite(n) ? n : 0;
    };

    App.normalize = function (s) {
        return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    };

    /* ------------------------------------------------------------------
       FECHAS (siempre en hora local: evita que "2026-03-01" se muestre
       como 28 de febrero en Colombia, que era un error del sistema)
       ------------------------------------------------------------------ */
    const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

    App.isISODate = function (s) {
        const m = ISO_RE.exec(String(s || ''));
        if (!m) return false;
        const d = new Date(+m[1], +m[2] - 1, +m[3]);
        return d.getFullYear() === +m[1] && d.getMonth() === +m[2] - 1 && d.getDate() === +m[3];
    };

    App.parseDate = function (s) {
        if (!s) return null;
        if (s instanceof Date) return isNaN(s) ? null : s;
        const m = ISO_RE.exec(String(s));
        if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
        const d = new Date(s);
        return isNaN(d) ? null : d;
    };

    App.toISODate = function (date) {
        const d = date || new Date();
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    };

    App.today = function () { return App.toISODate(new Date()); };

    App.fmtDate = function (s, style) {
        const d = App.parseDate(s);
        if (!d) return '';
        if (style === 'long') return d.toLocaleDateString('es-CO', { day: 'numeric', month: 'long', year: 'numeric' });
        if (style === 'full') return d.toLocaleDateString('es-CO', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        if (style === 'daymonth') return d.getDate() + ' de ' + App.MESES[d.getMonth()].toLowerCase();
        if (style === 'datetime') return d.toLocaleString('es-CO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
    };

    /* ------------------------------------------------------------------
       MONEDA (pesos colombianos)
       ------------------------------------------------------------------ */
    const moneyFmt = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0, maximumFractionDigits: 2 });
    App.money = function (n) { return moneyFmt.format(App.num(n)).replace(/\u00a0/g, ' '); };

    /* ------------------------------------------------------------------
       SISTEMA DE AÑOS · CORTE DE AÑO
       - Por defecto se trabaja en el año actual del calendario.
       - Al llegar 2027 el sistema abre 2027 limpio automáticamente;
         2026 queda guardado y se puede consultar desde el selector.
       - También se puede elegir el año siguiente por adelantado.
       ------------------------------------------------------------------ */
    App.realYear = function () { return new Date().getFullYear(); };

    function readStoredYear() {
        try {
            const raw = JSON.parse(localStorage.getItem(LS_YEAR) || 'null');
            if (!raw || !raw.y) return null;
            // Si la elección se hizo en un año anterior, al cambiar de año
            // se vuelve al año actual (así 2027 arranca limpio por sí solo).
            if (raw.at < App.realYear()) return null;
            return raw.y;
        } catch (e) { return null; }
    }

    let currentYear = (function () {
        const param = parseInt(new URLSearchParams(location.search).get('anio'), 10);
        const max = App.realYear() + 1;
        if (param >= App.BASE_YEAR && param <= max) return param;
        const stored = readStoredYear();
        if (stored && stored >= App.BASE_YEAR && stored <= max) return stored;
        return Math.max(App.realYear(), App.BASE_YEAR);
    })();

    App.year = function () { return currentYear; };

    App.availableYears = function () {
        const years = [];
        const last = Math.max(App.realYear() + 1, currentYear);
        for (let y = App.BASE_YEAR; y <= last; y++) years.push(y);
        return years;
    };

    App.setYear = function (y) {
        y = parseInt(y, 10);
        localStorage.setItem(LS_YEAR, JSON.stringify({ y: y, at: App.realYear() }));
        const url = new URL(location.href);
        url.searchParams.delete('anio');
        location.href = url.toString();
    };

    // Los datos de todos los años siguen en los mismos nodos de Firebase
    // (payments, transactions, activities, cumpleanios), así funcionan con
    // las reglas de seguridad actuales. Cada registro pertenece a un año:
    //  - registros con fecha (actividades, transacciones): el año de su fecha;
    //  - inscritos y cumpleaños: el campo "anio". Los registros antiguos que
    //    no lo tienen pertenecen a 2026.
    App.recordYear = function (rec) {
        const y = rec && parseInt(rec.anio, 10);
        return y >= 2000 ? y : App.BASE_YEAR;
    };
    App.dateYear = function (iso) {
        const y = parseInt(String(iso || '').slice(0, 4), 10);
        return y >= 1900 ? y : null;
    };
    App.isCurrentYearRecord = function (rec) { return App.recordYear(rec) === currentYear; };
    App.isCurrentYearDate = function (iso) { return App.dateYear(iso) === currentYear; };

    App.isArchiveYear = function () { return currentYear < App.realYear(); };
    App.yearMin = function () { return currentYear + '-01-01'; };
    App.yearMax = function () { return currentYear + '-12-31'; };
    // Fecha por defecto para formularios: hoy si estamos en el año, si no 1 de enero.
    App.defaultDate = function () {
        const t = App.today();
        return t.slice(0, 4) === String(currentYear) ? t : (currentYear < App.realYear() ? currentYear + '-12-31' : currentYear + '-01-01');
    };

    /* ------------------------------------------------------------------
       FIREBASE (una app con nombre por módulo, para poder usar varias
       bases en la misma página, por ejemplo en el inicio)
       ------------------------------------------------------------------ */
    const fbApps = {};
    App.db = function (name) {
        if (!window.firebase) throw new Error('Firebase no está cargado');
        if (!fbApps[name]) {
            const cfg = window.FIREBASE_CONFIGS && window.FIREBASE_CONFIGS[name];
            if (!cfg) throw new Error('Configuración de Firebase no encontrada: ' + name);
            const existing = firebase.apps.find(function (a) { return a.name === name; });
            fbApps[name] = existing || firebase.initializeApp(cfg, name);
        }
        return fbApps[name].database();
    };

    // Convierte un snapshot en arreglo, usando la clave de Firebase como id
    // si el registro no tiene id (evita que editar/eliminar falle).
    App.snapToList = function (snapshot) {
        const list = [];
        snapshot.forEach(function (child) {
            const v = child.val();
            if (v && typeof v === 'object') {
                list.push(Object.assign({}, v, { id: v.id !== undefined && v.id !== null && v.id !== '' ? v.id : child.key, _key: child.key }));
            }
        });
        return list;
    };

    App.watchConnection = function (db) {
        db.ref('.info/connected').on('value', function (snap) {
            const pill = document.getElementById('syncPill');
            if (!pill) return;
            const ok = snap.val() === true;
            pill.hidden = false;
            pill.className = 'sync-pill ' + (ok ? 'is-online' : 'is-offline');
            pill.innerHTML = ok
                ? '<i class="fas fa-circle"></i><span>En línea</span>'
                : '<i class="fas fa-circle"></i><span>Sin conexión</span>';
            pill.title = ok ? 'Conectado: los cambios se guardan en tiempo real' : 'Sin conexión: los cambios se enviarán al reconectar';
        });
    };

    /* ------------------------------------------------------------------
       TEMA CLARO / OSCURO
       ------------------------------------------------------------------ */
    function applyTheme(theme) {
        document.documentElement.setAttribute('data-theme', theme);
        const btn = document.getElementById('themeBtn');
        if (btn) btn.innerHTML = theme === 'dark' ? '<i class="fas fa-sun"></i>' : '<i class="fas fa-moon"></i>';
    }
    App.theme = function () { return document.documentElement.getAttribute('data-theme') || 'light'; };
    App.toggleTheme = function () {
        const next = App.theme() === 'dark' ? 'light' : 'dark';
        localStorage.setItem(LS_THEME, next);
        applyTheme(next);
        document.dispatchEvent(new CustomEvent('themechange', { detail: next }));
    };
    applyTheme(localStorage.getItem(LS_THEME) || localStorage.getItem('campamento_theme') || 'light');

    /* ------------------------------------------------------------------
       USUARIO (nombre de quien registra los cambios)
       ------------------------------------------------------------------ */
    App.userName = function () {
        return localStorage.getItem(LS_USER) || localStorage.getItem('campamento_user') || '';
    };
    App.ensureUser = async function () {
        let name = App.userName();
        if (name) return name;
        name = await App.prompt({
            title: '¿Quién está registrando?',
            message: 'Escribe tu nombre. Se guarda en este dispositivo para identificar quién hace cada cambio.',
            placeholder: 'Tu nombre',
            confirmText: 'Guardar'
        });
        name = (name || '').trim() || 'Usuario';
        localStorage.setItem(LS_USER, name);
        renderUserChip();
        return name;
    };
    App.changeUser = async function () {
        const name = await App.prompt({
            title: 'Cambiar nombre',
            message: 'Nombre que se guardará en los registros que hagas desde este dispositivo.',
            value: App.userName(),
            placeholder: 'Tu nombre',
            confirmText: 'Guardar'
        });
        if (name !== null && name.trim()) {
            localStorage.setItem(LS_USER, name.trim());
            renderUserChip();
            App.toast('Nombre actualizado', 'success');
        }
    };

    /* ------------------------------------------------------------------
       NOTIFICACIONES
       ------------------------------------------------------------------ */
    App.toast = function (message, type, timeout) {
        type = type || 'info';
        let stack = document.getElementById('toastStack');
        if (!stack) {
            stack = document.createElement('div');
            stack.id = 'toastStack';
            stack.className = 'toast-stack';
            stack.setAttribute('aria-live', 'polite');
            document.body.appendChild(stack);
        }
        const icons = { success: 'fa-circle-check', error: 'fa-circle-xmark', warning: 'fa-triangle-exclamation', info: 'fa-circle-info' };
        const el = document.createElement('div');
        el.className = 'toast toast--' + type;
        el.innerHTML = '<i class="fas ' + (icons[type] || icons.info) + '"></i><span>' + App.esc(message) + '</span>';
        stack.appendChild(el);
        requestAnimationFrame(function () { el.classList.add('is-visible'); });
        setTimeout(function () {
            el.classList.remove('is-visible');
            setTimeout(function () { el.remove(); }, 300);
        }, timeout || 3200);
    };

    /* ------------------------------------------------------------------
       VENTANAS MODALES
       ------------------------------------------------------------------ */
    // Abre un modal genérico. Devuelve { el, body, close }.
    App.openModal = function (opts) {
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay is-open';
        overlay.innerHTML =
            '<div class="modal ' + (opts.size ? 'modal--' + opts.size : '') + '" role="dialog" aria-modal="true">' +
            '<div class="modal__header"><h3>' + (opts.icon ? '<i class="fas ' + opts.icon + '"></i> ' : '') + App.esc(opts.title || '') + '</h3>' +
            '<button class="icon-btn modal__close" type="button" aria-label="Cerrar"><i class="fas fa-xmark"></i></button></div>' +
            '<div class="modal__body"></div>' +
            (opts.footer !== false ? '<div class="modal__footer"></div>' : '') +
            '</div>';
        const body = overlay.querySelector('.modal__body');
        if (typeof opts.content === 'string') body.innerHTML = opts.content;
        else if (opts.content) body.appendChild(opts.content);
        const footer = overlay.querySelector('.modal__footer');
        let closed = false;
        function close() {
            if (closed) return;
            closed = true;
            overlay.classList.remove('is-open');
            document.removeEventListener('keydown', onKey);
            setTimeout(function () { overlay.remove(); }, 200);
            if (opts.onClose) opts.onClose();
        }
        function onKey(e) { if (e.key === 'Escape') close(); }
        overlay.querySelector('.modal__close').addEventListener('click', close);
        overlay.addEventListener('mousedown', function (e) { if (e.target === overlay) close(); });
        document.addEventListener('keydown', onKey);
        (opts.buttons || []).forEach(function (b) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'btn ' + (b.className || 'btn--ghost');
            btn.innerHTML = (b.icon ? '<i class="fas ' + b.icon + '"></i> ' : '') + App.esc(b.text);
            btn.addEventListener('click', function () { b.onClick ? b.onClick(close, btn) : close(); });
            footer.appendChild(btn);
        });
        document.body.appendChild(overlay);
        const first = overlay.querySelector('input, select, textarea');
        if (first) setTimeout(function () { first.focus(); }, 50);
        return { el: overlay, body: body, close: close };
    };

    App.confirm = function (opts) {
        if (typeof opts === 'string') opts = { message: opts };
        return new Promise(function (resolve) {
            let answered = false;
            App.openModal({
                title: opts.title || 'Confirmar',
                icon: opts.danger ? 'fa-triangle-exclamation' : 'fa-circle-question',
                size: 'sm',
                content: '<p class="modal__message">' + App.esc(opts.message || '') + '</p>',
                onClose: function () { if (!answered) resolve(false); },
                buttons: [
                    { text: opts.cancelText || 'Cancelar', className: 'btn--ghost' },
                    {
                        text: opts.confirmText || 'Aceptar',
                        className: opts.danger ? 'btn--danger' : 'btn--primary',
                        icon: opts.danger ? 'fa-trash' : 'fa-check',
                        onClick: function (close) { answered = true; resolve(true); close(); }
                    }
                ]
            });
        });
    };

    App.prompt = function (opts) {
        return new Promise(function (resolve) {
            let answered = false;
            const m = App.openModal({
                title: opts.title || 'Ingresar dato',
                icon: 'fa-pen',
                size: 'sm',
                content: '<p class="modal__message">' + App.esc(opts.message || '') + '</p>' +
                    '<div class="field"><input class="input" type="text" id="appPromptInput" placeholder="' + App.esc(opts.placeholder || '') + '" value="' + App.esc(opts.value || '') + '"></div>',
                onClose: function () { if (!answered) resolve(null); },
                buttons: [
                    { text: 'Cancelar', className: 'btn--ghost' },
                    { text: opts.confirmText || 'Aceptar', className: 'btn--primary', icon: 'fa-check', onClick: submit }
                ]
            });
            const input = m.el.querySelector('#appPromptInput');
            function submit(close) { answered = true; resolve(input.value); (close || m.close)(); }
            input.addEventListener('keydown', function (e) { if (e.key === 'Enter') submit(); });
        });
    };

    /* ------------------------------------------------------------------
       EXPORTAR / IMPRIMIR
       ------------------------------------------------------------------ */
    // Descarga Excel (si la librería XLSX está cargada) o CSV como respaldo.
    App.exportRows = function (rows, sheetName, fileBase) {
        if (!rows || !rows.length) { App.toast('No hay datos para exportar', 'warning'); return; }
        const fileName = fileBase + '_' + App.today();
        if (window.XLSX) {
            const ws = XLSX.utils.json_to_sheet(rows);
            ws['!cols'] = Object.keys(rows[0]).map(function (k) {
                const longest = rows.reduce(function (m, r) { return Math.max(m, String(r[k] === undefined ? '' : r[k]).length); }, k.length);
                return { wch: Math.min(Math.max(longest + 2, 10), 45) };
            });
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, (sheetName || 'Datos').slice(0, 31));
            XLSX.writeFile(wb, fileName + '.xlsx');
        } else {
            const keys = Object.keys(rows[0]);
            const csv = [keys.join(';')].concat(rows.map(function (r) {
                return keys.map(function (k) { return '"' + String(r[k] === undefined ? '' : r[k]).replace(/"/g, '""') + '"'; }).join(';');
            })).join('\r\n');
            App.download('\ufeff' + csv, fileName + '.csv', 'text/csv;charset=utf-8');
        }
        App.toast('Archivo descargado', 'success');
    };

    App.download = function (content, fileName, mime) {
        const blob = new Blob([content], { type: mime || 'application/octet-stream' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = fileName;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    };

    // Abre una ventana de impresión con el logo y estilos de documento.
    App.printDocument = function (title, html) {
        const logo = new URL('assets/img/logo.png', location.href).href;
        const w = window.open('', '_blank');
        if (!w) { App.toast('Permite las ventanas emergentes para imprimir', 'warning'); return; }
        w.document.write('<!DOCTYPE html><html lang="es"><head><meta charset="UTF-8"><title>' + App.esc(title) + '</title>' +
            '<style>' +
            '*{box-sizing:border-box}body{font-family:"Segoe UI",Arial,sans-serif;color:#0f172a;margin:0;padding:28px 34px;font-size:13px}' +
            '.doc-head{display:flex;align-items:center;justify-content:space-between;border-bottom:3px solid #0d4ea6;padding-bottom:12px;margin-bottom:18px;gap:16px}' +
            '.doc-head img{height:64px}.doc-head h1{font-size:20px;margin:0;color:#0d4ea6}.doc-head p{margin:2px 0 0;color:#64748b}' +
            'h2{font-size:15px;color:#0d4ea6;margin:18px 0 8px}table{width:100%;border-collapse:collapse;margin:8px 0 14px}' +
            'th,td{border:1px solid #cbd5e1;padding:6px 8px;text-align:left;vertical-align:top}th{background:#e8f0fb;color:#0a2f6b}' +
            '.num{text-align:right;white-space:nowrap}.pos{color:#15803d}.neg{color:#b91c1c}.tot td{font-weight:700;background:#f1f5f9}' +
            '.kpis{display:flex;gap:10px;flex-wrap:wrap;margin:6px 0 14px}.kpi{flex:1;min-width:130px;border:1px solid #cbd5e1;border-radius:8px;padding:8px 10px}' +
            '.kpi small{display:block;color:#64748b}.kpi b{font-size:16px}.foot{margin-top:28px;color:#64748b;font-size:11px;border-top:1px solid #e2e8f0;padding-top:8px}' +
            '.firmas{display:flex;gap:40px;margin-top:50px}.firmas div{flex:1;border-top:1px solid #0f172a;padding-top:6px;text-align:center}' +
            '@media print{body{padding:0}}' +
            '</style></head><body>' +
            '<div class="doc-head"><div><h1>' + App.esc(title) + '</h1><p>Comité de Jóvenes · IPUC Unánimes · Año ' + currentYear + '</p></div><img src="' + logo + '" alt="Logo"></div>' +
            html +
            '<div class="foot">Generado el ' + new Date().toLocaleString('es-CO') + (App.userName() ? ' por ' + App.esc(App.userName()) : '') + '</div>' +
            '</body></html>');
        w.document.close();
        w.onload = function () { w.focus(); w.print(); };
        setTimeout(function () { try { w.focus(); w.print(); } catch (e) { /* ignorado */ } }, 700);
    };

    /* ------------------------------------------------------------------
       ENCABEZADO, MENÚ, AVISO DE AÑO Y PIE DE PÁGINA
       ------------------------------------------------------------------ */
    function renderUserChip() {
        const chip = document.getElementById('userChip');
        if (!chip) return;
        const name = App.userName();
        chip.innerHTML = '<i class="fas fa-user"></i><span>' + App.esc(name || 'Identificarme') + '</span>';
    }

    App.renderShell = function (pageKey) {
        // Encabezado
        const header = document.getElementById('appHeader');
        if (header) {
            const yearOptions = App.availableYears().map(function (y) {
                let label = String(y);
                if (y < App.realYear()) label += ' · archivo';
                else if (y > App.realYear()) label += ' · nuevo';
                return '<option value="' + y + '"' + (y === currentYear ? ' selected' : '') + '>' + label + '</option>';
            }).join('');
            header.className = 'app-header';
            header.innerHTML =
                '<div class="app-header__inner">' +
                '<a class="brand" href="index.html" title="Inicio"><span class="brand__logo"><img src="assets/img/logo.png" alt="IPUC · Unánimes"></span>' +
                '<span class="brand__text"><strong>Comité de Jóvenes</strong><small>Sistema de gestión</small></span></a>' +
                '<nav class="app-nav" id="appNav" aria-label="Secciones">' +
                PAGES.map(function (p) {
                    return '<a href="' + p.href + '" class="app-nav__link' + (p.key === pageKey ? ' is-active' : '') + '"' + (p.key === pageKey ? ' aria-current="page"' : '') + '><i class="fas ' + p.icon + '"></i><span>' + p.label + '</span></a>';
                }).join('') +
                '</nav>' +
                '<div class="app-header__tools">' +
                '<label class="year-picker" title="Año de trabajo (corte de año)"><i class="fas fa-calendar-check"></i><select id="yearSelect" aria-label="Año de trabajo">' + yearOptions + '</select></label>' +
                '<span class="sync-pill" id="syncPill" hidden></span>' +
                '<button class="user-chip" id="userChip" type="button" title="Nombre de quien registra"></button>' +
                '<button class="icon-btn" id="themeBtn" type="button" title="Tema claro / oscuro"></button>' +
                '<button class="icon-btn nav-toggle" id="navToggle" type="button" aria-label="Abrir menú"><i class="fas fa-bars"></i></button>' +
                '</div></div>';

            document.getElementById('yearSelect').addEventListener('change', function () {
                const y = parseInt(this.value, 10);
                const msg = y > App.realYear()
                    ? 'Vas a abrir el año ' + y + '. Empezará limpio para registrar datos nuevos. Lo del año ' + App.realYear() + ' queda guardado y puedes volver cuando quieras.'
                    : 'Vas a cambiar al año ' + y + '. Todos los datos de cada año quedan guardados por separado.';
                App.confirm({ title: 'Cambiar a ' + y, message: msg, confirmText: 'Ir a ' + y }).then(function (ok) {
                    if (ok) App.setYear(y); else document.getElementById('yearSelect').value = currentYear;
                });
            });
            document.getElementById('themeBtn').addEventListener('click', App.toggleTheme);
            document.getElementById('userChip').addEventListener('click', App.changeUser);
            document.getElementById('navToggle').addEventListener('click', function () {
                header.classList.toggle('nav-open');
            });
            applyTheme(App.theme());
            renderUserChip();
        }

        // Aviso del año que se está viendo
        const banner = document.getElementById('yearBanner');
        if (banner) {
            if (currentYear < App.realYear()) {
                banner.className = 'year-banner year-banner--archive';
                banner.innerHTML = '<i class="fas fa-box-archive"></i><div><strong>Estás viendo el archivo del año ' + currentYear + '.</strong> Todo quedó guardado y aún se puede consultar o corregir.</div>' +
                    '<button class="btn btn--sm btn--primary" type="button" data-goto-year="' + App.realYear() + '">Ir a ' + App.realYear() + '</button>';
            } else if (currentYear > App.realYear()) {
                banner.className = 'year-banner year-banner--new';
                banner.innerHTML = '<i class="fas fa-seedling"></i><div><strong>Estás trabajando en el año ' + currentYear + ' por adelantado.</strong> Empieza limpio; los datos de ' + App.realYear() + ' siguen guardados.</div>' +
                    '<button class="btn btn--sm btn--ghost" type="button" data-goto-year="' + App.realYear() + '">Volver a ' + App.realYear() + '</button>';
            } else {
                banner.hidden = true;
            }
            banner.querySelectorAll('[data-goto-year]').forEach(function (b) {
                b.addEventListener('click', function () { App.setYear(b.getAttribute('data-goto-year')); });
            });
        }

        // Año en textos marcados
        document.querySelectorAll('[data-year]').forEach(function (el) { el.textContent = currentYear; });
        if (/\b20\d{2}\b/.test(document.title)) document.title = document.title.replace(/\b20\d{2}\b/, currentYear);
        else document.title = document.title + ' · ' + currentYear;

        // Pie de página
        const footer = document.getElementById('appFooter');
        if (footer) {
            footer.className = 'app-footer';
            footer.innerHTML =
                '<div class="app-footer__inner">' +
                '<div class="app-footer__brand"><img src="assets/img/logo.png" alt="Logo"><p>“Completad mi gozo, sintiendo lo mismo, teniendo el mismo amor, unánimes, sintiendo una misma cosa.” <b>Filipenses 2:2</b></p></div>' +
                '<div class="app-footer__meta">© ' + currentYear + ' Comité de Jóvenes · IPUC · Dios siempre tiene el control</div>' +
                '</div>';
        }
    };
})();

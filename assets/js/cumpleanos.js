/* ==========================================================================
   Cumpleaños de jóvenes
   Correcciones respecto a la versión anterior:
   - Un registro con fecha vacía o inválida rompía todo el calendario
     (error en split). Ahora se muestra aparte para corregirlo.
   - Registros sin campo "id" no se podían editar ni eliminar: ahora se usa
     la clave de Firebase.
   - La fecha máxima usaba UTC (después de las 7 p. m. permitía "mañana").
   - El ícono del mes con más cumpleaños no existía (fa-calendar-star).
   - Los nombres se mostraban sin escapar (podían romper la página).
   - Cada año guarda su lista: al pasar a 2027 empieza limpio y se puede
     importar la lista del año anterior con un clic.
   ========================================================================== */
(function () {
    'use strict';
    App.renderShell('cumpleanos');

    const db = App.db('cumpleanos');
    App.watchConnection(db);
    const REF = db.ref('cumpleanios');
    const YEAR = App.year();
    const TODAY = App.parseDate(App.today());

    let todos = [];       // todos los registros (todos los años)
    let personas = [];    // registros válidos del año seleccionado
    let incompletos = []; // registros del año con datos inválidos

    const $ = function (id) { return document.getElementById(id); };
    const nombreInput = $('nombre');
    const fechaInput = $('fecha');

    // Fecha máxima = hoy (en hora local) y mínima razonable
    fechaInput.max = App.today();
    fechaInput.min = '1920-01-01';
    fechaInput.value = '2000-01-01';

    // Opciones del filtro de mes
    $('filtroMes').innerHTML += App.MESES.map(function (m, i) { return '<option value="' + (i + 1) + '">' + m + '</option>'; }).join('');

    /* ---------- Cálculos ---------- */
    function mesDe(p) { return parseInt(p.fecha.slice(5, 7), 10); }
    function diaDe(p) { return parseInt(p.fecha.slice(8, 10), 10); }

    function edadActual(fecha) {
        const nac = App.parseDate(fecha);
        let edad = TODAY.getFullYear() - nac.getFullYear();
        const m = TODAY.getMonth() - nac.getMonth();
        if (m < 0 || (m === 0 && TODAY.getDate() < nac.getDate())) edad--;
        return edad;
    }
    // Años que cumple en el año seleccionado
    function cumpleEnAnio(fecha) { return YEAR - parseInt(fecha.slice(0, 4), 10); }

    function esHoy(p) { return YEAR === TODAY.getFullYear() && mesDe(p) === TODAY.getMonth() + 1 && diaDe(p) === TODAY.getDate(); }

    function validarFecha(fecha) {
        if (!fecha) return 'Selecciona la fecha de nacimiento.';
        if (!App.isISODate(fecha)) return 'La fecha no es válida.';
        if (fecha > App.today()) return 'La fecha no puede ser futura.';
        if (fecha < '1920-01-01') return 'Revisa el año de nacimiento.';
        return '';
    }

    function duplicado(nombre, fecha, exceptId) {
        const n = App.normalize(nombre).trim();
        return personas.some(function (p) { return p.id !== exceptId && App.normalize(p.nombre).trim() === n && p.fecha === fecha; });
    }

    /* ---------- Guardar ---------- */
    $('formPersona').addEventListener('submit', function (e) {
        e.preventDefault();
        const nombre = nombreInput.value.trim().replace(/\s+/g, ' ');
        const fecha = fechaInput.value;
        if (!nombre) { App.toast('Ingresa el nombre completo', 'warning'); nombreInput.focus(); return; }
        const err = validarFecha(fecha);
        if (err) { App.toast(err, 'warning'); fechaInput.focus(); return; }
        if (duplicado(nombre, fecha)) { App.toast('Esa persona ya está registrada este año', 'warning'); return; }

        const btn = $('btnGuardar');
        btn.disabled = true;
        const ref = REF.push();
        ref.set({ id: ref.key, nombre: nombre, fecha: fecha, anio: YEAR, creado: new Date().toISOString() })
            .then(function () {
                App.toast(nombre + ' fue agregado(a)', 'success');
                nombreInput.value = '';
                fechaInput.value = '2000-01-01';
                nombreInput.focus();
            })
            .catch(function (er) { App.toast('No se pudo guardar: ' + er.message, 'error'); })
            .then(function () { btn.disabled = false; });
    });

    /* ---------- Editar ---------- */
    function editar(id) {
        const p = todos.find(function (x) { return String(x.id) === String(id); });
        if (!p) return;
        const m = App.openModal({
            title: 'Editar persona',
            icon: 'fa-pen-to-square',
            size: 'sm',
            content:
                '<div class="field"><label for="editNombre">Nombre completo</label><input type="text" id="editNombre" maxlength="80" value="' + App.esc(p.nombre || '') + '"></div>' +
                '<div class="field" style="margin-top:14px"><label for="editFecha">Fecha de nacimiento</label><input type="date" id="editFecha" min="1920-01-01" max="' + App.today() + '" value="' + (App.isISODate(p.fecha) ? p.fecha : '') + '"></div>',
            buttons: [
                { text: 'Cancelar', className: 'btn--ghost' },
                {
                    text: 'Guardar cambios', className: 'btn--primary', icon: 'fa-save',
                    onClick: function (close, btn) {
                        const nombre = m.el.querySelector('#editNombre').value.trim().replace(/\s+/g, ' ');
                        const fecha = m.el.querySelector('#editFecha').value;
                        if (!nombre) { App.toast('Ingresa el nombre', 'warning'); return; }
                        const err = validarFecha(fecha);
                        if (err) { App.toast(err, 'warning'); return; }
                        if (duplicado(nombre, fecha, p.id)) { App.toast('Ya existe otra persona con ese nombre y fecha', 'warning'); return; }
                        btn.disabled = true;
                        REF.child(p._key).update({ id: p._key, nombre: nombre, fecha: fecha, anio: App.recordYear(p) })
                            .then(function () { App.toast('Persona actualizada', 'success'); close(); })
                            .catch(function (er) { App.toast('Error al actualizar: ' + er.message, 'error'); btn.disabled = false; });
                    }
                }
            ]
        });
    }

    /* ---------- Eliminar ---------- */
    function eliminar(id) {
        const p = todos.find(function (x) { return String(x.id) === String(id); });
        if (!p) return;
        App.confirm({ title: 'Eliminar persona', message: '¿Seguro que deseas eliminar a ' + (p.nombre || 'esta persona') + ' de la lista de ' + YEAR + '?', confirmText: 'Eliminar', danger: true })
            .then(function (ok) {
                if (!ok) return;
                REF.child(p._key).remove()
                    .then(function () { App.toast('Persona eliminada', 'success'); })
                    .catch(function (er) { App.toast('Error al eliminar: ' + er.message, 'error'); });
            });
    }

    /* ---------- Importar del año anterior ---------- */
    function anteriores() {
        const prev = YEAR - 1;
        const actuales = new Set(personas.concat(incompletos).map(function (p) { return App.normalize(p.nombre).trim() + '|' + p.fecha; }));
        return todos.filter(function (p) {
            return App.recordYear(p) === prev && p.nombre && App.isISODate(p.fecha) &&
                !actuales.has(App.normalize(p.nombre).trim() + '|' + p.fecha);
        });
    }

    $('btnImportar').addEventListener('click', function () {
        const lista = anteriores();
        if (!lista.length) { App.toast('No hay personas nuevas para importar', 'info'); return; }
        App.confirm({
            title: 'Importar del año ' + (YEAR - 1),
            message: 'Se copiarán ' + lista.length + ' persona(s) de ' + (YEAR - 1) + ' a la lista de ' + YEAR + '. La lista de ' + (YEAR - 1) + ' no se modifica.',
            confirmText: 'Importar'
        }).then(function (ok) {
            if (!ok) return;
            const updates = {};
            lista.forEach(function (p) {
                const key = REF.push().key;
                updates[key] = { id: key, nombre: p.nombre, fecha: p.fecha, anio: YEAR, creado: new Date().toISOString() };
            });
            REF.update(updates)
                .then(function () { App.toast(lista.length + ' persona(s) importadas', 'success'); })
                .catch(function (er) { App.toast('Error al importar: ' + er.message, 'error'); });
        });
    });

    /* ---------- Exportar ---------- */
    $('btnExportar').addEventListener('click', function () {
        const rows = ordenar(personas.slice()).map(function (p) {
            return {
                'Nombre': p.nombre,
                'Fecha de nacimiento': App.fmtDate(p.fecha),
                'Mes': App.MESES[mesDe(p) - 1],
                'Día': diaDe(p),
                'Edad actual': edadActual(p.fecha),
                ['Cumple en ' + YEAR]: cumpleEnAnio(p.fecha)
            };
        });
        App.exportRows(rows, 'Cumpleaños ' + YEAR, 'Cumpleanos_' + YEAR);
    });

    /* ---------- Render ---------- */
    function ordenar(list) {
        return list.sort(function (a, b) {
            return (mesDe(a) - mesDe(b)) || (diaDe(a) - diaDe(b)) || a.nombre.localeCompare(b.nombre, 'es');
        });
    }

    function personaHTML(p, termino) {
        const nombre = App.esc(p.nombre);
        const resaltado = termino ? nombre.replace(new RegExp('(' + termino.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark class="highlight">$1</mark>') : nombre;
        const cumple = cumpleEnAnio(p.fecha);
        return '<li class="person' + (esHoy(p) ? ' is-today' : '') + '">' +
            '<div class="person__day" title="Día">' + diaDe(p) + '</div>' +
            '<div class="person__info"><div class="person__name">' + resaltado + (esHoy(p) ? ' 🎉' : '') + '</div>' +
            '<div class="person__meta">' + App.fmtDate(p.fecha) + ' · cumple ' + cumple + '</div></div>' +
            '<div class="actions">' +
            '<button class="action-btn" data-edit="' + App.esc(p.id) + '" title="Editar"><i class="fas fa-pen"></i></button>' +
            '<button class="action-btn action-btn--danger" data-del="' + App.esc(p.id) + '" title="Eliminar"><i class="fas fa-trash"></i></button>' +
            '</div></li>';
    }

    function renderMeses() {
        const termino = $('buscar').value.trim();
        const tn = App.normalize(termino);
        const filtroMes = parseInt($('filtroMes').value, 10) || 0;
        const ocultarVacios = $('soloConDatos').checked || !!termino;
        const cont = $('mesesContainer');

        if (!personas.length) {
            cont.innerHTML = '<div class="empty" style="grid-column:1/-1"><i class="fas fa-cake-candles"></i><h3>¡Comienza a registrar cumpleaños de ' + YEAR + '!</h3>' +
                '<p>Agrega la primera persona con el formulario' + (anteriores().length ? ' o importa la lista del año ' + (YEAR - 1) + '.' : '.') + '</p></div>';
            return;
        }

        const grupos = {};
        for (let i = 1; i <= 12; i++) grupos[i] = [];
        ordenar(personas.filter(function (p) { return !tn || App.normalize(p.nombre).indexOf(tn) !== -1; }))
            .forEach(function (p) { grupos[mesDe(p)].push(p); });

        const mesActual = YEAR === TODAY.getFullYear() ? TODAY.getMonth() + 1 : 0;
        let html = '';
        for (let m = 1; m <= 12; m++) {
            if (filtroMes && m !== filtroMes) continue;
            const lista = grupos[m];
            if (ocultarVacios && !lista.length) continue;
            html += '<div class="month-card' + (m === mesActual ? ' is-current' : '') + '">' +
                '<div class="month-header"><span class="month-name">' + App.MESES[m - 1] + (m === mesActual ? ' · este mes' : '') + '</span>' +
                '<span class="month-count">' + lista.length + ' persona' + (lista.length !== 1 ? 's' : '') + '</span></div>' +
                (lista.length
                    ? '<ul class="person-list">' + lista.map(function (p) { return personaHTML(p, termino); }).join('') + '</ul>'
                    : '<div class="month-empty"><i class="fas fa-calendar-plus"></i> Sin cumpleaños registrados</div>') +
                '</div>';
        }
        cont.innerHTML = html || '<div class="empty" style="grid-column:1/-1"><i class="fas fa-search"></i><h3>Sin resultados</h3><p>No hay personas que coincidan con la búsqueda.</p></div>';
    }

    function renderProximos() {
        const ul = $('proximosList');
        if (!personas.length) { ul.innerHTML = '<li class="empty" style="padding:16px"><p>Sin cumpleaños registrados.</p></li>'; return; }
        // Referencia: hoy si es el año actual; 1 de enero si es un año futuro; fin de año si es archivo
        const base = YEAR === TODAY.getFullYear() ? TODAY : new Date(YEAR, 0, 1);
        // Si ya pasó en el año, se muestra el del año siguiente (útil en diciembre)
        const items = personas.map(function (p) {
            let next = new Date(base.getFullYear(), mesDe(p) - 1, diaDe(p));
            if (next < base) next = new Date(base.getFullYear() + 1, mesDe(p) - 1, diaDe(p));
            const days = Math.round((next - base) / 86400000);
            return { p: p, next: next, days: days, edad: next.getFullYear() - parseInt(p.fecha.slice(0, 4), 10) };
        }).sort(function (a, b) { return a.days - b.days; }).slice(0, 6);

        ul.innerHTML = items.map(function (it) {
            const actual = YEAR === TODAY.getFullYear();
            const hoy = it.days === 0 && actual;
            const cuando = hoy ? '¡Hoy!' : (actual ? (it.days === 1 ? 'Mañana' : 'En ' + it.days + ' días') : App.fmtDate(App.toISODate(it.next), 'daymonth'));
            return '<li class="next-item' + (hoy ? ' is-today' : '') + '"><div class="person__avatar">' + App.esc((it.p.nombre || '?').charAt(0).toUpperCase()) + '</div>' +
                '<div class="person__info"><div class="person__name">' + App.esc(it.p.nombre) + '</div>' +
                '<div class="person__meta">' + App.fmtDate(App.toISODate(it.next), 'daymonth') + (it.next.getFullYear() !== YEAR ? ' de ' + it.next.getFullYear() : '') + ' · cumple ' + it.edad + '</div></div>' +
                '<span class="badge ' + (hoy ? 'badge--orange' : 'badge--blue') + '">' + cuando + '</span></li>';
        }).join('');
    }

    function renderIncompletos() {
        $('incompletosCard').hidden = !incompletos.length;
        $('incompletosList').innerHTML = incompletos.map(function (p) {
            return '<li class="person"><div class="person__day"><i class="fas fa-question"></i></div>' +
                '<div class="person__info"><div class="person__name">' + App.esc(p.nombre || 'Sin nombre') + '</div>' +
                '<div class="person__meta">Fecha: ' + App.esc(p.fecha || 'vacía') + '</div></div>' +
                '<div class="actions"><button class="action-btn" data-edit="' + App.esc(p.id) + '" title="Corregir"><i class="fas fa-pen"></i></button>' +
                '<button class="action-btn action-btn--danger" data-del="' + App.esc(p.id) + '" title="Eliminar"><i class="fas fa-trash"></i></button></div></li>';
        }).join('');
    }

    function renderStats() {
        $('totalPersonas').textContent = personas.length;
        const mesRef = YEAR === TODAY.getFullYear() ? TODAY.getMonth() + 1 : 1;
        $('cumpleEsteMes').textContent = personas.filter(function (p) { return mesDe(p) === mesRef; }).length;
        $('mesActualTexto').textContent = App.MESES[mesRef - 1];
        $('edadPromedio').textContent = personas.length
            ? Math.round(personas.reduce(function (s, p) { return s + edadActual(p.fecha); }, 0) / personas.length)
            : '0';
        if (personas.length) {
            const conteo = new Array(12).fill(0);
            personas.forEach(function (p) { conteo[mesDe(p) - 1]++; });
            $('mesMasCelebraciones').textContent = App.MESES[conteo.indexOf(Math.max.apply(null, conteo))];
        } else {
            $('mesMasCelebraciones').textContent = '-';
        }
        const imp = anteriores().length;
        const btnImp = $('btnImportar');
        btnImp.hidden = !imp || YEAR <= App.BASE_YEAR;
        btnImp.querySelector('span').textContent = 'Importar ' + imp + ' de ' + (YEAR - 1);
    }

    function renderTodo() {
        renderStats();
        renderMeses();
        renderProximos();
        renderIncompletos();
    }

    /* ---------- Eventos ---------- */
    document.addEventListener('click', function (e) {
        const ed = e.target.closest('[data-edit]');
        if (ed) { editar(ed.getAttribute('data-edit')); return; }
        const del = e.target.closest('[data-del]');
        if (del) eliminar(del.getAttribute('data-del'));
    });
    $('buscar').addEventListener('input', renderMeses);
    $('filtroMes').addEventListener('change', renderMeses);
    $('soloConDatos').addEventListener('change', renderMeses);

    /* ---------- Tiempo real ---------- */
    REF.on('value', function (snap) {
        todos = App.snapToList(snap);
        const delAnio = todos.filter(App.isCurrentYearRecord);
        personas = delAnio.filter(function (p) { return p.nombre && App.isISODate(p.fecha); });
        incompletos = delAnio.filter(function (p) { return !(p.nombre && App.isISODate(p.fecha)); });
        renderTodo();
    }, function (er) {
        $('mesesContainer').innerHTML = '<div class="alert alert--danger" style="grid-column:1/-1"><i class="fas fa-circle-xmark"></i> No se pudieron cargar los datos: ' + App.esc(er.message) + '</div>';
    });
})();

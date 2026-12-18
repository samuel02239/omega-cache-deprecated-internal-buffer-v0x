/* ==========================================================================
   Calendario de actividades
   Correcciones respecto a la versión anterior:
   - El filtro por mes usaba new Date("AAAA-MM-DD") (UTC): las actividades
     del día 1 quedaban en el mes anterior. Ahora se lee el mes del texto.
   - "Nueva actividad" ponía la fecha de mañana después de las 7 p. m.
   - Al abrir el formulario quedaban varios tipos/prioridades marcados.
   - La vista semanal no existía (mostraba la mensual) y Exportar no hacía nada.
   - Buscar fallaba si una actividad no tenía descripción o lugar.
   - Cada año muestra solo sus actividades (corte de año).
   ========================================================================== */
(function () {
    'use strict';
    App.renderShell('calendario');

    const db = App.db('calendario');
    App.watchConnection(db);
    const REF = db.ref('activities');
    const YEAR = App.year();
    const TODAY = App.today();

    const TYPES = [
        { id: 'reunion', name: 'Reunión', color: '#1565c0', icon: 'fa-users' },
        { id: 'evento', name: 'Evento', color: '#7c3aed', icon: 'fa-calendar-star' },
        { id: 'servicio', name: 'Servicio', color: '#0d9488', icon: 'fa-hands-helping' },
        { id: 'capacitacion', name: 'Capacitación', color: '#d97706', icon: 'fa-chalkboard-teacher' },
        { id: 'social', name: 'Social', color: '#e06d0c', icon: 'fa-glass-cheers' },
        { id: 'deportivo', name: 'Deportivo', color: '#16a34a', icon: 'fa-running' }
    ];
    const PRIORITY = { low: 'Baja', medium: 'Media', high: 'Alta' };
    const PRIORITY_BADGE = { low: 'badge--green', medium: 'badge--amber', high: 'badge--red' };

    let activities = [];      // actividades del año
    let birthdays = {};       // 'MM-DD' -> [nombres]
    let currentView = 'monthly';
    let cursor = YEAR === App.realYear() ? App.parseDate(TODAY) : new Date(YEAR, 0, 1);
    let editActivity = null;

    const $ = function (id) { return document.getElementById(id); };
    function typeOf(id) { return TYPES.find(function (t) { return t.id === id; }) || { id: id, name: id || 'Actividad', color: '#64748b' }; }

    /* ---------- Controles iniciales ---------- */
    $('typeFilter').innerHTML += TYPES.map(function (t) { return '<option value="' + t.id + '">' + t.name + '</option>'; }).join('');
    $('monthFilter').innerHTML += App.MESES.map(function (m, i) { return '<option value="' + String(i + 1).padStart(2, '0') + '">' + m + '</option>'; }).join('');
    $('legend').innerHTML = TYPES.map(function (t) { return '<span><i class="dot" style="background:' + t.color + '"></i>' + t.name + '</span>'; }).join('') +
        '<span><i class="fas fa-cake-candles" style="color:var(--accent-500)"></i>Cumpleaños</span>';
    $('activityTypes').innerHTML = TYPES.map(function (t) {
        return '<button type="button" class="activity-type" data-type="' + t.id + '" style="--type-color:' + t.color + '"><span class="type-color" style="background:' + t.color + '"></span>' + t.name + '</button>';
    }).join('');
    $('activityDate').min = App.yearMin();
    $('activityDate').max = App.yearMax();

    /* ---------- Filtros ---------- */
    function filtered() {
        const q = App.normalize($('searchInput').value.trim());
        const type = $('typeFilter').value;
        const resp = $('responsibleFilter').value;
        const month = $('monthFilter').value;
        return activities.filter(function (a) {
            if (q) {
                const hay = App.normalize([a.title, a.description, a.location, a.responsible].join(' '));
                if (hay.indexOf(q) === -1) return false;
            }
            if (type && a.type !== type) return false;
            if (resp && a.responsible !== resp) return false;
            if (month && a.date.slice(5, 7) !== month) return false;
            return true;
        });
    }

    function byDate(list) {
        const map = {};
        list.forEach(function (a) { (map[a.date] = map[a.date] || []).push(a); });
        Object.keys(map).forEach(function (k) {
            map[k].sort(function (a, b) { return (a.time || '99').localeCompare(b.time || '99'); });
        });
        return map;
    }

    /* ---------- Render: calendario ---------- */
    function chip(a, weekly) {
        const t = typeOf(a.type);
        return '<div class="activity-item' + (a.priority === 'high' ? ' prio-high' : '') + '" data-id="' + App.esc(a.id) + '" style="background:' + t.color + '" title="' +
            App.esc(a.title + (a.time ? ' · ' + a.time : '') + (a.location ? ' · ' + a.location : '')) + '">' +
            (a.time ? '<span class="t">' + App.esc(a.time) + '</span>' : '') + App.esc(a.title) +
            (weekly ? '<small>' + App.esc([a.location, a.responsible].filter(Boolean).join(' · ')) + '</small>' : '') +
            '</div>';
    }

    function dayCell(date, map, opts) {
        const iso = App.toISODate(date);
        const inYear = date.getFullYear() === YEAR;
        const other = opts.other || !inYear;
        const list = (map[iso] || []);
        const max = opts.weekly ? 99 : 3;
        const dow = date.getDay();
        const bd = birthdays[iso.slice(5)] || [];
        let html = '<div class="calendar-day' + (other ? ' other-month' : '') + (iso === TODAY ? ' today' : '') + ((dow === 0 || dow === 6) && !other ? ' is-weekend' : '') + '"' +
            (inYear && !opts.other ? ' data-date="' + iso + '"' : '') + '>' +
            '<div class="day-top"><span class="day-number">' + date.getDate() + '</span>' +
            (bd.length && !other ? '<span class="day-bday" title="Cumpleaños: ' + App.esc(bd.join(', ')) + '"><i class="fas fa-cake-candles"></i><span>' + bd.length + '</span></span>' : '') +
            '</div>';
        if (!other || opts.weekly) {
            list.slice(0, max).forEach(function (a) { html += chip(a, opts.weekly); });
            if (list.length > max) html += '<button type="button" class="more-link" data-more="' + iso + '">+' + (list.length - max) + ' más</button>';
        }
        return html + '</div>';
    }

    function renderCalendar() {
        const grid = $('calendarGrid');
        const map = byDate(filtered());
        const cal = $('monthlyView');
        cal.classList.toggle('is-weekly', currentView === 'weekly');
        let html = '';

        if (currentView === 'weekly') {
            const start = weekStart(cursor);
            for (let i = 0; i < 7; i++) {
                const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
                html += dayCell(d, map, { weekly: true });
            }
            const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
            $('currentDate').textContent = start.getDate() + ' ' + App.MESES_CORTOS[start.getMonth()] + ' – ' + end.getDate() + ' ' + App.MESES_CORTOS[end.getMonth()] + ' ' + end.getFullYear();
            $('prevBtn').disabled = start <= new Date(YEAR, 0, 1);
            $('nextBtn').disabled = end >= new Date(YEAR, 11, 31);
        } else {
            const y = YEAR, m = cursor.getMonth();
            const first = new Date(y, m, 1);
            const offset = (first.getDay() + 6) % 7; // lunes = 0
            const days = new Date(y, m + 1, 0).getDate();
            const cells = Math.ceil((offset + days) / 7) * 7;
            for (let i = 0; i < cells; i++) {
                const d = new Date(y, m, 1 - offset + i);
                html += dayCell(d, map, { other: d.getMonth() !== m });
            }
            $('currentDate').textContent = App.MESES[m] + ' ' + y;
            $('prevBtn').disabled = m === 0;
            $('nextBtn').disabled = m === 11;
        }
        grid.innerHTML = html;
        $('todayBtn').hidden = YEAR !== App.realYear();
    }

    function weekStart(d) {
        const s = new Date(d.getFullYear(), d.getMonth(), d.getDate());
        s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
        return s;
    }

    /* ---------- Render: lista ---------- */
    function renderList() {
        const list = filtered().slice().sort(function (a, b) { return (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')); });
        const cont = $('activityList');
        if (!list.length) {
            cont.innerHTML = '<div class="empty"><i class="fas fa-calendar-plus"></i><h3>No hay actividades para mostrar</h3><p>' +
                (activities.length ? 'Prueba con otros filtros.' : '¡Crea la primera actividad de ' + YEAR + '!') + '</p></div>';
            return;
        }
        const groups = {};
        list.forEach(function (a) { (groups[a.date.slice(5, 7)] = groups[a.date.slice(5, 7)] || []).push(a); });
        cont.innerHTML = Object.keys(groups).sort().map(function (mm) {
            return '<div class="list-month"><h3><i class="fas fa-calendar"></i> ' + App.MESES[+mm - 1] + ' <span class="badge badge--blue">' + groups[mm].length + '</span></h3>' +
                groups[mm].map(function (a) {
                    const t = typeOf(a.type);
                    const d = App.parseDate(a.date);
                    return '<div class="list-item' + (a.date < TODAY ? ' is-past' : '') + '" style="--type-color:' + t.color + '">' +
                        '<div class="list-date"><b>' + d.getDate() + '</b><small>' + App.MESES_CORTOS[d.getMonth()] + '</small></div>' +
                        '<div class="list-info"><h4>' + App.esc(a.title) + '</h4>' +
                        '<div class="list-meta"><span><i class="far fa-calendar"></i>' + App.esc(App.fmtDate(a.date, 'full')) + (a.time ? ' · ' + App.esc(a.time) : '') + '</span>' +
                        '<span><i class="fas fa-location-dot"></i>' + App.esc(a.location || 'Sin lugar definido') + '</span>' +
                        '<span><i class="fas fa-user"></i>' + App.esc(a.responsible || '—') + '</span></div>' +
                        (a.description ? '<p class="list-desc">' + App.esc(a.description) + '</p>' : '') +
                        '<div class="list-tags"><span class="badge" style="background:' + t.color + ';color:#fff;border:0">' + App.esc(a.typeName || t.name) + '</span>' +
                        '<span class="badge ' + (PRIORITY_BADGE[a.priority] || '') + '">Prioridad ' + (PRIORITY[a.priority] || 'Media') + '</span></div></div>' +
                        '<div class="actions"><button class="action-btn" data-edit="' + App.esc(a.id) + '" title="Editar"><i class="fas fa-pen"></i></button>' +
                        '<button class="action-btn action-btn--danger" data-del="' + App.esc(a.id) + '" title="Eliminar"><i class="fas fa-trash"></i></button></div></div>';
                }).join('') + '</div>';
        }).join('');
    }

    /* ---------- Estadísticas y filtros dinámicos ---------- */
    function renderStats() {
        const ref = YEAR === App.realYear() ? TODAY : (YEAR > App.realYear() ? YEAR + '-01-01' : '9999');
        const resp = Array.from(new Set(activities.map(function (a) { return a.responsible; }).filter(Boolean)));
        $('totalActivities').textContent = activities.length;
        $('upcomingActivities').textContent = activities.filter(function (a) { return a.date >= ref; }).length;
        $('highPriority').textContent = activities.filter(function (a) { return a.priority === 'high'; }).length;
        $('totalResponsibles').textContent = resp.length;

        const sel = $('responsibleFilter');
        const current = sel.value;
        sel.innerHTML = '<option value="">Todos los responsables</option>' + resp.sort(function (a, b) { return a.localeCompare(b, 'es'); })
            .map(function (r) { return '<option value="' + App.esc(r) + '">' + App.esc(r) + '</option>'; }).join('');
        if (resp.indexOf(current) !== -1) sel.value = current;
        $('responsiblesList').innerHTML = resp.map(function (r) { return '<option value="' + App.esc(r) + '">'; }).join('');
    }

    function render() {
        renderStats();
        if (currentView === 'list') renderList(); else renderCalendar();
    }

    /* ---------- Modal ---------- */
    function selectType(id) {
        document.querySelectorAll('.activity-type').forEach(function (el) { el.classList.toggle('selected', el.getAttribute('data-type') === id); });
    }
    function selectPriority(p) {
        document.querySelectorAll('.priority-badge').forEach(function (el) { el.classList.toggle('selected', el.getAttribute('data-priority') === p); });
    }
    function selectedType() { const el = document.querySelector('.activity-type.selected'); return el ? el.getAttribute('data-type') : ''; }
    function selectedPriority() { const el = document.querySelector('.priority-badge.selected'); return el ? el.getAttribute('data-priority') : 'medium'; }

    function openModal(id, dateIso) {
        $('activityForm').reset();
        editActivity = id ? activities.find(function (a) { return String(a.id) === String(id); }) : null;
        if (id && !editActivity) return;
        $('modalTitle').textContent = editActivity ? 'Editar actividad' : 'Nueva actividad';
        $('deleteActivityBtn').hidden = !editActivity;
        if (editActivity) {
            $('activityTitle').value = editActivity.title || '';
            $('activityDate').value = editActivity.date || '';
            $('activityTime').value = editActivity.time || '';
            $('activityLocation').value = editActivity.location || '';
            $('activityResponsible').value = editActivity.responsible || '';
            $('activityDescription').value = editActivity.description || '';
            selectType(editActivity.type || TYPES[0].id);
            selectPriority(editActivity.priority || 'medium');
        } else {
            $('activityDate').value = dateIso || App.defaultDate();
            selectType(TYPES[0].id);
            selectPriority('medium');
        }
        $('activityModal').classList.add('is-open');
        setTimeout(function () { $('activityTitle').focus(); }, 60);
    }
    function closeModal() { $('activityModal').classList.remove('is-open'); editActivity = null; }

    function saveActivity() {
        const title = $('activityTitle').value.trim();
        const date = $('activityDate').value;
        const responsible = $('activityResponsible').value.trim();
        const type = selectedType();
        if (!title || !date || !responsible || !type) { App.toast('Completa los campos obligatorios (*)', 'warning'); return; }
        if (!App.isISODate(date)) { App.toast('La fecha no es válida', 'warning'); return; }
        if (App.dateYear(date) !== YEAR) { App.toast('La fecha debe ser del año ' + YEAR + '. Cambia de año en la barra superior para otro año.', 'warning'); return; }
        const t = typeOf(type);
        const data = {
            title: title, date: date, time: $('activityTime').value, location: $('activityLocation').value.trim(),
            responsible: responsible, description: $('activityDescription').value.trim(),
            type: type, typeName: t.name, color: t.color, priority: selectedPriority()
        };
        let key, payload;
        if (editActivity) {
            key = editActivity._key;
            payload = Object.assign({}, editActivity, data, { updatedAt: new Date().toISOString() });
            delete payload._key;
        } else {
            key = App.uid();
            payload = Object.assign({ id: key }, data, { createdAt: new Date().toISOString() });
        }
        const wasEdit = !!editActivity;
        $('saveActivityBtn').disabled = true;
        REF.child(key).set(payload)
            .then(function () { App.toast(wasEdit ? 'Actividad actualizada' : 'Actividad creada', 'success'); closeModal(); })
            .catch(function (er) { App.toast('No se pudo guardar: ' + er.message, 'error'); })
            .then(function () { $('saveActivityBtn').disabled = false; });
    }

    function deleteActivity(id) {
        const a = activities.find(function (x) { return String(x.id) === String(id); });
        if (!a) return;
        App.confirm({ title: 'Eliminar actividad', message: '¿Eliminar "' + a.title + '" del ' + App.fmtDate(a.date, 'long') + '?', confirmText: 'Eliminar', danger: true })
            .then(function (ok) {
                if (!ok) return;
                REF.child(a._key).remove()
                    .then(function () { App.toast('Actividad eliminada', 'success'); closeModal(); })
                    .catch(function (er) { App.toast('Error al eliminar: ' + er.message, 'error'); });
            });
    }

    function showDay(iso) {
        const list = (byDate(filtered())[iso] || []);
        const m = App.openModal({
            title: App.fmtDate(iso, 'full'),
            icon: 'fa-calendar-day',
            content: '<div>' + list.map(function (a) { return chip(a, true); }).join('<div style="height:6px"></div>') + '</div>',
            buttons: [
                { text: 'Cerrar', className: 'btn--ghost' },
                { text: 'Agregar en este día', className: 'btn--primary', icon: 'fa-plus', onClick: function (close) { close(); openModal(null, iso); } }
            ]
        });
        m.el.addEventListener('click', function (e) {
            const it = e.target.closest('.activity-item');
            if (it) { m.close(); openModal(it.getAttribute('data-id')); }
        });
    }

    /* ---------- Exportar / imprimir ---------- */
    function sortedFiltered() {
        return filtered().slice().sort(function (a, b) { return (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')); });
    }
    $('exportBtn').addEventListener('click', function () {
        App.exportRows(sortedFiltered().map(function (a) {
            return {
                'Fecha': App.fmtDate(a.date), 'Día': App.fmtDate(a.date, 'full').split(',')[0], 'Hora': a.time || '',
                'Actividad': a.title, 'Tipo': a.typeName || typeOf(a.type).name, 'Lugar': a.location || '',
                'Responsable': a.responsible || '', 'Prioridad': PRIORITY[a.priority] || 'Media', 'Descripción': a.description || ''
            };
        }), 'Actividades ' + YEAR, 'Plan_Actividades_' + YEAR);
    });
    $('printBtn').addEventListener('click', function () {
        const list = sortedFiltered();
        if (!list.length) { App.toast('No hay actividades para imprimir', 'warning'); return; }
        const groups = {};
        list.forEach(function (a) { (groups[a.date.slice(5, 7)] = groups[a.date.slice(5, 7)] || []).push(a); });
        const html = Object.keys(groups).sort().map(function (mm) {
            return '<h2>' + App.MESES[+mm - 1] + '</h2><table><thead><tr><th>Fecha</th><th>Hora</th><th>Actividad</th><th>Tipo</th><th>Lugar</th><th>Responsable</th></tr></thead><tbody>' +
                groups[mm].map(function (a) {
                    return '<tr><td>' + App.esc(App.fmtDate(a.date)) + '</td><td>' + App.esc(a.time || '') + '</td><td><b>' + App.esc(a.title) + '</b>' +
                        (a.description ? '<br><small>' + App.esc(a.description) + '</small>' : '') + '</td><td>' + App.esc(a.typeName || typeOf(a.type).name) + '</td><td>' +
                        App.esc(a.location || '') + '</td><td>' + App.esc(a.responsible || '') + '</td></tr>';
                }).join('') + '</tbody></table>';
        }).join('');
        App.printDocument('Plan de Actividades ' + YEAR, html);
    });

    /* ---------- Eventos ---------- */
    document.querySelectorAll('.view-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
            document.querySelectorAll('.view-btn').forEach(function (b) { b.classList.remove('is-active'); });
            btn.classList.add('is-active');
            currentView = btn.getAttribute('data-view');
            const list = currentView === 'list';
            $('monthlyView').hidden = list;
            $('listView').hidden = !list;
            document.querySelector('.date-navigation').style.visibility = list ? 'hidden' : '';
            render();
        });
    });
    $('prevBtn').addEventListener('click', function () { navigate(-1); });
    $('nextBtn').addEventListener('click', function () { navigate(1); });
    $('todayBtn').addEventListener('click', function () { cursor = App.parseDate(TODAY); render(); });
    function navigate(dir) {
        if (currentView === 'weekly') cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + dir * 7);
        else cursor = new Date(YEAR, cursor.getMonth() + dir, 1);
        if (cursor.getFullYear() < YEAR) cursor = new Date(YEAR, 0, 1);
        if (cursor.getFullYear() > YEAR) cursor = new Date(YEAR, 11, 31);
        render();
    }
    ['searchInput', 'typeFilter', 'responsibleFilter', 'monthFilter'].forEach(function (id) {
        $(id).addEventListener(id === 'searchInput' ? 'input' : 'change', function () {
            // Al elegir un mes en el filtro, el calendario salta a ese mes
            if (id === 'monthFilter' && this.value && currentView !== 'list') cursor = new Date(YEAR, +this.value - 1, 1);
            render();
        });
    });

    $('calendarGrid').addEventListener('click', function (e) {
        const item = e.target.closest('.activity-item');
        if (item) { openModal(item.getAttribute('data-id')); return; }
        const more = e.target.closest('[data-more]');
        if (more) { showDay(more.getAttribute('data-more')); return; }
        const day = e.target.closest('.calendar-day[data-date]');
        if (day) openModal(null, day.getAttribute('data-date'));
    });
    $('activityList').addEventListener('click', function (e) {
        const ed = e.target.closest('[data-edit]');
        if (ed) { openModal(ed.getAttribute('data-edit')); return; }
        const del = e.target.closest('[data-del]');
        if (del) deleteActivity(del.getAttribute('data-del'));
    });
    document.querySelectorAll('.activity-type').forEach(function (el) { el.addEventListener('click', function () { selectType(el.getAttribute('data-type')); }); });
    document.querySelectorAll('.priority-badge').forEach(function (el) { el.addEventListener('click', function () { selectPriority(el.getAttribute('data-priority')); }); });
    $('addActivityBtn').addEventListener('click', function () { openModal(null); });
    $('closeModal').addEventListener('click', closeModal);
    $('cancelBtn').addEventListener('click', closeModal);
    $('saveActivityBtn').addEventListener('click', saveActivity);
    $('deleteActivityBtn').addEventListener('click', function () { if (editActivity) deleteActivity(editActivity.id); });
    $('activityModal').addEventListener('mousedown', function (e) { if (e.target === this) closeModal(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && $('activityModal').classList.contains('is-open')) closeModal(); });
    $('activityTitle').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); saveActivity(); } });

    /* ---------- Tiempo real ---------- */
    $('calendarGrid').innerHTML = '<div class="loading" style="grid-column:1/-1;background:var(--surface)"><span class="spinner"></span> Cargando actividades…</div>';
    REF.on('value', function (snap) {
        activities = App.snapToList(snap).filter(function (a) { return App.isISODate(a.date) && App.isCurrentYearDate(a.date); });
        render();
    }, function (er) {
        App.toast('No se pudieron cargar las actividades: ' + er.message, 'error', 6000);
    });

    // Cumpleaños del año en el calendario (solo lectura)
    try {
        App.db('cumpleanos').ref('cumpleanios').on('value', function (snap) {
            birthdays = {};
            App.snapToList(snap).filter(function (p) { return App.isCurrentYearRecord(p) && App.isISODate(p.fecha) && p.nombre; })
                .forEach(function (p) { (birthdays[p.fecha.slice(5)] = birthdays[p.fecha.slice(5)] || []).push(p.nombre); });
            if (currentView !== 'list') renderCalendar();
        });
    } catch (e) { /* opcional */ }
})();

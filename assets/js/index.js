/* ==========================================================================
   Inicio: resumen en vivo de todos los módulos del año seleccionado
   ========================================================================== */
(function () {
    'use strict';
    App.renderShell('inicio');

    const YEAR = App.year();
    const TODAY = App.today();
    document.getElementById('nextYearText').textContent = App.realYear() + 1;

    function setText(id, text) { const el = document.getElementById(id); if (el) el.textContent = text; }
    function fail(id) { setText(id, '—'); }

    // Punto de partida para "próximos": hoy en el año actual, 1 de enero en un año futuro.
    const fromDate = YEAR === App.realYear() ? TODAY : (YEAR > App.realYear() ? YEAR + '-01-01' : null);

    /* ---------- Campamento ---------- */
    try {
        const db = App.db('campamento');
        App.watchConnection(db);
        db.ref('payments').on('value', function (snap) {
            const list = App.snapToList(snap).filter(App.isCurrentYearRecord);
            const activos = list.filter(function (p) { return p.status !== 'cancelled'; });
            const total = list.reduce(function (s, p) { return s + App.num(p.amount); }, 0);
            const completos = list.filter(function (p) { return p.status === 'completed'; }).length;
            const pendiente = activos.reduce(function (s, p) { return s + Math.max(App.num(p.totalAmount) - App.num(p.amount), 0); }, 0);
            setText('kpiInscritos', activos.length);
            setText('kpiInscritosHint', completos + ' con pago completo');
            setText('kpiRecaudado', App.money(total));
            setText('kpiRecaudadoHint', 'Por recaudar: ' + App.money(pendiente));
        }, function () { fail('kpiInscritos'); fail('kpiRecaudado'); });
    } catch (e) { fail('kpiInscritos'); fail('kpiRecaudado'); }

    /* ---------- Finanzas ---------- */
    try {
        App.db('finanzas').ref('transactions').on('value', function (snap) {
            const list = App.snapToList(snap).filter(function (t) { return App.isCurrentYearDate(t.date); });
            let ingresos = 0, egresos = 0, ofrendas = 0;
            list.forEach(function (t) {
                const a = App.num(t.amount);
                if (t.type === 'income' && t.category === 'ofrenda') ofrendas += a;
                else if (t.type === 'income') ingresos += a;
                else if (t.type === 'expense') egresos += a;
            });
            setText('kpiSaldo', App.money(ingresos - egresos));
            setText('kpiSaldoHint', 'Ofrendas del año: ' + App.money(ofrendas));
        }, function () { fail('kpiSaldo'); });
    } catch (e) { fail('kpiSaldo'); }

    /* ---------- Calendario ---------- */
    const TYPE_NAMES = { reunion: 'Reunión', evento: 'Evento', servicio: 'Servicio', capacitacion: 'Capacitación', social: 'Social', deportivo: 'Deportivo' };
    try {
        App.db('calendario').ref('activities').on('value', function (snap) {
            const list = App.snapToList(snap).filter(function (a) { return App.isISODate(a.date) && App.isCurrentYearDate(a.date); });
            list.sort(function (a, b) { return (a.date + (a.time || '')).localeCompare(b.date + (b.time || '')); });
            const proximas = fromDate ? list.filter(function (a) { return a.date >= fromDate; }) : [];
            setText('kpiActividades', list.length);
            setText('kpiActividadesHint', fromDate ? proximas.length + ' próximas' : 'Año archivado');

            const shown = fromDate ? proximas.slice(0, 5) : list.slice(-5);
            const ul = document.getElementById('upcomingActivities');
            if (!shown.length) {
                ul.innerHTML = '<li class="empty"><i class="fas fa-calendar-plus"></i><p>No hay actividades próximas registradas.</p></li>';
                return;
            }
            ul.innerHTML = shown.map(function (a) {
                const d = App.parseDate(a.date);
                return '<li class="item"><div class="date-chip"><b>' + d.getDate() + '</b><small>' + App.MESES_CORTOS[d.getMonth()] + '</small></div>' +
                    '<div class="info"><strong>' + App.esc(a.title) + '</strong><span>' +
                    App.esc(a.typeName || TYPE_NAMES[a.type] || 'Actividad') + (a.time ? ' · ' + App.esc(a.time) : '') + (a.location ? ' · ' + App.esc(a.location) : '') +
                    '</span></div></li>';
            }).join('');
        }, function () { fail('kpiActividades'); });
    } catch (e) { fail('kpiActividades'); }

    /* ---------- Cumpleaños ---------- */
    try {
        App.db('cumpleanos').ref('cumpleanios').on('value', function (snap) {
            const list = App.snapToList(snap).filter(function (p) { return App.isCurrentYearRecord(p) && App.isISODate(p.fecha) && p.nombre; });
            const base = App.parseDate(fromDate || (YEAR + '-01-01'));
            const items = list.map(function (p) {
                const nac = App.parseDate(p.fecha);
                let next = new Date(base.getFullYear(), nac.getMonth(), nac.getDate());
                if (next < base) next = new Date(base.getFullYear() + 1, nac.getMonth(), nac.getDate());
                const days = Math.round((next - base) / 86400000);
                return { p: p, next: next, days: days, edad: next.getFullYear() - nac.getFullYear() };
            }).sort(function (a, b) { return a.days - b.days; }).slice(0, 5);

            const ul = document.getElementById('upcomingBirthdays');
            if (!items.length) {
                ul.innerHTML = '<li class="empty"><i class="fas fa-cake-candles"></i><p>No hay cumpleaños registrados este año.</p></li>';
                return;
            }
            ul.innerHTML = items.map(function (it) {
                const when = it.days === 0 ? '¡Hoy!' : it.days === 1 ? 'Mañana' : 'En ' + it.days + ' días';
                return '<li class="item"><div class="date-chip date-chip--orange"><b>' + it.next.getDate() + '</b><small>' + App.MESES_CORTOS[it.next.getMonth()] + '</small></div>' +
                    '<div class="info"><strong>' + App.esc(it.p.nombre) + '</strong><span>Cumple ' + it.edad + ' años</span></div>' +
                    '<span class="badge ' + (it.days === 0 ? 'badge--orange' : 'badge--blue') + '">' + when + '</span></li>';
            }).join('');
        });
    } catch (e) { /* sin datos */ }
})();

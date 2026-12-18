/* ==========================================================================
   Contabilidad y finanzas del Fondo de Jóvenes
   Correcciones respecto a la versión anterior:
   - El mes y el año se calculaban con new Date("AAAA-MM-DD") (UTC): una
     transacción del día 1 quedaba en el mes anterior (y el 1 de enero en el
     año anterior). Ahora se toman del texto de la fecha.
   - Las fechas se mostraban un día antes.
   - El total de los reportes sumaba ingresos y egresos como si fueran lo
     mismo. Ahora muestra ingresos, ofrendas, egresos y saldo neto.
   - Al eliminar la última transacción el tablero no se actualizaba.
   - El filtro de meses repetía meses; la ventana de edición a veces no se
     cerraba; "Exportar" y "Nuevo mes" no hacían nada real.
   - Montos en pesos colombianos ($ 1.250.000) en vez de "$1250000.00".
   - Corte de año: cada año se ve por separado y el cierre de año permite
     trasladar el saldo al año siguiente.
   Regla del sistema (se mantiene): las ofrendas se muestran aparte y no
   suman al saldo del fondo. Saldo = ingresos (sin ofrendas) − egresos.
   ========================================================================== */
(function () {
    'use strict';
    App.renderShell('finanzas');

    const db = App.db('finanzas');
    App.watchConnection(db);
    const REF = db.ref('transactions');
    const YEAR = App.year();

    const CATEGORIES = {
        ofrenda: 'Ofrenda', donacion: 'Donación', actividad: 'Actividad', aporte: 'Aporte comité',
        saldo_anterior: 'Saldo año anterior', otro: 'Otro ingreso',
        ayuda: 'Ayuda social', actividades: 'Actividades', transporte: 'Transporte', materiales: 'Materiales',
        eventos: 'Eventos', otros: 'Otros gastos'
    };
    const INCOME_CATS = ['ofrenda', 'donacion', 'aporte', 'actividad', 'saldo_anterior', 'otro'];
    const EXPENSE_CATS = ['ayuda', 'actividades', 'transporte', 'materiales', 'eventos', 'otros'];
    const catText = function (c) { return CATEGORIES[c] || c || '—'; };

    let all = [];            // todas las transacciones (todos los años)
    let transactions = [];   // transacciones del año seleccionado
    let currentReport = null;
    let charts = {};

    const $ = function (id) { return document.getElementById(id); };
    const isOffering = function (t) { return t.type === 'income' && t.category === 'ofrenda'; };
    const isIncome = function (t) { return t.type === 'income' && t.category !== 'ofrenda'; };
    const isExpense = function (t) { return t.type === 'expense'; };
    const sum = function (list) { return list.reduce(function (s, t) { return s + App.num(t.amount); }, 0); };
    const monthOf = function (t) { return parseInt(String(t.date).slice(5, 7), 10); };

    function totals(list) {
        const ingresos = sum(list.filter(isIncome));
        const ofrendas = sum(list.filter(isOffering));
        const egresos = sum(list.filter(isExpense));
        return { ingresos: ingresos, ofrendas: ofrendas, egresos: egresos, saldo: ingresos - egresos };
    }

    /* ------------------------------------------------------------------
       FORMULARIOS
       ------------------------------------------------------------------ */
    ['incomeDate', 'expenseDate'].forEach(function (id) {
        $(id).value = App.defaultDate(); $(id).min = App.yearMin(); $(id).max = App.yearMax();
    });
    document.querySelectorAll('.tab-type').forEach(function (b) {
        b.addEventListener('click', function () {
            document.querySelectorAll('.tab-type').forEach(function (x) { x.classList.toggle('is-active', x === b); });
            $('addIncomeForm').hidden = b.dataset.tab !== 'income';
            $('addExpenseForm').hidden = b.dataset.tab !== 'expense';
        });
    });

    function validDate(date) {
        if (!App.isISODate(date)) { App.toast('Selecciona una fecha válida', 'warning'); return false; }
        if (App.dateYear(date) !== YEAR) { App.toast('La fecha debe ser del año ' + YEAR + '. Para otro año, cámbialo en la barra superior.', 'warning', 5000); return false; }
        return true;
    }

    function save(tx, isNew) {
        return REF.child(String(tx._key || tx.id)).set(clean(tx)).then(function () {
            App.toast(isNew ? (tx.type === 'income' ? 'Ingreso registrado' : 'Egreso registrado') : 'Transacción actualizada', 'success');
            return true;
        }).catch(function (er) {
            App.toast('No se pudo guardar: ' + er.message, 'error', 6000);
            return false;
        });
    }
    function clean(tx) {
        const o = Object.assign({}, tx);
        delete o._key;
        Object.keys(o).forEach(function (k) { if (o[k] === undefined) delete o[k]; });
        return o;
    }
    function newId() {
        let id = Date.now();
        while (all.some(function (t) { return String(t.id) === String(id); })) id++;
        return id;
    }

    $('addIncomeForm').addEventListener('submit', async function (e) {
        e.preventDefault();
        const date = $('incomeDate').value, category = $('incomeType').value, amount = App.num($('incomeAmount').value);
        const description = $('incomeDescription').value.trim(), responsible = $('incomeResponsible').value.trim();
        if (!date || !category || !amount || !description || !responsible) { App.toast('Completa todos los campos', 'warning'); return; }
        if (amount <= 0) { App.toast('El monto debe ser mayor a 0', 'warning'); return; }
        if (!validDate(date)) return;
        const user = await App.ensureUser();
        const ok = await save({
            id: newId(), type: 'income', date: date, amount: amount, description: description, category: category,
            responsible: responsible, month: monthOf({ date: date }), year: App.dateYear(date),
            createdAt: new Date().toISOString(), createdBy: user
        }, true);
        if (ok) { this.reset(); $('incomeDate').value = date; }
    });

    $('addExpenseForm').addEventListener('submit', async function (e) {
        e.preventDefault();
        const date = $('expenseDate').value, category = $('expenseCategory').value, amount = App.num($('expenseAmount').value);
        const reason = $('expenseReason').value.trim(), authorized = $('expenseAuthorized').value.trim();
        if (!date || !category || !amount || !reason || !authorized) { App.toast('Completa todos los campos', 'warning'); return; }
        if (amount <= 0) { App.toast('El monto debe ser mayor a 0', 'warning'); return; }
        if (!validDate(date)) return;
        const t = totals(transactions);
        if (amount > t.saldo) {
            const go = await App.confirm({ title: 'Saldo insuficiente', message: 'Este egreso (' + App.money(amount) + ') es mayor al saldo actual del fondo (' + App.money(t.saldo) + '). ¿Registrarlo de todas formas?', confirmText: 'Registrar' });
            if (!go) return;
        }
        const user = await App.ensureUser();
        const ok = await save({
            id: newId(), type: 'expense', date: date, amount: amount, description: reason, category: category,
            authorized: authorized, month: monthOf({ date: date }), year: App.dateYear(date),
            createdAt: new Date().toISOString(), createdBy: user
        }, true);
        if (ok) { this.reset(); $('expenseDate').value = date; }
    });

    /* ------------------------------------------------------------------
       VER / EDITAR / ELIMINAR
       ------------------------------------------------------------------ */
    function find(id) { return transactions.find(function (t) { return String(t.id) === String(id); }); }

    function viewTx(id) {
        const t = find(id);
        if (!t) return;
        const row = function (l, v) { return v ? '<dt>' + l + '</dt><dd>' + App.esc(v) + '</dd>' : ''; };
        App.openModal({
            title: 'Detalle de la transacción', icon: 'fa-receipt', size: 'sm',
            content: '<dl class="detail-list">' +
                row('Tipo', t.type === 'income' ? 'Ingreso' : 'Egreso') + row('Categoría', catText(t.category)) +
                row('Fecha', App.fmtDate(t.date, 'full')) + row('Monto', App.money(t.amount)) +
                row('Descripción', t.description) +
                row(t.type === 'income' ? 'Responsable' : 'Autorizado por', t.type === 'income' ? t.responsible : t.authorized) +
                row('Registrado por', t.createdBy) + row('Registrado el', App.fmtDate(t.createdAt, 'datetime')) +
                row('Modificado por', t.updatedBy) + row('Modificado el', App.fmtDate(t.updatedAt, 'datetime')) +
                '</dl>',
            buttons: [
                { text: 'Cerrar', className: 'btn--ghost' },
                { text: 'Editar', className: 'btn--primary', icon: 'fa-pen', onClick: function (close) { close(); editTx(id); } }
            ]
        });
    }

    function editTx(id) {
        const t = find(id);
        if (!t) return;
        const income = t.type === 'income';
        const cats = income ? INCOME_CATS : EXPENSE_CATS;
        if (cats.indexOf(t.category) === -1 && t.category) cats.push(t.category);
        const m = App.openModal({
            title: income ? 'Editar ingreso' : 'Editar egreso', icon: 'fa-pen-to-square',
            content: '<div class="form-grid">' +
                '<div class="field"><label for="edDate">Fecha</label><input type="date" id="edDate" min="' + App.yearMin() + '" max="' + App.yearMax() + '" value="' + App.esc(t.date) + '"></div>' +
                '<div class="field"><label for="edCat">' + (income ? 'Tipo de ingreso' : 'Categoría') + '</label><select id="edCat">' +
                cats.map(function (c) { return '<option value="' + App.esc(c) + '"' + (c === t.category ? ' selected' : '') + '>' + App.esc(catText(c)) + '</option>'; }).join('') + '</select></div>' +
                '<div class="field"><label for="edAmount">Monto</label><div class="input-prefix"><span>$</span><input type="number" id="edAmount" min="0" step="100" value="' + App.num(t.amount) + '"></div></div>' +
                '<div class="field"><label for="edPerson">' + (income ? 'Responsable' : 'Persona autorizada') + '</label><input type="text" id="edPerson" list="peopleList" value="' + App.esc(income ? t.responsible : t.authorized) + '"></div>' +
                '<div class="field span-2"><label for="edDesc">' + (income ? 'Descripción' : 'Motivo del gasto') + '</label><textarea id="edDesc" rows="3">' + App.esc(t.description) + '</textarea></div>' +
                '</div>',
            buttons: [
                { text: 'Cancelar', className: 'btn--ghost' },
                {
                    text: 'Guardar cambios', className: 'btn--primary', icon: 'fa-save',
                    onClick: async function (close, btn) {
                        const q = function (s) { return m.el.querySelector(s); };
                        const date = q('#edDate').value, amount = App.num(q('#edAmount').value);
                        const person = q('#edPerson').value.trim(), desc = q('#edDesc').value.trim();
                        if (!date || !amount || !person || !desc) { App.toast('Completa todos los campos', 'warning'); return; }
                        if (!validDate(date)) return;
                        const user = await App.ensureUser();
                        btn.disabled = true;
                        const upd = Object.assign({}, t, {
                            date: date, amount: amount, description: desc, category: q('#edCat').value,
                            month: monthOf({ date: date }), year: App.dateYear(date),
                            updatedAt: new Date().toISOString(), updatedBy: user
                        });
                        if (income) upd.responsible = person; else upd.authorized = person;
                        if (await save(upd, false)) close(); else btn.disabled = false;
                    }
                }
            ]
        });
    }

    function deleteTx(id) {
        const t = find(id);
        if (!t) return;
        App.confirm({
            title: 'Eliminar transacción',
            message: '¿Eliminar ' + (t.type === 'income' ? 'el ingreso' : 'el egreso') + ' de ' + App.money(t.amount) + ' (' + (t.description || catText(t.category)) + ') del ' + App.fmtDate(t.date, 'long') + '?',
            confirmText: 'Eliminar', danger: true
        }).then(function (ok) {
            if (!ok) return;
            REF.child(String(t._key)).remove()
                .then(function () { App.toast('Transacción eliminada', 'success'); })
                .catch(function (er) { App.toast('Error al eliminar: ' + er.message, 'error'); });
        });
    }

    $('transactionsBody').addEventListener('click', function (e) {
        const b = e.target.closest('button[data-id]');
        if (!b) return;
        const id = b.getAttribute('data-id');
        if (b.classList.contains('view-btn')) viewTx(id);
        else if (b.classList.contains('edit-btn')) editTx(id);
        else if (b.classList.contains('delete-btn')) deleteTx(id);
    });

    /* ------------------------------------------------------------------
       TABLERO
       ------------------------------------------------------------------ */
    function updateDashboard() {
        const t = totals(transactions);
        const prev = sum(transactions.filter(function (x) { return x.category === 'saldo_anterior'; }));
        $('totalIncome').textContent = App.money(t.ingresos);
        $('totalIncomeHint').textContent = prev ? 'Incluye saldo anterior ' + App.money(prev) : transactions.filter(isIncome).length + ' ingresos';
        $('totalExpense').textContent = App.money(t.egresos);
        $('totalExpenseHint').textContent = transactions.filter(isExpense).length + ' egresos';
        $('currentBalance').textContent = App.money(t.saldo);
        $('currentBalance').style.color = t.saldo < 0 ? 'var(--danger)' : '';
        $('totalOffering').textContent = App.money(t.ofrendas);
        $('totalOfferingHint').textContent = transactions.filter(isOffering).length + ' ofrendas registradas';
    }

    function updateAlerts() {
        const c = $('alertsContainer');
        const alerts = [];
        const t = totals(transactions);
        if (!transactions.length) {
            alerts.push(['info', 'fa-circle-info', YEAR > App.realYear() || YEAR === App.realYear()
                ? 'No hay transacciones en ' + YEAR + '. Comienza registrando ingresos y egresos' + (YEAR > App.BASE_YEAR ? ', o traslada el saldo del año anterior con "Cierre de año" en ' + (YEAR - 1) + '.' : '.')
                : 'No hay transacciones registradas en ' + YEAR + '.']);
        } else {
            if (t.saldo < 0) alerts.push(['danger', 'fa-triangle-exclamation', '¡Atención! El saldo del fondo es negativo (' + App.money(t.saldo) + '). Revisa los egresos registrados.']);
            else if (t.saldo < 50000) alerts.push(['warning', 'fa-triangle-exclamation', 'El saldo del fondo es bajo (' + App.money(t.saldo) + '). Considera recaudar más fondos.']);
            if (YEAR === App.realYear()) {
                const mm = new Date().getMonth() + 1;
                const thisMonth = transactions.filter(function (x) { return monthOf(x) === mm; });
                if (!thisMonth.length) alerts.push(['info', 'fa-circle-info', 'No hay transacciones registradas este mes. Recuerda registrar todas las ofrendas y gastos.']);
                else if (!thisMonth.some(isOffering)) alerts.push(['info', 'fa-church', 'No hay ofrendas registradas este mes.']);
            }
        }
        c.innerHTML = alerts.map(function (a) { return '<div class="alert alert--' + a[0] + '"><i class="fas ' + a[1] + '"></i><div>' + App.esc(a[2]) + '</div></div>'; }).join('');
    }

    /* ------------------------------------------------------------------
       TABLA DE TRANSACCIONES
       ------------------------------------------------------------------ */
    function loadMonthFilters() {
        const sel = $('filterMonth'), current = sel.value;
        const months = Array.from(new Set(transactions.map(monthOf))).filter(Boolean).sort(function (a, b) { return b - a; });
        sel.innerHTML = '<option value="all">Todos los meses</option>' + months.map(function (m) { return '<option value="' + m + '">' + App.MESES[m - 1] + ' ' + YEAR + '</option>'; }).join('');
        if (current !== 'all' && months.indexOf(+current) !== -1) sel.value = current;
        const people = new Set();
        all.forEach(function (t) { if (t.responsible) people.add(t.responsible); if (t.authorized) people.add(t.authorized); });
        $('peopleList').innerHTML = Array.from(people).sort().map(function (p) { return '<option value="' + App.esc(p) + '">'; }).join('');
    }

    function filteredTx() {
        const type = $('filterType').value, month = $('filterMonth').value, q = App.normalize($('filterSearch').value.trim());
        return transactions.filter(function (t) {
            if (type === 'income' && t.type !== 'income') return false;
            if (type === 'expense' && t.type !== 'expense') return false;
            if (type === 'offering' && !isOffering(t)) return false;
            if (month !== 'all' && monthOf(t) !== +month) return false;
            if (q && App.normalize([t.description, t.responsible, t.authorized, catText(t.category)].join(' ')).indexOf(q) === -1) return false;
            return true;
        }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')); });
    }

    function updateTransactionsTable() {
        const list = filteredTx();
        const tbody = $('transactionsBody');
        if (!list.length) {
            tbody.innerHTML = '<tr><td colspan="5"><div class="empty"><i class="fas fa-receipt"></i><h3>' + (transactions.length ? 'Sin resultados' : 'Sin transacciones en ' + YEAR) + '</h3><p>' +
                (transactions.length ? 'Prueba con otros filtros.' : 'Registra el primer ingreso o egreso con el formulario.') + '</p></div></td></tr>';
        } else {
            tbody.innerHTML = list.map(function (t) {
                const inc = t.type === 'income';
                const badge = isOffering(t) ? 'badge--orange' : inc ? 'badge--green' : 'badge--red';
                return '<tr><td class="nowrap">' + App.fmtDate(t.date) + '</td>' +
                    '<td><div class="tx-type"><span class="badge ' + badge + '">' + (isOffering(t) ? 'Ofrenda' : inc ? 'Ingreso' : 'Egreso') + '</span><span class="cell-sub">' + App.esc(catText(t.category)) + '</span></div></td>' +
                    '<td><div class="cell-main" style="font-weight:500">' + App.esc(t.description) + '</div><div class="cell-sub">' + App.esc(inc ? (t.responsible || '') : (t.authorized ? 'Autorizó: ' + t.authorized : '')) + '</div></td>' +
                    '<td class="num"><span class="' + (inc ? 'amount-pos' : 'amount-neg') + '">' + (inc ? '+' : '−') + App.money(t.amount) + '</span></td>' +
                    '<td><div class="actions">' +
                    '<button class="action-btn view-btn" data-id="' + App.esc(t.id) + '" title="Ver detalles"><i class="fas fa-eye"></i></button>' +
                    '<button class="action-btn edit-btn" data-id="' + App.esc(t.id) + '" title="Editar"><i class="fas fa-pen"></i></button>' +
                    '<button class="action-btn action-btn--danger delete-btn" data-id="' + App.esc(t.id) + '" title="Eliminar"><i class="fas fa-trash"></i></button>' +
                    '</div></td></tr>';
            }).join('');
        }
        const t = totals(list);
        $('txSummary').textContent = list.length + ' movimiento' + (list.length !== 1 ? 's' : '') + ' · neto ' + App.money(t.ingresos + t.ofrendas - t.egresos);
    }
    ['filterType', 'filterMonth'].forEach(function (id) { $(id).addEventListener('change', updateTransactionsTable); });
    $('filterSearch').addEventListener('input', updateTransactionsTable);

    /* ------------------------------------------------------------------
       GRÁFICOS
       ------------------------------------------------------------------ */
    function chartColors() {
        const dark = App.theme() === 'dark';
        return { text: dark ? '#c3cddd' : '#334155', grid: dark ? 'rgba(255,255,255,.08)' : 'rgba(15,23,42,.08)' };
    }

    function updateCharts() {
        if (!window.Chart) return;
        const col = chartColors();
        Chart.defaults.font.family = "'Inter', 'Segoe UI', sans-serif";
        Chart.defaults.color = col.text;

        // Distribución de gastos
        const byCat = {};
        transactions.filter(isExpense).forEach(function (t) { const k = catText(t.category); byCat[k] = (byCat[k] || 0) + App.num(t.amount); });
        const labels = Object.keys(byCat);
        $('expenseChartEmpty').hidden = !!labels.length;
        if (charts.expense) { charts.expense.destroy(); charts.expense = null; }
        if (labels.length) {
            charts.expense = new Chart($('expenseChart'), {
                type: 'doughnut',
                data: { labels: labels, datasets: [{ data: labels.map(function (l) { return byCat[l]; }), backgroundColor: ['#1565c0', '#f7931e', '#16a34a', '#7c3aed', '#dc2626', '#0d9488', '#f5b400', '#64748b'], borderWidth: 2, borderColor: App.theme() === 'dark' ? '#111a2e' : '#fff' }] },
                options: {
                    responsive: true, maintainAspectRatio: false, cutout: '62%',
                    plugins: {
                        legend: { position: 'bottom', labels: { boxWidth: 12, padding: 12 } },
                        tooltip: { callbacks: { label: function (c) { return ' ' + c.label + ': ' + App.money(c.parsed); } } }
                    }
                }
            });
        }

        // Balance mensual del año
        const inc = [], exp = [], off = [], acc = [];
        let running = 0;
        for (let m = 1; m <= 12; m++) {
            const list = transactions.filter(function (t) { return monthOf(t) === m; });
            const t = totals(list);
            inc.push(t.ingresos); exp.push(t.egresos); off.push(t.ofrendas);
            running += t.saldo; acc.push(running);
        }
        if (charts.balance) charts.balance.destroy();
        charts.balance = new Chart($('balanceChart'), {
            type: 'bar',
            data: {
                labels: App.MESES_CORTOS,
                datasets: [
                    { label: 'Ingresos (sin ofrendas)', data: inc, backgroundColor: '#16a34a', borderRadius: 5, order: 2 },
                    { label: 'Egresos', data: exp, backgroundColor: '#dc2626', borderRadius: 5, order: 2 },
                    { label: 'Ofrendas', data: off, backgroundColor: '#f7931e', borderRadius: 5, order: 2 },
                    { label: 'Saldo acumulado', data: acc, type: 'line', borderColor: '#1565c0', backgroundColor: '#1565c0', tension: .3, pointRadius: 3, order: 1 }
                ]
            },
            options: {
                responsive: true, maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
                plugins: {
                    legend: { position: 'bottom', labels: { boxWidth: 12, padding: 12 } },
                    tooltip: { callbacks: { label: function (c) { return ' ' + c.dataset.label + ': ' + App.money(c.parsed.y); } } }
                },
                scales: {
                    x: { grid: { display: false } },
                    y: { grid: { color: col.grid }, ticks: { callback: function (v) { return App.money(v); } } }
                }
            }
        });
    }
    document.addEventListener('themechange', updateCharts);

    /* ------------------------------------------------------------------
       REPORTES
       ------------------------------------------------------------------ */
    const QUARTERS = { 1: 'Primer trimestre', 2: 'Segundo trimestre', 3: 'Tercer trimestre', 4: 'Cuarto trimestre' };
    const nowMonth = YEAR === App.realYear() ? new Date().getMonth() + 1 : 12;
    $('reportMonth').innerHTML = App.MESES.map(function (m, i) { return '<option value="' + (i + 1) + '"' + (i + 1 === nowMonth ? ' selected' : '') + '>' + m + '</option>'; }).join('');
    $('reportQuarter').value = String(Math.ceil(nowMonth / 3));

    function generateReport(type) {
        let data, title;
        if (type === 'monthly') {
            const m = +$('reportMonth').value;
            data = transactions.filter(function (t) { return monthOf(t) === m; });
            title = 'Reporte mensual · ' + App.MESES[m - 1] + ' ' + YEAR;
        } else if (type === 'quarterly') {
            const q = +$('reportQuarter').value;
            data = transactions.filter(function (t) { return Math.ceil(monthOf(t) / 3) === q; });
            title = 'Reporte trimestral · ' + QUARTERS[q] + ' ' + YEAR;
        } else if (type === 'annual') {
            data = transactions.slice();
            title = 'Reporte anual ' + YEAR;
        } else {
            data = transactions.filter(isOffering);
            title = 'Reporte de ofrendas ' + YEAR;
        }
        data.sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); });
        currentReport = { type: type, title: title, data: data };
        document.querySelectorAll('.report-card').forEach(function (c) { c.classList.toggle('is-active', c.id === type + 'Report'); });
        $('reportContent').hidden = false;
        $('reportTitle').textContent = title;
        $('reportDetails').innerHTML = reportHTML(currentReport, false);
        $('reportContent').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function reportHTML(rep, forPrint) {
        const data = rep.data;
        if (!data.length) return '<div class="empty"><i class="fas fa-file-circle-xmark"></i><h3>Sin movimientos</h3><p>No hay transacciones en este periodo.</p></div>';
        const t = totals(data);
        const kpis = rep.type === 'offering'
            ? [['Total ofrendas', t.ofrendas], ['Cantidad de ofrendas', null, data.length]]
            : [['Ingresos (sin ofrendas)', t.ingresos], ['Ofrendas', t.ofrendas], ['Egresos', t.egresos], ['Saldo del periodo', t.saldo]];
        const kpiHTML = forPrint
            ? '<div class="kpis">' + kpis.map(function (k) { return '<div class="kpi"><small>' + k[0] + '</small><b>' + (k[1] === null ? k[2] : App.money(k[1])) + '</b></div>'; }).join('') + '</div>'
            : '<div class="report-kpis">' + kpis.map(function (k) { return '<div><small>' + k[0] + '</small><b>' + (k[1] === null ? k[2] : App.money(k[1])) + '</b></div>'; }).join('') + '</div>';
        const cls = forPrint ? '' : ' class="table"';
        const rows = data.map(function (x) {
            const inc = x.type === 'income';
            return '<tr><td class="nowrap">' + App.fmtDate(x.date) + '</td><td>' + (isOffering(x) ? 'Ofrenda' : inc ? 'Ingreso' : 'Egreso') + '</td><td>' + App.esc(catText(x.category)) +
                '</td><td>' + App.esc(x.description) + '</td><td>' + App.esc(inc ? (x.responsible || '') : (x.authorized || '')) + '</td><td class="num ' + (inc ? (forPrint ? 'pos' : 'amount-pos') : (forPrint ? 'neg' : 'amount-neg')) + '">' +
                (inc ? '+' : '−') + App.money(x.amount) + '</td></tr>';
        }).join('');
        const foot = rep.type === 'offering'
            ? '<tr' + (forPrint ? ' class="tot"' : '') + '><td colspan="5">Total ofrendas</td><td class="num">' + App.money(t.ofrendas) + '</td></tr>'
            : '<tr' + (forPrint ? ' class="tot"' : '') + '><td colspan="5">Saldo del periodo (ingresos − egresos, sin ofrendas)</td><td class="num">' + App.money(t.saldo) + '</td></tr>';
        return kpiHTML + (forPrint ? '' : '<div class="table-wrap">') + '<table' + cls + '><thead><tr><th>Fecha</th><th>Tipo</th><th>Categoría</th><th>Descripción</th><th>Responsable</th><th class="num">Monto</th></tr></thead><tbody>' +
            rows + '</tbody><tfoot>' + foot + '</tfoot></table>' + (forPrint ? '' : '</div>');
    }

    $('monthlyReport').addEventListener('click', function () { generateReport('monthly'); });
    $('quarterlyReport').addEventListener('click', function () { generateReport('quarterly'); });
    $('annualReport').addEventListener('click', function () { generateReport('annual'); });
    $('offeringReport').addEventListener('click', function () { generateReport('offering'); });
    ['reportMonth', 'reportQuarter'].forEach(function (id) {
        $(id).addEventListener('change', function () {
            if (currentReport && ((id === 'reportMonth' && currentReport.type === 'monthly') || (id === 'reportQuarter' && currentReport.type === 'quarterly'))) generateReport(currentReport.type);
        });
    });
    $('printReport').addEventListener('click', function () {
        if (!currentReport) return;
        App.printDocument(currentReport.title, reportHTML(currentReport, true) + '<div class="firmas"><div>Tesorero(a)</div><div>Presidente(a) del comité</div></div>');
    });
    function txRows(list) {
        return list.map(function (x) {
            return {
                'Fecha': App.fmtDate(x.date), 'Tipo': isOffering(x) ? 'Ofrenda' : x.type === 'income' ? 'Ingreso' : 'Egreso',
                'Categoría': catText(x.category), 'Descripción': x.description || '',
                'Responsable / Autorizado': x.type === 'income' ? (x.responsible || '') : (x.authorized || ''),
                'Ingreso': x.type === 'income' ? App.num(x.amount) : '', 'Egreso': x.type === 'expense' ? App.num(x.amount) : '',
                'Registrado por': x.createdBy || ''
            };
        });
    }
    $('exportExcel').addEventListener('click', function () {
        if (!currentReport) return;
        App.exportRows(txRows(currentReport.data), currentReport.title.slice(0, 31), currentReport.title.replace(/[^\wáéíóúñÁÉÍÓÚÑ]+/g, '_'));
    });
    $('exportAllBtn').addEventListener('click', function () {
        App.exportRows(txRows(transactions.slice().sort(function (a, b) { return String(a.date).localeCompare(String(b.date)); })), 'Finanzas ' + YEAR, 'Finanzas_Fondo_Jovenes_' + YEAR);
    });

    /* ------------------------------------------------------------------
       RESPALDO Y CIERRE DE AÑO
       ------------------------------------------------------------------ */
    $('backupBtn').addEventListener('click', function () {
        const data = all.map(clean);
        App.download(JSON.stringify(data, null, 2), 'respaldo_fondo_jovenes_' + App.today() + '.json', 'application/json');
        App.toast('Respaldo descargado (' + data.length + ' transacciones de todos los años)', 'success');
    });

    $('resetBtn').addEventListener('click', function () {
        const t = totals(transactions);
        const next = YEAR + 1;
        const existing = all.find(function (x) { return x.category === 'saldo_anterior' && App.dateYear(x.date) === next; });
        const canMove = t.saldo > 0;
        App.openModal({
            title: 'Cierre del año ' + YEAR, icon: 'fa-box-archive',
            content:
                '<p class="modal__message">Resumen del año ' + YEAR + ':</p>' +
                '<div class="close-summary">' +
                '<div><small>Ingresos (sin ofrendas)</small><b class="amount-pos">' + App.money(t.ingresos) + '</b></div>' +
                '<div><small>Egresos</small><b class="amount-neg">' + App.money(t.egresos) + '</b></div>' +
                '<div><small>Ofrendas</small><b>' + App.money(t.ofrendas) + '</b></div>' +
                '<div><small>Saldo final</small><b>' + App.money(t.saldo) + '</b></div></div>' +
                '<p class="modal__message">El año <b>' + next + '</b> empezará <b>limpio</b>. Todo lo de ' + YEAR + ' queda guardado y se puede consultar con el selector de año.' +
                (canMove ? ' Puedes trasladar el saldo final como <b>ingreso inicial</b> de ' + next + ' (1 de enero).' : '') + '</p>' +
                (existing ? '<div class="alert alert--warning"><i class="fas fa-triangle-exclamation"></i><div>Ya existe un saldo trasladado en ' + next + ' por ' + App.money(existing.amount) + '. Si trasladas de nuevo, se actualizará ese valor.</div></div>' : ''),
            buttons: [
                { text: 'Cancelar', className: 'btn--ghost' },
                { text: 'Solo ir a ' + next, className: 'btn--ghost', icon: 'fa-arrow-right', onClick: function () { App.setYear(next); } },
                canMove ? {
                    text: 'Trasladar saldo e ir a ' + next, className: 'btn--accent', icon: 'fa-right-left',
                    onClick: async function (close, btn) {
                        const user = await App.ensureUser();
                        btn.disabled = true;
                        const date = next + '-01-01';
                        const tx = Object.assign({}, existing || {}, {
                            id: existing ? existing.id : newId(), type: 'income', date: date, amount: t.saldo,
                            description: 'Saldo trasladado del año ' + YEAR, category: 'saldo_anterior', responsible: user,
                            month: 1, year: next
                        });
                        if (existing) { tx.updatedAt = new Date().toISOString(); tx.updatedBy = user; }
                        else { tx.createdAt = new Date().toISOString(); tx.createdBy = user; }
                        if (await save(tx, !existing)) { App.toast('Saldo trasladado a ' + next, 'success'); setTimeout(function () { App.setYear(next); }, 700); }
                        else btn.disabled = false;
                    }
                } : null
            ].filter(Boolean)
        });
    });

    /* ------------------------------------------------------------------
       TIEMPO REAL
       ------------------------------------------------------------------ */
    $('transactionsBody').innerHTML = '<tr><td colspan="5"><div class="loading"><span class="spinner"></span> Cargando transacciones…</div></td></tr>';
    REF.on('value', function (snap) {
        all = App.snapToList(snap).filter(function (t) { return App.isISODate(t.date); });
        transactions = all.filter(function (t) { return App.isCurrentYearDate(t.date); });
        updateDashboard();
        loadMonthFilters();
        updateTransactionsTable();
        updateAlerts();
        updateCharts();
        if (currentReport) {
            generateReportSilently();
        }
    }, function (er) {
        $('alertsContainer').innerHTML = '<div class="alert alert--danger"><i class="fas fa-circle-xmark"></i><div>No se pudieron cargar las transacciones: ' + App.esc(er.message) + '</div></div>';
    });

    function generateReportSilently() {
        const y = window.scrollY;
        generateReport(currentReport.type);
        window.scrollTo(0, y);
    }
})();

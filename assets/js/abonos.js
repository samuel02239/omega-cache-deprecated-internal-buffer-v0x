/* ==========================================================================
   Abonos al campamento
   Mejoras y correcciones respecto a la versión anterior:
   - Si dos personas registraban un abono a la vez, uno se perdía
     (se leía el valor y se sobrescribía). Ahora se usa una transacción.
   - Cada abono queda en un historial con fecha, método y quién lo registró,
     se puede imprimir su recibo y anular si fue un error.
   - Solo se muestran los inscritos del año seleccionado (corte de año).
   ========================================================================== */
(function () {
    'use strict';
    App.renderShell('abonos');

    const db = App.db('campamento');
    App.watchConnection(db);
    const REF = db.ref('payments');
    const YEAR = App.year();

    let payments = [];
    let selectedId = new URLSearchParams(location.search).get('id');
    let loaded = false;

    const $ = function (id) { return document.getElementById(id); };
    const searchInput = $('searchInput');

    $('abonoDate').value = App.defaultDate();
    $('abonoDate').min = App.yearMin();
    $('abonoDate').max = App.yearMax();

    function selected() { return payments.find(function (p) { return String(p.id) === String(selectedId); }); }

    /* ---------- Resultados ---------- */
    function renderResults() {
        const ul = $('resultsList');
        const term = searchInput.value.trim();
        const q = App.normalize(term);
        let list, title = '';
        if (q.length < 2) {
            $('searchHint').hidden = false;
            list = payments.filter(function (p) { return Camp.balance(p) > 0 && p.status !== 'cancelled'; });
            title = '<li class="cell-sub" style="padding:4px 2px">Personas con saldo pendiente (' + list.length + ')</li>';
        } else {
            $('searchHint').hidden = true;
            const digits = term.replace(/\D/g, '');
            list = payments.filter(function (p) {
                return App.normalize(p.fullName).indexOf(q) !== -1 ||
                    (digits.length >= 2 && String(p.idNumber || '').replace(/\D/g, '').indexOf(digits) !== -1);
            });
        }
        list.sort(function (a, b) { return String(a.fullName || '').localeCompare(String(b.fullName || ''), 'es'); });

        if (!payments.length) {
            ul.innerHTML = '<li class="empty"><i class="fas fa-users-slash"></i><p>No hay inscritos en ' + YEAR + '. Primero registra la inscripción.</p><a class="btn btn--sm btn--primary" href="contabilidad.html">Ir a Inscripción</a></li>';
            return;
        }
        if (!list.length) {
            ul.innerHTML = q.length < 2
                ? '<li class="empty"><i class="fas fa-circle-check"></i><p>¡Todos los inscritos están al día!</p></li>'
                : '<li class="empty"><i class="fas fa-user-slash"></i><p>No se encontró a nadie con "' + App.esc(term) + '".</p></li>';
            return;
        }
        ul.innerHTML = title + list.slice(0, 80).map(function (p) {
            return '<li class="result-item' + (String(p.id) === String(selectedId) ? ' is-selected' : '') + '" data-id="' + App.esc(p.id) + '" tabindex="0">' +
                '<div class="avatar">' + App.esc((p.fullName || '?').charAt(0).toUpperCase()) + '</div>' +
                '<div class="result-info"><h3>' + App.esc(p.fullName || 'Sin nombre') + '</h3><p>' + App.esc(Camp.docText(p) || 'Sin documento') + ' · Saldo ' + App.money(Camp.balance(p)) + '</p></div>' +
                '<span class="badge ' + Camp.statusBadge(p.status) + '">' + Camp.statusText(p.status) + '</span></li>';
        }).join('');
    }

    $('resultsList').addEventListener('click', function (e) {
        const li = e.target.closest('.result-item');
        if (li) selectPerson(li.getAttribute('data-id'));
    });
    $('resultsList').addEventListener('keydown', function (e) {
        const li = e.target.closest('.result-item');
        if (li && e.key === 'Enter') selectPerson(li.getAttribute('data-id'));
    });
    searchInput.addEventListener('input', renderResults);
    searchInput.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') {
            const first = document.querySelector('.result-item');
            if (first) selectPerson(first.getAttribute('data-id'));
        }
    });

    /* ---------- Detalle ---------- */
    function selectPerson(id) {
        selectedId = id;
        renderDetail();
        renderResults();
        if (window.innerWidth < 900) $('detailCard').scrollIntoView({ behavior: 'smooth' });
        setTimeout(function () { if (!$('paymentFormWrapper').hidden) $('newAbonoInput').focus(); }, 250);
    }

    function renderDetail() {
        const p = selected();
        $('detailEmpty').hidden = !!p;
        $('detailBody').hidden = !p;
        if (!p) return;
        const paid = App.num(p.amount), total = App.num(p.totalAmount), missing = Camp.balance(p);
        $('detailAvatar').textContent = (p.fullName || '?').charAt(0).toUpperCase();
        $('detailName').textContent = p.fullName || 'Sin nombre';
        $('detailSub').textContent = [Camp.docText(p) || 'Sin documento', p.location || 'Sin lugar', p.phone].filter(Boolean).join(' · ');
        $('detailStatus').className = 'badge ' + Camp.statusBadge(p.status);
        $('detailStatus').textContent = Camp.statusText(p.status);
        $('amountPaid').textContent = App.money(paid);
        $('amountMissing').textContent = App.money(missing);
        $('amountTotal').textContent = App.money(total);
        $('progressFill').style.width = Camp.percent(p) + '%';
        $('progressText').textContent = Camp.percent(p) + '% pagado' + (p.status === 'cancelled' ? ' · inscripción cancelada' : '');
        $('paymentFormWrapper').hidden = missing <= 0;
        $('completedNote').hidden = missing > 0;

        const quick = [10000, 20000, 50000, 100000].filter(function (v) { return v < missing; });
        $('quickAmounts').innerHTML = quick.map(function (v) { return '<button type="button" data-amount="' + v + '">' + App.money(v) + '</button>'; }).join('') +
            (missing > 0 ? '<button type="button" data-amount="' + missing + '"><i class="fas fa-check"></i> Saldo completo (' + App.money(missing) + ')</button>' : '');
        $('newAbonoInput').max = missing;
        $('historyList').innerHTML = Camp.historyHTML(p, { actions: true });
    }

    $('quickAmounts').addEventListener('click', function (e) {
        const b = e.target.closest('[data-amount]');
        if (b) { $('newAbonoInput').value = b.getAttribute('data-amount'); $('newAbonoInput').focus(); }
    });

    $('changePersonBtn').addEventListener('click', function () {
        selectedId = null;
        renderDetail();
        searchInput.value = '';
        renderResults();
        searchInput.focus();
    });

    /* ---------- Registrar abono (transacción) ---------- */
    $('paymentFormWrapper').addEventListener('submit', async function (e) {
        e.preventDefault();
        const p = selected();
        if (!p) return;
        const monto = Math.round(App.num($('newAbonoInput').value));
        const fecha = $('abonoDate').value;
        const metodo = $('abonoMethod').value;
        if (!monto || monto <= 0) { App.toast('Ingresa un monto válido para abonar', 'warning'); $('newAbonoInput').focus(); return; }
        if (monto > Camp.balance(p)) { App.toast('Ese monto supera lo que falta (' + App.money(Camp.balance(p)) + ')', 'warning'); return; }
        if (!App.isISODate(fecha)) { App.toast('Selecciona la fecha del abono', 'warning'); return; }

        const user = await App.ensureUser();
        const ok = await App.confirm({
            title: 'Confirmar abono',
            message: 'Registrar abono de ' + App.money(monto) + ' (' + Camp.methodLabel(metodo) + ') a ' + p.fullName + '. Nuevo saldo: ' + App.money(Camp.balance(p) - monto) + '.',
            confirmText: 'Registrar'
        });
        if (!ok) return;

        const btn = $('addAbonoBtn');
        btn.disabled = true;
        const key = REF.push().key;
        const now = new Date().toISOString();
        let exceeded = false;
        REF.child(p._key).transaction(function (cur) {
            if (cur === null) return cur;
            const paid = App.num(cur.amount) + monto;
            const total = App.num(cur.totalAmount);
            if (paid > total) { exceeded = true; return; } // cancela la transacción
            exceeded = false;
            cur.amount = paid;
            cur.status = Camp.computeStatus(paid, total, cur.status);
            cur.lastModified = now;
            cur.modifiedBy = user;
            cur.historial = cur.historial || {};
            cur.historial[key] = { monto: monto, fecha: fecha, metodo: metodo, por: user, registrado: now };
            return cur;
        }).then(function (res) {
            if (!res.committed || !res.snapshot.exists()) {
                App.toast(exceeded ? 'El abono supera el saldo actual (otra persona pudo registrar un abono). Revisa el saldo.' : 'No se pudo registrar el abono', 'warning', 5000);
                return;
            }
            $('newAbonoInput').value = '';
            const fresh = Object.assign({}, res.snapshot.val(), { id: p.id, _key: p._key });
            const mov = Camp.movimientos(fresh).find(function (m) { return m._key === key; });
            App.toast('Abono de ' + App.money(monto) + ' registrado', 'success');
            App.confirm({ title: 'Abono registrado', message: '¿Deseas imprimir el recibo de este abono?', confirmText: 'Imprimir recibo', cancelText: 'No, gracias' })
                .then(function (print) { if (print && mov) Camp.printReceipt(fresh, mov); });
        }).catch(function (er) {
            App.toast('Error al guardar el abono: ' + er.message, 'error', 6000);
        }).then(function () { btn.disabled = false; });
    });

    /* ---------- Recibo / anular ---------- */
    $('historyList').addEventListener('click', async function (e) {
        const p = selected();
        if (!p) return;
        const rec = e.target.closest('[data-receipt]');
        if (rec) {
            const k = rec.getAttribute('data-receipt');
            const mov = Camp.movimientos(p).find(function (m) { return k === '__inicial' ? m.inicial : m._key === k; });
            if (mov) Camp.printReceipt(p, mov);
            return;
        }
        const undo = e.target.closest('[data-undo]');
        if (!undo) return;
        const k = undo.getAttribute('data-undo');
        const h = (p.historial || {})[k];
        if (!h) return;
        const ok = await App.confirm({
            title: 'Anular abono',
            message: '¿Anular el abono de ' + App.money(h.monto) + ' del ' + App.fmtDate(h.fecha, 'long') + '? Se restará del total abonado de ' + p.fullName + '.',
            confirmText: 'Anular abono', danger: true
        });
        if (!ok) return;
        const user = await App.ensureUser();
        REF.child(p._key).transaction(function (cur) {
            if (cur === null) return cur;
            if (!cur.historial || !cur.historial[k]) return; // ya fue anulado
            const paid = Math.max(App.num(cur.amount) - App.num(cur.historial[k].monto), 0);
            cur.amount = paid;
            cur.status = Camp.computeStatus(paid, cur.totalAmount, cur.status);
            cur.lastModified = new Date().toISOString();
            cur.modifiedBy = user;
            delete cur.historial[k];
            return cur;
        }).then(function (res) {
            App.toast(res.committed ? 'Abono anulado' : 'Ese abono ya había sido anulado', res.committed ? 'success' : 'info');
        }).catch(function (er) { App.toast('Error al anular: ' + er.message, 'error'); });
    });

    /* ---------- Tiempo real ---------- */
    REF.on('value', function (snap) {
        payments = App.snapToList(snap).filter(App.isCurrentYearRecord);
        if (selectedId && !selected()) {
            if (loaded) App.toast('La persona seleccionada ya no existe', 'warning');
            selectedId = null;
        }
        loaded = true;
        renderResults();
        renderDetail();
    }, function (er) {
        $('resultsList').innerHTML = '<li class="alert alert--danger"><i class="fas fa-circle-xmark"></i> No se pudieron cargar los datos: ' + App.esc(er.message) + '</li>';
    });
})();

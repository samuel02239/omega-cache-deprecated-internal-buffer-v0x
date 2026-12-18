/* ==========================================================================
   Campamento · lógica compartida entre Inscripción/Contabilidad y Abonos
   Estructura de un inscrito en Firebase (nodo "payments"), igual que antes:
     id, fullName, phone, idNumber, gender, isMinor, eps, location,
     paymentMethod, amount, totalAmount, status, paymentDate, registeredAt,
     lastModified, modifiedBy, (campos de menor o de adulto)
   Campos nuevos (opcionales, no rompen los registros antiguos):
     anio      -> año del campamento (si falta, es 2026)
     historial -> abonos posteriores: { clave: {monto, fecha, metodo, por, registrado} }
   "amount" sigue siendo el total abonado de la persona.
   ========================================================================== */
(function () {
    'use strict';
    const C = (window.Camp = {});

    C.DEFAULT_TOTAL = 270000;

    C.STATUS = {
        pending: { text: 'Pendiente', badge: 'badge--amber' },
        partial: { text: 'Abonado', badge: 'badge--blue' },
        completed: { text: 'Completo', badge: 'badge--green' },
        cancelled: { text: 'Cancelado', badge: 'badge--red' }
    };
    C.statusText = function (s) { return (C.STATUS[s] || C.STATUS.pending).text; };
    C.statusBadge = function (s) { return (C.STATUS[s] || C.STATUS.pending).badge; };

    C.METHODS = {
        'EFECTIVO': { label: 'Efectivo', icon: 'fa-money-bill-wave' },
        'TRANSFERENCIA BANCARIA': { label: 'Transferencia bancaria', icon: 'fa-building-columns' },
        'NEQUI': { label: 'Nequi', icon: 'fa-mobile-screen' },
        'DAVIPLATA': { label: 'Daviplata', icon: 'fa-mobile-screen-button' }
    };
    C.methodLabel = function (m) { return (C.METHODS[m] && C.METHODS[m].label) || m || 'Sin método'; };
    C.methodIcon = function (m) { return (C.METHODS[m] && C.METHODS[m].icon) || 'fa-money-check'; };

    C.computeStatus = function (amount, total, previous) {
        if (previous === 'cancelled') return 'cancelled';
        amount = App.num(amount); total = App.num(total);
        if (amount <= 0) return 'pending';
        if (amount >= total) return 'completed';
        return 'partial';
    };

    C.balance = function (p) { return Math.max(App.num(p.totalAmount) - App.num(p.amount), 0); };
    C.percent = function (p) {
        const t = App.num(p.totalAmount);
        return t > 0 ? Math.min(100, Math.round(App.num(p.amount) / t * 100)) : 0;
    };

    C.historial = function (p) {
        const h = p && p.historial;
        if (!h || typeof h !== 'object') return [];
        return Object.keys(h).map(function (k) { return Object.assign({ _key: k }, h[k]); })
            .filter(function (x) { return App.num(x.monto) > 0; })
            .sort(function (a, b) { return String(a.fecha || '').localeCompare(String(b.fecha || '')) || String(a.registrado || '').localeCompare(String(b.registrado || '')); });
    };
    C.histSum = function (p) { return C.historial(p).reduce(function (s, x) { return s + App.num(x.monto); }, 0); };

    // Todos los pagos de una persona: el abono inicial (lo que no está en el
    // historial) más cada abono del historial, con su fecha y método.
    C.movimientos = function (p) {
        const h = C.historial(p);
        const inicial = App.num(p.amount) - h.reduce(function (s, x) { return s + App.num(x.monto); }, 0);
        const out = [];
        if (inicial > 0) out.push({ monto: inicial, fecha: p.paymentDate, metodo: p.paymentMethod, inicial: true });
        return out.concat(h.map(function (x) { return { monto: App.num(x.monto), fecha: x.fecha, metodo: x.metodo || p.paymentMethod, por: x.por, _key: x._key }; }));
    };

    C.docText = function (p) {
        if (p.isMinor === 'yes') return (p.minorDocType ? p.minorDocType + ' ' : '') + (p.idNumber || '');
        return p.idNumber ? 'C.C. ' + p.idNumber : '';
    };

    function row(label, value) {
        return value ? '<dt>' + App.esc(label) + '</dt><dd>' + App.esc(value) + '</dd>' : '';
    }

    C.historyHTML = function (p, opts) {
        const movs = C.movimientos(p);
        if (!movs.length) return '<p class="cell-sub">Aún no hay abonos registrados.</p>';
        return '<ul class="history">' + movs.map(function (m) {
            return '<li><div class="h-icon"><i class="fas ' + C.methodIcon(m.metodo) + '"></i></div>' +
                '<div class="h-info"><strong>' + App.money(m.monto) + '</strong><span>' + App.esc(App.fmtDate(m.fecha, 'long') || 'Sin fecha') + ' · ' + App.esc(C.methodLabel(m.metodo)) +
                (m.inicial ? ' · abono inicial' : '') + (m.por ? ' · por ' + App.esc(m.por) : '') + '</span></div>' +
                (opts && opts.actions && m._key
                    ? '<button class="action-btn" type="button" data-receipt="' + App.esc(m._key) + '" title="Imprimir recibo"><i class="fas fa-receipt"></i></button>' +
                      '<button class="action-btn action-btn--danger" type="button" data-undo="' + App.esc(m._key) + '" title="Anular este abono"><i class="fas fa-rotate-left"></i></button>'
                    : (opts && opts.actions && m.inicial ? '<button class="action-btn" type="button" data-receipt="__inicial" title="Imprimir recibo"><i class="fas fa-receipt"></i></button>' : '')) +
                '</li>';
        }).join('') + '</ul>';
    };

    C.detailHTML = function (p) {
        const minor = p.isMinor === 'yes';
        return '<div class="detail-grid">' +
            '<div><h4>Datos personales</h4><dl class="detail-list">' +
            row('Nombre', p.fullName) + row('Teléfono', p.phone) + row('Documento', C.docText(p)) +
            row('Tipo', minor ? 'Menor de edad' : 'Mayor de edad') + row('Género', p.gender === 'male' ? 'Masculino' : p.gender === 'female' ? 'Femenino' : '') +
            row('EPS', p.eps) +
            row('F. nacimiento', App.fmtDate(minor ? p.minorBirthDate : p.birthDate)) +
            row('F. expedición', App.fmtDate(minor ? p.minorExpeditionDate : p.expeditionDate)) +
            '</dl>' +
            (minor ? '<h4 style="margin-top:16px">Acudiente</h4><dl class="detail-list">' +
                row('Nombre', p.guardianName) + row('Cédula', p.guardianId) + row('Teléfono', p.guardianPhone) +
                row('Parentesco', p.guardianRelationship) + row('F. expedición', App.fmtDate(p.guardianExpeditionDate)) + '</dl>' : '') +
            '</div>' +
            '<div><h4>Pago</h4><dl class="detail-list">' +
            row('Lugar', p.location) + row('Método inicial', C.methodLabel(p.paymentMethod)) +
            row('Abonado', App.money(p.amount)) + row('Valor total', App.money(p.totalAmount)) + row('Saldo', App.money(C.balance(p))) +
            row('Estado', C.statusText(p.status)) + row('Fecha de pago', App.fmtDate(p.paymentDate, 'long')) +
            row('Inscrito el', App.fmtDate(p.registeredAt, 'datetime')) + row('Último cambio', (App.fmtDate(p.lastModified, 'datetime') || '') + (p.modifiedBy ? ' · ' + p.modifiedBy : '')) +
            '</dl><div class="progress" style="margin:12px 0"><div class="progress__bar" style="width:' + C.percent(p) + '%"></div></div>' +
            '<h4 style="margin-top:12px">Historial de abonos</h4>' + C.historyHTML(p) + '</div>' +
            '</div>';
    };

    // Recibo de un abono (mov = elemento de C.movimientos)
    C.printReceipt = function (p, mov) {
        const n = String(mov._key || p.id || '').slice(-6).toUpperCase();
        const html =
            '<div class="kpis"><div class="kpi"><small>Recibo N°</small><b>' + App.esc(n || '—') + '</b></div>' +
            '<div class="kpi"><small>Fecha</small><b>' + App.esc(App.fmtDate(mov.fecha, 'long')) + '</b></div>' +
            '<div class="kpi"><small>Valor recibido</small><b>' + App.money(mov.monto) + '</b></div></div>' +
            '<table><tbody>' +
            '<tr><th style="width:30%">Recibimos de</th><td>' + App.esc(p.fullName) + '</td></tr>' +
            '<tr><th>Documento</th><td>' + App.esc(C.docText(p)) + '</td></tr>' +
            (p.isMinor === 'yes' && p.guardianName ? '<tr><th>Acudiente</th><td>' + App.esc(p.guardianName) + '</td></tr>' : '') +
            '<tr><th>Iglesia</th><td>' + App.esc(p.location || '') + '</td></tr>' +
            '<tr><th>Concepto</th><td>Abono al Campamento de Jóvenes ' + App.recordYear(p) + '</td></tr>' +
            '<tr><th>Método de pago</th><td>' + App.esc(C.methodLabel(mov.metodo)) + '</td></tr>' +
            '</tbody></table>' +
            '<h2>Estado de cuenta</h2><table><tbody>' +
            '<tr><th style="width:30%">Valor del campamento</th><td class="num">' + App.money(p.totalAmount) + '</td></tr>' +
            '<tr><th>Total abonado</th><td class="num pos">' + App.money(p.amount) + '</td></tr>' +
            '<tr class="tot"><td>Saldo pendiente</td><td class="num">' + App.money(C.balance(p)) + '</td></tr>' +
            '</tbody></table>' +
            '<div class="firmas"><div>Recibido por' + (mov.por ? ': ' + App.esc(mov.por) : '') + '</div><div>Firma de quien entrega</div></div>';
        App.printDocument('Recibo de abono · Campamento ' + App.recordYear(p), html);
    };
})();

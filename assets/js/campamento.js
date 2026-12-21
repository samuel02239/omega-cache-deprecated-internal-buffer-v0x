/* ==========================================================================
   Campamento: inscripción, inscritos y contabilidad
   Correcciones respecto a la versión anterior:
   - Todas las fechas se mostraban un día antes (new Date("AAAA-MM-DD") en UTC).
   - El filtro "Método de pago" de contabilidad tenía valores (Nequi,
     Efectivo, Transferencia…) que no coincidían con los guardados
     (EFECTIVO, TRANSFERENCIA BANCARIA): siempre daba vacío.
   - "Limpiar" durante una edición no salía del modo edición: el siguiente
     registro nuevo sobrescribía a la persona editada.
   - Al editar se perdía la fecha de inscripción original y el estado
     "Cancelado" se recalculaba.
   - Se mostraba "guardado" aunque Firebase rechazara la escritura.
   - Los datos se insertaban sin escapar en la tabla.
   - Cada año tiene sus propios inscritos (corte de año).
   - Al escribir el nombre busca entre los inscritos de años anteriores
     y llena sus datos personales para inscribir más rápido.
   ========================================================================== */
(function () {
    'use strict';
    App.renderShell('campamento');

    const db = App.db('campamento');
    App.watchConnection(db);
    const REF = db.ref('payments');
    const YEAR = App.year();

    let payments = [];      // inscritos del año seleccionado
    let allPayments = [];   // inscritos de todos los años (para la búsqueda)
    let editing = null;
    let loaded = false;

    const $ = function (id) { return document.getElementById(id); };
    const val = function (id) { return ($(id).value || '').trim(); };

    // Estado de la búsqueda de inscritos anteriores
    const lookupList = $('lookupList');
    let lookupItems = [];
    let lookupActive = -1;
    let lookupTimer = null;

    /* ------------------------------------------------------------------
       PESTAÑAS
       ------------------------------------------------------------------ */
    function showTab(id) {
        document.querySelectorAll('.nav-tab').forEach(function (t) { t.classList.toggle('is-active', t.getAttribute('data-tab') === id); });
        document.querySelectorAll('.tab-panel').forEach(function (p) { p.classList.toggle('is-active', p.id === id); });
        if (history.replaceState) history.replaceState(null, '', '#' + id);
    }
    document.querySelectorAll('.nav-tab').forEach(function (t) {
        t.addEventListener('click', function () { showTab(t.getAttribute('data-tab')); });
    });
    if (['inscritos', 'contabilidad'].indexOf(location.hash.slice(1)) !== -1) {
        showTab(location.hash.slice(1));
        setTimeout(function () { window.scrollTo(0, 0); }, 0);
    }

    /* ------------------------------------------------------------------
       FORMULARIO
       ------------------------------------------------------------------ */
    const today = App.today();
    ['birthDate', 'minorBirthDate', 'expeditionDate', 'minorExpeditionDate', 'guardianExpeditionDate'].forEach(function (id) {
        $(id).max = today; $(id).min = '1920-01-01';
    });
    $('paymentDate').value = App.defaultDate();

    $('location').addEventListener('change', function () {
        $('otherLocationGroup').hidden = this.value !== 'otro';
        if (this.value === 'otro') $('otherLocation').focus();
    });
    $('isMinor').addEventListener('change', function () { toggleMinorFields(true); });
    ['amount', 'totalAmount'].forEach(function (id) { $(id).addEventListener('input', updatePreview); });

    const MINOR_IDS = ['minorDocType', 'minorDocNumber', 'minorBirthDate', 'minorExpeditionDate', 'guardianName', 'guardianId', 'guardianPhone', 'guardianRelationship', 'guardianExpeditionDate'];
    const ADULT_IDS = ['idNumber', 'expeditionDate', 'birthDate'];

    function toggleMinorFields(clear) {
        const v = $('isMinor').value;
        $('minorFields').hidden = v !== 'yes';
        $('adultFields').hidden = v !== 'no';
        $('payStep').textContent = v === 'yes' ? '4' : v === 'no' ? '3' : '2';
        if (clear) {
            if (v === 'yes') ADULT_IDS.forEach(function (id) { $(id).value = ''; });
            if (v === 'no') MINOR_IDS.forEach(function (id) { $(id).value = ''; });
        }
    }

    function defaultTotal() {
        const counts = {};
        payments.forEach(function (p) { const t = App.num(p.totalAmount); if (t > 0) counts[t] = (counts[t] || 0) + 1; });
        const best = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0];
        return best ? +best : Camp.DEFAULT_TOTAL;
    }

    function updatePreview() {
        const amount = App.num($('amount').value);
        const total = App.num($('totalAmount').value);
        const status = Camp.computeStatus(amount, total, editing && editing.status);
        const pct = total > 0 ? Math.min(100, Math.round(amount / total * 100)) : 0;
        $('pvPaid').textContent = App.money(amount);
        $('pvBalance').textContent = App.money(Math.max(total - amount, 0));
        $('pvStatus').textContent = Camp.statusText(status);
        $('pvStatus').className = 'badge ' + Camp.statusBadge(status);
        $('pvBar').style.width = pct + '%';
        const h = editing ? Camp.histSum(editing) : 0;
        $('amountHint').textContent = h > 0
            ? 'Incluye ' + App.money(h) + ' de abonos registrados en "Abonos".'
            : 'Puede ser 0 si solo se inscribe.';
    }

    function clearInvalid() { document.querySelectorAll('#paymentForm .is-invalid').forEach(function (el) { el.classList.remove('is-invalid'); }); }

    function clearForm() {
        $('paymentForm').reset();
        editing = null;
        closeLookup();
        $('prefillHint').hidden = true;
        clearInvalid();
        $('editBanner').hidden = true;
        $('formTitle').textContent = 'Nueva inscripción';
        $('saveBtn').innerHTML = '<i class="fas fa-save"></i> Guardar inscripción';
        $('otherLocationGroup').hidden = true;
        $('paymentDate').value = App.defaultDate();
        $('totalAmount').value = defaultTotal();
        toggleMinorFields(false);
        updatePreview();
    }
    $('clearForm').addEventListener('click', clearForm);
    $('cancelEdit').addEventListener('click', function () { clearForm(); App.toast('Edición cancelada', 'info'); });

    function requireFields(ids) {
        const missing = ids.filter(function (id) { return !val(id); });
        missing.forEach(function (id) { $(id).classList.add('is-invalid'); });
        if (missing.length) $(missing[0]).focus();
        return !missing.length;
    }
    document.querySelectorAll('#paymentForm input, #paymentForm select').forEach(function (el) {
        el.addEventListener('input', function () { el.classList.remove('is-invalid'); });
        el.addEventListener('change', function () { el.classList.remove('is-invalid'); });
    });

    $('paymentForm').addEventListener('submit', async function (e) {
        e.preventDefault();
        clearInvalid();
        const isMinor = $('isMinor').value;

        if (!requireFields(['fullName', 'phone', 'eps', 'gender', 'isMinor'])) { App.toast('Completa los datos personales obligatorios', 'warning'); return; }
        if (isMinor === 'yes' && !requireFields(['minorDocType', 'minorDocNumber', 'guardianName', 'guardianId', 'guardianPhone', 'guardianRelationship'])) {
            App.toast('Completa los datos del menor y del acudiente', 'warning'); return;
        }
        if (isMinor === 'no' && !requireFields(['idNumber', 'expeditionDate'])) { App.toast('Completa la cédula y la fecha de expedición', 'warning'); return; }
        if (!requireFields(['location', 'paymentMethod', 'paymentDate', 'totalAmount'])) { App.toast('Completa el lugar y los datos del pago', 'warning'); return; }

        let location = $('location').value;
        if (location === 'otro') {
            location = val('otherLocation');
            if (!location) { $('otherLocation').classList.add('is-invalid'); App.toast('Especifica el lugar', 'warning'); return; }
        }
        const phoneDigits = val('phone').replace(/\D/g, '');
        if (phoneDigits.length < 7) { $('phone').classList.add('is-invalid'); App.toast('Revisa el número de teléfono', 'warning'); return; }

        const amount = App.num($('amount').value);
        const totalAmount = App.num($('totalAmount').value);
        if (amount < 0) { $('amount').classList.add('is-invalid'); App.toast('El monto abonado no puede ser negativo', 'warning'); return; }
        if (totalAmount <= 0) { $('totalAmount').classList.add('is-invalid'); App.toast('El valor total debe ser mayor a 0', 'warning'); return; }
        if (amount > totalAmount) { $('amount').classList.add('is-invalid'); App.toast('El monto abonado no puede ser mayor al valor total', 'warning'); return; }
        if (editing && amount < Camp.histSum(editing)) {
            $('amount').classList.add('is-invalid');
            App.toast('El abonado no puede ser menor a los abonos registrados (' + App.money(Camp.histSum(editing)) + '). Anula abonos desde la ficha si es necesario.', 'warning', 5000);
            return;
        }
        const paymentDate = $('paymentDate').value;
        if (!App.isISODate(paymentDate)) { $('paymentDate').classList.add('is-invalid'); App.toast('La fecha de pago no es válida', 'warning'); return; }

        const idNumber = isMinor === 'yes' ? val('minorDocNumber') : val('idNumber');
        const dup = payments.find(function (p) {
            return (!editing || p._key !== editing._key) && String(p.idNumber || '').replace(/\D/g, '') === idNumber.replace(/\D/g, '') && idNumber;
        });
        if (dup) {
            (isMinor === 'yes' ? $('minorDocNumber') : $('idNumber')).classList.add('is-invalid');
            App.toast('Ya existe una persona inscrita en ' + YEAR + ' con este documento: ' + dup.fullName, 'warning', 5000);
            return;
        }

        const user = await App.ensureUser();
        const now = new Date().toISOString();
        const data = {
            fullName: val('fullName').replace(/\s+/g, ' '),
            phone: val('phone'),
            idNumber: idNumber,
            gender: $('gender').value,
            isMinor: isMinor,
            eps: val('eps'),
            location: location,
            paymentMethod: $('paymentMethod').value,
            amount: amount,
            totalAmount: totalAmount,
            status: Camp.computeStatus(amount, totalAmount, editing && editing.status),
            paymentDate: paymentDate,
            lastModified: now,
            modifiedBy: user
        };
        // Campos según edad (null borra el campo que ya no aplica)
        if (isMinor === 'yes') {
            Object.assign(data, {
                minorDocType: $('minorDocType').value, guardianName: val('guardianName'), guardianId: val('guardianId'),
                guardianPhone: val('guardianPhone'), guardianRelationship: val('guardianRelationship'),
                minorBirthDate: $('minorBirthDate').value, minorExpeditionDate: $('minorExpeditionDate').value,
                guardianExpeditionDate: $('guardianExpeditionDate').value,
                expeditionDate: null, birthDate: null
            });
        } else {
            Object.assign(data, {
                expeditionDate: $('expeditionDate').value, birthDate: $('birthDate').value,
                minorDocType: null, guardianName: null, guardianId: null, guardianPhone: null, guardianRelationship: null,
                minorBirthDate: null, minorExpeditionDate: null, guardianExpeditionDate: null
            });
        }

        const btn = $('saveBtn');
        btn.disabled = true;
        let op;
        const wasEdit = !!editing;
        if (editing) {
            op = REF.child(editing._key).update(data);
        } else {
            const key = App.uid();
            op = REF.child(key).set(Object.assign({ id: key, anio: YEAR, registeredAt: now }, data));
        }
        op.then(function () {
            App.toast(wasEdit ? 'Inscripción actualizada' : data.fullName + ' quedó inscrito(a)', 'success');
            clearForm();
            $('fullName').focus();
        }).catch(function (er) {
            App.toast('No se pudo guardar en la base de datos: ' + er.message, 'error', 6000);
        }).then(function () { btn.disabled = false; });
    });

    function editPayment(id) {
        const p = payments.find(function (x) { return String(x.id) === String(id); });
        if (!p) return;
        clearForm();
        editing = p;
        $('fullName').value = p.fullName || '';
        $('phone').value = p.phone || '';
        $('gender').value = p.gender || '';
        $('eps').value = p.eps || '';
        $('isMinor').value = p.isMinor === 'yes' ? 'yes' : 'no';
        toggleMinorFields(false);
        if (p.isMinor === 'yes') {
            $('minorDocType').value = p.minorDocType || '';
            $('minorDocNumber').value = p.idNumber || '';
            $('guardianName').value = p.guardianName || '';
            $('guardianId').value = p.guardianId || '';
            $('guardianPhone').value = p.guardianPhone || '';
            $('guardianRelationship').value = p.guardianRelationship || '';
            $('minorBirthDate').value = p.minorBirthDate || '';
            $('minorExpeditionDate').value = p.minorExpeditionDate || '';
            $('guardianExpeditionDate').value = p.guardianExpeditionDate || '';
        } else {
            $('idNumber').value = p.idNumber || '';
            $('expeditionDate').value = p.expeditionDate || '';
            $('birthDate').value = p.birthDate || '';
        }
        const opt = Array.from($('location').options).some(function (o) { return o.value === p.location && o.value !== 'otro'; });
        $('location').value = opt ? p.location : (p.location ? 'otro' : '');
        $('otherLocationGroup').hidden = opt || !p.location;
        $('otherLocation').value = opt ? '' : (p.location || '');
        if (p.paymentMethod && !Array.from($('paymentMethod').options).some(function (o) { return o.value === p.paymentMethod; })) {
            $('paymentMethod').insertAdjacentHTML('beforeend', '<option value="' + App.esc(p.paymentMethod) + '">' + App.esc(p.paymentMethod) + '</option>');
        }
        $('paymentMethod').value = p.paymentMethod || '';
        $('amount').value = App.num(p.amount);
        $('totalAmount').value = App.num(p.totalAmount) || defaultTotal();
        $('paymentDate').value = p.paymentDate || '';
        $('editName').textContent = p.fullName || '';
        $('editBanner').hidden = false;
        $('formTitle').textContent = 'Editar inscripción';
        $('saveBtn').innerHTML = '<i class="fas fa-save"></i> Guardar cambios';
        updatePreview();
        showTab('registro');
        window.scrollTo({ top: 0, behavior: 'smooth' });
        setTimeout(function () { $('fullName').focus(); }, 300);
    }

    /* ------------------------------------------------------------------
       BÚSQUEDA DE INSCRITOS DE AÑOS ANTERIORES
       Al escribir el nombre se buscan personas que ya fueron a otros
       campamentos; al elegir una se llenan sus datos personales (no los
       del pago). También avisa si la persona ya está inscrita este año.
       ------------------------------------------------------------------ */
    function personKey(p) {
        const doc = String(p.idNumber || '').replace(/\D/g, '');
        return doc ? 'd:' + doc : 'n:' + App.normalize(p.fullName).replace(/\s+/g, ' ').trim();
    }
    function regTime(p) { return Date.parse(p.lastModified || p.registeredAt || '') || 0; }

    // Personas de otros años, una sola vez cada una (la inscripción más reciente)
    function previousPeople() {
        const actuales = new Set(payments.map(personKey));
        const seen = {};
        allPayments
            .filter(function (p) { return App.recordYear(p) !== YEAR && p.fullName; })
            .sort(function (a, b) { return (App.recordYear(b) - App.recordYear(a)) || (regTime(b) - regTime(a)); })
            .forEach(function (p) {
                const k = personKey(p);
                if (!seen[k] && !actuales.has(k)) seen[k] = p;
            });
        return Object.keys(seen).map(function (k) { return seen[k]; });
    }

    function matchScore(p, tokens, digits) {
        const name = App.normalize(p.fullName);
        if (tokens.length && tokens.every(function (t) { return name.indexOf(t) !== -1; })) {
            return (name.indexOf(tokens[0]) === 0 ? 3 : 2) + (name.split(' ').some(function (w) { return w.indexOf(tokens[tokens.length - 1]) === 0; }) ? 1 : 0);
        }
        if (digits.length >= 4 && String(p.idNumber || '').replace(/\D/g, '').indexOf(digits) !== -1) return 2;
        return 0;
    }

    function highlight(text, tokens) {
        let html = App.esc(text);
        tokens.forEach(function (t) {
            if (!t) return;
            // Coincidencia sin tildes: se busca sobre el texto normalizado
            const norm = App.normalize(text);
            const idx = norm.indexOf(t);
            if (idx === -1) return;
            const orig = text.substr(idx, t.length);
            html = html.replace(App.esc(orig), '<mark>' + App.esc(orig) + '</mark>');
        });
        return html;
    }

    function ageFrom(iso) {
        if (!App.isISODate(iso)) return null;
        const b = App.parseDate(iso), t = App.parseDate(App.today());
        let a = t.getFullYear() - b.getFullYear();
        if (t.getMonth() < b.getMonth() || (t.getMonth() === b.getMonth() && t.getDate() < b.getDate())) a--;
        return a;
    }

    function closeLookup() {
        lookupList.hidden = true;
        lookupList.innerHTML = '';
        lookupItems = [];
        lookupActive = -1;
        $('fullName').setAttribute('aria-expanded', 'false');
    }

    function renderLookup() {
        const q = val('fullName');
        const tokens = App.normalize(q).split(/\s+/).filter(Boolean);
        const digits = q.replace(/\D/g, '');
        if (editing || q.replace(/\s/g, '').length < 2) { closeLookup(); return; }

        const actuales = payments
            .map(function (p) { return { p: p, s: matchScore(p, tokens, digits), current: true }; })
            .filter(function (x) { return x.s > 0; });
        const previos = previousPeople()
            .map(function (p) { return { p: p, s: matchScore(p, tokens, digits), current: false }; })
            .filter(function (x) { return x.s > 0; });
        const byScore = function (a, b) { return (b.s - a.s) || a.p.fullName.localeCompare(b.p.fullName, 'es'); };
        lookupItems = previos.sort(byScore).slice(0, 8).concat(actuales.sort(byScore).slice(0, 3));
        lookupActive = -1;

        if (!lookupItems.length) {
            // Solo se informa cuando hay a quién buscar
            if (previousPeople().length) {
                lookupList.innerHTML = '<li class="lookup__empty"><i class="fas fa-user-plus"></i> No se encontró en años anteriores: es una persona nueva.</li>';
                lookupList.hidden = false;
            } else closeLookup();
            return;
        }

        let html = '';
        lookupItems.forEach(function (it, i) {
            if (i === 0 && !it.current) html += '<li class="lookup__head">Fueron a campamentos anteriores · elige para llenar sus datos</li>';
            if (it.current && (i === 0 || !lookupItems[i - 1].current)) html += '<li class="lookup__head">Ya inscritos en ' + YEAR + '</li>';
            const p = it.p;
            const doc = p.idNumber ? 'Doc. ' + App.esc(p.idNumber) : 'Sin documento';
            const extra = [doc, p.location ? App.esc(p.location) : '', p.phone ? App.esc(p.phone) : ''].filter(Boolean).join(' · ');
            const badge = it.current
                ? '<span class="badge badge--orange">Ya inscrito</span>'
                : '<span class="badge badge--blue">' + App.recordYear(p) + '</span>';
            html += '<li class="lookup__item" role="option" data-i="' + i + '">' +
                '<div class="avatar">' + App.esc(p.fullName.charAt(0).toUpperCase()) + '</div>' +
                '<div class="who"><strong>' + highlight(p.fullName, tokens) + '</strong><span>' + extra + '</span></div>' + badge + '</li>';
        });
        lookupList.innerHTML = html;
        lookupList.hidden = false;
        $('fullName').setAttribute('aria-expanded', 'true');
    }

    function setActive(i) {
        const items = lookupList.querySelectorAll('.lookup__item');
        if (!items.length) return;
        lookupActive = (i + items.length) % items.length;
        items.forEach(function (el, j) { el.classList.toggle('is-active', j === lookupActive); });
        items[lookupActive].scrollIntoView({ block: 'nearest' });
    }

    function pickLookup(i) {
        const it = lookupItems[i];
        if (!it) return;
        closeLookup();
        if (it.current) {
            App.toast(it.p.fullName + ' ya está inscrito(a) en ' + YEAR + '. Se abrió su inscripción para editarla.', 'info', 5000);
            editPayment(it.p.id);
            return;
        }
        prefillFrom(it.p);
    }

    function prefillFrom(p) {
        const keepTotal = $('totalAmount').value;
        $('fullName').value = p.fullName || '';
        $('phone').value = p.phone || '';
        $('gender').value = p.gender || '';
        $('eps').value = p.eps || '';

        const wasMinor = p.isMinor === 'yes';
        const birth = wasMinor ? p.minorBirthDate : p.birthDate;
        const age = ageFrom(birth);
        const nowAdult = wasMinor && age !== null && age >= 18;
        const aviso = [];

        if (wasMinor && !nowAdult) {
            $('isMinor').value = 'yes';
            toggleMinorFields(true);
            $('minorDocType').value = p.minorDocType || '';
            $('minorDocNumber').value = p.idNumber || '';
            $('minorBirthDate').value = p.minorBirthDate || '';
            $('minorExpeditionDate').value = p.minorExpeditionDate || '';
            $('guardianName').value = p.guardianName || '';
            $('guardianId').value = p.guardianId || '';
            $('guardianPhone').value = p.guardianPhone || '';
            $('guardianRelationship').value = p.guardianRelationship || '';
            $('guardianExpeditionDate').value = p.guardianExpeditionDate || '';
        } else {
            $('isMinor').value = 'no';
            toggleMinorFields(true);
            $('birthDate').value = birth || '';
            if (nowAdult) {
                // Cumplió 18: debe registrar su cédula nueva
                $('idNumber').value = '';
                $('expeditionDate').value = '';
                aviso.push('ya cumplió 18 años: ingresa su <b>cédula</b> y fecha de expedición');
            } else {
                $('idNumber').value = p.idNumber || '';
                $('expeditionDate').value = p.expeditionDate || '';
            }
        }

        const opt = Array.from($('location').options).some(function (o) { return o.value === p.location && o.value !== 'otro'; });
        $('location').value = opt ? p.location : (p.location ? 'otro' : '');
        $('otherLocationGroup').hidden = opt || !p.location;
        $('otherLocation').value = opt ? '' : (p.location || '');

        // El pago es nuevo: no se copia nada del pago anterior
        $('amount').value = '';
        $('totalAmount').value = keepTotal || defaultTotal();
        clearInvalid();
        updatePreview();

        const hint = $('prefillHint');
        hint.innerHTML = '<i class="fas fa-circle-check"></i><span>Datos cargados de su inscripción ' + App.recordYear(p) +
            '. Revisa que estén actualizados' + (aviso.length ? '; ' + aviso.join('; ') : '') + ' y completa el pago.</span>' +
            '<button type="button" id="undoPrefill">Deshacer</button>';
        hint.hidden = false;
        App.toast('Datos de ' + p.fullName + ' cargados', 'success');
        const next = nowAdult ? $('idNumber') : $('phone');
        setTimeout(function () { next.focus(); }, 50);
    }

    $('prefillHint').addEventListener('click', function (e) {
        if (e.target.id !== 'undoPrefill') return;
        clearForm();
        $('fullName').focus();
    });

    $('fullName').addEventListener('input', function () {
        clearTimeout(lookupTimer);
        lookupTimer = setTimeout(renderLookup, 120);
    });
    $('fullName').addEventListener('focus', function () { if (val('fullName').length >= 2 && $('prefillHint').hidden) renderLookup(); });
    $('fullName').addEventListener('blur', function () { setTimeout(closeLookup, 150); });
    $('fullName').addEventListener('keydown', function (e) {
        if (lookupList.hidden) return;
        if (e.key === 'ArrowDown') { e.preventDefault(); setActive(lookupActive + 1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(lookupActive - 1); }
        else if (e.key === 'Enter') { e.preventDefault(); if (lookupActive >= 0) pickLookup(lookupActive); else closeLookup(); }
        else if (e.key === 'Escape') { closeLookup(); }
    });
    // mousedown para elegir antes de que el campo pierda el foco
    lookupList.addEventListener('mousedown', function (e) {
        const li = e.target.closest('.lookup__item');
        if (!li) return;
        e.preventDefault();
        pickLookup(parseInt(li.getAttribute('data-i'), 10));
    });

    function deletePayment(id) {
        const p = payments.find(function (x) { return String(x.id) === String(id); });
        if (!p) return;
        App.confirm({
            title: 'Eliminar inscripción',
            message: '¿Eliminar a ' + p.fullName + '? Se borrará su inscripción y todos sus abonos (' + App.money(p.amount) + '). Si solo no asistirá, es mejor cambiar el estado a "Cancelado".',
            confirmText: 'Eliminar', danger: true
        }).then(function (ok) {
            if (!ok) return;
            REF.child(p._key).remove()
                .then(function () { App.toast('Inscripción eliminada', 'success'); if (editing && editing._key === p._key) clearForm(); })
                .catch(function (er) { App.toast('Error al eliminar: ' + er.message, 'error'); });
        });
    }

    function showDetail(id) {
        const p = payments.find(function (x) { return String(x.id) === String(id); });
        if (!p) return;
        App.openModal({
            title: p.fullName, icon: 'fa-id-card', size: 'lg',
            content: Camp.detailHTML(p),
            buttons: [
                { text: 'Cerrar', className: 'btn--ghost' },
                { text: 'Registrar abono', className: 'btn--soft', icon: 'fa-hand-holding-dollar', onClick: function () { location.href = 'abonocampamento.html?id=' + encodeURIComponent(p.id); } },
                { text: 'Editar', className: 'btn--primary', icon: 'fa-pen', onClick: function (close) { close(); editPayment(p.id); } }
            ]
        });
    }

    /* ------------------------------------------------------------------
       INSCRITOS
       ------------------------------------------------------------------ */
    function filteredPayments() {
        const q = App.normalize(val('searchInscritos'));
        const loc = $('filterLocation').value, g = $('filterGender').value, st = $('filterStatus').value, age = $('filterAgeType').value;
        return payments.filter(function (p) {
            if (q) {
                const hay = App.normalize([p.fullName, p.idNumber, p.phone, p.eps, p.guardianName, p.guardianId, p.location].join(' '));
                if (hay.indexOf(q) === -1) return false;
            }
            if (loc && p.location !== loc) return false;
            if (g && p.gender !== g) return false;
            if (st && (p.status || 'pending') !== st) return false;
            if (age === 'minor' && p.isMinor !== 'yes') return false;
            if (age === 'adult' && p.isMinor === 'yes') return false;
            return true;
        }).sort(function (a, b) { return String(b.registeredAt || '').localeCompare(String(a.registeredAt || '')); });
    }

    function rowHTML(p) {
        const minor = p.isMinor === 'yes';
        const bal = Camp.balance(p);
        const st = p.status || 'pending';
        return '<tr class="' + (st === 'cancelled' ? 'is-cancelled' : '') + '">' +
            '<td><div class="cell-main">' + App.esc(p.fullName) + '</div><div class="cell-sub"><i class="fas fa-phone"></i> ' + App.esc(p.phone || '-') + '</div></td>' +
            '<td class="nowrap">' + App.esc(C_doc(p)) + '</td>' +
            '<td><span class="badge ' + (minor ? 'badge--violet' : 'badge--blue') + '">' + (minor ? 'Menor' : 'Adulto') + '</span></td>' +
            '<td>' + (p.gender === 'male' ? 'Masculino' : p.gender === 'female' ? 'Femenino' : '-') + '</td>' +
            '<td>' + App.esc(p.eps || '-') + '</td>' +
            '<td>' + (minor && p.guardianName ? App.esc(p.guardianName) + '<div class="cell-sub">' + App.esc(p.guardianRelationship || '') + (p.guardianPhone ? ' · ' + App.esc(p.guardianPhone) : '') + '</div>' : '-') + '</td>' +
            '<td class="col-extra nowrap">' + App.fmtDate(p.birthDate) + '</td>' +
            '<td class="col-extra nowrap">' + App.fmtDate(p.expeditionDate) + '</td>' +
            '<td class="col-extra nowrap">' + App.fmtDate(p.minorBirthDate) + '</td>' +
            '<td class="col-extra nowrap">' + App.fmtDate(p.minorExpeditionDate) + '</td>' +
            '<td class="col-extra nowrap">' + App.fmtDate(p.guardianExpeditionDate) + '</td>' +
            '<td>' + App.esc(p.location || '-') + '</td>' +
            '<td><span class="method"><i class="fas ' + Camp.methodIcon(p.paymentMethod) + '"></i>' + App.esc(Camp.methodLabel(p.paymentMethod)) + '</span></td>' +
            '<td class="num"><span class="' + (App.num(p.amount) > 0 ? 'amount-pos' : 'amount-warn') + '">' + App.money(p.amount) + '</span></td>' +
            '<td class="num">' + App.money(p.totalAmount) + '</td>' +
            '<td class="num saldo-cell"><span class="' + (bal > 0 ? 'amount-warn' : 'amount-pos') + '">' + App.money(bal) + '</span>' +
            '<div class="progress progress--sm"><div class="progress__bar" style="width:' + Camp.percent(p) + '%"></div></div></td>' +
            '<td><select class="status-select status-' + st + '" data-status="' + App.esc(p.id) + '" aria-label="Estado">' +
            Object.keys(Camp.STATUS).map(function (k) { return '<option value="' + k + '"' + (k === st ? ' selected' : '') + '>' + Camp.STATUS[k].text + '</option>'; }).join('') +
            '</select></td>' +
            '<td class="nowrap">' + (App.fmtDate(p.paymentDate) || 'Sin fecha') + '</td>' +
            '<td><div class="actions">' +
            '<button class="action-btn" data-view="' + App.esc(p.id) + '" title="Ver ficha"><i class="fas fa-eye"></i></button>' +
            '<button class="action-btn" data-edit="' + App.esc(p.id) + '" title="Editar"><i class="fas fa-pen"></i></button>' +
            '<button class="action-btn action-btn--danger" data-del="' + App.esc(p.id) + '" title="Eliminar"><i class="fas fa-trash"></i></button>' +
            '</div></td></tr>';
    }
    function C_doc(p) { return Camp.docText(p) || '-'; }

    function renderInscritos() {
        const list = filteredPayments();
        const tbody = $('inscritosTable');
        $('inscritosCount').textContent = payments.length;
        if (!payments.length) {
            tbody.innerHTML = '<tr><td colspan="19"><div class="empty"><i class="fas fa-users-slash"></i><h3>Aún no hay inscritos en ' + YEAR + '</h3><p>Registra la primera inscripción en la pestaña "Inscripción".</p></div></td></tr>';
        } else if (!list.length) {
            tbody.innerHTML = '<tr><td colspan="19"><div class="empty"><i class="fas fa-search"></i><h3>Sin resultados</h3><p>No hay inscritos con esos filtros.</p></div></td></tr>';
        } else {
            tbody.innerHTML = list.map(rowHTML).join('');
        }
        const abonado = list.reduce(function (s, p) { return s + App.num(p.amount); }, 0);
        const saldo = list.filter(function (p) { return p.status !== 'cancelled'; }).reduce(function (s, p) { return s + Camp.balance(p); }, 0);
        $('listSummary').innerHTML = 'Mostrando <strong>' + list.length + '</strong> de ' + payments.length + ' inscritos · Abonado <strong>' + App.money(abonado) + '</strong> · Saldo <strong>' + App.money(saldo) + '</strong>';
    }

    $('inscritosTable').addEventListener('click', function (e) {
        const b = e.target.closest('button');
        if (!b) return;
        if (b.dataset.view) showDetail(b.dataset.view);
        else if (b.dataset.edit) editPayment(b.dataset.edit);
        else if (b.dataset.del) deletePayment(b.dataset.del);
    });
    $('inscritosTable').addEventListener('change', async function (e) {
        const sel = e.target.closest('[data-status]');
        if (!sel) return;
        const p = payments.find(function (x) { return String(x.id) === sel.dataset.status; });
        if (!p) return;
        const user = await App.ensureUser();
        REF.child(p._key).update({ status: sel.value, lastModified: new Date().toISOString(), modifiedBy: user })
            .then(function () { App.toast('Estado de ' + p.fullName + ': ' + Camp.statusText(sel.value), 'success'); })
            .catch(function (er) { App.toast('No se pudo cambiar el estado: ' + er.message, 'error'); renderInscritos(); });
    });
    ['searchInscritos', 'filterLocation', 'filterGender', 'filterStatus', 'filterAgeType'].forEach(function (id) {
        $(id).addEventListener(id === 'searchInscritos' ? 'input' : 'change', renderInscritos);
    });
    $('allColumns').addEventListener('change', function () { $('inscritosTableEl').classList.toggle('show-all', this.checked); });

    $('printList').addEventListener('click', function () {
        const list = filteredPayments();
        if (!list.length) { App.toast('No hay inscritos para imprimir', 'warning'); return; }
        let tA = 0, tT = 0, tS = 0;
        const rows = list.map(function (p, i) {
            tA += App.num(p.amount); tT += App.num(p.totalAmount); tS += p.status === 'cancelled' ? 0 : Camp.balance(p);
            return '<tr><td>' + (i + 1) + '</td><td>' + App.esc(p.fullName) + '</td><td>' + App.esc(Camp.docText(p)) + '</td><td>' + App.esc(p.phone || '') + '</td><td>' +
                App.esc(p.location || '') + '</td><td class="num">' + App.money(p.amount) + '</td><td class="num">' + App.money(p.totalAmount) + '</td><td class="num">' +
                App.money(Camp.balance(p)) + '</td><td>' + Camp.statusText(p.status) + '</td></tr>';
        }).join('');
        App.printDocument('Listado de inscritos · Campamento ' + YEAR,
            '<table><thead><tr><th>#</th><th>Nombre</th><th>Documento</th><th>Teléfono</th><th>Lugar</th><th class="num">Abono</th><th class="num">Total</th><th class="num">Saldo</th><th>Estado</th></tr></thead><tbody>' +
            rows + '</tbody><tfoot><tr class="tot"><td colspan="5">Totales (' + list.length + ' personas)</td><td class="num">' + App.money(tA) + '</td><td class="num">' + App.money(tT) + '</td><td class="num">' + App.money(tS) + '</td><td></td></tr></tfoot></table>');
    });

    /* ------------------------------------------------------------------
       CONTABILIDAD
       ------------------------------------------------------------------ */
    function fillSelect(id, values, labelFn, firstText) {
        const sel = $(id), current = sel.value;
        sel.innerHTML = '<option value="">' + firstText + '</option>' + values.map(function (v) {
            return '<option value="' + App.esc(v) + '">' + App.esc(labelFn ? labelFn(v) : v) + '</option>';
        }).join('');
        if (values.indexOf(current) !== -1) sel.value = current;
    }

    function refreshFilterOptions() {
        const locs = Array.from(new Set(payments.map(function (p) { return p.location; }).filter(Boolean))).sort(function (a, b) { return a.localeCompare(b, 'es'); });
        fillSelect('filterLocation', locs, null, 'Todos los lugares');
        fillSelect('accountingLocation', locs, null, 'Todos los lugares');
        const methods = new Set(), months = new Set();
        payments.forEach(function (p) {
            Camp.movimientos(p).forEach(function (m) {
                if (m.metodo) methods.add(m.metodo);
                if (App.isISODate(m.fecha)) months.add(m.fecha.slice(0, 7));
            });
        });
        fillSelect('accountingMethod', Array.from(methods).sort(), Camp.methodLabel, 'Todos los métodos');
        fillSelect('accountingDate', Array.from(months).sort(), function (ym) { return App.MESES[+ym.slice(5) - 1] + ' ' + ym.slice(0, 4); }, 'Todo el año');
        $('epsList').innerHTML = Array.from(new Set(payments.map(function (p) { return p.eps; }).filter(Boolean))).sort()
            .map(function (e) { return '<option value="' + App.esc(e) + '">'; }).join('');
    }

    function accountingData() {
        const loc = $('accountingLocation').value, method = $('accountingMethod').value, month = $('accountingDate').value;
        const people = payments.filter(function (p) { return !loc || p.location === loc; });
        const movs = [];
        people.forEach(function (p) {
            Camp.movimientos(p).forEach(function (m) {
                if (method && m.metodo !== method) return;
                if (month && String(m.fecha || '').slice(0, 7) !== month) return;
                movs.push(Object.assign({ p: p }, m));
            });
        });
        return { people: people, movs: movs, filtered: !!(method || month) };
    }

    function group(list, keyFn) {
        const out = {};
        list.forEach(function (x) { const k = keyFn(x); (out[k] = out[k] || []).push(x); });
        return out;
    }
    const sum = function (list, fn) { return list.reduce(function (s, x) { return s + App.num(fn(x)); }, 0); };

    function renderAccounting() {
        const d = accountingData();
        const collected = sum(d.movs, function (m) { return m.monto; });
        const active = d.people.filter(function (p) { return p.status !== 'cancelled'; });
        const cancelled = d.people.length - active.length;
        const pending = sum(active, Camp.balance);
        const locCount = new Set(d.people.map(function (p) { return p.location; }).filter(Boolean)).size;

        $('totalCollected').textContent = App.money(collected);
        $('totalCollectedHint').textContent = d.movs.length + ' pago' + (d.movs.length !== 1 ? 's' : '') + (d.filtered ? ' (filtrado)' : '');
        $('totalPending').textContent = App.money(pending);
        $('totalPeople').textContent = d.people.length;
        $('totalPeopleHint').textContent = active.length + ' activos' + (cancelled ? ' · ' + cancelled + ' cancelados' : '');
        $('avgPayment').textContent = App.money(d.people.length ? Math.round(sum(d.people, function (p) { return p.amount; }) / d.people.length) : 0);
        $('totalLocationsHint').textContent = locCount + ' lugar' + (locCount !== 1 ? 'es' : '') + ' diferente' + (locCount !== 1 ? 's' : '');

        // Por método
        const byMethod = group(d.movs, function (m) { return m.metodo || ''; });
        const methods = Object.keys(byMethod).sort(function (a, b) { return sum(byMethod[b], function (m) { return m.monto; }) - sum(byMethod[a], function (m) { return m.monto; }); });
        $('accountingTable').innerHTML = (methods.length ? methods.map(function (k) {
            const t = sum(byMethod[k], function (m) { return m.monto; });
            return '<tr><td><span class="method"><i class="fas ' + Camp.methodIcon(k) + '"></i>' + App.esc(Camp.methodLabel(k)) + '</span></td><td class="num">' + byMethod[k].length +
                '</td><td class="num"><strong>' + App.money(t) + '</strong></td><td class="num">' + (collected ? (t / collected * 100).toFixed(1) : '0') + '%</td></tr>';
        }).join('') : '<tr><td colspan="4" class="cell-sub" style="text-align:center">Sin pagos con estos filtros</td></tr>') +
            '<tr><td><strong>TOTAL</strong></td><td class="num"><strong>' + d.movs.length + '</strong></td><td class="num"><strong>' + App.money(collected) + '</strong></td><td class="num"><strong>100%</strong></td></tr>';

        // Por lugar
        const byLoc = group(d.people, function (p) { return p.location || 'Sin lugar'; });
        const movByLoc = group(d.movs, function (m) { return m.p.location || 'Sin lugar'; });
        $('locationTable').innerHTML = Object.keys(byLoc).sort(function (a, b) { return byLoc[b].length - byLoc[a].length; }).map(function (k) {
            return '<tr><td>' + App.esc(k) + '</td><td class="num">' + byLoc[k].length + '</td><td class="num"><strong>' + App.money(sum(movByLoc[k] || [], function (m) { return m.monto; })) +
                '</strong></td><td class="num amount-warn">' + App.money(sum(byLoc[k].filter(function (p) { return p.status !== 'cancelled'; }), Camp.balance)) + '</td></tr>';
        }).join('') || '<tr><td colspan="4" class="cell-sub" style="text-align:center">Sin datos</td></tr>';

        // Por mes
        const byMonth = group(d.movs, function (m) { return App.isISODate(m.fecha) ? m.fecha.slice(0, 7) : 'zz'; });
        const maxMonth = Math.max.apply(null, Object.keys(byMonth).map(function (k) { return sum(byMonth[k], function (m) { return m.monto; }); }).concat([1]));
        $('monthTable').innerHTML = Object.keys(byMonth).sort().map(function (k) {
            const t = sum(byMonth[k], function (m) { return m.monto; });
            return '<tr><td>' + (k === 'zz' ? 'Sin fecha' : App.MESES[+k.slice(5) - 1] + ' ' + k.slice(0, 4)) + '</td><td class="num">' + byMonth[k].length +
                '</td><td class="num"><strong>' + App.money(t) + '</strong></td><td><div class="bar-inline" style="width:' + Math.round(t / maxMonth * 100) + '%"></div></td></tr>';
        }).join('') || '<tr><td colspan="4" class="cell-sub" style="text-align:center">Sin pagos</td></tr>';

        // Por estado
        const byStatus = group(d.people, function (p) { return p.status || 'pending'; });
        $('statusTable').innerHTML = Object.keys(Camp.STATUS).map(function (k) {
            const l = byStatus[k] || [];
            return '<tr><td><span class="badge ' + Camp.statusBadge(k) + '">' + Camp.statusText(k) + '</span></td><td class="num">' + l.length +
                '</td><td class="num">' + App.money(sum(l, function (p) { return p.amount; })) + '</td><td class="num">' + App.money(k === 'cancelled' ? 0 : sum(l, Camp.balance)) + '</td></tr>';
        }).join('');
    }
    ['accountingLocation', 'accountingMethod', 'accountingDate'].forEach(function (id) { $(id).addEventListener('change', renderAccounting); });
    $('clearAccountingFilters').addEventListener('click', function () {
        ['accountingLocation', 'accountingMethod', 'accountingDate'].forEach(function (id) { $(id).value = ''; });
        renderAccounting();
    });

    $('printAccounting').addEventListener('click', function () {
        const filters = [];
        if ($('accountingLocation').value) filters.push('Lugar: ' + $('accountingLocation').value);
        if ($('accountingMethod').value) filters.push('Método: ' + Camp.methodLabel($('accountingMethod').value));
        if ($('accountingDate').value) filters.push('Mes: ' + $('accountingDate').selectedOptions[0].textContent);
        const tbl = function (id, heads) {
            return '<table><thead><tr>' + heads.map(function (h, i) { return '<th' + (i ? ' class="num"' : '') + '>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
                Array.from($(id).rows).map(function (r) {
                    return '<tr>' + Array.from(r.cells).slice(0, heads.length).map(function (c, i) { return '<td' + (i ? ' class="num"' : '') + '>' + App.esc(c.textContent.trim()) + '</td>'; }).join('') + '</tr>';
                }).join('') + '</tbody></table>';
        };
        App.printDocument('Informe contable · Campamento ' + YEAR,
            (filters.length ? '<p><b>Filtros:</b> ' + App.esc(filters.join(' · ')) + '</p>' : '') +
            '<div class="kpis"><div class="kpi"><small>Total recaudado</small><b>' + $('totalCollected').textContent + '</b></div>' +
            '<div class="kpi"><small>Por recaudar</small><b>' + $('totalPending').textContent + '</b></div>' +
            '<div class="kpi"><small>Personas inscritas</small><b>' + $('totalPeople').textContent + '</b></div>' +
            '<div class="kpi"><small>Abono promedio</small><b>' + $('avgPayment').textContent + '</b></div></div>' +
            '<h2>Recaudo por método de pago</h2>' + tbl('accountingTable', ['Método', 'Pagos', 'Recaudado', '%']) +
            '<h2>Recaudo por lugar</h2>' + tbl('locationTable', ['Lugar', 'Inscritos', 'Recaudado', 'Por recaudar']) +
            '<h2>Recaudo por mes</h2>' + tbl('monthTable', ['Mes', 'Pagos', 'Recaudado']) +
            '<h2>Inscritos por estado</h2>' + tbl('statusTable', ['Estado', 'Personas', 'Abonado', 'Saldo']) +
            '<div class="firmas"><div>Tesorero(a)</div><div>Presidente(a) del comité</div></div>');
    });

    /* ------------------------------------------------------------------
       EXPORTAR
       ------------------------------------------------------------------ */
    $('exportBtn').addEventListener('click', function () {
        const list = payments.slice().sort(function (a, b) { return String(a.fullName || '').localeCompare(String(b.fullName || ''), 'es'); });
        App.exportRows(list.map(function (p) {
            const minor = p.isMinor === 'yes';
            return {
                'Nombre Completo': p.fullName || '', 'Teléfono': p.phone || '', 'Tipo': minor ? 'Menor' : 'Adulto',
                'Documento': Camp.docText(p), 'F. Nacimiento': App.fmtDate(minor ? p.minorBirthDate : p.birthDate),
                'Expedición Documento': App.fmtDate(minor ? p.minorExpeditionDate : p.expeditionDate),
                'Género': p.gender === 'male' ? 'Masculino' : p.gender === 'female' ? 'Femenino' : '', 'EPS': p.eps || '',
                'Acudiente': minor ? (p.guardianName || '') : '', 'Cédula Acudiente': minor ? (p.guardianId || '') : '',
                'Teléfono Acudiente': minor ? (p.guardianPhone || '') : '', 'Parentesco': minor ? (p.guardianRelationship || '') : '',
                'Exp. Acudiente': minor ? App.fmtDate(p.guardianExpeditionDate) : '',
                'Lugar': p.location || '', 'Método de Pago': Camp.methodLabel(p.paymentMethod), 'Abono': App.num(p.amount),
                'Total': App.num(p.totalAmount), 'Saldo': Camp.balance(p), 'Estado': Camp.statusText(p.status),
                'Fecha de Pago': App.fmtDate(p.paymentDate), 'N° de abonos': Camp.movimientos(p).length,
                'Detalle de abonos': Camp.movimientos(p).map(function (m) { return App.fmtDate(m.fecha) + ' ' + App.money(m.monto) + ' (' + Camp.methodLabel(m.metodo) + ')'; }).join('; '),
                'Registrado': App.fmtDate(p.registeredAt, 'datetime')
            };
        }), 'Inscritos ' + YEAR, 'Campamento_' + YEAR + '_Inscritos');
    });

    /* ------------------------------------------------------------------
       RESUMEN LATERAL
       ------------------------------------------------------------------ */
    function renderSide() {
        const active = payments.filter(function (p) { return p.status !== 'cancelled'; });
        const recaudado = sum(payments, function (p) { return p.amount; });
        const esperado = sum(active, function (p) { return p.totalAmount; });
        $('sideInscritos').textContent = active.length;
        $('sideCompletos').textContent = payments.filter(function (p) { return p.status === 'completed'; }).length;
        $('sideRecaudado').textContent = App.money(recaudado);
        $('sidePendiente').textContent = App.money(sum(active, Camp.balance));
        const pct = esperado ? Math.min(100, Math.round(recaudado / esperado * 100)) : 0;
        $('sideBar').style.width = pct + '%';
        $('sidePct').textContent = pct + '% del total esperado (' + App.money(esperado) + ')';
        const recent = payments.slice().sort(function (a, b) { return String(b.registeredAt || '').localeCompare(String(a.registeredAt || '')); }).slice(0, 6);
        $('recentList').innerHTML = recent.length ? recent.map(function (p) {
            return '<li><div class="avatar">' + App.esc((p.fullName || '?').charAt(0).toUpperCase()) + '</div><div class="who"><strong>' + App.esc(p.fullName) + '</strong><span>' +
                App.esc(p.location || '') + ' · ' + App.fmtDate(p.registeredAt) + '</span></div><span class="badge ' + Camp.statusBadge(p.status) + '">' + Camp.statusText(p.status) + '</span></li>';
        }).join('') : '<li class="cell-sub">Aún no hay inscripciones.</li>';
    }

    /* ------------------------------------------------------------------
       TIEMPO REAL
       ------------------------------------------------------------------ */
    $('inscritosTable').innerHTML = '<tr><td colspan="19"><div class="loading"><span class="spinner"></span> Cargando inscritos…</div></td></tr>';
    REF.on('value', function (snap) {
        allPayments = App.snapToList(snap);
        payments = allPayments.filter(App.isCurrentYearRecord);
        if (!loaded) { loaded = true; if (!editing) $('totalAmount').value = defaultTotal(); updatePreview(); }
        if (editing) {
            const fresh = payments.find(function (p) { return p._key === editing._key; });
            if (fresh) editing = fresh;
            else { clearForm(); App.toast('La persona que editabas fue eliminada por otro usuario', 'warning'); }
        }
        refreshFilterOptions();
        renderInscritos();
        renderAccounting();
        renderSide();
    }, function (er) {
        App.toast('No se pudieron cargar los datos: ' + er.message, 'error', 6000);
    });

    updatePreview();
})();

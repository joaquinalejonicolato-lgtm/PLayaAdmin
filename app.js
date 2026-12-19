/* ==========================================================================
   Gestor de Alquileres · Costa
   - Navegación de mes individual por departamento
   - Selección de rango: 1° click = ingreso, 2° click = egreso -> abre planilla
   - Próximo ingreso único debajo de cada calendario
   - Edición completa de grupos y departamentos + Importar / Exportar JSON
   - Tutorial guiado (modo sandbox: no guarda datos reales, mantiene el foco y
     explica la planilla de reserva)
   ========================================================================== */

document.addEventListener("DOMContentLoaded", () => {
    const STORAGE_KEY = "gestor_alquileres_costa_v1";

    const MONTH_NAMES = [
        "enero", "febrero", "marzo", "abril", "mayo", "junio",
        "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"
    ];

    function getDefaultData() {
        return {
            groups: [
                { id: "grp-1", name: "Ubicación 1" },
                { id: "grp-2", name: "Ubicación 2" },
                { id: "grp-3", name: "Ubicación 3" }
            ],
            units: [
                { id: "u-1", groupId: "grp-1", name: "Depto 1A", capacity: 4, notes: "Planta baja, patio." },
                { id: "u-2", groupId: "grp-1", name: "Depto 1B", capacity: 6, notes: "Planta alta, balcón." },
                { id: "u-3", groupId: "grp-2", name: "Depto 2A", capacity: 2, notes: "Ideal pareja." },
                { id: "u-4", groupId: "grp-2", name: "Depto 2B", capacity: 4, notes: "Con cochera." },
                { id: "u-5", groupId: "grp-3", name: "Depto 3A", capacity: 5, notes: "Vista al frente." },
                { id: "u-6", groupId: "grp-3", name: "Depto 3B", capacity: 4, notes: "Contrafrente tranquilo." }
            ],
            bookings: []
        };
    }

    let state = loadState();
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let bookingsFilter = "upcoming";
    const collapsedGroups = new Set();

    // Estado del tutorial (modo sandbox para no guardar cambios reales)
    let isTourActive = false;
    let tourBackupState = null;
    let tourIndex = 0;

    // Mes visible independiente por cada departamento: unitId -> { year, month }
    const unitViewMonth = {};
    // Selección de fecha de ingreso en curso por departamento: unitId -> "YYYY-MM-DD"
    const unitPendingStart = {};

    function getUnitMonth(unitId) {
        if (!unitViewMonth[unitId]) {
            unitViewMonth[unitId] = { year: today.getFullYear(), month: today.getMonth() };
        }
        return unitViewMonth[unitId];
    }

    function loadState() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return getDefaultData();
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed.groups) || !Array.isArray(parsed.units) || !Array.isArray(parsed.bookings)) {
                return getDefaultData();
            }
            return parsed;
        } catch {
            return getDefaultData();
        }
    }

    function saveState() {
        // Durante el tutorial no se persiste nada en localStorage
        if (isTourActive) return;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    }

    function uid(prefix) {
        return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    }

    function toISO(dateObj) {
        const y = dateObj.getFullYear();
        const m = String(dateObj.getMonth() + 1).padStart(2, "0");
        const d = String(dateObj.getDate()).padStart(2, "0");
        return `${y}-${m}-${d}`;
    }

    function parseISO(isoStr) {
        const [y, m, d] = isoStr.split("-").map(Number);
        const dt = new Date(y, m - 1, d);
        dt.setHours(0, 0, 0, 0);
        return dt;
    }

    function formatReadable(isoStr) {
        const [y, m, d] = isoStr.split("-");
        return `${d}/${m}/${y}`;
    }

    function diffDays(fromDate, toDate) {
        const msPerDay = 1000 * 60 * 60 * 24;
        return Math.round((toDate.getTime() - fromDate.getTime()) / msPerDay);
    }

    function rangesOverlap(startA, endA, startB, endB) {
        return startA < endB && endA > startB;
    }

    function isUnitAvailable(unitId, checkIn, checkOut, excludeBookingId = null) {
        return !state.bookings.some((b) => {
            if (b.unitId !== unitId) return false;
            if (excludeBookingId && b.id === excludeBookingId) return false;
            return rangesOverlap(checkIn, checkOut, b.checkIn, b.checkOut);
        });
    }

    function getBookingForDay(unitId, isoDay) {
        return state.bookings.find((b) => b.unitId === unitId && isoDay >= b.checkIn && isoDay < b.checkOut) || null;
    }

    function getNextBookingForUnit(unitId) {
        const upcoming = state.bookings
            .filter((b) => b.unitId === unitId && parseISO(b.checkOut) > today)
            .sort((a, b) => a.checkIn.localeCompare(b.checkIn));
        return upcoming[0] || null;
    }

    function getGroupName(groupId) {
        return state.groups.find((g) => g.id === groupId)?.name || "Sin grupo";
    }

    function getUnit(unitId) {
        return state.units.find((u) => u.id === unitId) || null;
    }

    function getProximityBadge(checkIn, checkOut) {
        const dIn = parseISO(checkIn);
        const dOut = parseISO(checkOut);
        const daysToStart = diffDays(today, dIn);
        const daysToEnd = diffDays(today, dOut);

        if (daysToStart > 0) {
            return {
                cls: "badge-upcoming",
                text: daysToStart === 1 ? "Falta 1 día" : `Faltan ${daysToStart} días`
            };
        }
        if (daysToStart === 0) {
            return { cls: "badge-active", text: "Ingresa hoy" };
        }
        if (daysToEnd > 0) {
            return {
                cls: "badge-active",
                text: daysToEnd === 1 ? "En curso (egresa mañana)" : `En curso (${daysToEnd} días más)`
            };
        }
        return { cls: "badge-past", text: "Finalizado" };
    }

    /* Navegación entre las 3 páginas */
    const navTabs = document.querySelector(".nav-tabs");
    if (navTabs) {
        navTabs.addEventListener("click", (e) => {
            const btn = e.target.closest(".nav-btn");
            if (!btn) return;
            const targetId = btn.getAttribute("data-view");
            if (!targetId) return;

            document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("is-active"));
            document.querySelectorAll(".view").forEach((v) => v.classList.remove("is-active"));

            btn.classList.add("is-active");
            const targetView = document.getElementById(targetId);
            if (targetView) targetView.classList.add("is-active");

            renderAll();
        });
    }

    /* ================= PÁGINA 1: INICIO ================= */
    const searchCheckinEl = document.getElementById("search-checkin");
    const searchCheckoutEl = document.getElementById("search-checkout");
    const searchGuestsEl = document.getElementById("search-guests");
    const searchErrorEl = document.getElementById("search-error");
    const searchResultsEl = document.getElementById("search-results");

    document.getElementById("btn-search-avail")?.addEventListener("click", () => {
        const checkIn = searchCheckinEl.value;
        const checkOut = searchCheckoutEl.value;
        const guests = Math.max(1, parseInt(searchGuestsEl.value, 10) || 1);

        searchErrorEl.classList.add("hidden");
        searchResultsEl.classList.add("hidden");

        if (!checkIn || !checkOut) {
            searchErrorEl.textContent = "Ingresá fecha de ingreso y fecha de egreso para consultar.";
            searchErrorEl.classList.remove("hidden");
            return;
        }
        if (checkOut <= checkIn) {
            searchErrorEl.textContent = "La fecha de egreso tiene que ser posterior a la de ingreso.";
            searchErrorEl.classList.remove("hidden");
            return;
        }

        const availableUnits = state.units.filter(
            (u) => u.capacity >= guests && isUnitAvailable(u.id, checkIn, checkOut)
        );

        searchResultsEl.innerHTML = "";
        const title = document.createElement("p");
        title.className = "results-title";
        title.textContent = `Disponibles del ${formatReadable(checkIn)} al ${formatReadable(checkOut)} para ${guests} ${guests === 1 ? "persona" : "personas"} (${availableUnits.length}):`;
        searchResultsEl.appendChild(title);

        if (availableUnits.length === 0) {
            const empty = document.createElement("p");
            empty.className = "no-results";
            empty.textContent = "No hay departamentos disponibles para esas fechas y cantidad de personas.";
            searchResultsEl.appendChild(empty);
        } else {
            const grid = document.createElement("div");
            grid.className = "results-grid";
            availableUnits.forEach((u) => {
                const card = document.createElement("div");
                card.className = "result-card";
                card.innerHTML = `
                    <span class="result-group">${escapeHtml(getGroupName(u.groupId))}</span>
                    <span class="result-name">${escapeHtml(u.name)}</span>
                    <span class="result-cap">Capacidad: hasta ${u.capacity} personas</span>
                `;
                const bookBtn = document.createElement("button");
                bookBtn.type = "button";
                bookBtn.className = "btn btn-primary btn-sm";
                bookBtn.textContent = "Reservar este depto";
                bookBtn.addEventListener("click", () => {
                    openBookingModal({
                        unitId: u.id,
                        checkIn,
                        checkOut,
                        guests
                    });
                });
                card.appendChild(bookBtn);
                grid.appendChild(card);
            });
            searchResultsEl.appendChild(grid);
        }

        searchResultsEl.classList.remove("hidden");
    });

    document.getElementById("btn-clear-search")?.addEventListener("click", () => {
        searchCheckinEl.value = "";
        searchCheckoutEl.value = "";
        searchGuestsEl.value = "2";
        searchErrorEl.classList.add("hidden");
        searchResultsEl.classList.add("hidden");
    });

    function renderCalendars() {
        const container = document.getElementById("calendars-container");
        if (!container) return;

        container.innerHTML = "";

        if (state.groups.length === 0) {
            container.innerHTML = `<p class="no-results">Todavía no creaste grupos. Andá a la pestaña <strong>Administración</strong> para agregar grupos y departamentos.</p>`;
            return;
        }

        const todayISO = toISO(today);

        state.groups.forEach((group) => {
            const groupUnits = state.units.filter((u) => u.groupId === group.id);
            const groupEl = document.createElement("div");
            groupEl.className = "group-block";
            if (collapsedGroups.has(group.id)) groupEl.classList.add("is-collapsed");

            const header = document.createElement("div");
            header.className = "group-header";

            const toggleBtn = document.createElement("button");
            toggleBtn.type = "button";
            toggleBtn.className = "group-toggle";
            toggleBtn.innerHTML = `
                <div class="group-toggle-left">
                    <span class="group-chevron">▼</span>
                    <h3 class="group-title">${escapeHtml(group.name)}</h3>
                </div>
                <span class="unit-cap">${groupUnits.length} ${groupUnits.length === 1 ? "depto" : "deptos"}</span>
            `;
            toggleBtn.addEventListener("click", () => {
                if (collapsedGroups.has(group.id)) {
                    collapsedGroups.delete(group.id);
                    groupEl.classList.remove("is-collapsed");
                } else {
                    collapsedGroups.add(group.id);
                    groupEl.classList.add("is-collapsed");
                }
            });
            header.appendChild(toggleBtn);
            groupEl.appendChild(header);

            const body = document.createElement("div");
            body.className = "group-body";

            if (groupUnits.length === 0) {
                body.innerHTML = `<p class="no-results">Este grupo todavía no tiene departamentos.</p>`;
            } else {
                const grid = document.createElement("div");
                grid.className = "units-grid";

                groupUnits.forEach((unit) => {
                    const vm = getUnitMonth(unit.id);
                    const pendingStart = unitPendingStart[unit.id] || null;

                    const uCard = document.createElement("div");
                    uCard.className = "unit-card";

                    const top = document.createElement("div");
                    top.className = "unit-top";
                    top.innerHTML = `
                        <div>
                            <h4 class="unit-name">${escapeHtml(unit.name)}</h4>
                            <span class="unit-cap">Hasta ${unit.capacity} personas</span>
                        </div>
                    `;
                    uCard.appendChild(top);

                    // Navegación de mes individual para ESTE departamento
                    const calNav = document.createElement("div");
                    calNav.className = "unit-cal-nav";

                    const prevBtn = document.createElement("button");
                    prevBtn.type = "button";
                    prevBtn.className = "btn-icon";
                    prevBtn.setAttribute("aria-label", "Mes anterior");
                    prevBtn.textContent = "‹";
                    prevBtn.addEventListener("click", () => {
                        const prev = new Date(vm.year, vm.month - 1, 1);
                        unitViewMonth[unit.id] = { year: prev.getFullYear(), month: prev.getMonth() };
                        renderCalendars();
                    });

                    const monthLabel = document.createElement("span");
                    monthLabel.className = "unit-cal-month";
                    monthLabel.textContent = `${MONTH_NAMES[vm.month]} ${vm.year}`;

                    const nextBtn = document.createElement("button");
                    nextBtn.type = "button";
                    nextBtn.className = "btn-icon";
                    nextBtn.setAttribute("aria-label", "Mes siguiente");
                    nextBtn.textContent = "›";
                    nextBtn.addEventListener("click", () => {
                        const next = new Date(vm.year, vm.month + 1, 1);
                        unitViewMonth[unit.id] = { year: next.getFullYear(), month: next.getMonth() };
                        renderCalendars();
                    });

                    calNav.appendChild(prevBtn);
                    calNav.appendChild(monthLabel);
                    calNav.appendChild(nextBtn);
                    uCard.appendChild(calNav);

                    // Si ya eligió fecha de ingreso, mostrar aviso para elegir egreso
                    if (pendingStart) {
                        const hint = document.createElement("div");
                        hint.className = "selection-hint";
                        hint.innerHTML = `<span>Ingreso: ${formatReadable(pendingStart)} · Elegí el egreso</span>`;
                        const cancelBtn = document.createElement("button");
                        cancelBtn.type = "button";
                        cancelBtn.className = "selection-cancel-btn";
                        cancelBtn.textContent = "Cancelar";
                        cancelBtn.addEventListener("click", () => {
                            delete unitPendingStart[unit.id];
                            renderCalendars();
                        });
                        hint.appendChild(cancelBtn);
                        uCard.appendChild(hint);
                    }

                    // Grilla del mes individual
                    const firstDay = new Date(vm.year, vm.month, 1);
                    const startOffset = (firstDay.getDay() + 6) % 7;
                    const daysInMonth = new Date(vm.year, vm.month + 1, 0).getDate();

                    const miniCal = document.createElement("div");
                    miniCal.className = "mini-cal";
                    miniCal.innerHTML = `
                        <div class="cal-weekdays">
                            <span>Lu</span><span>Ma</span><span>Mi</span><span>Ju</span><span>Vi</span><span>Sá</span><span>Do</span>
                        </div>
                    `;

                    const daysGrid = document.createElement("div");
                    daysGrid.className = "cal-days";

                    for (let i = 0; i < startOffset; i++) {
                        const empty = document.createElement("span");
                        empty.className = "cal-day-empty";
                        daysGrid.appendChild(empty);
                    }

                    for (let day = 1; day <= daysInMonth; day++) {
                        const iso = toISO(new Date(vm.year, vm.month, day));
                        const booking = getBookingForDay(unit.id, iso);

                        const dayBtn = document.createElement("button");
                        dayBtn.type = "button";
                        dayBtn.className = "cal-day";
                        dayBtn.textContent = String(day);

                        if (iso === todayISO) dayBtn.classList.add("is-today");
                        if (iso === pendingStart) dayBtn.classList.add("is-range-start");
                        if (booking) {
                            dayBtn.classList.add("is-busy");
                            dayBtn.title = `Ocupado: ${formatReadable(booking.checkIn)} al ${formatReadable(booking.checkOut)}${booking.guestName ? " · " + booking.guestName : ""}`;
                        }

                        dayBtn.addEventListener("click", () => {
                            // Si no hay fecha de ingreso seleccionada todavía:
                            if (!unitPendingStart[unit.id]) {
                                if (booking) {
                                    const info = [
                                        `${unit.name} — ${booking.guestName || "Alquilado"}`,
                                        `Ingreso: ${formatReadable(booking.checkIn)}`,
                                        `Egreso: ${formatReadable(booking.checkOut)}`,
                                        `Personas: ${booking.guests || "-"}`,
                                        booking.note ? `Nota: ${booking.note}` : ""
                                    ].filter(Boolean).join("\n");
                                    if (confirm(`${info}\n\n¿Querés eliminar este alquiler?`)) {
                                        state.bookings = state.bookings.filter((b) => b.id !== booking.id);
                                        saveState();
                                        renderAll();
                                    }
                                } else {
                                    // Paso 1: marcar fecha de ingreso y NO abrir todavía la planilla
                                    unitPendingStart[unit.id] = iso;
                                    renderCalendars();
                                }
                                return;
                            }

                            // Paso 2: ya había una fecha de ingreso elegida
                            const startIso = unitPendingStart[unit.id];
                            if (iso === startIso) {
                                delete unitPendingStart[unit.id];
                                renderCalendars();
                                return;
                            }

                            let checkIn = startIso;
                            let checkOut = iso;
                            if (iso < startIso) {
                                unitPendingStart[unit.id] = iso;
                                renderCalendars();
                                return;
                            }

                            if (!isUnitAvailable(unit.id, checkIn, checkOut)) {
                                alert("Entre esas fechas ya hay días alquilados en este departamento. Elegí un rango libre.");
                                delete unitPendingStart[unit.id];
                                renderCalendars();
                                return;
                            }

                            // Recién ahora que tiene ingreso y egreso, abrimos la planilla con las fechas puestas
                            delete unitPendingStart[unit.id];
                            renderCalendars();
                            openBookingModal({
                                unitId: unit.id,
                                checkIn,
                                checkOut
                            });
                        });

                        daysGrid.appendChild(dayBtn);
                    }

                    miniCal.appendChild(daysGrid);
                    uCard.appendChild(miniCal);

                    // Próximo ingreso ÚNICO debajo del calendario
                    const nextBooking = getNextBookingForUnit(unit.id);
                    const nextFooter = document.createElement("div");
                    nextFooter.className = "unit-next-footer";

                    if (nextBooking) {
                        const badge = getProximityBadge(nextBooking.checkIn, nextBooking.checkOut);
                        nextFooter.innerHTML = `
                            <span class="unit-next-text">Próximo ingreso: ${formatReadable(nextBooking.checkIn)}</span>
                            <span class="badge ${badge.cls}">${badge.text}</span>
                        `;
                    } else {
                        nextFooter.innerHTML = `<span class="unit-next-empty">Sin próximo ingreso cargado</span>`;
                    }
                    uCard.appendChild(nextFooter);

                    grid.appendChild(uCard);
                });

                body.appendChild(grid);
            }

            groupEl.appendChild(body);
            container.appendChild(groupEl);
        });

        // Re-aplicar el resaltado del tutorial si sigue activo después de re-renderizar
        if (isTourActive) {
            applyTourHighlight();
        }
    }

    /* ================= PÁGINA 2: ALQUILERES ================= */
    document.querySelectorAll(".pill").forEach((pill) => {
        pill.addEventListener("click", () => {
            bookingsFilter = pill.getAttribute("data-filter") || "upcoming";
            document.querySelectorAll(".pill").forEach((p) => p.classList.remove("is-active"));
            pill.classList.add("is-active");
            renderBookingsList();
        });
    });

    document.getElementById("btn-open-new-booking")?.addEventListener("click", () => {
        openBookingModal({});
    });

    function renderBookingsList() {
        const listEl = document.getElementById("bookings-list");
        if (!listEl) return;
        listEl.innerHTML = "";

        const sorted = [...state.bookings].sort((a, b) => a.checkIn.localeCompare(b.checkIn));
        const filtered = sorted.filter((b) => {
            const dOut = parseISO(b.checkOut);
            const isPast = dOut <= today;
            if (bookingsFilter === "upcoming") return !isPast;
            if (bookingsFilter === "past") return isPast;
            return true;
        });

        if (filtered.length === 0) {
            listEl.innerHTML = `<p class="no-results">No hay alquileres en esta vista.</p>`;
            return;
        }

        filtered.forEach((b) => {
            const unit = getUnit(b.unitId);
            const dIn = parseISO(b.checkIn);
            const dOut = parseISO(b.checkOut);
            const nights = diffDays(dIn, dOut);
            const badge = getProximityBadge(b.checkIn, b.checkOut);

            const item = document.createElement("div");
            item.className = "booking-item";
            item.innerHTML = `
                <div class="booking-info">
                    <div class="booking-title">${escapeHtml(unit ? unit.name : "Depto eliminado")} · ${escapeHtml(unit ? getGroupName(unit.groupId) : "")}</div>
                    <div class="booking-meta">
                        ${formatReadable(b.checkIn)} al ${formatReadable(b.checkOut)} (${nights} ${nights === 1 ? "noche" : "noches"})
                        · ${b.guests || 1} ${b.guests === 1 ? "persona" : "personas"}
                        ${b.guestName ? ` · ${escapeHtml(b.guestName)}` : ""}
                    </div>
                    ${b.note ? `<span class="booking-note-internal">Nota: ${escapeHtml(b.note)}</span>` : ""}
                </div>
                <div class="booking-right">
                    <span class="badge ${badge.cls}">${badge.text}</span>
                </div>
            `;

            const delBtn = document.createElement("button");
            delBtn.type = "button";
            delBtn.className = "btn btn-danger btn-sm";
            delBtn.textContent = "Eliminar";
            delBtn.addEventListener("click", () => {
                if (confirm("¿Seguro que querés eliminar este alquiler?")) {
                    state.bookings = state.bookings.filter((x) => x.id !== b.id);
                    saveState();
                    renderAll();
                }
            });
            item.querySelector(".booking-right").appendChild(delBtn);

            listEl.appendChild(item);
        });
    }

    /* ================= PÁGINA 3: ADMINISTRACIÓN ================= */
    document.getElementById("form-group")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const input = document.getElementById("group-name");
        const name = input.value.trim();
        if (!name) return;

        state.groups.push({ id: uid("grp"), name });
        input.value = "";
        saveState();
        renderAll();
    });

    document.getElementById("form-unit")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const groupId = document.getElementById("unit-group").value;
        const nameInput = document.getElementById("unit-name");
        const capInput = document.getElementById("unit-capacity");
        const notesInput = document.getElementById("unit-notes");

        const name = nameInput.value.trim();
        const capacity = Math.max(1, parseInt(capInput.value, 10) || 1);
        const notes = notesInput.value.trim();

        if (!groupId || !name) return;

        state.units.push({
            id: uid("u"),
            groupId,
            name,
            capacity,
            notes
        });

        nameInput.value = "";
        capInput.value = "4";
        notesInput.value = "";
        saveState();
        renderAll();
    });

    function renderAdmin() {
        const groupSelect = document.getElementById("unit-group");
        const adminList = document.getElementById("admin-groups-list");
        if (!groupSelect || !adminList) return;

        const currentGroupVal = groupSelect.value;
        groupSelect.innerHTML = "";
        state.groups.forEach((g) => {
            const opt = document.createElement("option");
            opt.value = g.id;
            opt.textContent = g.name;
            groupSelect.appendChild(opt);
        });
        if (state.groups.some((g) => g.id === currentGroupVal)) {
            groupSelect.value = currentGroupVal;
        }

        adminList.innerHTML = "";

        if (state.groups.length === 0) {
            adminList.innerHTML = `<p class="no-results">No hay grupos creados todavía.</p>`;
            return;
        }

        state.groups.forEach((group) => {
            const groupUnits = state.units.filter((u) => u.groupId === group.id);
            const block = document.createElement("div");
            block.className = "group-block";

            const header = document.createElement("div");
            header.className = "group-header";
            header.innerHTML = `<h3 class="group-title">${escapeHtml(group.name)}</h3>`;

            const groupActions = document.createElement("div");
            groupActions.className = "admin-unit-actions";

            const editGroupBtn = document.createElement("button");
            editGroupBtn.type = "button";
            editGroupBtn.className = "btn btn-ghost btn-sm";
            editGroupBtn.textContent = "Editar";
            editGroupBtn.addEventListener("click", () => {
                const updated = prompt("Nuevo nombre para el grupo:", group.name);
                if (updated === null) return;
                const cleanName = updated.trim();
                if (!cleanName) return;
                group.name = cleanName;
                saveState();
                renderAll();
            });

            const delGroupBtn = document.createElement("button");
            delGroupBtn.type = "button";
            delGroupBtn.className = "btn btn-danger btn-sm";
            delGroupBtn.textContent = "Eliminar grupo";
            delGroupBtn.addEventListener("click", () => {
                const msg = groupUnits.length > 0
                    ? `¿Eliminar "${group.name}" junto con sus ${groupUnits.length} departamento(s) y sus reservas?`
                    : `¿Eliminar el grupo "${group.name}"?`;
                if (!confirm(msg)) return;
                const unitIds = groupUnits.map((u) => u.id);
                state.bookings = state.bookings.filter((b) => !unitIds.includes(b.unitId));
                state.units = state.units.filter((u) => u.groupId !== group.id);
                state.groups = state.groups.filter((g) => g.id !== group.id);
                saveState();
                renderAll();
            });

            groupActions.appendChild(editGroupBtn);
            groupActions.appendChild(delGroupBtn);
            header.appendChild(groupActions);
            block.appendChild(header);

            const body = document.createElement("div");
            body.className = "group-body";
            const stack = document.createElement("div");
            stack.style.display = "flex";
            stack.style.flexDirection = "column";
            stack.style.gap = "0.6rem";

            if (groupUnits.length === 0) {
                stack.innerHTML = `<p class="no-results">Sin departamentos en este grupo.</p>`;
            } else {
                groupUnits.forEach((unit) => {
                    const row = document.createElement("div");
                    row.className = "admin-unit-row";
                    row.innerHTML = `
                        <div class="admin-unit-meta">
                            <strong>${escapeHtml(unit.name)}</strong>
                            <span class="unit-cap">Capacidad: ${unit.capacity} personas</span>
                            ${unit.notes ? `<div class="admin-notes-box">Nota interna: ${escapeHtml(unit.notes)}</div>` : ""}
                        </div>
                    `;

                    const actions = document.createElement("div");
                    actions.className = "admin-unit-actions";

                    const editUnitBtn = document.createElement("button");
                    editUnitBtn.type = "button";
                    editUnitBtn.className = "btn btn-ghost btn-sm";
                    editUnitBtn.textContent = "Editar";
                    editUnitBtn.addEventListener("click", () => {
                        openEditUnitModal(unit);
                    });

                    const delUnitBtn = document.createElement("button");
                    delUnitBtn.type = "button";
                    delUnitBtn.className = "btn btn-danger btn-sm";
                    delUnitBtn.textContent = "Eliminar";
                    delUnitBtn.addEventListener("click", () => {
                        if (!confirm(`¿Eliminar "${unit.name}" y todas sus reservas?`)) return;
                        state.bookings = state.bookings.filter((b) => b.unitId !== unit.id);
                        state.units = state.units.filter((u) => u.id !== unit.id);
                        saveState();
                        renderAll();
                    });

                    actions.appendChild(editUnitBtn);
                    actions.appendChild(delUnitBtn);
                    row.appendChild(actions);
                    stack.appendChild(row);
                });
            }

            body.appendChild(stack);
            block.appendChild(body);
            adminList.appendChild(block);
        });
    }

    /* ================= MODAL EDITAR DEPARTAMENTO ================= */
    const editUnitModalEl = document.getElementById("edit-unit-modal");
    const editUnitIdInput = document.getElementById("edit-unit-id");
    const editUnitNameInput = document.getElementById("edit-unit-name");
    const editUnitGroupSelect = document.getElementById("edit-unit-group");
    const editUnitCapInput = document.getElementById("edit-unit-capacity");
    const editUnitNotesInput = document.getElementById("edit-unit-notes");

    function openEditUnitModal(unit) {
        if (!editUnitModalEl) return;
        editUnitIdInput.value = unit.id;
        editUnitNameInput.value = unit.name;
        editUnitCapInput.value = String(unit.capacity);
        editUnitNotesInput.value = unit.notes || "";

        editUnitGroupSelect.innerHTML = "";
        state.groups.forEach((g) => {
            const opt = document.createElement("option");
            opt.value = g.id;
            opt.textContent = g.name;
            editUnitGroupSelect.appendChild(opt);
        });
        editUnitGroupSelect.value = unit.groupId;

        editUnitModalEl.classList.remove("hidden");
    }

    function closeEditUnitModal() {
        if (editUnitModalEl) editUnitModalEl.classList.add("hidden");
    }

    document.getElementById("edit-unit-close-btn")?.addEventListener("click", closeEditUnitModal);
    document.getElementById("edit-unit-cancel-btn")?.addEventListener("click", closeEditUnitModal);
    editUnitModalEl?.addEventListener("click", (e) => {
        if (e.target === editUnitModalEl) closeEditUnitModal();
    });

    document.getElementById("form-edit-unit")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const id = editUnitIdInput.value;
        const unit = state.units.find((u) => u.id === id);
        if (!unit) return;

        const newName = editUnitNameInput.value.trim();
        const newGroupId = editUnitGroupSelect.value;
        const newCap = Math.max(1, parseInt(editUnitCapInput.value, 10) || 1);
        const newNotes = editUnitNotesInput.value.trim();

        if (!newName || !newGroupId) return;

        unit.name = newName;
        unit.groupId = newGroupId;
        unit.capacity = newCap;
        unit.notes = newNotes;

        saveState();
        closeEditUnitModal();
        renderAll();
    });

    /* ================= IMPORTAR / EXPORTAR JSON ================= */
    const backupFeedbackEl = document.getElementById("backup-feedback");
    const importInputEl = document.getElementById("import-json-input");

    function showBackupFeedback(message, isError = false) {
        if (!backupFeedbackEl) return;
        backupFeedbackEl.textContent = message;
        backupFeedbackEl.className = `alert ${isError ? "alert-error" : "alert-success"}`;
    }

    document.getElementById("btn-export-json")?.addEventListener("click", () => {
        try {
            const payload = JSON.stringify(state, null, 2);
            const blob = new Blob([payload], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `alquileres-costa-${toISO(new Date())}.json`;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            showBackupFeedback("Archivo JSON exportado correctamente.", false);
        } catch {
            showBackupFeedback("No se pudo exportar el archivo JSON.", true);
        }
    });

    document.getElementById("btn-import-json")?.addEventListener("click", () => {
        if (importInputEl) {
            importInputEl.value = "";
            importInputEl.click();
        }
    });

    importInputEl?.addEventListener("change", (e) => {
        const file = e.target.files?.[0];
        if (!file) return;

        const reader = new FileReader();
        reader.onload = () => {
            try {
                const parsed = JSON.parse(String(reader.result));
                if (
                    !parsed ||
                    !Array.isArray(parsed.groups) ||
                    !Array.isArray(parsed.units) ||
                    !Array.isArray(parsed.bookings)
                ) {
                    showBackupFeedback("El archivo JSON no tiene el formato correcto (faltan groups, units o bookings).", true);
                    return;
                }

                if (!confirm("Esto reemplazará los grupos, departamentos y reservas actuales por los del archivo JSON. ¿Continuar?")) {
                    return;
                }

                state = parsed;
                saveState();
                renderAll();
                showBackupFeedback("Datos importados correctamente.", false);
            } catch {
                showBackupFeedback("Error al leer el archivo. Verificá que sea un JSON válido.", true);
            }
        };
        reader.readAsText(file);
    });

    /* ================= MODAL DE RESERVA ================= */
    const modalEl = document.getElementById("booking-modal");
    const modalUnitSelect = document.getElementById("booking-unit");
    const modalCheckin = document.getElementById("booking-checkin");
    const modalCheckout = document.getElementById("booking-checkout");
    const modalGuestName = document.getElementById("booking-guest-name");
    const modalGuests = document.getElementById("booking-guests");
    const modalNote = document.getElementById("booking-note");
    const modalError = document.getElementById("booking-form-error");

    function openBookingModal({ unitId = "", checkIn = "", checkOut = "", guests = 2 }) {
        if (!modalEl) return;
        modalUnitSelect.innerHTML = "";
        state.units.forEach((u) => {
            const opt = document.createElement("option");
            opt.value = u.id;
            opt.textContent = `${u.name} (${getGroupName(u.groupId)} · hasta ${u.capacity} pers.)`;
            modalUnitSelect.appendChild(opt);
        });
        if (unitId) modalUnitSelect.value = unitId;

        modalCheckin.value = checkIn || toISO(today);
        if (checkOut) {
            modalCheckout.value = checkOut;
        } else {
            const d = parseISO(modalCheckin.value);
            d.setDate(d.getDate() + 1);
            modalCheckout.value = toISO(d);
        }

        modalGuestName.value = "";
        modalGuests.value = String(guests);
        modalNote.value = "";
        modalError.classList.add("hidden");
        modalEl.classList.remove("hidden");

        // Si el tutorial está en el paso de calendario, avanza automáticamente a explicar la planilla
        if (isTourActive && tourIndex === 2) {
            tourIndex = 3;
            showTourStep(tourIndex);
        }
    }

    function closeBookingModal() {
        if (modalEl) modalEl.classList.add("hidden");
    }

    document.getElementById("modal-close-btn")?.addEventListener("click", closeBookingModal);
    document.getElementById("modal-cancel-btn")?.addEventListener("click", closeBookingModal);
    modalEl?.addEventListener("click", (e) => {
        if (e.target === modalEl) closeBookingModal();
    });

    document.getElementById("form-booking")?.addEventListener("submit", (e) => {
        e.preventDefault();
        const unitId = modalUnitSelect.value;
        const checkIn = modalCheckin.value;
        const checkOut = modalCheckout.value;
        const guestName = modalGuestName.value.trim();
        const guests = Math.max(1, parseInt(modalGuests.value, 10) || 1);
        const note = modalNote.value.trim();

        modalError.classList.add("hidden");

        if (!unitId || !checkIn || !checkOut) {
            modalError.textContent = "Completá el departamento y ambas fechas.";
            modalError.classList.remove("hidden");
            return;
        }
        if (checkOut <= checkIn) {
            modalError.textContent = "La fecha de egreso tiene que ser posterior a la de ingreso.";
            modalError.classList.remove("hidden");
            return;
        }
        if (!isUnitAvailable(unitId, checkIn, checkOut)) {
            modalError.textContent = "Ese departamento ya tiene fechas ocupadas en ese rango.";
            modalError.classList.remove("hidden");
            return;
        }

        state.bookings.push({
            id: uid("bk"),
            unitId,
            checkIn,
            checkOut,
            guestName,
            guests,
            note
        });

        saveState();
        closeBookingModal();
        renderAll();
    });

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    function renderAll() {
        renderCalendars();
        renderBookingsList();
        renderAdmin();
        if (isTourActive) {
            applyTourHighlight();
        }
    }

    /* ================= TUTORIAL GUIADO (MODO SANDBOX) ================= */
    const TOUR_KEY = "gestor_alquileres_tour_v2";
    const tourBackdrop = document.getElementById("tour-backdrop");
    const tourCard = document.getElementById("tour-card");
    const tourStepBadge = document.getElementById("tour-step-badge");
    const tourTitle = document.getElementById("tour-title");
    const tourText = document.getElementById("tour-text");
    const tourStatus = document.getElementById("tour-action-status");
    const tourNextBtn = document.getElementById("tour-next-btn");
    const tourSkipBtn = document.getElementById("tour-skip-btn");

    const TOUR_STEPS = [
        {
            selector: ".search-grid",
            title: "1. Buscá disponibilidad",
            text: "Elegí fecha de ingreso, egreso y cantidad de personas para ver qué departamentos están libres.",
            actionHint: "Tocá cualquier campo de fecha o persona para probar."
        },
        {
            selector: ".unit-cal-nav",
            title: "2. Cambiá de mes por depto",
            text: "Cada departamento tiene sus propias flechitas ‹ › para mover el mes sin alterar los demás.",
            actionHint: "Tocá ‹ o › para navegar (el recuadro sigue marcado)."
        },
        {
            selector: ".mini-cal",
            title: "3. Elegí ingreso y egreso",
            text: "Tocá primero el día de ingreso y después el día de egreso. Al elegir ambos se abre la planilla de carga.",
            actionHint: "Probá elegir una fecha de ingreso y otra de egreso."
        },
        {
            selector: "#booking-modal .modal-card",
            title: "4. Planilla del alquiler",
            text: "Acá ves el departamento y las fechas ya puestas. Solo completás nombre del huésped, cantidad de personas y una nota interna opcional. Durante el tutorial nada se guarda de verdad.",
            actionHint: "Tocá «Siguiente» para continuar (o «Cancelar» para cerrar la planilla)."
        },
        {
            selector: '[data-view="view-alquileres"]',
            title: "5. Revisá tus alquileres",
            text: "En esta pestaña ves todas las reservas ordenadas por fecha de ingreso y cuántos días faltan para cada una.",
            actionHint: "Tocá «Alquileres» para verla y después «Siguiente»."
        },
        {
            selector: '[data-view="view-admin"]',
            title: "6. Administrá y respaldá",
            text: "Desde acá creás o editás grupos y departamentos, guardás notas internas y exportás o importás tu respaldo en JSON.",
            actionHint: "Tocá «Finalizar» para salir del tutorial."
        }
    ];

    function applyTourHighlight() {
        document.querySelectorAll(".tour-highlight").forEach((el) => el.classList.remove("tour-highlight"));
        const step = TOUR_STEPS[tourIndex];
        if (!step) return;

        const target = document.querySelector(step.selector);
        if (target) {
            target.classList.add("tour-highlight");
            target.scrollIntoView({ behavior: "smooth", block: "center" });
        }
    }

    function startTour() {
        if (isTourActive) return;
        isTourActive = true;
        // Guardamos copia exacta de los datos reales para restaurarlos al terminar
        tourBackupState = JSON.parse(JSON.stringify(state));
        tourIndex = 0;
        showTourStep(0);
    }

    function finishTour() {
        isTourActive = false;
        document.querySelectorAll(".tour-highlight").forEach((el) => el.classList.remove("tour-highlight"));
        tourBackdrop?.classList.add("hidden");
        tourCard?.classList.add("hidden");
        closeBookingModal();

        // Restauramos los datos reales sin nada de lo tocado en el tutorial
        if (tourBackupState) {
            state = tourBackupState;
            tourBackupState = null;
        }
        Object.keys(unitPendingStart).forEach((k) => delete unitPendingStart[k]);

        localStorage.setItem(TOUR_KEY, "done");
        renderAll();
    }

    function showTourStep(idx) {
        const step = TOUR_STEPS[idx];
        if (!step) {
            finishTour();
            return;
        }

        // Si entramos al paso 4 (planilla) apretando Siguiente y está cerrada, la abrimos como demo
        if (idx === 3 && modalEl?.classList.contains("hidden")) {
            const firstUnit = state.units[0];
            const dIn = toISO(today);
            const dOutDate = new Date(today);
            dOutDate.setDate(dOutDate.getDate() + 3);
            openBookingModal({
                unitId: firstUnit ? firstUnit.id : "",
                checkIn: dIn,
                checkOut: toISO(dOutDate),
                guests: 2
            });
            return;
        }

        // Si salimos del paso 4 hacia adelante, cerramos la planilla de prueba
        if (idx !== 3 && !modalEl?.classList.contains("hidden")) {
            closeBookingModal();
        }

        tourStepBadge.textContent = `Paso ${idx + 1} de ${TOUR_STEPS.length}`;
        tourTitle.textContent = step.title;
        tourText.textContent = step.text;
        tourStatus.textContent = step.actionHint;
        tourStatus.className = "tour-status";
        tourNextBtn.textContent = idx === TOUR_STEPS.length - 1 ? "Finalizar" : "Siguiente";

        applyTourHighlight();

        tourBackdrop?.classList.remove("hidden");
        tourCard?.classList.remove("hidden");
    }

    tourNextBtn?.addEventListener("click", () => {
        tourIndex += 1;
        if (tourIndex >= TOUR_STEPS.length) {
            finishTour();
        } else {
            showTourStep(tourIndex);
        }
    });

    tourSkipBtn?.addEventListener("click", finishTour);

    renderAll();

    // Iniciar el tutorial solo la primera vez que entra
    if (!localStorage.getItem(TOUR_KEY)) {
        setTimeout(startTour, 350);
    }
});

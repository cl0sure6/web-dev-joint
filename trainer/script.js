// Trainer area: weekly sessions, attendee lists and attendance marking (Fetch API + JSON).
let csrf = document.querySelector('meta[name="csrf-token"]').content;
let week = null;
let openSession = null;
let weekRequest = 0;
const weekInput = document.getElementById('week-start');
const weekList = document.getElementById('week-list');
const pageStatus = document.getElementById('trainer-status');
const sessionDialog = document.getElementById('session-dialog');
const html = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dayLabel = (value) => new Date(`${value}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });

function setStatus(element, message = '', error = false) {
    element.textContent = message;
    element.classList.toggle('form-status--error', error);
}
function addDays(iso, days) {
    const date = new Date(`${iso}T12:00:00`);
    date.setDate(date.getDate() + days);
    return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
}
async function api(action, data = null, query = '') {
    const response = await fetch(`../api.php?action=${action}${query}`, {
        method: data ? 'POST' : 'GET',
        credentials: 'same-origin',
        headers: data ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf } : {},
        body: data ? JSON.stringify(data) : undefined,
    });
    let result;
    try { result = await response.json(); } catch { throw new Error('The club service is unavailable. Please try again shortly.'); }
    if (response.status === 401) { window.location.href = '../admin/login.php'; throw new Error('Your session expired. Please sign in again.'); }
    if (!response.ok) throw new Error(result.error || 'Please try again.');
    if (result.csrf) {
        csrf = result.csrf;
        document.querySelector('meta[name="csrf-token"]').content = csrf;
        document.querySelectorAll('input[name="csrf"]').forEach((input) => { input.value = csrf; });
    }
    return result;
}

async function loadWeek(start) {
    const id = ++weekRequest;
    const loading = document.getElementById('week-loading');
    loading.hidden = false;
    weekList.setAttribute('aria-busy', 'true');
    try {
        const result = await api('trainer-week', null, start ? `&start=${encodeURIComponent(start)}` : `&start=${encodeURIComponent(weekInput.value || todayIso())}`);
        if (id !== weekRequest) return;
        week = result;
        weekInput.value = result.start;
        weekInput.min = result.min_date;
        weekInput.max = result.max_date;
        document.getElementById('week-prev').disabled = addDays(result.start, -7) < result.min_date;
        document.getElementById('week-next').disabled = addDays(result.start, 7) > result.max_date;
        renderWeek();
        setStatus(pageStatus);
    } catch (error) {
        if (id === weekRequest) { weekList.innerHTML = ''; setStatus(pageStatus, error.message, true); }
    } finally {
        if (id === weekRequest) { loading.hidden = true; weekList.setAttribute('aria-busy', 'false'); }
    }
}
function todayIso() {
    const now = new Date();
    return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
}
function renderWeek() {
    if (!week.sessions.length) {
        weekList.innerHTML = '<p class="member-empty">You have no sessions this week. Your classes are assigned by the administrator.</p>';
        return;
    }
    const byDay = new Map();
    week.sessions.forEach((session) => {
        if (!byDay.has(session.date)) byDay.set(session.date, []);
        byDay.get(session.date).push(session);
    });
    weekList.innerHTML = [...byDay].map(([date, sessions]) => `<h2 class="list-heading${date === week.today ? ' list-heading--today' : ''}">${html(dayLabel(date))}${date === week.today ? ' · Today' : ''}</h2>`
        + sessions.map((s) => {
            const marked = Number(s.present) + Number(s.absent);
            const progress = s.started && Number(s.booked) > 0 ? `<span class="member-badge${marked < Number(s.booked) ? ' badge--todo' : ''}">${marked} / ${s.booked} marked</span>` : '';
            return `<article class="member-row"><div><span class="class-time">${html(s.start_time)}</span><h3>${html(s.class_name)}</h3><p>${html(s.room)} · ${html(s.duration)} min · ${s.booked} / ${s.capacity} booked</p>${progress}</div><button type="button" class="button${s.started ? '' : ' button--outline'}" data-session="${s.schedule_id}" data-date="${html(date)}">${s.started ? 'Attendance ↗' : 'Who is coming ↗'}</button></article>`;
        }).join('')).join('');
}

async function showSession(scheduleId, date) {
    openSession = { scheduleId, date };
    const people = document.getElementById('session-people');
    const status = document.getElementById('session-status');
    people.innerHTML = '<p class="loading-note">Loading attendees…</p>';
    setStatus(status);
    if (!sessionDialog.open) sessionDialog.showModal();
    try {
        const { session, attendees } = await api('trainer-session', null, `&schedule_id=${encodeURIComponent(scheduleId)}&date=${encodeURIComponent(date)}`);
        document.getElementById('session-when').textContent = `${dayLabel(session.date)} · ${session.start_time}`;
        document.getElementById('session-title').textContent = session.class_name;
        document.getElementById('session-meta').textContent = `${session.room} · ${session.duration} min · capacity ${session.capacity}`;
        const present = attendees.filter((a) => a.attendance === 'present').length;
        const absent = attendees.filter((a) => a.attendance === 'absent').length;
        document.getElementById('session-summary').textContent = attendees.length
            ? `${attendees.length} booked · ${present} present · ${absent} absent · ${attendees.length - present - absent} not marked`
            : '';
        if (!attendees.length) {
            people.innerHTML = '<p class="member-empty">Nobody has booked this session yet.</p>';
            return;
        }
        people.innerHTML = `${session.started ? '' : '<p class="field-hint">Attendance can be marked once the session starts.</p>'}<ul class="attendee-list">${attendees.map((a) => `<li class="attendee"><div><strong>${html(a.name)}</strong><p>${html(a.email)}</p></div>`
            + `<div class="attendance-toggle" role="group" aria-label="Attendance for ${html(a.name)}">${['present', 'absent'].map((value) => `<button type="button" class="chip${a.attendance === value ? ` chip--${value}` : ''}" aria-pressed="${a.attendance === value}" data-mark="${value}" data-id="${a.id}" ${session.started ? '' : 'disabled'}>${value === 'present' ? '✓ Present' : '✕ Absent'}</button>`).join('')}</div></li>`).join('')}</ul>`;
    } catch (error) {
        people.innerHTML = '';
        setStatus(status, error.message, true);
    }
}

document.getElementById('session-people').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-mark]');
    if (!button || button.disabled) return;
    const status = document.getElementById('session-status');
    // Clicking the active choice again clears the mark.
    const value = button.getAttribute('aria-pressed') === 'true' ? null : button.dataset.mark;
    button.closest('.attendance-toggle').querySelectorAll('button').forEach((b) => { b.disabled = true; });
    try {
        const result = await api('trainer-attendance', { id: Number(button.dataset.id), attendance: value });
        await showSession(openSession.scheduleId, openSession.date);
        setStatus(status, result.message);
    } catch (error) {
        setStatus(status, error.message, true);
        button.closest('.attendance-toggle').querySelectorAll('button').forEach((b) => { b.disabled = false; });
    }
});
weekList.addEventListener('click', (event) => {
    const button = event.target.closest('[data-session]');
    if (button) showSession(button.dataset.session, button.dataset.date);
});
document.getElementById('close-session').addEventListener('click', () => sessionDialog.close());
sessionDialog.addEventListener('close', () => { if (week) loadWeek(week.start); });
document.getElementById('week-prev').addEventListener('click', () => loadWeek(addDays(weekInput.value, -7)));
document.getElementById('week-next').addEventListener('click', () => loadWeek(addDays(weekInput.value, 7)));
document.getElementById('week-today').addEventListener('click', () => loadWeek(week ? week.today : todayIso()));
weekInput.addEventListener('change', () => {
    if (!weekInput.value) return;
    if (!weekInput.checkValidity()) { setStatus(pageStatus, 'Choose a date within 28 days of today.', true); return; }
    loadWeek(weekInput.value);
});

function route() {
    const section = location.hash === '#profile' ? 'profile' : 'schedule';
    document.querySelectorAll('[data-section]').forEach((el) => { el.hidden = el.dataset.section !== section; });
    document.querySelectorAll('.member-sidebar nav a').forEach((a) => {
        if (a.hash === `#${section}`) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
}
window.addEventListener('hashchange', route);

for (const [id, action] of [['profile-form', 'trainer-profile'], ['password-form', 'trainer-password']]) {
    document.getElementById(id).addEventListener('submit', async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const message = form.querySelector('.form-status');
        const button = form.querySelector('button');
        const data = Object.fromEntries(new FormData(form));
        if (action === 'trainer-password' && data.new_password !== data.password_confirmation) {
            setStatus(message, 'The passwords do not match.', true);
            return;
        }
        if (action === 'trainer-profile') data.experience = Number(data.experience);
        button.disabled = true;
        setStatus(message, 'Saving…');
        try {
            const result = await api(action, data);
            form.querySelectorAll('input[type="password"]').forEach((input) => { input.value = ''; });
            setStatus(message, result.message);
        } catch (error) {
            setStatus(message, error.message, true);
        } finally {
            button.disabled = false;
        }
    });
}

route();
loadWeek(null);

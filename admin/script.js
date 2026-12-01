const csrfToken = document.querySelector('meta[name="csrf-token"]').content;
const view = document.getElementById('admin-view');
const status = document.getElementById('admin-status');
const addButton = document.getElementById('add-record');
const recordDialog = document.getElementById('record-dialog');
const deleteDialog = document.getElementById('delete-dialog');
const recordForm = document.getElementById('record-form');
const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
let club = null;
let activeSection = 'overview';
let editingId = 0;
let deletingRecord = null;

// One small field definition per editor; no frontend framework or build step.
const editors = {
    trainers: {
        title: 'Trainers', singular: 'trainer', description: 'The people helping your members make progress.',
        fields: [
            { name: 'name', label: 'Full name', max: 100 },
            { name: 'specialization', label: 'Specialization', max: 200 },
            { name: 'experience', label: 'Experience (years)', type: 'number', min: 0, max: 80, value: 0 },
            { name: 'education', label: 'Education & certificates', type: 'textarea', max: 1000, optional: true },
            { name: 'bio', label: 'Short bio for the Coaches page', type: 'textarea', max: 600, optional: true },
            { name: 'photo', label: 'Photo', type: 'select', optional: true, emptyLabel: 'No photo (initials)', options: [...[1, 2, 3, 4, 5, 6].map((n) => [`assets/coach${n}.jpg`, `Coach photo ${n}`])] },
        ],
        columns: ['Name', 'Specialization', 'Experience', 'Education', 'Sign-in'],
        cells: (row) => [row.name, row.specialization, `${row.experience} years`, row.education || '—', row.account_email || 'No sign-in'],
    },
    classes: {
        title: 'Classes', singular: 'class', description: 'Create the programmes your members will come back for.',
        fields: [
            { name: 'name', label: 'Class name', max: 100 },
            { name: 'description', label: 'Description', type: 'textarea', max: 2000, optional: true },
            { name: 'trainer_id', label: 'Trainer', type: 'select', source: 'trainers', optional: true },
            { name: 'capacity', label: 'Capacity (people)', type: 'number', min: 1, max: 500, value: 20 },
            { name: 'duration', label: 'Duration (minutes)', type: 'number', min: 5, max: 300, value: 60 },
        ],
        columns: ['Class', 'Trainer', 'Capacity', 'Duration'],
        cells: (row) => [row.name, findName('trainers', row.trainer_id), `${row.capacity} people`, `${row.duration} min`],
    },
    schedule: {
        title: 'Schedule', singular: 'session', description: 'Give each class a day, a time, and a space.',
        fields: [
            { name: 'class_id', label: 'Class', type: 'select', source: 'classes' },
            { name: 'weekday', label: 'Day', type: 'select', options: weekdays.map((name, index) => [index + 1, name]) },
            { name: 'start_time', label: 'Start time', type: 'time', value: '09:00' },
            { name: 'room', label: 'Room / zone', max: 100 },
        ],
        columns: ['Class', 'Day', 'Time', 'Room'],
        cells: (row) => [findName('classes', row.class_id), weekdays[row.weekday - 1], row.start_time, row.room],
    },
    memberships: {
        title: 'Memberships', singular: 'membership', description: 'Set the plans, prices, and terms shown on the website.',
        fields: [
            { name: 'name', label: 'Plan name', max: 100 },
            { name: 'slug', label: 'Plan code (lowercase letters, numbers, hyphens)', max: 60, pattern: '[a-z0-9-]+' },
            { name: 'description', label: 'What is included?', type: 'textarea', max: 2000 },
            { name: 'price', label: 'Price (₸)', type: 'number', min: 0, max: 100000000 },
            { name: 'duration_days', label: 'Duration (days)', type: 'number', min: 1, max: 3650, value: 30 },
            { name: 'featured', label: 'Featured plan', type: 'select', options: [[0, 'Standard'], [1, 'Best Value']] },
        ],
        columns: ['Plan', 'Price', 'Duration', 'Highlight'],
        cells: (row) => [row.name, `${Number(row.price).toLocaleString('en-US')} ₸`, `${row.duration_days} days`, row.featured ? 'Best Value' : 'Standard'],
    },
    news: {
        title: 'News & events', singular: 'update', description: 'Keep your community in the loop. Future dates publish automatically on that date.',
        fields: [
            { name: 'title', label: 'Title', max: 200 },
            { name: 'category', label: 'Category', max: 60, value: 'Club news' },
            { name: 'body', label: 'Update', type: 'textarea', max: 4000 },
            { name: 'published_on', label: 'Publication date', type: 'date', value: localDate() },
        ],
        columns: ['Title', 'Category', 'Publication date', 'Update'],
        cells: (row) => [row.title, row.category, row.published_on, row.body],
    },
    faqs: {
        title: 'FAQ', singular: 'question', description: 'Clear answers to the questions members ask most.',
        fields: [
            { name: 'question', label: 'Question', max: 300 },
            { name: 'answer', label: 'Answer', type: 'textarea', max: 3000 },
            { name: 'position', label: 'Display order (lowest first)', type: 'number', min: 0, max: 1000, value: 1 },
        ],
        columns: ['Question', 'Answer', 'Order'],
        cells: (row) => [row.question, row.answer, row.position],
    },
};

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
}

function localDate() {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
}

function findName(table, id) {
    return club[table].find((record) => Number(record.id) === Number(id))?.name || 'Unassigned';
}

async function request(action, data, query = '') {
    const response = await fetch(`../api.php?action=${encodeURIComponent(action)}${query}`, {
        method: data ? 'POST' : 'GET',
        headers: data ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken } : {},
        credentials: 'same-origin',
        body: data ? JSON.stringify(data) : undefined,
    });
    const result = await response.json();
    if (response.status === 401) {
        window.location.href = 'login.php';
        throw new Error('Your session expired. Please sign in again.');
    }
    if (!response.ok) {
        throw new Error(result.error || 'Unable to complete the request.');
    }
    return result;
}

function setStatus(message, error = false) {
    status.textContent = message;
    status.classList.toggle('form-status--error', error);
}

async function loadData() {
    view.setAttribute('aria-busy', 'true');
    try {
        club = await request('admin-data');
        render();
    } finally {
        view.setAttribute('aria-busy', 'false');
    }
}

function tableHtml(columns, rows, tableName, actions = true) {
    if (!rows.length) {
        return `<div class="empty-state"><span aria-hidden="true">＋</span><h2>Room for something new.</h2><p>No ${escapeHtml(tableName === 'messages' ? 'messages' : tableName)} yet.${editors[tableName] ? ' Add the first record to get started.' : ''}</p></div>`;
    }
    return `<div class="table-scroll"><table class="admin-table"><caption class="sr-only">${escapeHtml(tableName)} records</caption><thead><tr>${columns.map((column) => `<th scope="col">${escapeHtml(column)}</th>`).join('')}${actions ? '<th scope="col">Actions</th>' : ''}</tr></thead><tbody>${rows.map(({ record, cells }) => `<tr>${cells.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}${actions ? `<td class="table-actions">${editors[tableName] ? `<button class="text-button" data-edit="${record.id}" aria-label="Edit ${escapeHtml(record.name || record.title || record.question || 'record')}">Edit</button>` : `<button class="text-button" data-toggle="${record.id}">${tableName === 'reviews' ? (record.published ? 'Unpublish' : 'Publish') : (record.is_read ? 'Mark unread' : 'Mark read')}</button>`}<button class="text-button text-button--danger" data-delete="${record.id}" aria-label="Delete ${escapeHtml(record.name || record.title || record.question || 'record')}">Delete</button></td>` : ''}</tr>`).join('')}</tbody></table></div>`;
}

function renderOverview() {
    const unread = club.messages.filter((message) => !message.is_read).length;
    const pending = club.reviews.filter((review) => !review.published).length;
    const upcoming = club.bookings.filter((booking) => booking.status === 'confirmed' && booking.date >= localDate());
    view.innerHTML = `<div class="stats-grid">
        ${[['Members', club.users.filter((user) => user.role === 'user').length, 'users'], ['Active classes', club.classes.length, 'classes'], ['Upcoming bookings', upcoming.length, 'bookings'], ['Unread enquiries', unread, 'messages']].map(([label, count, hash]) => `<a href="#${hash}" class="stat-card"><span>${label}</span><strong>${count}</strong><span class="stat-arrow" aria-hidden="true">↗</span></a>`).join('')}
        </div><div class="overview-grid"><section class="overview-panel"><div class="panel-heading"><h2>On your radar.</h2><span class="eyebrow">THE NEXT LITTLE THING</span></div><a href="#messages" class="task-row"><span>Member enquiries</span><strong>${unread} unread →</strong></a><a href="#reviews" class="task-row"><span>Stories to review</span><strong>${pending} pending →</strong></a><a href="#schedule" class="task-row"><span>Weekly sessions</span><strong>${club.schedule.length} scheduled →</strong></a><a href="#settings" class="task-row"><span>Club details & opening hours</span><strong>Edit →</strong></a></section><section class="overview-note"><p class="eyebrow">SMALL CHANGES. BETTER DAYS.</p><h2>Keep the club<br>in good form.</h2><p>Updated schedules, clear information, and a quick reply. A great member experience starts here.</p><a href="#news" class="text-link">Share a club update ↗</a><span class="overview-note-mark" aria-hidden="true">✳</span></section></div><section class="overview-panel"><div class="panel-heading"><h2>Upcoming bookings</h2><a href="#bookings" class="text-link">View all ↗</a></div>${tableHtml(['Member', 'Class', 'Date', 'Time'], upcoming.slice(0, 5).map((record) => ({ record, cells: [record.member, record.class_name, record.date, record.start_time] })), 'bookings', false)}</section>`;
}

function render() {
    const hash = window.location.hash.slice(1) || 'overview';
    activeSection = ['overview', 'users', 'bookings', 'reviews', 'messages', 'settings', 'reports', ...Object.keys(editors)].includes(hash) ? hash : 'overview';
    document.querySelectorAll('.admin-nav a').forEach((link) => {
        if (link.hash === `#${activeSection}`) {
            link.setAttribute('aria-current', 'page');
        } else {
            link.removeAttribute('aria-current');
        }
    });
    addButton.hidden = !editors[activeSection];
    const title = document.getElementById('admin-title');
    const description = document.getElementById('admin-description');
    document.getElementById('admin-eyebrow').textContent = activeSection === 'overview' ? 'YOUR CLUB, AT A GLANCE' : 'YOUR CLUB / ' + activeSection.toUpperCase();
    if (activeSection === 'overview') {
        title.textContent = 'The daily overview.';
        description.textContent = 'A clear picture of what is happening at the club.';
        renderOverview();
        return;
    }
    const editor = editors[activeSection];
    if (editor) {
        title.textContent = editor.title;
        description.textContent = editor.description;
        addButton.textContent = `+ Add ${editor.singular}`;
        const records = activeSection === 'schedule' ? [...club.schedule].sort((first, second) => first.weekday - second.weekday || first.start_time.localeCompare(second.start_time)) : club[activeSection];
        renderSearchableTable(editor, records);
        return;
    }
    const labels = {
        users: ['Members & staff', 'Accounts registered through the member sign-in page. Use Assign member memberships to manage their plans.'],
        bookings: ['Bookings', 'All class reservations made through member accounts, including cancellations.'],
        reviews: ['Member stories', 'Approve reviews before they appear on the homepage.'],
        messages: ['The club inbox.', 'Enquiries from the homepage. Reply using the email address provided.'],
        settings: ['Club information', 'Keep the homepage details and contact information up to date.'],
        reports: ['Reports', 'Statistics calculated by SQL queries over bookings, memberships, payments and reviews.'],
    };
    [title.textContent, description.textContent] = labels[activeSection];
    if (activeSection === 'settings') {
        renderSettings();
        return;
    }
    if (activeSection === 'reports') {
        renderReports();
        return;
    }
    if (activeSection === 'bookings') {
        renderBookings();
        return;
    }
    const definitions = {
        users: { columns: ['Name', 'Email', 'Role', 'Joined'], cells: (row) => [row.name, row.email, row.role, row.created_at.slice(0, 10)] },
        bookings: { columns: ['Member', 'Email', 'Phone', 'Class', 'Date', 'Time', 'Status'], cells: (row) => [row.member, row.email || '—', row.phone || '—', row.class_name, row.date, row.start_time, row.status] },
        reviews: { columns: ['Member', 'Rating', 'Story', 'Status', 'Date'], cells: (row) => [row.name, `${row.rating} / 5`, row.comment, row.published ? 'Published' : 'Pending', row.created_at.slice(0, 10)] },
        messages: { columns: ['From', 'Email', 'Message', 'Status', 'Date'], cells: (row) => [row.name, row.email, row.message, row.is_read ? 'Read' : 'Unread', row.created_at.slice(0, 10)] },
    };
    if (activeSection === 'users') {
        view.innerHTML = '<div class="table-scroll"><table class="admin-table"><caption class="sr-only">Users</caption><thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Role</th><th scope="col">Joined</th><th scope="col">Actions</th></tr></thead><tbody>' + club.users.map(user => '<tr><td>' + escapeHtml(user.name) + '</td><td>' + escapeHtml(user.email) + '</td><td>' + escapeHtml(user.role) + '</td><td>' + escapeHtml(user.created_at.slice(0, 10)) + '</td><td>' + (user.role === 'admin' ? 'Protected account' : '<button type="button" class="text-button text-button--danger" data-delete="' + Number(user.id) + '" aria-label="Delete ' + escapeHtml(user.name) + '">Delete</button>') + '</td></tr>').join('') + '</tbody></table></div>';
        return;
    }
    const definition = definitions[activeSection];
    view.innerHTML = tableHtml(definition.columns, club[activeSection].map((record) => ({ record, cells: definition.cells(record) })), activeSection, ['reviews', 'messages'].includes(activeSection));
}

function fieldHtml(field, value) {
    const attributes = `name="${field.name}" ${field.optional ? '' : 'required'}`;
    let control;
    if (field.type === 'select') {
        let options = field.source ? club[field.source].map((record) => [record.id, record.name]) : field.options;
        if (field.optional) {
            options = [['', field.emptyLabel || 'Unassigned'], ...options];
        } else if (field.source) {
            options = [['', `Choose a ${field.source === 'classes' ? 'class' : 'trainer'}`], ...options];
        }
        control = `<select ${attributes}>${options.map(([id, label]) => `<option value="${escapeHtml(id)}" ${String(value ?? '') === String(id) ? 'selected' : ''}>${escapeHtml(label)}</option>`).join('')}</select>`;
    } else if (field.type === 'textarea') {
        control = `<textarea ${attributes} rows="4" maxlength="${field.max}">${escapeHtml(value ?? '')}</textarea>`;
    } else {
        control = `<input ${attributes} type="${field.type || 'text'}" value="${escapeHtml(value ?? '')}" ${field.type === 'number' ? `min="${field.min}" max="${field.max}" step="1"` : (field.max ? `maxlength="${field.max}"` : '')} ${field.pattern ? `pattern="${field.pattern}"` : ''}>`;
    }
    return `<label>${escapeHtml(field.label)}${control}</label>`;
}

function openEditor(id = 0) {
    const editor = editors[activeSection];
    if (activeSection === 'schedule' && !club.classes.length) {
        setStatus('Create a class first, then add it to the schedule.', true);
        return;
    }
    editingId = id;
    const record = club[activeSection].find((item) => Number(item.id) === Number(id)) || {};
    document.getElementById('dialog-title').textContent = `${id ? 'Edit' : 'Add'} ${editor.singular}`;
    document.getElementById('record-fields').innerHTML = editor.fields.map((field) => fieldHtml(field, record[field.name] ?? field.value)).join('');
    document.getElementById('dialog-status').textContent = '';
    recordDialog.showModal();
}

function renderSettings() {
    const fields = [
        { name: 'club_name', label: 'Club name', max: 2000 },
        { name: 'tagline', label: 'Tagline', max: 2000 },
        { name: 'about', label: 'About the club', type: 'textarea', max: 2000 },
        { name: 'history', label: 'Club history', type: 'textarea', max: 2000 },
        { name: 'opened', label: 'Opening date / note', max: 2000 },
        { name: 'address', label: 'Address', max: 2000 },
        { name: 'phone', label: 'Phone', type: 'tel', optional: true, max: 30 },
        { name: 'email', label: 'Email', type: 'email', optional: true, max: 200 },
        { name: 'map_url', label: 'Map link (https://)', type: 'url', optional: true, max: 2000 },
        { name: 'weekday_hours', label: 'Monday – Friday hours', max: 2000 },
        { name: 'weekend_hours', label: 'Saturday – Sunday hours', max: 2000 },
    ];
    view.innerHTML = `<form id="settings-form" class="settings-form stacked-form"><div class="settings-grid">${fields.map((field) => fieldHtml(field, club.settings[field.name])).join('')}</div><button class="button" type="submit">Save club information ↗</button></form>`;
    document.getElementById('settings-form').addEventListener('submit', async (event) => {
        event.preventDefault();
        const button = event.currentTarget.querySelector('button');
        button.disabled = true;
        try {
            const result = await request('settings', Object.fromEntries(new FormData(event.currentTarget)));
            await loadData();
            setStatus(result.message);
        } catch (error) {
            setStatus(error.message, true);
        } finally {
            button.disabled = false;
        }
    });
}

addButton.addEventListener('click', () => openEditor());
document.getElementById('close-dialog').addEventListener('click', () => recordDialog.close());
document.getElementById('cancel-dialog').addEventListener('click', () => recordDialog.close());
document.getElementById('cancel-delete').addEventListener('click', () => deleteDialog.close());
recordForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = recordForm.querySelector('button[type="submit"]');
    const dialogStatus = document.getElementById('dialog-status');
    button.disabled = true;
    dialogStatus.textContent = 'Saving…';
    try {
        const result = await request('save', { ...Object.fromEntries(new FormData(recordForm)), table: activeSection, id: editingId });
        recordDialog.close();
        await loadData();
        setStatus(result.message);
    } catch (error) {
        dialogStatus.textContent = error.message;
        dialogStatus.classList.add('form-status--error');
    } finally {
        button.disabled = false;
    }
});

view.addEventListener('click', async (event) => {
    const edit = event.target.closest('[data-edit]');
    const remove = event.target.closest('[data-delete]');
    const toggle = event.target.closest('[data-toggle]');
    if (edit) {
        openEditor(Number(edit.dataset.edit));
    }
    if (remove) {
        deletingRecord = { table: activeSection, id: Number(remove.dataset.delete) };
        document.getElementById('delete-status').textContent = '';
        document.getElementById('delete-description').textContent = activeSection === 'trainers' ? 'The trainer will be removed. Their classes will become unassigned.' : 'This will permanently remove the record. Linked bookings or schedules may need to be removed first.';
        if (activeSection === 'users') {
            const user = club.users.find(item => Number(item.id) === deletingRecord.id);
            document.getElementById('delete-description').textContent = 'Permanently delete ' + user.name + ' (' + user.email + ')? Their account, bookings, reviews and assigned memberships will be removed from the database. This cannot be undone. Contact messages remain separate.';
        }
        deleteDialog.showModal();
    }
    if (toggle) {
        const id = Number(toggle.dataset.toggle);
        const record = club[activeSection].find((item) => Number(item.id) === id);
        const key = activeSection === 'reviews' ? 'published' : 'is_read';
        toggle.disabled = true;
        try {
            await request('save', { table: activeSection, id, [key]: record[key] ? 0 : 1 });
            await loadData();
            setStatus('Changes saved.');
        } catch (error) {
            setStatus(error.message, true);
            toggle.disabled = false;
        }
    }
});
document.getElementById('confirm-delete').addEventListener('click', async (event) => {
    event.currentTarget.disabled = true;
    try {
        const result = await request('delete', deletingRecord);
        deleteDialog.close();
        await loadData();
        setStatus(result.message);
    } catch (error) {
        document.getElementById('delete-status').textContent = error.message;
        document.getElementById('delete-status').classList.add('form-status--error');
    } finally {
        document.getElementById('confirm-delete').disabled = false;
    }
});
window.addEventListener('hashchange', () => {
    recordDialog.close();
    deleteDialog.close();
    setStatus('');
    if (club) {
        render();
    }
});
loadData().catch((error) => {
    view.innerHTML = '<div class="empty-state"><h2>Unable to load the club.</h2><p>Refresh the page to try again.</p></div>';
    setStatus(error.message, true);
});

// ========================================
// END-TERM: live table search, bookings browser and SQL reports
// ========================================

// Client-side search and column sorting for editor tables (no page reload).
let tableSearch = '';
let tableSort = { column: -1, asc: true };
function renderSearchableTable(editor, records) {
    const rows = records.map((record) => ({ record, cells: editor.cells(record) }));
    const needle = tableSearch.trim().toLowerCase();
    const filtered = needle ? rows.filter((row) => row.cells.some((cell) => String(cell).toLowerCase().includes(needle))) : rows;
    if (tableSort.column >= 0) {
        filtered.sort((a, b) => {
            const x = a.cells[tableSort.column];
            const y = b.cells[tableSort.column];
            const numeric = Number.isFinite(parseFloat(x)) && Number.isFinite(parseFloat(y));
            const result = numeric ? parseFloat(x) - parseFloat(y) : String(x).localeCompare(String(y));
            return tableSort.asc ? result : -result;
        });
    }
    view.innerHTML = `<div class="table-toolbar"><label class="toolbar-search">Search ${escapeHtml(editor.title.toLowerCase())}<input type="search" id="table-search" value="${escapeHtml(tableSearch)}" placeholder="Type to filter…"></label><span class="small-note">${filtered.length} of ${rows.length} shown · click a column title to sort</span></div>`
        + (rows.length && !filtered.length ? '<div class="empty-state"><h2>No matches.</h2><p>Try another search.</p></div>' : tableHtml(editor.columns, filtered, activeSection));
    view.querySelectorAll('.admin-table th').forEach((th, index) => {
        if (index >= editor.columns.length) return;
        th.setAttribute('aria-sort', tableSort.column === index ? (tableSort.asc ? 'ascending' : 'descending') : 'none');
        th.innerHTML = `<button type="button" class="sort-button" data-sort-column="${index}">${escapeHtml(editor.columns[index])}${tableSort.column === index ? (tableSort.asc ? ' ↑' : ' ↓') : ''}</button>`;
    });
    const input = document.getElementById('table-search');
    input.addEventListener('input', () => {
        tableSearch = input.value;
        renderSearchableTable(editor, records);
        const again = document.getElementById('table-search');
        again.focus();
        again.setSelectionRange(again.value.length, again.value.length);
    });
    addTrainerAccountButtons();
    view.querySelectorAll('[data-sort-column]').forEach((button) => button.addEventListener('click', () => {
        const column = Number(button.dataset.sortColumn);
        tableSort = { column, asc: tableSort.column === column ? !tableSort.asc : true };
        renderSearchableTable(editor, records);
    }));
}
window.addEventListener('hashchange', () => {
    tableSearch = '';
    tableSort = { column: -1, asc: true };
});

// Server-side bookings list: search, filters, sorting and pagination through AJAX + JSON.
const bookingQuery = { search: '', status: '', from: '', to: '', sort: 'date', dir: 'desc', page: 1 };
let bookingTimer = 0;
let bookingRequest = 0;
function renderBookings() {
    view.innerHTML = `<form id="booking-filters" class="table-toolbar" role="search">
        <label class="toolbar-search">Search member, email or class<input type="search" name="search" value="${escapeHtml(bookingQuery.search)}" maxlength="100" placeholder="e.g. Yoga or aruzhan"></label>
        <label>Status<select name="status"><option value="">All</option><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option></select></label>
        <label>From<input type="date" name="from" value="${escapeHtml(bookingQuery.from)}"></label>
        <label>To<input type="date" name="to" value="${escapeHtml(bookingQuery.to)}"></label>
        <button type="reset" class="button button--outline">Reset</button>
    </form><p id="bookings-loading" class="loading-indicator" hidden>Loading bookings…</p><div id="bookings-result"></div>`;
    const form = document.getElementById('booking-filters');
    form.elements.status.value = bookingQuery.status;
    const update = (delay) => {
        clearTimeout(bookingTimer);
        bookingTimer = setTimeout(() => {
            const fields = form.elements;
            if (fields.from.value && fields.to.value && fields.from.value > fields.to.value) {
                setStatus('The start date must be before the end date.', true);
                return;
            }
            setStatus('');
            Object.assign(bookingQuery, { search: fields.search.value, status: fields.status.value, from: fields.from.value, to: fields.to.value, page: 1 });
            loadBookings();
        }, delay);
    };
    form.addEventListener('input', (event) => update(event.target.name === 'search' ? 300 : 0));
    form.addEventListener('submit', (event) => event.preventDefault());
    form.addEventListener('reset', () => setTimeout(() => update(0)));
    loadBookings();
}
async function loadBookings() {
    const id = ++bookingRequest;
    const loading = document.getElementById('bookings-loading');
    const result = document.getElementById('bookings-result');
    if (!loading) return;
    loading.hidden = false;
    result.setAttribute('aria-busy', 'true');
    try {
        const params = new URLSearchParams(Object.entries(bookingQuery).filter(([, value]) => value !== ''));
        const data = await request('admin-bookings', null, `&${params}`);
        if (id === bookingRequest) renderBookingPage(data);
    } catch (error) {
        if (id === bookingRequest) result.innerHTML = `<div class="empty-state"><h2>Could not load bookings.</h2><p>${escapeHtml(error.message)}</p></div>`;
    } finally {
        if (id === bookingRequest) {
            loading.hidden = true;
            result.setAttribute('aria-busy', 'false');
        }
    }
}
function renderBookingPage(data) {
    const result = document.getElementById('bookings-result');
    if (!result) return;
    if (!data.total) {
        result.innerHTML = '<div class="empty-state"><span aria-hidden="true">∅</span><h2>No bookings found.</h2><p>Change the search or filters.</p></div>';
        return;
    }
    const columns = [['member', 'Member'], [null, 'Email'], ['class', 'Class'], ['date', 'Date'], ['time', 'Time'], ['status', 'Status'], [null, 'Attendance']];
    const header = columns.map(([key, label]) => key
        ? `<th scope="col" aria-sort="${bookingQuery.sort === key ? (bookingQuery.dir === 'asc' ? 'ascending' : 'descending') : 'none'}"><button type="button" class="sort-button" data-booking-sort="${key}">${label}${bookingQuery.sort === key ? (bookingQuery.dir === 'asc' ? ' ↑' : ' ↓') : ''}</button></th>`
        : `<th scope="col">${label}</th>`).join('');
    const today = localDate();
    const rows = data.rows.map((row) => {
        const action = row.date >= today
            ? `<button type="button" class="text-button${row.status === 'confirmed' ? ' text-button--danger' : ''}" data-booking-id="${Number(row.id)}" data-booking-status="${row.status === 'confirmed' ? 'cancelled' : 'confirmed'}" data-booking-label="${escapeHtml(`${row.member} · ${row.class_name} · ${row.date} ${row.start_time}`)}">${row.status === 'confirmed' ? 'Cancel' : 'Restore'}</button>`
            : '—';
        return `<tr><td>${escapeHtml(row.member)}</td><td>${escapeHtml(row.email)}</td><td>${escapeHtml(row.class_name)}</td><td>${escapeHtml(row.date)}</td><td>${escapeHtml(row.start_time)}</td><td><span class="status-pill status-pill--${escapeHtml(row.status)}">${escapeHtml(row.status)}</span></td><td>${escapeHtml(row.attendance || '—')}</td><td class="table-actions">${action}</td></tr>`;
    }).join('');
    const first = (data.page - 1) * data.per_page + 1;
    result.innerHTML = `<p class="small-note">Showing ${first}–${first + data.rows.length - 1} of ${data.total}</p><div class="table-scroll"><table class="admin-table"><caption class="sr-only">Bookings</caption><thead><tr>${header}<th scope="col">Actions</th></tr></thead><tbody>${rows}</tbody></table></div>`
        + `<nav class="pagination" aria-label="Bookings pages"><button type="button" class="button button--outline" data-booking-page="${data.page - 1}" ${data.page <= 1 ? 'disabled' : ''}>← Previous</button><span>Page ${data.page} of ${data.pages}</span><button type="button" class="button button--outline" data-booking-page="${data.page + 1}" ${data.page >= data.pages ? 'disabled' : ''}>Next →</button></nav>`;
}
view.addEventListener('click', async (event) => {
    const sort = event.target.closest('[data-booking-sort]');
    const page = event.target.closest('[data-booking-page]');
    const change = event.target.closest('[data-booking-id]');
    if (sort) {
        const key = sort.dataset.bookingSort;
        bookingQuery.dir = bookingQuery.sort === key && bookingQuery.dir === 'desc' ? 'asc' : 'desc';
        bookingQuery.sort = key;
        bookingQuery.page = 1;
        loadBookings();
    }
    if (page && !page.disabled) {
        bookingQuery.page = Number(page.dataset.bookingPage);
        loadBookings();
    }
    if (change) {
        const cancel = change.dataset.bookingStatus === 'cancelled';
        if (!window.confirm(`${cancel ? 'Cancel' : 'Restore'} this booking?\n${change.dataset.bookingLabel}`)) return;
        change.disabled = true;
        try {
            const result = await request('booking-status', { id: Number(change.dataset.bookingId), status: change.dataset.bookingStatus });
            setStatus(result.message);
            await loadBookings();
            club = await request('admin-data');
        } catch (error) {
            setStatus(error.message, true);
            change.disabled = false;
        }
    }
});

// Reports page: every table is the result of one SQL query in backend/reports.php.
const reportDefinitions = [
    ['class_popularity', 'Class popularity', 'Bookings, average attendance and fill rate per class (JOIN + LEFT JOIN + COUNT/AVG).'],
    ['trainer_workload', 'Trainer workload', 'Weekly sessions, minutes and bookings per trainer. Trainers without classes still appear (LEFT JOIN).'],
    ['revenue_by_plan', 'Revenue by membership plan', 'Payments in the period grouped by plan (SUM, AVG, MAX, HAVING).'],
    ['monthly_trend', 'Monthly trend', 'Bookings, members who booked, and revenue per month.'],
    ['weekday_load', 'Busiest weekdays', 'Bookings grouped by day of the week.'],
    ['top_members', 'Most active members', 'Members who booked at least as often as the average member (subquery in HAVING).'],
    ['inactive_members', 'Inactive members', 'Members without a class in the last 30 days (NOT EXISTS).'],
    ['expiring_memberships', 'Memberships ending soon', 'Active plans that end within 14 days and have no renewal.'],
    ['busy_sessions', 'Busy sessions this week', 'Upcoming sessions that are at least 50% full, most crowded first.'],
    ['ratings_by_month', 'Review ratings by month', 'Average published rating and number of low ratings.'],
    ['attendance_by_class', 'Attendance and no-shows', 'Attendance marked by trainers for past sessions: present, absent, not marked and no-show rate per class.'],
];
const reportPeriod = { from: '', to: '' };
function renderReports() {
    view.innerHTML = `<form id="report-filters" class="table-toolbar"><label>From<input type="date" name="from" value="${escapeHtml(reportPeriod.from)}"></label><label>To<input type="date" name="to" value="${escapeHtml(reportPeriod.to)}"></label><button type="submit" class="button">Update reports</button></form><p id="reports-loading" class="loading-indicator">Calculating reports…</p><div id="reports-result"></div>`;
    document.getElementById('report-filters').addEventListener('submit', (event) => {
        event.preventDefault();
        const fields = event.currentTarget.elements;
        if (!fields.from.value || !fields.to.value || fields.from.value > fields.to.value) {
            setStatus('Choose a start date that is before the end date.', true);
            return;
        }
        reportPeriod.from = fields.from.value;
        reportPeriod.to = fields.to.value;
        loadReports();
    });
    loadReports();
}
function reportLabel(key) {
    return key.replace(/_pct$/, ' %').replaceAll('_', ' ').replace(/^./, (character) => character.toUpperCase());
}
function reportTable(title, rows) {
    if (!rows.length) return '<p class="empty-state">No data for this period.</p>';
    const columns = Object.keys(rows[0]);
    const cell = (row, column) => {
        const bar = column === 'fill_rate_pct' && row[column] !== null ? `<span class="fill-bar" style="--fill:${Math.min(100, Number(row[column]))}%"></span>` : '';
        return `<td>${bar}${escapeHtml(row[column] ?? '—')}</td>`;
    };
    return `<div class="table-scroll"><table class="admin-table"><caption class="sr-only">${escapeHtml(title)}</caption><thead><tr>${columns.map((column) => `<th scope="col">${escapeHtml(reportLabel(column))}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${columns.map((column) => cell(row, column)).join('')}</tr>`).join('')}</tbody></table></div>`;
}
async function loadReports() {
    const loading = document.getElementById('reports-loading');
    const result = document.getElementById('reports-result');
    loading.hidden = false;
    result.setAttribute('aria-busy', 'true');
    setStatus('');
    try {
        const params = new URLSearchParams(Object.entries(reportPeriod).filter(([, value]) => value));
        const data = await request('admin-reports', null, `&${params}`);
        if (activeSection !== 'reports') return;
        reportPeriod.from = data.from;
        reportPeriod.to = data.to;
        const fields = document.getElementById('report-filters').elements;
        fields.from.value = data.from;
        fields.to.value = data.to;
        const summary = data.reports.summary[0];
        const cards = [['Members', summary.members], ['Bookings in period', summary.bookings], ['Revenue in period', `${Number(summary.revenue).toLocaleString('en-US')} ₸`], ['Active memberships', summary.active_memberships]];
        result.innerHTML = `<div class="stats-grid">${cards.map(([label, value]) => `<div class="stat-card"><span>${label}</span><strong>${escapeHtml(value)}</strong></div>`).join('')}</div>`
            + reportDefinitions.map(([key, title, description]) => {
                const rows = data.reports[key] || [];
                return `<section class="overview-panel report-panel"><div class="panel-heading"><h2>${escapeHtml(title)}</h2><span class="eyebrow">${rows.length} rows</span></div><p class="small-note">${escapeHtml(description)}</p>${reportTable(title, rows)}</section>`;
            }).join('');
    } catch (error) {
        result.innerHTML = '';
        setStatus(error.message, true);
    } finally {
        loading.hidden = true;
        result.setAttribute('aria-busy', 'false');
    }
}

// ========================================
// Trainer sign-ins (trainer cabinet accounts)
// ========================================
const accountDialog = document.createElement('dialog');
accountDialog.className = 'record-dialog';
accountDialog.setAttribute('aria-labelledby', 'account-dialog-title');
accountDialog.innerHTML = `<header><h2 id="account-dialog-title">Create trainer sign-in</h2><button type="button" class="icon-button" data-close-account aria-label="Close dialog">×</button></header>
    <form id="account-form" class="stacked-form" novalidate>
        <p id="account-dialog-intro" class="small-note"></p>
        <label id="account-email-field">Email address<input type="email" name="email" maxlength="200" autocomplete="off" required></label>
        <label><span id="account-password-label">Temporary password</span><input type="text" name="password" minlength="12" maxlength="72" autocomplete="off" required></label>
        <p class="small-note">12–72 characters. The trainer can change it later in the trainer area.</p>
        <p id="account-status" class="form-status" role="status" aria-live="polite"></p>
        <div class="dialog-actions"><button type="button" class="button button--outline" data-close-account>Cancel</button><button type="submit" class="button" id="account-submit">Create sign-in ↗</button></div>
    </form>`;
document.body.append(accountDialog);
let accountTrainerId = 0;
let accountMode = 'create'; // 'create' a new sign-in or 'reset' the password of an existing one
accountDialog.addEventListener('click', (event) => { if (event.target.closest('[data-close-account]')) accountDialog.close(); });
function openAccountDialog(trainer, mode) {
    accountTrainerId = Number(trainer.id);
    accountMode = mode;
    const reset = mode === 'reset';
    document.getElementById('account-form').reset();
    document.getElementById('account-status').textContent = '';
    document.getElementById('account-dialog-title').textContent = reset ? 'Set a new trainer password' : 'Create trainer sign-in';
    document.getElementById('account-email-field').hidden = reset;
    document.getElementById('account-password-label').textContent = reset ? 'New password' : 'Temporary password';
    document.getElementById('account-submit').textContent = reset ? 'Set new password ↗' : 'Create sign-in ↗';
    document.getElementById('account-dialog-intro').textContent = reset
        ? `${trainer.name} (${trainer.account_email}) will be signed out on all devices and must use the new password.`
        : `${trainer.name} will sign in through Staff access (/admin/login.php) to see their sessions and mark attendance.`;
    accountDialog.showModal();
}
document.getElementById('account-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const status = document.getElementById('account-status');
    const submit = document.getElementById('account-submit');
    const data = Object.fromEntries(new FormData(form));
    const reset = accountMode === 'reset';
    status.classList.add('form-status--error');
    if (!reset && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email.trim())) { status.textContent = 'Enter a valid email address.'; return; }
    if (data.password.length < 12) { status.textContent = 'The password needs at least 12 characters.'; return; }
    if (data.password.length > 72) { status.textContent = 'The password can have at most 72 characters.'; return; }
    status.classList.remove('form-status--error');
    status.textContent = reset ? 'Saving…' : 'Creating…';
    submit.disabled = true;
    try {
        const payload = reset
            ? { trainer_id: accountTrainerId, reset_password: true, password: data.password }
            : { trainer_id: accountTrainerId, email: data.email.trim(), password: data.password };
        const result = await request('trainer-account', payload);
        accountDialog.close();
        await loadData();
        setStatus(result.message);
    } catch (error) {
        status.textContent = error.message;
        status.classList.add('form-status--error');
    } finally {
        submit.disabled = false;
    }
});
function addTrainerAccountButtons() {
    if (activeSection !== 'trainers') return;
    view.querySelectorAll('[data-edit]').forEach((edit) => {
        const trainer = club.trainers.find((t) => Number(t.id) === Number(edit.dataset.edit));
        if (!trainer) return;
        const actions = trainer.account_email ? [['reset', 'Reset password'], ['remove', 'Remove sign-in']] : [['create', 'Create sign-in']];
        let after = edit;
        actions.forEach(([action, label]) => {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'text-button';
            button.dataset.trainerAccount = trainer.id;
            button.dataset.accountAction = action;
            button.textContent = label;
            after.after(button);
            after = button;
        });
    });
}
view.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-trainer-account]');
    if (!button) return;
    const trainer = club.trainers.find((t) => Number(t.id) === Number(button.dataset.trainerAccount));
    if (button.dataset.accountAction === 'remove') {
        if (!window.confirm(`Remove the sign-in ${trainer.account_email}? ${trainer.name} will no longer be able to open the trainer area. Classes and bookings stay unchanged.`)) return;
        button.disabled = true;
        try {
            const result = await request('trainer-account', { trainer_id: Number(trainer.id), remove: true });
            await loadData();
            setStatus(result.message);
        } catch (error) {
            setStatus(error.message, true);
            button.disabled = false;
        }
        return;
    }
    openAccountDialog(trainer, button.dataset.accountAction === 'reset' ? 'reset' : 'create');
});

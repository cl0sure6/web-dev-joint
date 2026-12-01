// Section navigation keeps the existing project hashes and supports home anchors.
const pageSections = document.querySelectorAll('main > .page-section');
const navigation = document.querySelector('.navbar');
const menuToggle = document.querySelector('.menu-toggle');
const homeAnchors = ['contacts', 'news', 'reviews', 'faq', 'review-form'];
let csrfToken = '';

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
}

function routePage(scroll = true) {
    const target = window.location.hash.slice(1) || 'home';
    const sectionId = homeAnchors.includes(target) ? 'home' : target;
    const exists = Array.from(pageSections).some((section) => section.id === sectionId);
    const activeId = exists ? sectionId : 'home';
    pageSections.forEach((section) => { section.hidden = section.id !== activeId; });
    document.querySelectorAll('.nav-links a').forEach((link) => {
        const current = link.hash.slice(1) === (target === 'contacts' ? 'contacts' : activeId);
        if (current) {
            link.setAttribute('aria-current', 'page');
        } else {
            link.removeAttribute('aria-current');
        }
    });
    document.getElementById('review-form').hidden = target !== 'review-form';
    navigation.classList.remove('menu-open');
    menuToggle.setAttribute('aria-expanded', 'false');
    if (scroll) {
        requestAnimationFrame(() => {
            const destination = document.getElementById(exists ? target : 'home');
            destination?.scrollIntoView({ behavior: 'instant', block: 'start' });
        });
    }
}

menuToggle.addEventListener('click', () => {
    const open = navigation.classList.toggle('menu-open');
    menuToggle.setAttribute('aria-expanded', String(open));
});
document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && navigation.classList.contains('menu-open')) {
        navigation.classList.remove('menu-open');
        menuToggle.setAttribute('aria-expanded', 'false');
        menuToggle.focus();
    }
});
window.addEventListener('hashchange', () => routePage());
routePage(Boolean(window.location.hash));
document.getElementById('copyright-year').textContent = new Date().getFullYear();

async function request(action, data) {
    const response = await fetch(`api.php?action=${encodeURIComponent(action)}`, {
        method: data ? 'POST' : 'GET',
        headers: data ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken } : {},
        credentials: 'same-origin',
        body: data ? JSON.stringify(data) : undefined,
    });
    const result = await response.json();
    if (!response.ok) {
        throw new Error(result.error || 'Please try again shortly.');
    }
    return result;
}

function displaySettings(settings) {
    document.querySelectorAll('[data-setting]').forEach((element) => {
        if (Object.hasOwn(settings, element.dataset.setting)) {
            element.textContent = settings[element.dataset.setting];
        }
    });
    document.title = `${settings.club_name} — ${settings.tagline}`;
    ['phone', 'email'].forEach((key) => {
        const link = document.getElementById(`${key}-link`);
        link.hidden = !settings[key];
        document.getElementById(`${key}-pending`).hidden = Boolean(settings[key]);
        if (settings[key]) {
            link.textContent = settings[key];
            link.href = key === 'email' ? `mailto:${settings[key]}` : `tel:${settings[key].replace(/[^+\d]/g, '')}`;
        }
    });
    const map = document.getElementById('map-link');
    if (settings.map_url && settings.map_url.startsWith('https://')) {
        map.href = settings.map_url;
        map.hidden = false;
        document.getElementById('location-note').textContent = settings.address;
    }
}

function displayContent(content) {
    displaySettings(content.settings);
    const pricing = document.querySelector('.pricing-grid');
    pricing.innerHTML = content.memberships.length ? content.memberships.map((plan) => `
        <li class="pricing-grid__item">
            <article class="pricing-card${plan.featured ? ' pricing-card--featured' : ''}">
                ${plan.featured ? '<span class="pricing-card__badge">Best Value</span>' : ''}
                <h3 class="pricing-card__title">${escapeHtml(plan.name)}</h3>
                <p class="pricing-card__description">${escapeHtml(plan.description)}</p>
                <p class="pricing-card__cost"><data value="${plan.price}" class="pricing-card__amount">${Number(plan.price).toLocaleString('en-US')}</data> <span class="pricing-card__currency">₸</span></p>
                <p class="pricing-card__duration">${plan.duration_days} ${plan.duration_days === 1 ? 'day' : 'days'} of access</p>
                <a href="#contacts" class="pricing-card__action" data-plan="${escapeHtml(plan.name)}">Enquire about this plan</a>
            </article>
        </li>`).join('') : '<li class="small-note">Membership plans will be announced soon. Contact the club for details.</li>';
    renderCoaches(content.trainers || []);
    document.getElementById('faq-list').innerHTML = content.faqs.length ? content.faqs.map((faq) => `<details><summary>${escapeHtml(faq.question)}</summary><p>${escapeHtml(faq.answer)}</p></details>`).join('') : '<p class="small-note">Have a question? Contact our team below.</p>';
    if (content.news.length) {
        document.getElementById('news-grid').innerHTML = content.news.map((item) => `<article class="news-card"><time class="news-date" datetime="${escapeHtml(item.published_on)}">${formatDate(item.published_on)}</time><p class="eyebrow">${escapeHtml(item.category)}</p><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.body)}</p></article>`).join('');
    }
    if (content.reviews.length) {
        document.getElementById('reviews-grid').innerHTML = content.reviews.map((review) => `<figure class="review-card"><p class="review-stars" role="img" aria-label="${review.rating} out of 5 stars">${'★'.repeat(review.rating)}${'☆'.repeat(5 - review.rating)}</p><blockquote>${escapeHtml(review.comment)}</blockquote><figcaption><cite>${escapeHtml(review.name)}</cite><time datetime="${escapeHtml(review.created_at.slice(0, 10))}">${formatDate(review.created_at)}</time></figcaption></figure>`).join('');
    }
}

function formatDate(value) {
    const date = new Date(`${value.slice(0, 10)}T12:00:00`);
    return escapeHtml(date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }));
}

// Existing pricing links also work while the API is loading.
document.querySelectorAll('.pricing-card__action').forEach((link) => {
    link.href = '#contacts';
    link.dataset.plan = link.closest('.pricing-card').querySelector('h3').textContent;
});
document.addEventListener('click', (event) => {
    const link = event.target.closest('[data-plan]');
    if (link) {
        document.querySelector('#contact-form textarea').value = `I'd like to enquire about the ${link.dataset.plan} membership.`;
    }
});

async function submitForm(event, action, statusId) {
    event.preventDefault();
    const form = event.currentTarget;
    const status = document.getElementById(statusId);
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    status.classList.remove('form-status--error');
    status.textContent = 'Sending…';
    try {
        if (!csrfToken) {
            throw new Error('Online forms are unavailable. Please try again once the club service is running.');
        }
        const result = await request(action, Object.fromEntries(new FormData(form)));
        status.textContent = result.message;
        form.reset();
    } catch (error) {
        status.textContent = error.message;
        status.classList.add('form-status--error');
    } finally {
        button.disabled = false;
    }
}
document.getElementById('contact-form').addEventListener('submit', (event) => submitForm(event, 'contact', 'contact-status'));
document.getElementById('review-form').addEventListener('submit', (event) => submitForm(event, 'review', 'review-status'));

async function loadClub() {
    try {
        const session = await request('session');
        csrfToken = session.csrf;
        sessionUser = session.user;
        window.resolveClubSession();
        if (session.user) {
            document.getElementById('home-member-name').textContent = `Welcome, ${session.user.name}!`;
            document.getElementById('home-logout-csrf').value = session.csrf;
            document.getElementById('home-member').hidden = false;
            try {
                const notice = sessionStorage.getItem('formAuthNotice');
                if (notice) document.getElementById('home-auth-notice').textContent = notice;
                sessionStorage.removeItem('formAuthNotice');
            } catch { /* The member controls do not depend on browser storage. */ }
            document.querySelectorAll('[data-account-link]').forEach(accountLink => {
            const areas = { admin: ['Administration ↗', 'admin/index.php'], trainer: ['Trainer area ↗', 'trainer/index.php'] };
            [accountLink.textContent, accountLink.href] = areas[session.user.role] || ['My account ↗', 'account/index.php'];
            });
        }
        if (session.user?.role === 'user') {
            document.getElementById('review-fields').disabled = false;
            document.getElementById('review-access').textContent = `Signed in as ${session.user.name}. Reviews are checked by the team before publication.`;
        }
        displayContent(await request('content'));
        // Layout may shift when content arrives; restore the requested home anchor.
        if (homeAnchors.includes(window.location.hash.slice(1))) {
            routePage();
        }
    } catch (error) {
        window.resolveClubSession();
        document.getElementById('contact-status').textContent = 'Live club updates are temporarily unavailable. Online enquiries require the PHP service.';
        document.getElementById('contact-status').classList.add('form-status--error');
    }
}
loadClub();



// ========================================
// COACHES PAGE (cards come from the trainers table via api.php?action=content)
// ========================================

// Filter buttons use broad groups; a trainer's group is derived from their specialization.
function coachCategory(specialization) {
    const text = specialization.toLowerCase();
    if (/yoga|pilates|stretch/.test(text)) return 'yoga';
    if (/swim/.test(text)) return 'swimming';
    if (/functional/.test(text)) return 'functional';
    if (/strength|boxing|conditioning/.test(text)) return 'strength';
    return 'other';
}
function coachInitials(name) {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join('');
}
function renderCoaches(trainers) {
    const grid = document.querySelector('.coaches-grid');
    if (!grid || !trainers.length) return; // keep the static fallback cards
    const total = String(trainers.length).padStart(2, '0');
    grid.innerHTML = trainers.map((coach, index) => {
        const photo = coach.photo
            ? `<img src="${escapeHtml(coach.photo)}" alt="${escapeHtml(coach.name)}" loading="lazy">`
            : `<span class="coach-initials" aria-hidden="true">${escapeHtml(coachInitials(coach.name))}</span>`;
        const years = Number(coach.experience);
        return `<article class="coach-card" data-category="${coachCategory(coach.specialization)}">
            <div class="coach-image">${photo}<span class="coach-number">${String(index + 1).padStart(2, '0')} / ${total}</span></div>
            <div class="coach-info">
                <p class="coach-specialization">${escapeHtml(coach.specialization.toUpperCase())}</p>
                <h3>${escapeHtml(coach.name)}</h3>
                <p class="coach-experience">${years} ${years === 1 ? 'year' : 'years'} of experience</p>
                ${coach.bio ? `<p class="coach-bio">${escapeHtml(coach.bio)}</p>` : ''}
                <p class="coach-classes">${coach.classes ? `Classes: ${escapeHtml(coach.classes)} · ${coach.weekly_sessions} per week` : 'Personal training by request'}</p>
                <button type="button" class="coach-book-btn" data-coach="${escapeHtml(coach.name)}">Book a Session <span>↗</span></button>
            </div>
        </article>`;
    }).join('');
    document.querySelector('.coaches-count span').textContent = total;
    applyCoachFilter(document.querySelector('.coach-filter.active')?.dataset.filter || 'all');
}
function applyCoachFilter(selected) {
    let visible = 0;
    document.querySelectorAll('.coach-card').forEach((card) => {
        card.hidden = selected !== 'all' && card.dataset.category !== selected;
        if (!card.hidden) visible++;
    });
    document.getElementById('coaches-empty').hidden = visible > 0;
}
document.querySelectorAll('.coach-filter').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.classList.contains('active')));
    button.addEventListener('click', () => {
        document.querySelectorAll('.coach-filter').forEach((other) => {
            other.classList.toggle('active', other === button);
            other.setAttribute('aria-pressed', String(other === button));
        });
        applyCoachFilter(button.dataset.filter);
    });
});
// "Book a Session" asks the club for a personal session with this coach (event delegation:
// works for the static fallback cards and for cards rendered from the database).
document.querySelector('.coaches-grid')?.addEventListener('click', (event) => {
    const button = event.target.closest('.coach-book-btn');
    if (!button) return;
    const message = document.querySelector("#contact-form textarea[name='message']");
    if (message) {
        message.value = `Hello! I would like to book a personal training session with ${button.dataset.coach}. Please contact me with available dates and times.`;
    }
    window.location.hash = 'contacts';
});


// ========================================
// GROUP EXERCISES FUNCTIONALITY
// ========================================


// FILTER ELEMENTS

const groupFilterButtons =
    document.querySelectorAll(".group-filter");

const groupCards =
    document.querySelectorAll(".group-card");

const groupCount =
    document.getElementById("group-count");


// ========================================
// FILTER CLASSES BY DIFFICULTY
// ========================================

groupFilterButtons.forEach(button => {

    button.addEventListener("click", () => {

        // Selected difficulty
        const selectedLevel = button.dataset.level;


        // Remove active state
        groupFilterButtons.forEach(btn => {
            btn.classList.remove("active");
            btn.setAttribute("aria-pressed", "false");
        });


        // Activate selected filter
        button.classList.add("active");
        button.setAttribute("aria-pressed", "true");


        // Count visible classes
        let visibleClasses = 0;


        // Filter cards
        groupCards.forEach(card => {

            const cardLevel = card.dataset.level;

            const shouldShow =
                selectedLevel === "all" ||
                selectedLevel === cardLevel;


            // Show or hide card
            card.hidden = !shouldShow;


            if (shouldShow) {
                visibleClasses++;
            }

        });


        // Update counter
        groupCount.textContent = visibleClasses;

    });

});


// Set initial filter accessibility state

groupFilterButtons.forEach(button => {
    button.setAttribute(
        "aria-pressed",
        String(button.classList.contains("active"))
    );
});


// ========================================
// VIEW SCHEDULE BUTTON
// ========================================

// Remember the selected class.
// The Schedule page will use this in the next stage.

const groupScheduleButtons =
    document.querySelectorAll(".group-schedule-btn");

groupScheduleButtons.forEach(button => {

    button.addEventListener("click", () => {

        const selectedClass = button.dataset.class;

        // Save class selection in this browser tab
        sessionStorage.setItem(
            "selectedFitnessClass",
            selectedClass
        );

    });

});


// ========================================
// CLASS SCHEDULE & ONLINE BOOKING (PostgreSQL-backed)
// ========================================
const scheduleDays = [...document.querySelectorAll('.schedule-day')];
const scheduleFilter = document.getElementById('schedule-class-filter');
const scheduleList = document.getElementById('schedule-list');
const scheduleEmpty = document.getElementById('schedule-empty');
const dateInput = document.getElementById('booking-date');
const bookingForm = document.getElementById('booking-form');
const weekdayNames = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
let selectedDay = 'monday';
let selectedClass = 'all';
let displayedSessions = [];
let bookingSelection = null;

function localISO(date) {
    return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
}
function nextDateForDay(day) {
    const numbers = {sunday:0,monday:1,tuesday:2,wednesday:3,thursday:4,friday:5,saturday:6};
    const date = new Date();
    date.setHours(0,0,0,0);
    date.setDate(date.getDate()+(numbers[day]-date.getDay()+7)%7);
    return localISO(date);
}
async function fetchPublicSchedule(date) {
    const response=await fetch(`api.php?action=public-schedule&date=${encodeURIComponent(date)}`,{credentials:'same-origin'});
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'Unable to load schedule.');
    return result;
}
function endAt(start,minutes) {
    const [h,m]=start.split(':').map(Number);
    const total=h*60+m+Number(minutes);
    return `${String(Math.floor(total/60)%24).padStart(2,'0')}:${String(total%60).padStart(2,'0')}`;
}
async function loadSchedule() {
    const date = nextDateForDay(selectedDay);
    document.getElementById('schedule-selected-day').textContent = `${selectedDay[0].toUpperCase()+selectedDay.slice(1)} · ${date}`;
    scheduleList.textContent = 'Loading available sessions...';
    try {
        const [result, mine] = await Promise.all([fetchPublicSchedule(date), memberDay(date)]);
        displayedSessions = result.sessions;
        const rows=displayedSessions.filter(row=>selectedClass==='all'||row.class_name.toLowerCase().replaceAll(' ','-')===selectedClass || (selectedClass==='functional' && row.class_name.toLowerCase()==='functional training'));
        document.getElementById('schedule-results-count').textContent = rows.length;
        scheduleList.innerHTML='';
        scheduleEmpty.hidden=rows.length>0;
        rows.forEach(item=>{
            const row=document.createElement('div');row.className='schedule-row';
            const available=Number(item.available);
            const percent=100*available/Number(item.capacity);
            const past=new Date(`${date}T${item.start_time}:00`)<=new Date();
            // For a signed-in member: classes they already booked or that clash with their bookings.
            const own=mine?.get(Number(item.id));
            const booked=Boolean(own?.booking_id);
            const clash=!booked&&Boolean(own?.conflict);
            const label=past?'Finished':booked?'Booked ✓':clash?'Time conflict':available===0?'Class Full':'Book Now';
            row.innerHTML=`<div class="schedule-time"><strong>${escapeHtml(item.start_time)}</strong><span>Until ${endAt(item.start_time,item.duration)}</span></div>
              <div class="schedule-class-info"><h4>${escapeHtml(item.class_name)}</h4><span class="schedule-category">${escapeHtml(item.room)}</span></div>
              <div class="schedule-coach">${escapeHtml(item.coach)}</div>
              <div class="schedule-availability"><span class="schedule-spots">${available} / ${item.capacity} spots</span><div class="schedule-spots-bar"><div class="schedule-spots-fill" style="width:${percent}%"></div></div></div>
              <button type="button" class="schedule-book-btn${booked?' schedule-book-btn--booked':''}" data-id="${item.id}" ${available===0||past||booked||clash?'disabled':''} ${clash?`title="Overlaps with ${escapeHtml(own.conflict)}"`:''}>${label} <span>↗</span></button>`;
            scheduleList.append(row);
        });
    } catch(err) { scheduleList.textContent=err.message; scheduleEmpty.hidden=true; }
}
function applyClassFromGroup() {
    const stored=sessionStorage.getItem('selectedFitnessClass');
    if(stored && [...scheduleFilter.options].some(o=>o.value===stored)) {
        selectedClass=stored;scheduleFilter.value=stored;
    }
    sessionStorage.removeItem('selectedFitnessClass');
    loadSchedule();
}
scheduleDays.forEach(day=>{
    day.setAttribute('aria-pressed',String(day.classList.contains('active')));
    day.addEventListener('click',()=>{
        selectedDay=day.dataset.day;
        scheduleDays.forEach(b=>{b.classList.toggle('active',b===day);b.setAttribute('aria-pressed',String(b===day));});
        loadSchedule();
    });
});
scheduleFilter.addEventListener('change',()=>{selectedClass=scheduleFilter.value;loadSchedule();});
document.getElementById('schedule-reset').addEventListener('click',()=>{selectedClass='all';scheduleFilter.value='all';loadSchedule();});
window.addEventListener('hashchange',()=>{
    if(location.hash==='#working-hours') applyClassFromGroup();
    if(location.hash==='#online-booking') loadBookingSelection();
});
scheduleList.addEventListener('click',event=>{
    const btn=event.target.closest('.schedule-book-btn');
    if(!btn||btn.disabled)return;
    const row=displayedSessions.find(s=>Number(s.id)===Number(btn.dataset.id));
    if(!row)return;
    bookingSelection={...row,date:nextDateForDay(selectedDay)};
    sessionStorage.setItem('bookingSelection',JSON.stringify(bookingSelection));
    location.hash='#online-booking';
    loadBookingSelection();
});
// Booking needs a member account. Visitors keep their selection and are sent to sign in;
// after sign-in auth.js brings them back here to confirm.
let sessionUser = null;
const sessionReady = new Promise((resolve) => { window.resolveClubSession = resolve; });
// The signed-in member's view of one day: schedule id -> {booking_id, conflict}. Null for visitors.
async function memberDay(date) {
    await sessionReady;
    if(!sessionUser||sessionUser.role!=='user'||!date||date>memberDateLimit())return null;
    try {
        const response=await fetch(`api.php?action=member-schedule&date=${encodeURIComponent(date)}`,{credentials:'same-origin'});
        if(!response.ok)return null;
        const result=await response.json();
        return new Map(result.classes.map(row=>[Number(row.id),row]));
    } catch { return null; }
}
function memberDateLimit() {
    const max = new Date(); max.setDate(max.getDate() + 28); return localISO(max);
}
async function loadBookingSelection() {
    const message=document.getElementById('booking-status');
    message.textContent='';
    message.classList.remove('form-status--error');
    try {bookingSelection=JSON.parse(sessionStorage.getItem('bookingSelection')||'null');}
    catch {bookingSelection=null;}
    const valid=bookingSelection&&bookingSelection.id&&bookingSelection.date;
    await sessionReady;
    const member=sessionUser&&sessionUser.role==='user';
    document.getElementById('booking-auth').hidden=Boolean(sessionUser)||!valid;
    document.getElementById('booking-submit').hidden=!member;
    const note=document.getElementById('booking-member');
    note.hidden=!sessionUser;
    note.textContent=member?`Booking as ${sessionUser.name}. Manage it later in My account.`:sessionUser?'Booking is available for member accounts. Staff and trainers use their own area.':'';
    document.getElementById('booking-submit').disabled=!valid||!member;
    if(!valid){message.textContent='Choose a class in Schedule first.';return;}
    document.getElementById('booking-class').textContent=bookingSelection.class_name;
    document.getElementById('booking-coach').textContent=bookingSelection.coach;
    document.getElementById('booking-time').textContent=bookingSelection.start_time;
    dateInput.value=bookingSelection.date;
    dateInput.min=localISO(new Date());
    dateInput.max=memberDateLimit();
    await checkBookingDate();
}
async function checkBookingDate() {
    if(!bookingSelection)return;
    const date=dateInput.value;
    document.getElementById('booking-date-label').textContent=date||'—';
    const status=document.getElementById('booking-status');
    status.classList.remove('form-status--error');
    const btn=document.getElementById('booking-submit');btn.disabled=true;
    if(!date)return;
    if(!dateInput.checkValidity()){status.textContent='Members can book up to 28 days ahead.';status.classList.add('form-status--error');return;}
    const chosen=new Date(date+'T12:00:00');
    const original=new Date(bookingSelection.date+'T12:00:00');
    if(chosen.getDay()!==original.getDay()) {status.textContent='Choose the same weekday as your selected session.';return;}
    try {
        const result=await fetchPublicSchedule(date);
        const live=result.sessions.find(row=>Number(row.id)===Number(bookingSelection.id));
        if(!live){status.textContent='Session no longer available.';return;}
        bookingSelection={...live,date};
        sessionStorage.setItem('bookingSelection',JSON.stringify(bookingSelection));
        document.getElementById('booking-spots').textContent=`${live.available} / ${live.capacity}`;
        const past=new Date(`${date}T${live.start_time}:00`)<=new Date();
        const own=(await memberDay(date))?.get(Number(live.id));
        if(own?.booking_id&&!past){
            status.innerHTML='You have already booked this class on this date. <a href="account/index.php#bookings">See My bookings ↗</a>';
            return;
        }
        if(own?.conflict&&!past){
            status.textContent=`This class overlaps your booking: ${own.conflict}.`;
            status.classList.add('form-status--error');
            return;
        }
        status.textContent=past?'This class has already started.':live.available<1?'This class is full.':'';
        btn.disabled=past||live.available<1||!(sessionUser&&sessionUser.role==='user');
    } catch(error){status.textContent=error.message;}
}
dateInput.addEventListener('change',checkBookingDate);
bookingForm.addEventListener('submit',async event=>{
    event.preventDefault();
    const btn=document.getElementById('booking-submit');const status=document.getElementById('booking-status');
    if(!bookingSelection||btn.disabled||btn.hidden)return;
    btn.disabled=true;status.classList.remove('form-status--error');status.textContent='Confirming your reservation...';
    try {
        const result=await request('member-book',{schedule_id:Number(bookingSelection.id),date:dateInput.value});
        status.innerHTML=`✓ ${escapeHtml(result.message)} <a href="account/index.php#bookings">See My bookings ↗</a>`;
        // Refresh the free places shown in the summary after the booking.
        try {
            const live=(await fetchPublicSchedule(dateInput.value)).sessions.find(row=>Number(row.id)===Number(bookingSelection.id));
            if(live)document.getElementById('booking-spots').textContent=`${live.available} / ${live.capacity}`;
        } catch { /* the booking itself succeeded */ }
        sessionStorage.removeItem('bookingSelection');bookingSelection=null;
        await loadSchedule();
    } catch(error){status.textContent=error.message;status.classList.add('form-status--error');btn.disabled=false;}
});
if(location.hash==='#working-hours')applyClassFromGroup();else loadSchedule();
if(location.hash==='#online-booking')loadBookingSelection();

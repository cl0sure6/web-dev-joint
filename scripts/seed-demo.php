<?php
declare(strict_types=1);
/*
 * Fills a freshly initialised database with realistic demo data for the end-term
 * presentation: members, an administrator, memberships with payments, past and
 * upcoming bookings, attendance, reviews, news and enquiries.
 *
 *   php scripts/seed-demo.php
 *
 * Runs once (a settings marker prevents duplicates). Test accounts are listed in README.md.
 * Demo bookings never overlap in time for the same person and never exceed capacity.
 */
if (PHP_SAPI !== 'cli') { http_response_code(404); exit; }
require dirname(__DIR__) . '/backend/bootstrap.php';

/**
 * The default timetable has two-hour gaps, so nothing overlaps. Boxing at 12:30 (Mon–Sat,
 * own trainer and room) overlaps sessions at 12:00/13:00 and lets the presentation show
 * the "one class at a time" rule. Safe to call twice.
 */
function add_overlapping_demo_class(PDO $db): void
{
    if ($db->query("SELECT 1 FROM classes WHERE name = 'Boxing'")->fetchColumn()) return;
    $trainer = $db->prepare('INSERT INTO trainers(name,specialization,experience,education) VALUES(?,?,?,?) RETURNING id');
    $trainer->execute(['Aliya Nurmagambetova', 'Boxing', 5, 'Master of Sport in boxing']);
    $class = $db->prepare('INSERT INTO classes(name,description,trainer_id,capacity,duration) VALUES(?,?,?,?,?) RETURNING id');
    $class->execute(['Boxing', 'Technique, pads and conditioning. Gloves provided.', (int)$trainer->fetchColumn(), 12, 60]);
    $classId = (int)$class->fetchColumn();
    $slot = $db->prepare("INSERT INTO schedule(class_id,weekday,start_time,room) VALUES(?,?,'12:30','Studio 7')");
    foreach (range(1, 6) as $weekday) $slot->execute([$classId, $weekday]);
}

const DEMO_MEMBER_PASSWORD = 'DemoMember2026!';
const DEMO_ADMIN_PASSWORD = 'DemoAdmin2026!';
const DEMO_TRAINER_PASSWORD = 'DemoTrainer2026!';

/**
 * Trainer sign-ins and attendance for past sessions. Runs on every call and only fills
 * what is missing, so an existing demo database gets the trainer cabinet data too.
 */
function seed_demo_trainers_and_attendance(PDO $db): string
{
    $db->beginTransaction();
    $db->query('SELECT pg_advisory_xact_lock(732104, 4)');
    add_overlapping_demo_class($db);
    $logins = [
        'Sophia Williams' => 'trainer@form.test',
        'Olivia Brown' => 'olivia.brown@form.test',
        'Emma Thompson' => 'emma.thompson@form.test',
        'Alex Morgan' => 'alex.morgan@form.test',
        'Aliya Nurmagambetova' => 'aliya.nurmagambetova@form.test',
    ];
    $find = $db->prepare('SELECT id FROM trainers WHERE name = ? AND user_id IS NULL ORDER BY id LIMIT 1');
    $insert = $db->prepare("INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,'trainer') ON CONFLICT(email) DO NOTHING RETURNING id");
    $link = $db->prepare('UPDATE trainers SET user_id = ? WHERE id = ?');
    $hash = password_hash(DEMO_TRAINER_PASSWORD, PASSWORD_DEFAULT);
    $created = 0;
    foreach ($logins as $name => $email) {
        $find->execute([$name]);
        $trainerId = $find->fetchColumn();
        if (!$trainerId) continue;
        $insert->execute([$name, $email, $hash]);
        $userId = $insert->fetchColumn();
        if (!$userId) continue;
        $link->execute([(int)$userId, (int)$trainerId]);
        $created++;
    }
    // Coach cards on the public site come from the database: give demo trainers a photo and a bio.
    $cards = [
        'Sophia Williams' => ['assets/coach2.jpg', 'Creating balance between body and mind through mindful movement, flexibility and breathing.'],
        'Olivia Brown' => ['assets/coach6.jpg', 'Helping members improve posture, flexibility and overall physical well-being.'],
        'Emma Thompson' => ['assets/coach5.jpg', 'Teaching swimming technique and helping members feel confident and safe in the water.'],
        'Alex Morgan' => ['assets/coach3.jpg', 'Specializing in functional movement, athletic performance and full-body conditioning.'],
        'Ruslan Abdrakhmanov' => ['assets/coach1.jpg', 'Helping members build strength, improve endurance and reach their goals safely.'],
        'Aliya Nurmagambetova' => ['', 'Boxing technique, pad work and conditioning for every level, from first gloves to sparring.'],
    ];
    $card = $db->prepare("UPDATE trainers SET photo = ?, bio = ? WHERE name = ? AND photo = '' AND bio = ''");
    foreach ($cards as $name => [$photo, $bio]) $card->execute([$photo, $bio, $name]);

    $marked = 0;
    if (!$db->query("SELECT 1 FROM settings WHERE key = 'demo_attendance_seeded'")->fetchColumn()) {
        // About 85% present, 10% absent, 5% left unmarked, for sessions that already started.
        $db->query('SELECT setseed(0.2026)');
        foreach (['bookings'] as $table) {
            $query = $db->prepare("UPDATE $table x SET attendance = r.mark
                FROM (SELECT b.id, CASE WHEN v < 0.85 THEN 'present' WHEN v < 0.95 THEN 'absent' END AS mark
                      FROM (SELECT id, random() AS v FROM $table ORDER BY id) b) r,
                     schedule s
                WHERE r.id = x.id AND s.id = x.schedule_id AND x.status = 'confirmed' AND x.attendance IS NULL
                  AND x.date + s.start_time::time <= CAST(? AS timestamp)");
            $query->execute([date('Y-m-d H:i')]);
            $marked += $query->rowCount();
        }
        $db->exec("INSERT INTO settings(key,value) VALUES('demo_attendance_seeded','1')");
    }
    $db->commit();
    return "Trainer sign-ins created: $created. Past bookings with attendance: $marked.";
}

try {
    $db = database();
    $db->beginTransaction();
    $db->query('SELECT pg_advisory_xact_lock(732104, 0)');
    $db->exec(file_get_contents(dirname(__DIR__) . '/backend/schema.sql'));
    $db->commit();
    seed_content($db);
    seed_demo_schedule($db);

    $db->beginTransaction();
    $db->query('SELECT pg_advisory_xact_lock(732104, 3)');
    if ($db->query("SELECT 1 FROM settings WHERE key = 'demo_data_seeded'")->fetchColumn()) {
        $db->rollBack();
        echo "Demo members and bookings already exist. " . seed_demo_trainers_and_attendance($db) . "\n";
        exit(0);
    }
    mt_srand(2026);
    $today = new DateTimeImmutable('today');

    // --- Accounts -------------------------------------------------------------
    $insertUser = $db->prepare("INSERT INTO users(name,email,password_hash,role,created_at) VALUES(?,?,?,?,?)
        ON CONFLICT(email) DO NOTHING RETURNING id");
    $insertUser->execute(['Demo Administrator', 'admin@form.test', password_hash(DEMO_ADMIN_PASSWORD, PASSWORD_DEFAULT), 'admin', $today->modify('-150 days')->format('Y-m-d 09:00')]);
    $memberHash = password_hash(DEMO_MEMBER_PASSWORD, PASSWORD_DEFAULT);
    $people = ['Aruzhan Bekova', 'Daniyar Seitkali', 'Madina Omarova', 'Timur Akhmetov', 'Alina Kim', 'Yerlan Nurlanov',
        'Sofia Ivanova', 'Arman Zhakupov', 'Dana Sultanova', 'Ilya Petrov', 'Kamila Abenova', 'Nurlan Tokayev',
        'Aigerim Sadykova', 'Maxim Lee'];
    $members = [];
    foreach ($people as $index => $name) {
        $email = $index === 0 ? 'member@form.test' : strtolower(str_replace(' ', '.', $name)) . '@form.test';
        $insertUser->execute([$name, $email, $memberHash, 'user', $today->modify('-' . (140 - $index * 7) . ' days')->format('Y-m-d 10:00')]);
        $id = $insertUser->fetchColumn();
        if ($id) $members[] = ['id' => (int)$id, 'name' => $name, 'email' => $email];
    }

    // A trainer without classes shows how LEFT JOIN reports keep empty rows.
    $db->prepare("INSERT INTO trainers(name,specialization,experience,education) VALUES(?,?,?,?)")
        ->execute(['Ruslan Abdrakhmanov', 'Strength & Conditioning', 9, 'Kazakh Academy of Sport and Tourism']);

    add_overlapping_demo_class($db);

    // --- Memberships and payments (one payment per assigned plan) ---------------
    $plans = $db->query('SELECT id, slug, price, duration_days FROM memberships')->fetchAll(PDO::FETCH_UNIQUE);
    $planBySlug = [];
    foreach ($plans as $id => $plan) $planBySlug[$plan['slug']] = ['id' => $id] + $plan;
    $assign = $db->prepare('INSERT INTO user_memberships(user_id,membership_id,starts_on,ends_on) VALUES(?,?,?,?) RETURNING id');
    $pay = $db->prepare('INSERT INTO payments(user_membership_id,amount,method,paid_at) VALUES(?,?,?,?)');
    $methods = ['card', 'card', 'cash', 'transfer'];
    $assignments = [
        // [member index, plan slug, start offset in days] — two plans end within 14 days.
        [0, 'month', -20], [1, '3months', -45], [2, 'year', -100], [3, 'student', -25], [4, 'month', -70],
        [4, 'month', -40], [5, '6months', -120], [6, 'family', -10], [7, 'month', -28], [8, '3months', -80],
        [9, 'single', -3], [10, 'year', -130], [11, 'student', -60],
    ];
    foreach ($assignments as [$memberIndex, $slug, $offset]) {
        if (!isset($members[$memberIndex], $planBySlug[$slug])) continue;
        $plan = $planBySlug[$slug];
        $start = $today->modify("$offset days");
        $end = $start->modify('+' . ((int)$plan['duration_days'] - 1) . ' days');
        $assign->execute([$members[$memberIndex]['id'], $plan['id'], $start->format('Y-m-d'), $end->format('Y-m-d')]);
        $pay->execute([(int)$assign->fetchColumn(), (int)$plan['price'], $methods[mt_rand(0, 3)], $start->format('Y-m-d') . ' 1' . mt_rand(0, 8) . ':' . sprintf('%02d', mt_rand(0, 59))]);
    }

    // --- Bookings: 60 days back, 10 days ahead -----------------------------------
    $slots = $db->query('SELECT s.id, s.weekday, s.start_time, c.duration, c.capacity FROM schedule s JOIN classes c ON c.id = s.class_id ORDER BY s.weekday, s.start_time')->fetchAll();
    $insertBooking = $db->prepare("INSERT INTO bookings(user_id,schedule_id,date,status,created_at) VALUES(?,?,?,?,?)");
    $bookingCount = 0;
    for ($offset = -60; $offset <= 10; $offset++) {
        $date = $today->modify("$offset days");
        $busy = []; // person key => list of [start, end] minutes already booked that day
        foreach ($slots as $slot) {
            if ((int)$slot['weekday'] !== (int)$date->format('N')) continue;
            [$h, $m] = array_map('intval', explode(':', $slot['start_time']));
            $start = $h * 60 + $m;
            $end = $start + (int)$slot['duration'];
            $wanted = mt_rand(0, (int)floor((int)$slot['capacity'] * ($offset > 0 ? 0.5 : 0.8)));
            $taken = 0;
            // The last two members never book, so the "Inactive members" report has rows.
            $order = array_slice($members, 0, -2);
            shuffle($order);
            foreach ($order as $member) {
                if ($taken >= $wanted) break;
                $key = 'u' . $member['id'];
                foreach ($busy[$key] ?? [] as [$s, $e]) if ($s < $end && $e > $start) continue 2;
                $cancelled = mt_rand(1, 10) === 1;
                $insertBooking->execute([$member['id'], $slot['id'], $date->format('Y-m-d'), $cancelled ? 'cancelled' : 'confirmed', $date->modify('-' . mt_rand(1, 6) . ' days')->format('Y-m-d 12:00')]);
                if (!$cancelled) { $busy[$key][] = [$start, $end]; $taken++; }
                $bookingCount++;
            }
        }
    }

    // --- Reviews, news and enquiries ---------------------------------------------
    $reviews = [
        [5, 'The morning yoga with Sophia is the best start to my day. Calm studio and great music.'],
        [4, 'Pool is clean and the swimming coach is patient. Changing rooms get busy after 18:00.'],
        [5, 'Booked my first functional class online in a minute. Alex explains every exercise.'],
        [3, 'Good equipment, but I wish there were more evening Pilates sessions.'],
        [5, 'Friendly reception team and the student plan is really affordable.'],
        [4, 'Stretching after work helped my back a lot. Recommend!'],
        [2, 'Aerobics was overcrowded once. Glad there is now a booking limit.'],
        [5, 'Clean, bright and never feels like a typical gym. Love it.'],
        [4, 'Easy to cancel a booking from the account page. Very convenient.'],
    ];
    $insertReview = $db->prepare('INSERT INTO reviews(user_id,rating,comment,published,created_at) VALUES(?,?,?,?,?)');
    foreach ($reviews as $index => [$rating, $comment]) {
        $insertReview->execute([$members[$index % count($members)]['id'], $rating, $comment, $index === 8 ? 0 : 1, $today->modify('-' . (85 - $index * 9) . ' days')->format('Y-m-d 20:00')]);
    }
    $insertNews = $db->prepare('INSERT INTO news(title,category,body,published_on) VALUES(?,?,?,?)');
    foreach ([
        ['New evening Pilates group', 'Classes', 'Due to popular demand we are adding a Pilates session on Thursdays at 19:00.', -30],
        ['Pool maintenance day', 'Club news', 'The swimming pool will be closed for cleaning on Sunday morning. All other zones are open.', -12],
        ['Spring fitness challenge', 'Events', 'Join our 30-day challenge: attend 12 classes and get a free personal training session.', -4],
        ['Holiday opening hours', 'Club news', 'The club is open 09:00 – 18:00 on public holidays.', 5],
    ] as [$title, $category, $body, $offset]) {
        $insertNews->execute([$title, $category, $body, $today->modify("$offset days")->format('Y-m-d')]);
    }
    $insertMessage = $db->prepare('INSERT INTO messages(name,email,message,is_read,created_at) VALUES(?,?,?,?,?)');
    foreach ([
        ['Gulnara A.', 'gulnara@example.com', 'Do you offer personal training for beginners?', 1, -9],
        ['Pavel K.', 'pavel@example.com', 'Can I freeze my annual membership for two weeks in summer?', 0, -2],
        ['Saule T.', 'saule@example.com', 'Is there parking near the club?', 0, -1],
    ] as [$name, $email, $message, $read, $offset]) {
        $insertMessage->execute([$name, $email, $message, $read, $today->modify("$offset days")->format('Y-m-d 15:30')]);
    }

    $db->exec("INSERT INTO settings(key,value) VALUES('demo_data_seeded','1')");
    $db->commit();
    printf("Demo data created: %d members, %d bookings. %s\nAdmin: admin@form.test, member: member@form.test, trainer: trainer@form.test (passwords in README).\n",
        count($members), $bookingCount, seed_demo_trainers_and_attendance($db));
} catch (Throwable $error) {
    if (isset($db) && $db->inTransaction()) $db->rollBack();
    fwrite(STDERR, 'Demo data could not be created: ' . $error->getMessage() . "\n");
    exit(1);
}

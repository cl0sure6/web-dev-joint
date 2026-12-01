<?php
declare(strict_types=1);
/*
 * Trainer cabinet API (included by api.php). A trainer is a users row with role 'trainer'
 * linked from trainers.user_id by an administrator. Every query below is limited to the
 * signed-in trainer's own classes, so a trainer can never read or change other sessions.
 */

const TRAINER_PAST_DAYS = 28;   // how far back sessions can be viewed and attendance marked
const TRAINER_FUTURE_DAYS = 28;

/** Returns the signed-in trainer (users + trainers columns) or stops with 401/403. */
function trainer_required(): array
{
    $user = current_user();
    if (!$user) respond(['error' => 'Please sign in to continue.'], 401);
    if ($user['role'] !== 'trainer') respond(['error' => 'This area is for club trainers.'], 403);
    $query = database()->prepare('SELECT id AS trainer_id, name, specialization, experience, education, bio FROM trainers WHERE user_id = ?');
    $query->execute([$user['id']]);
    $trainer = $query->fetch();
    if (!$trainer) respond(['error' => 'Your account is not linked to a trainer profile. Please contact the administrator.'], 403);
    return $trainer + ['user_id' => (int) $user['id'], 'email' => $user['email']];
}

/** Validates a date inside the window trainers may work with. */
function trainer_date(array $input, string $key): string
{
    $value = date_field($input, $key);
    $date = new DateTimeImmutable($value);
    $today = new DateTimeImmutable('today');
    if ($date < $today->modify('-' . TRAINER_PAST_DAYS . ' days') || $date > $today->modify('+' . TRAINER_FUTURE_DAYS . ' days')) {
        respond(['error' => 'Choose a date within ' . TRAINER_PAST_DAYS . ' days of today.'], 422);
    }
    return $value;
}

/** Loads one of the trainer's sessions on a date, or null if it is not theirs / not on that day. */
function trainer_session(PDO $db, int $trainerId, int $scheduleId, string $date): ?array
{
    $query = $db->prepare("SELECT s.id, s.start_time, s.room, c.name AS class_name, c.capacity, c.duration
        FROM schedule s JOIN classes c ON c.id = s.class_id
        WHERE s.id = ? AND c.trainer_id = ? AND s.weekday = EXTRACT(ISODOW FROM CAST(? AS date))");
    $query->execute([$scheduleId, $trainerId, $date]);
    return $query->fetch() ?: null;
}

if ($method === 'GET' && $action === 'trainer-week') {
    $trainer = trainer_required();
    $start = trainer_date($_GET, 'start');
    // Every session of this trainer for 7 days, with live occupancy and attendance progress.
    $query = $connection->prepare("WITH days AS (
            SELECT d::date AS date FROM generate_series(CAST(? AS date), CAST(? AS date) + 6, interval '1 day') d
        ), sessions AS (
            SELECT d.date, s.id AS schedule_id, s.start_time, s.room, c.name AS class_name, c.capacity, c.duration
            FROM days d
            JOIN schedule s ON s.weekday = EXTRACT(ISODOW FROM d.date)
            JOIN classes c ON c.id = s.class_id
            WHERE c.trainer_id = ?
        ), people AS (
            SELECT schedule_id, date, attendance FROM bookings WHERE status = 'confirmed'
        )
        SELECT se.date, se.schedule_id, se.start_time, se.room, se.class_name, se.capacity, se.duration,
               COUNT(p.schedule_id) AS booked,
               COUNT(p.attendance) FILTER (WHERE p.attendance = 'present') AS present,
               COUNT(p.attendance) FILTER (WHERE p.attendance = 'absent') AS absent
        FROM sessions se
        LEFT JOIN people p ON p.schedule_id = se.schedule_id AND p.date = se.date
        GROUP BY se.date, se.schedule_id, se.start_time, se.room, se.class_name, se.capacity, se.duration
        ORDER BY se.date, se.start_time");
    $query->execute([$start, $start, $trainer['trainer_id']]);
    $sessions = $query->fetchAll();
    $now = date('Y-m-d H:i');
    foreach ($sessions as &$session) {
        $session['started'] = $session['date'] . ' ' . $session['start_time'] <= $now;
    }
    unset($session);
    respond([
        'trainer' => $trainer,
        'start' => $start,
        'today' => date('Y-m-d'),
        'min_date' => date('Y-m-d', strtotime('-' . TRAINER_PAST_DAYS . ' days')),
        'max_date' => date('Y-m-d', strtotime('+' . TRAINER_FUTURE_DAYS . ' days')),
        'sessions' => $sessions,
    ]);
}

if ($method === 'GET' && $action === 'trainer-session') {
    $trainer = trainer_required();
    $date = trainer_date($_GET, 'date');
    $scheduleId = number_field($_GET, 'schedule_id', 1, PHP_INT_MAX);
    $session = trainer_session($connection, (int) $trainer['trainer_id'], $scheduleId, $date);
    if (!$session) respond(['error' => 'This session is not in your schedule.'], 404);
    $query = $connection->prepare("SELECT b.id, u.name, u.email, b.attendance, b.created_at
        FROM bookings b JOIN users u ON u.id = b.user_id
        WHERE b.schedule_id = ? AND b.date = ? AND b.status = 'confirmed'
        ORDER BY u.name");
    $query->execute([$scheduleId, $date]);
    $session['date'] = $date;
    $session['started'] = $date . ' ' . $session['start_time'] <= date('Y-m-d H:i');
    respond(['session' => $session, 'attendees' => $query->fetchAll()]);
}

function trainer_action(string $action, array $input, PDO $db): void
{
    if (!in_array($action, ['trainer-attendance', 'trainer-profile', 'trainer-password'], true)) return;
    $trainer = trainer_required();

    if ($action === 'trainer-attendance') {
        $id = number_field($input, 'id', 1, PHP_INT_MAX);
        $attendance = $input['attendance'] ?? null;
        if (!in_array($attendance, ['present', 'absent', null], true)) respond(['error' => 'Choose present or absent.'], 422);
        // The booking must belong to one of this trainer's classes; otherwise it is "not found".
        $query = $db->prepare("SELECT x.date, s.start_time FROM bookings x
            JOIN schedule s ON s.id = x.schedule_id JOIN classes c ON c.id = s.class_id
            WHERE x.id = ? AND c.trainer_id = ? AND x.status = 'confirmed'");
        $query->execute([$id, $trainer['trainer_id']]);
        $booking = $query->fetch();
        if (!$booking) respond(['error' => 'This booking is not in one of your sessions.'], 404);
        if ($booking['date'] . ' ' . $booking['start_time'] > date('Y-m-d H:i')) {
            respond(['error' => 'Attendance can be marked once the session has started.'], 409);
        }
        if ($booking['date'] < date('Y-m-d', strtotime('-' . TRAINER_PAST_DAYS . ' days'))) {
            respond(['error' => 'Attendance for sessions older than ' . TRAINER_PAST_DAYS . ' days is closed.'], 409);
        }
        $db->prepare('UPDATE bookings SET attendance = ? WHERE id = ?')->execute([$attendance, $id]);
        respond(['message' => $attendance === null ? 'Mark cleared.' : 'Marked as ' . $attendance . '.']);
    }

    if (!throttle('trainer-credentials', 10, 600)) respond(['error' => 'Too many attempts. Please try again in 10 minutes.'], 429);

    if ($action === 'trainer-profile') {
        $specialization = text_field($input, 'specialization', 200);
        $education = text_field($input, 'education', 1000, false);
        $experience = number_field($input, 'experience', 0, 80);
        $bio = text_field($input, 'bio', 600, false);
        $db->prepare('UPDATE trainers SET specialization = ?, education = ?, experience = ?, bio = ? WHERE id = ?')
            ->execute([$specialization, $education, $experience, $bio, $trainer['trainer_id']]);
        respond(['message' => 'Your profile has been updated.']);
    }

    // trainer-password
    $query = $db->prepare('SELECT password_hash FROM users WHERE id = ?');
    $query->execute([$trainer['user_id']]);
    $current = is_string($input['current_password'] ?? null) ? $input['current_password'] : '';
    if (!password_verify($current, (string) $query->fetchColumn())) respond(['error' => 'Your current password is incorrect.'], 422);
    $password = member_password($input, 'new_password');
    if ($password !== ($input['password_confirmation'] ?? null)) respond(['error' => 'The passwords do not match.'], 422);
    $hash = password_hash($password, PASSWORD_DEFAULT);
    $db->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([$hash, $trainer['user_id']]);
    member_signed_in(['id' => $trainer['user_id'], 'password_hash' => $hash]);
    respond(['message' => 'Your password has been updated. Other sessions have been signed out.', 'csrf' => $_SESSION['csrf']]);
}

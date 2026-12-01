<?php
declare(strict_types=1);
// The integration runner creates a fresh schema and never changes the public schema.
$schema = getenv('CLUB_DB_SCHEMA') ?: '';
if (!preg_match('/^form_test_[a-z0-9_]+$/', $schema)) { fwrite(STDERR, "An isolated test schema is required.\n"); exit(1); }
require dirname(__DIR__) . '/backend/bootstrap.php';
$db = database();
$db->exec('CREATE SCHEMA "' . $schema . '"');
$db->exec(file_get_contents(dirname(__DIR__) . '/backend/schema.sql'));
seed_content($db);
seed_demo_schedule($db);
$demoCount = (int) $db->query('SELECT COUNT(*) FROM schedule')->fetchColumn();
if ($demoCount === 0) throw new RuntimeException('Demo schedule was not initialized.');
seed_demo_schedule($db);
if ((int) $db->query('SELECT COUNT(*) FROM schedule')->fetchColumn() !== $demoCount) throw new RuntimeException('Demo schedule was initialized twice.');
$db->prepare("INSERT INTO users(name,email,password_hash,role) VALUES('Test administrator','admin@test.example',?,'admin')")->execute([password_hash('TestAdminPass123!', PASSWORD_DEFAULT)]);
$trainerId = (int)$db->query("INSERT INTO trainers(name,specialization) VALUES('Test trainer','Yoga') RETURNING id")->fetchColumn();
$query = $db->prepare("INSERT INTO classes(name,description,trainer_id,capacity,duration) VALUES('Test yoga','Bring your mat.',?,1,60) RETURNING id");
$query->execute([$trainerId]);
$classId = (int)$query->fetchColumn();
$day = new DateTimeImmutable('tomorrow');
$query = $db->prepare("INSERT INTO schedule(class_id,weekday,start_time,room) VALUES(?,?,'18:00','Studio 1') RETURNING id");
$query->execute([$classId, (int)$day->format('N')]);
$scheduleId = (int)$query->fetchColumn();
// Time-conflict fixtures on the same day: 18:30-19:30, 19:30-20:30 (adjacent) and 19:00-20:00 (overlaps both).
$classInsert = $db->prepare("INSERT INTO classes(name,trainer_id,capacity,duration) VALUES(?,NULL,5,60) RETURNING id");
$slotInsert = $db->prepare('INSERT INTO schedule(class_id,weekday,start_time,room) VALUES(?,?,?,?) RETURNING id');
$slots = [];
foreach (['overlapA' => ['Test pilates', '18:30', 'Studio 2'], 'adjacent' => ['Test stretching', '19:30', 'Studio 2'], 'overlapB' => ['Test boxing', '19:00', 'Studio 3']] as $key => [$name, $time, $room]) {
    $classInsert->execute([$name]);
    $slotInsert->execute([(int)$classInsert->fetchColumn(), (int)$day->format('N'), $time, $room]);
    $slots[$key] = (int)$slotInsert->fetchColumn();
}
// Trainer cabinet fixtures: a sign-in for "Test trainer", a past session with a member booking,
// and a booking in another trainer's class that this trainer must not be able to touch.
$query = $db->prepare("INSERT INTO users(name,email,password_hash,role) VALUES('Test trainer','trainer@test.example',?,'trainer') RETURNING id");
$query->execute([password_hash('TestTrainerPass123!', PASSWORD_DEFAULT)]);
$db->prepare('UPDATE trainers SET user_id = ? WHERE id = ?')->execute([(int)$query->fetchColumn(), $trainerId]);
$yesterday = new DateTimeImmutable('yesterday');
$query = $db->prepare("INSERT INTO schedule(class_id,weekday,start_time,room) VALUES(?,?,'07:00','Studio 9') RETURNING id");
$query->execute([$classId, (int)$yesterday->format('N')]);
$pastScheduleId = (int)$query->fetchColumn();
$query = $db->prepare("INSERT INTO users(name,email,password_hash,role) VALUES('Past Member','past.member@test.example',?,'user') RETURNING id");
$query->execute([password_hash('PastMemberPass123!', PASSWORD_DEFAULT)]);
$pastMemberId = (int)$query->fetchColumn();
$booking = $db->prepare("INSERT INTO bookings(user_id,schedule_id,date) VALUES(?,?,?) RETURNING id");
$booking->execute([$pastMemberId, $pastScheduleId, $yesterday->format('Y-m-d')]);
$pastBookingId = (int)$booking->fetchColumn();
$query = $db->prepare("SELECT s.id FROM schedule s JOIN classes c ON c.id = s.class_id WHERE c.trainer_id IS NOT NULL AND c.trainer_id <> ? AND s.weekday = ? ORDER BY s.id LIMIT 1");
$query->execute([$trainerId, (int)$day->format('N')]);
$otherScheduleId = (int)$query->fetchColumn();
$booking->execute([$pastMemberId, $otherScheduleId, $day->format('Y-m-d')]);
echo json_encode(['day' => $day->format('Y-m-d'), 'scheduleId' => $scheduleId, 'slots' => $slots,
    'trainer' => ['yesterday' => $yesterday->format('Y-m-d'), 'pastScheduleId' => $pastScheduleId, 'pastBookingId' => $pastBookingId,
        'otherScheduleId' => $otherScheduleId, 'otherBookingId' => (int)$booking->fetchColumn()]]);

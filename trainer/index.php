<?php
declare(strict_types=1);
require dirname(__DIR__) . '/backend/bootstrap.php';
start_session();
header('Cache-Control: no-store');
header('X-Frame-Options: DENY');
try {
    $user = current_user();
    $trainer = null;
    if ($user && $user['role'] === 'trainer') {
        $query = database()->prepare('SELECT name, specialization, experience, education, bio FROM trainers WHERE user_id = ?');
        $query->execute([$user['id']]);
        $trainer = $query->fetch() ?: null;
    }
} catch (Throwable $error) {
    error_log($error->getMessage());
    http_response_code(503);
    exit('The club service is temporarily unavailable. Please try again shortly.');
}
if (!$user) { header('Location: ../admin/login.php'); exit; }
if ($user['role'] !== 'trainer') { http_response_code(403); exit('This area is for club trainers.'); }
if (!$trainer) { http_response_code(403); exit('Your account is not linked to a trainer profile. Please contact the administrator.'); }
?>
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="csrf-token" content="<?= escape($_SESSION['csrf']) ?>"><title>Trainer area — FORM</title><link rel="stylesheet" href="../style.css"><link rel="stylesheet" href="../account/style.css"><link rel="stylesheet" href="style.css"><script src="script.js" defer></script></head>
<body class="member-page">
<a class="skip-link" href="#trainer-content">Skip to content</a>
<header class="member-header"><a class="logo" href="../index.html"><span class="logo-mark" aria-hidden="true">ƒ</span> FORM<span class="logo-caption">TRAINER AREA</span></a><a class="back-to-club" href="../index.html">Back to the club ↗</a><form method="post" action="../admin/logout.php"><input type="hidden" name="csrf" value="<?= escape($_SESSION['csrf']) ?>"><button type="submit" class="member-signout">Sign out</button></form></header>
<div class="member-layout">
<aside class="member-sidebar"><p class="eyebrow">COACHING</p><nav aria-label="Trainer area"><a href="#schedule" aria-current="page"><span>01</span> My schedule</a><a href="#profile"><span>02</span> My profile</a></nav><p class="sidebar-note">Mark attendance<br>after each class.</p></aside>
<main id="trainer-content" class="member-main">
<p id="trainer-status" class="form-status" role="status" aria-live="polite"></p>
<section data-section="schedule">
    <p class="eyebrow">YOUR WEEK</p>
    <h1>Hi, <span id="trainer-name"><?= escape($trainer['name']) ?></span>.<br>Your <em>classes.</em></h1>
    <p class="member-lead">Choose a session to see which members booked and to mark attendance once it has started.</p>
    <div class="week-toolbar">
        <button type="button" class="button button--outline" id="week-prev">← Previous week</button>
        <label for="week-start">Week from<input type="date" id="week-start"></label>
        <button type="button" class="button button--outline" id="week-today">This week</button>
        <button type="button" class="button button--outline" id="week-next">Next week →</button>
    </div>
    <p id="week-loading" class="loading-note" hidden>Loading your sessions…</p>
    <div id="week-list" aria-live="polite"></div>
</section>
<section data-section="profile" hidden>
    <p class="eyebrow">SHOWN TO MEMBERS</p>
    <h1>My <em>profile.</em></h1>
    <div class="profile-grid">
        <form class="stacked-form member-card" id="profile-form">
            <h2>Coaching details</h2>
            <label>Specialization<input name="specialization" maxlength="200" required value="<?= escape($trainer['specialization']) ?>"></label>
            <label>Experience (years)<input name="experience" type="number" min="0" max="80" step="1" required value="<?= (int) $trainer['experience'] ?>"></label>
            <label>About you (shown on the Coaches page)<textarea name="bio" rows="3" maxlength="600"><?= escape($trainer['bio']) ?></textarea></label>
            <label>Education & certificates<textarea name="education" rows="4" maxlength="1000"><?= escape($trainer['education']) ?></textarea></label>
            <p class="form-status" role="status"></p>
            <button class="button" type="submit">Save profile ↗</button>
        </form>
        <form class="stacked-form member-card" id="password-form">
            <h2>Change password</h2>
            <label>Current password<input name="current_password" type="password" maxlength="72" autocomplete="current-password" required></label>
            <label>New password<input name="new_password" type="password" minlength="12" maxlength="72" autocomplete="new-password" required></label>
            <label>Confirm new password<input name="password_confirmation" type="password" minlength="12" maxlength="72" autocomplete="new-password" required></label>
            <p class="field-hint">Use 12–72 characters.</p>
            <p class="form-status" role="status"></p>
            <button class="button button--outline" type="submit">Update password ↗</button>
        </form>
    </div>
</section>
<noscript><p>Please enable JavaScript to use the trainer area.</p></noscript>
</main></div>
<footer class="member-footer">FORM Fitness Club / Trainer area</footer>
<dialog id="session-dialog" class="member-dialog session-dialog" aria-labelledby="session-title">
    <header class="session-dialog__header"><div><p class="eyebrow" id="session-when"></p><h2 id="session-title">Session</h2><p id="session-meta" class="field-hint"></p></div><button type="button" class="member-signout" id="close-session" aria-label="Close">×</button></header>
    <p id="session-summary" class="session-summary"></p>
    <p id="session-status" class="form-status" role="status" aria-live="polite"></p>
    <div id="session-people"></div>
</dialog>
</body></html>

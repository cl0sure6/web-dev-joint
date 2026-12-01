<?php

declare(strict_types=1);

require dirname(__DIR__) . '/backend/bootstrap.php';
start_session();
header('Cache-Control: no-store');
header('X-Frame-Options: DENY');
$error = '';
// One staff sign-in for administrators and trainers; each role lands in its own area.
const STAFF_HOME = ['admin' => 'index.php', 'trainer' => '../trainer/index.php'];
try {
    $signedIn = current_user();
    if ($signedIn && isset(STAFF_HOME[$signedIn['role']])) {
        header('Location: ' . STAFF_HOME[$signedIn['role']]);
        exit;
    }
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        if (!csrf_valid($_POST['csrf'] ?? null)) {
            $error = 'Your form expired. Please try again.';
        } elseif (!throttle('staff-login', 10, 600)) {
            http_response_code(429);
            $error = 'Too many attempts. Try again in 10 minutes.';
        } else {
            $email = is_string($_POST['email'] ?? null) ? strtolower(trim($_POST['email'])) : '';
            $password = is_string($_POST['password'] ?? null) ? $_POST['password'] : '';
            // Staff are admins, or trainers whose account is linked to a trainer card.
            $query = database()->prepare("SELECT u.* FROM users u
                WHERE u.email = ? AND (u.role = 'admin' OR (u.role = 'trainer' AND EXISTS (SELECT 1 FROM trainers t WHERE t.user_id = u.id)))");
            $query->execute([$email]);
            $user = $query->fetch();
            // Always run password_verify so response time does not reveal which emails exist.
            $verified = password_verify($password, $user['password_hash'] ?? '$2y$10$92IXUNpkjO0rOQ5byMi.Ye4oKoEa3Ro9llC/.og/at2uheWG/igi.');
            if ($verified && $user) {
                if (password_needs_rehash($user['password_hash'], PASSWORD_DEFAULT)) {
                    $user['password_hash'] = password_hash($password, PASSWORD_DEFAULT);
                    database()->prepare('UPDATE users SET password_hash = ? WHERE id = ?')->execute([$user['password_hash'], $user['id']]);
                }
                session_regenerate_id(true);
                $_SESSION['user_id'] = $user['id'];
                $_SESSION['csrf'] = bin2hex(random_bytes(32));
                // A later password change or reset signs this session out.
                $_SESSION['password_stamp'] = hash('sha256', $user['password_hash']);
                header('Location: ' . STAFF_HOME[$user['role']]);
                exit;
            }
            $error = 'Email or password is incorrect, or this account has no staff access.';
        }
    }
} catch (Throwable $exception) {
    error_log($exception->getMessage());
    http_response_code(503);
    $error = 'The service is unavailable. Check the PHP database configuration and try again.';
}
?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Staff sign in — FORM</title>
    <link rel="stylesheet" href="../style.css">
    <link rel="stylesheet" href="style.css">
</head>
<body class="login-page">
    <a href="../index.html" class="login-back">← Back to the club</a>
    <main class="login-layout">
        <div class="login-story">
            <a class="logo" href="../index.html"><span class="logo-mark" aria-hidden="true">ƒ</span> FORM<span class="logo-caption">FITNESS CLUB</span></a>
            <p class="eyebrow">THE OTHER SIDE OF THE CLUB</p>
            <h1>Good routines.<br>Great organisation.</h1>
            <p>The space behind the scenes. Keep your people, programmes, and club moving.</p>
            <span class="login-stamp" aria-hidden="true">F /<br>CLUB OPERATIONS</span>
        </div>
        <section class="login-card" aria-labelledby="login-title">
            <span class="eyebrow">STAFF ACCESS / 01</span>
            <h2 id="login-title">Welcome back.</h2>
            <p>Administrators and trainers sign in here.</p>
            <?php if ($error !== ''): ?>
                <p class="form-status form-status--error" role="alert"><?= escape($error) ?></p>
            <?php endif; ?>
            <form method="post" action="login.php" class="stacked-form">
                <input type="hidden" name="csrf" value="<?= escape($_SESSION['csrf']) ?>">
                <label>Email address<input type="email" name="email" autocomplete="username" maxlength="200" required value="<?= escape(is_string($_POST['email'] ?? null) ? $_POST['email'] : '') ?>"></label>
                <label>Password<input type="password" name="password" autocomplete="current-password" maxlength="72" required></label>
                <button class="button" type="submit">Sign in <span aria-hidden="true">↗</span></button>
            </form>
            <p class="login-note">Trainer accounts are created by a club administrator. Members sign in <a href="../account/login.php">here</a>.</p>
        </section>
    </main>
</body>
</html>

